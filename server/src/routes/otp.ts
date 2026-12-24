import { Router } from 'express';
import { z } from 'zod';
import {
  generateHOTP,
  generateTOTP,
  normalizeBase32,
  parseAnyImportInput,
  parseOtpAuthUri,
} from '@shared/otp';
import type { OtpAlgorithm, OtpDigits, OtpType } from '@shared/types';

const generateSchema = z.object({
  secret: z.string().optional(),
  uri: z.string().optional(),
  type: z.enum(['totp', 'hotp']).optional(),
  algorithm: z.enum(['SHA1', 'SHA256', 'SHA512']).optional(),
  digits: z.union([z.literal(6), z.literal(8)]).optional(),
  period: z.number().int().min(5).max(300).optional(),
  counter: z.number().int().min(0).optional(),
  timestampMs: z.number().optional(),
});

const parseSchema = z.object({
  raw: z.string().min(1, '请输入需要解析的内容'),
});

export function createOtpRouter() {
  const router = Router();

  /**
   * One-time 2FA code generation without authentication or database persistence.
   */
  router.post('/generate', (req, res) => {
    const parsed = generateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || '参数无效' });
      return;
    }

    const input = parsed.data;
    try {
      let secret = '';
      let type: OtpType = input.type || 'totp';
      let algorithm: OtpAlgorithm = input.algorithm || 'SHA1';
      let digits: OtpDigits = input.digits === 8 ? 8 : 6;
      let period = input.period ?? 30;
      let counter = input.counter ?? 0;
      let issuer = '';
      let accountName = '';

      if (input.uri && input.uri.trim()) {
        const uriParams = parseOtpAuthUri(input.uri.trim());
        secret = uriParams.secret;
        type = input.type ?? uriParams.type;
        algorithm = input.algorithm ?? uriParams.algorithm;
        digits = input.digits ?? uriParams.digits;
        period = input.period ?? uriParams.period;
        counter = input.counter ?? uriParams.counter;
        issuer = uriParams.issuer;
        accountName = uriParams.accountName;
      } else if (input.secret && input.secret.trim()) {
        secret = normalizeBase32(input.secret);
      } else {
        res.status(400).json({ error: '请提供 Base32 密钥或 otpauth:// 链接' });
        return;
      }

      const serverTimeMs = Date.now();
      if (type === 'hotp') {
        const code = generateHOTP({ secret, counter, digits, algorithm });
        res.json({
          type,
          algorithm,
          digits,
          counter,
          issuer,
          accountName,
          code,
          serverTimeMs,
        });
        return;
      }

      const totp = generateTOTP({
        secret,
        period,
        digits,
        algorithm,
        timestampMs: input.timestampMs ?? serverTimeMs,
      });

      res.json({
        type,
        algorithm,
        digits,
        period: totp.period,
        counter: totp.counter,
        issuer,
        accountName,
        code: totp.code,
        nextCode: totp.nextCode,
        remainingSeconds: totp.remainingSeconds,
        progress: totp.progress,
        serverTimeMs,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '生成验证码失败',
      });
    }
  });

  router.post('/parse', (req, res) => {
    const parsed = parseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || '参数无效' });
      return;
    }

    const bundle = parseAnyImportInput(parsed.data.raw);
    res.json({
      items: bundle.items.map((item) => ({
        type: item.otpType,
        issuer: item.issuer,
        accountName: item.accountName,
        secret: item.secret,
        algorithm: item.algorithm,
        digits: item.digits,
        period: item.period,
        counter: item.counter,
        label: item.label,
      })),
      errors: bundle.errors,
    });
  });

  return router;
}
