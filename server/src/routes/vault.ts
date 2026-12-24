import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  buildOtpAuthUri,
  decodeBase32,
  normalizeBase32,
  parseAnyImportInput,
} from '@shared/otp';
import type {
  EncryptedVaultExport,
  ImportPreviewItem,
  PlainVaultExport,
  SecretItem,
  VaultExportEntry,
} from '@shared/types';
import type { SecretRecord, VaultRepository } from '../db/types';
import {
  decryptSecret,
  decryptVaultExport,
  encryptSecret,
  encryptVaultExport,
} from '../lib/crypto';
import { requireAuth } from '../middleware/auth';

const createSecretSchema = z.object({
  label: z.string().trim().max(120).optional(),
  issuer: z.string().trim().max(80).optional(),
  accountName: z.string().trim().max(120).optional(),
  secret: z.string().min(1, '请输入 2FA 密钥'),
  otpType: z.enum(['totp', 'hotp']).optional(),
  algorithm: z.enum(['SHA1', 'SHA256', 'SHA512']).optional(),
  digits: z.union([z.literal(6), z.literal(8)]).optional(),
  period: z.number().int().min(5).max(300).optional(),
  counter: z.number().int().min(0).optional(),
  groupName: z.string().trim().max(40).optional(),
  notes: z.string().max(500).optional(),
  isFavorite: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

const updateSecretSchema = createSecretSchema.partial();

const importSchema = z.object({
  format: z.enum(['auto', 'json', 'encrypted-json', 'uri']).default('auto'),
  content: z.string().min(1, '导入内容不能为空'),
  password: z.string().optional(),
  duplicateStrategy: z.enum(['skip', 'overwrite', 'keep_both']).default('skip'),
  dryRun: z.boolean().default(false),
});

const exportSchema = z.object({
  format: z.enum(['encrypted-json', 'json', 'uri']),
  password: z.string().optional(),
  secretIds: z.array(z.string()).optional(),
});

function toClientSecret(record: SecretRecord, encryptionKey: Buffer): SecretItem {
  return {
    id: record.id,
    label: record.label,
    issuer: record.issuer,
    accountName: record.accountName,
    secret: decryptSecret(record.secretEncrypted, encryptionKey),
    otpType: record.otpType,
    algorithm: record.algorithm,
    digits: record.digits,
    period: record.period,
    counter: record.counter,
    groupName: record.groupName,
    notes: record.notes,
    isFavorite: record.isFavorite,
    sortOrder: record.sortOrder,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function buildDupKey(entry: {
  issuer: string;
  accountName: string;
  secret: string;
}): string {
  return `${entry.issuer.trim().toLowerCase()}::${entry.accountName
    .trim()
    .toLowerCase()}::${normalizeBase32(entry.secret)}`;
}

export function createVaultRouter(options: {
  repo: VaultRepository;
  encryptionKey: Buffer;
}) {
  const { repo, encryptionKey } = options;
  const router = Router();

  // Every vault route strictly requires authentication
  router.use(requireAuth);

  router.get('/', async (req, res, next) => {
    try {
      const records = await repo.listSecretsByUser(req.user!.id);
      const items = records.map((r) => toClientSecret(r, encryptionKey));
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const parsed = createSecretSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || '参数无效' });
        return;
      }

      const d = parsed.data;
      const secret = normalizeBase32(d.secret);
      try {
        decodeBase32(secret);
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : '无效的 Base32 密钥',
        });
        return;
      }

      const issuer = d.issuer ?? '';
      const accountName = d.accountName || d.label || issuer || '未命名账户';
      const label =
        d.label || (issuer && accountName ? `${issuer}:${accountName}` : accountName);

      const created = await repo.createSecret({
        id: crypto.randomUUID(),
        userId: req.user!.id,
        label,
        issuer,
        accountName,
        secretEncrypted: encryptSecret(secret, encryptionKey),
        otpType: d.otpType ?? 'totp',
        algorithm: d.algorithm ?? 'SHA1',
        digits: d.digits ?? 6,
        period: d.period ?? 30,
        counter: d.counter ?? 0,
        groupName: d.groupName ?? '',
        notes: d.notes ?? '',
        isFavorite: d.isFavorite ?? false,
        sortOrder: d.sortOrder ?? 0,
      });

      res.status(201).json({ item: toClientSecret(created, encryptionKey) });
    } catch (err) {
      next(err);
    }
  });

  router.put('/:id', async (req, res, next) => {
    try {
      const parsed = updateSecretSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || '参数无效' });
        return;
      }

      const d = parsed.data;
      let secretEncrypted: string | undefined;
      if (d.secret !== undefined) {
        const secret = normalizeBase32(d.secret);
        try {
          decodeBase32(secret);
        } catch (err) {
          res.status(400).json({
            error: err instanceof Error ? err.message : '无效的 Base32 密钥',
          });
          return;
        }
        secretEncrypted = encryptSecret(secret, encryptionKey);
      }

      const updated = await repo.updateSecret(req.user!.id, req.params.id, {
        label: d.label,
        issuer: d.issuer,
        accountName: d.accountName,
        secretEncrypted,
        otpType: d.otpType,
        algorithm: d.algorithm,
        digits: d.digits,
        period: d.period,
        counter: d.counter,
        groupName: d.groupName,
        notes: d.notes,
        isFavorite: d.isFavorite,
        sortOrder: d.sortOrder,
      });

      if (!updated) {
        res.status(404).json({ error: '未找到该密钥或无权操作' });
        return;
      }

      res.json({ item: toClientSecret(updated, encryptionKey) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/increment', async (req, res, next) => {
    try {
      const updated = await repo.incrementHotpCounter(req.user!.id, req.params.id);
      if (!updated) {
        res.status(404).json({ error: '未找到该密钥或无权操作' });
        return;
      }
      res.json({ item: toClientSecret(updated, encryptionKey) });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      const deleted = await repo.deleteSecret(req.user!.id, req.params.id);
      if (!deleted) {
        res.status(404).json({ error: '未找到该密钥或无权操作' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/import', async (req, res, next) => {
    try {
      const parsed = importSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || '参数无效' });
        return;
      }

      const { format, content, password, duplicateStrategy, dryRun } = parsed.data;
      const trimmed = content.trim();
      let entries: VaultExportEntry[] = [];
      let errors: string[] = [];

      // Detect encrypted envelope automatically when format is auto or encrypted-json
      let handledAsEncrypted = false;
      if (format === 'encrypted-json' || (format === 'auto' && trimmed.startsWith('{'))) {
        try {
          const obj = JSON.parse(trimmed) as Record<string, unknown>;
          if (obj && obj.format === 'chronokey-vault' && obj.encrypted === true) {
            handledAsEncrypted = true;
            if (!password) {
              res.status(400).json({ error: '检测到加密备份文件，请输入解密密码' });
              return;
            }
            const decrypted = decryptVaultExport(
              obj as unknown as EncryptedVaultExport,
              password
            );
            const bundle = parseAnyImportInput(JSON.stringify(decrypted));
            entries = bundle.items;
            errors = bundle.errors;
          } else if (format === 'encrypted-json') {
            res.status(400).json({ error: '该文件不是有效的 ChronoKey 加密备份' });
            return;
          }
        } catch (err) {
          if (handledAsEncrypted || format === 'encrypted-json') {
            res.status(400).json({
              error: err instanceof Error ? err.message : '加密备份解密失败',
            });
            return;
          }
        }
      }

      if (!handledAsEncrypted) {
        const bundle = parseAnyImportInput(trimmed);
        entries = bundle.items;
        errors = bundle.errors;
      }

      const existingRecords = await repo.listSecretsByUser(req.user!.id);
      const existingByKey = new Map<string, SecretItem>();
      existingRecords.forEach((rec) => {
        const item = toClientSecret(rec, encryptionKey);
        existingByKey.set(buildDupKey(item), item);
      });

      const previewItems: ImportPreviewItem[] = entries.map((entry) => {
        const key = buildDupKey(entry);
        const dup = existingByKey.get(key);
        return {
          ...entry,
          duplicate: Boolean(dup),
          existingId: dup?.id,
          existingLabel: dup?.label,
        };
      });

      if (dryRun) {
        const skippedCount = previewItems.filter((i) => i.duplicate).length;
        res.json({
          dryRun: true,
          totalParsed: previewItems.length,
          importedCount: previewItems.length - skippedCount,
          overwrittenCount: 0,
          skippedCount,
          errors,
          items: previewItems,
        });
        return;
      }

      let importedCount = 0;
      let overwrittenCount = 0;
      let skippedCount = 0;

      for (const item of previewItems) {
        const issuer = item.issuer || '';
        const accountName = item.accountName || item.label || issuer || '未命名账户';
        const label =
          item.label || (issuer && accountName ? `${issuer}:${accountName}` : accountName);

        if (item.duplicate && item.existingId) {
          if (duplicateStrategy === 'skip') {
            skippedCount += 1;
            continue;
          }
          if (duplicateStrategy === 'overwrite') {
            await repo.updateSecret(req.user!.id, item.existingId, {
              label,
              issuer,
              accountName,
              secretEncrypted: encryptSecret(normalizeBase32(item.secret), encryptionKey),
              otpType: item.otpType,
              algorithm: item.algorithm,
              digits: item.digits,
              period: item.period,
              counter: item.counter,
              groupName: item.groupName ?? '',
              notes: item.notes ?? '',
              isFavorite: item.isFavorite ?? false,
            });
            overwrittenCount += 1;
            continue;
          }
        }

        const created = await repo.createSecret({
          id: crypto.randomUUID(),
          userId: req.user!.id,
          label,
          issuer,
          accountName,
          secretEncrypted: encryptSecret(normalizeBase32(item.secret), encryptionKey),
          otpType: item.otpType,
          algorithm: item.algorithm,
          digits: item.digits,
          period: item.period,
          counter: item.counter,
          groupName: item.groupName ?? '',
          notes: item.notes ?? '',
          isFavorite: item.isFavorite ?? false,
          sortOrder: 0,
        });

        existingByKey.set(buildDupKey(item), toClientSecret(created, encryptionKey));
        importedCount += 1;
      }

      res.json({
        dryRun: false,
        totalParsed: previewItems.length,
        importedCount,
        overwrittenCount,
        skippedCount,
        errors,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/export', async (req, res, next) => {
    try {
      const parsed = exportSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || '参数无效' });
        return;
      }

      const { format, password, secretIds } = parsed.data;
      const records = await repo.listSecretsByUser(req.user!.id);
      const filterSet = secretIds && secretIds.length > 0 ? new Set(secretIds) : null;
      const selected = records
        .filter((r) => !filterSet || filterSet.has(r.id))
        .map((r) => toClientSecret(r, encryptionKey));

      const dateStamp = new Date().toISOString().slice(0, 10);

      if (format === 'uri') {
        const lines = selected.map((item) =>
          buildOtpAuthUri({
            type: item.otpType,
            issuer: item.issuer,
            accountName: item.accountName,
            secret: item.secret,
            algorithm: item.algorithm,
            digits: item.digits,
            period: item.period,
            counter: item.counter,
            label: item.label,
          })
        );
        res.json({
          format,
          filename: `chronokey-backup-${dateStamp}.txt`,
          mimeType: 'text/plain;charset=utf-8',
          content: lines.join('\n'),
          count: selected.length,
        });
        return;
      }

      const plainPayload: PlainVaultExport = {
        format: 'chronokey-vault',
        version: 1,
        encrypted: false,
        exportedAt: new Date().toISOString(),
        items: selected.map((item) => ({
          label: item.label,
          issuer: item.issuer,
          accountName: item.accountName,
          secret: item.secret,
          otpType: item.otpType,
          algorithm: item.algorithm,
          digits: item.digits,
          period: item.period,
          counter: item.counter,
          groupName: item.groupName,
          notes: item.notes,
          isFavorite: item.isFavorite,
        })),
      };

      if (format === 'json') {
        res.json({
          format,
          filename: `chronokey-backup-${dateStamp}.json`,
          mimeType: 'application/json;charset=utf-8',
          content: JSON.stringify(plainPayload, null, 2),
          count: selected.length,
        });
        return;
      }

      if (!password || password.length < 4) {
        res.status(400).json({ error: '加密导出请设置至少 4 位的备份密码' });
        return;
      }

      const encrypted = encryptVaultExport(plainPayload, password);
      res.json({
        format,
        filename: `chronokey-backup-${dateStamp}.2favault.json`,
        mimeType: 'application/json;charset=utf-8',
        content: JSON.stringify(encrypted, null, 2),
        count: selected.length,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
