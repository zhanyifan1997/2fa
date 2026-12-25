import { hmac } from '@noble/hashes/hmac';
import { sha1 } from '@noble/hashes/sha1';
import { sha256 } from '@noble/hashes/sha256';
import { sha512 } from '@noble/hashes/sha512';
import type {
  OtpAlgorithm,
  OtpDigits,
  OtpParameters,
  OtpType,
  VaultExportEntry,
} from './types';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BASE32_LOOKUP = new Map<string, number>();
for (let i = 0; i < BASE32_ALPHABET.length; i += 1) {
  BASE32_LOOKUP.set(BASE32_ALPHABET[i], i);
}

/**
 * Strips whitespace, hyphens and padding, and uppercases a Base32 secret.
 */
export function normalizeBase32(input: string): string {
  return input.replace(/[\s\-_=]+/g, '').toUpperCase();
}

export function isValidBase32(input: string): boolean {
  const cleaned = normalizeBase32(input);
  if (cleaned.length === 0) return false;
  for (let i = 0; i < cleaned.length; i += 1) {
    if (!BASE32_LOOKUP.has(cleaned[i])) return false;
  }
  return true;
}

export function decodeBase32(input: string): Uint8Array {
  const cleaned = normalizeBase32(input);
  if (cleaned.length === 0) {
    throw new Error('2FA 密钥不能为空');
  }

  let bits = 0;
  let value = 0;
  const output: number[] = [];

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    const idx = BASE32_LOOKUP.get(ch);
    if (idx === undefined) {
      throw new Error(`无效的 Base32 字符 "${ch}"（仅支持 A-Z 与 2-7）`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      output.push((value >>> bits) & 0xff);
    }
  }

  return new Uint8Array(output);
}

export function encodeBase32(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      output += BASE32_ALPHABET[(value >>> bits) & 0x1f];
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 0x1f];
  }
  return output;
}

function getHashFn(algorithm: OtpAlgorithm) {
  switch (algorithm) {
    case 'SHA256':
      return sha256;
    case 'SHA512':
      return sha512;
    case 'SHA1':
    default:
      return sha1;
  }
}

function counterToBytes(counter: number | bigint): Uint8Array {
  const buf = new Uint8Array(8);
  let val = BigInt(Math.max(0, Number(counter)));
  if (typeof counter === 'bigint') {
    val = counter < 0n ? 0n : counter;
  }
  for (let i = 7; i >= 0; i -= 1) {
    buf[i] = Number(val & 0xffn);
    val >>= 8n;
  }
  return buf;
}

export function generateHOTP(options: {
  secret: string;
  counter: number | bigint;
  digits?: OtpDigits;
  algorithm?: OtpAlgorithm;
}): string {
  const digits: OtpDigits = options.digits === 8 ? 8 : 6;
  const algorithm: OtpAlgorithm = options.algorithm || 'SHA1';
  const key = decodeBase32(options.secret);
  const msg = counterToBytes(options.counter);
  const digest = hmac(getHashFn(algorithm), key, msg);

  // RFC 4226 dynamic truncation
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);

  const mod = digits === 8 ? 100_000_000 : 1_000_000;
  return String(binary % mod).padStart(digits, '0');
}

export interface TotpResult {
  code: string;
  nextCode: string;
  period: number;
  remainingSeconds: number;
  /** Elapsed fraction within the current time step [0, 1) */
  progress: number;
  counter: number;
}

export function generateTOTP(options: {
  secret: string;
  period?: number;
  digits?: OtpDigits;
  algorithm?: OtpAlgorithm;
  timestampMs?: number;
}): TotpResult {
  const period =
    Number.isFinite(options.period) && Number(options.period) >= 5
      ? Math.floor(Number(options.period))
      : 30;
  const digits: OtpDigits = options.digits === 8 ? 8 : 6;
  const algorithm: OtpAlgorithm = options.algorithm || 'SHA1';
  const timestampMs = options.timestampMs ?? Date.now();
  const epochSeconds = timestampMs / 1000;
  const counter = Math.floor(epochSeconds / period);
  const elapsed = epochSeconds - counter * period;
  const remainingSeconds = Math.max(0, period - elapsed);
  const progress = Math.max(0, Math.min(1, elapsed / period));

  const code = generateHOTP({
    secret: options.secret,
    counter,
    digits,
    algorithm,
  });
  const nextCode = generateHOTP({
    secret: options.secret,
    counter: counter + 1,
    digits,
    algorithm,
  });

  return {
    code,
    nextCode,
    period,
    remainingSeconds,
    progress,
    counter,
  };
}

export function formatOtpCode(code: string): string {
  if (!code) return '';
  if (code.length === 8) return `${code.slice(0, 4)} ${code.slice(4)}`;
  if (code.length === 6) return `${code.slice(0, 3)} ${code.slice(3)}`;
  return code;
}

export function normalizeAlgorithm(value: string | null | undefined): OtpAlgorithm {
  const upper = (value || 'SHA1').toUpperCase().replace('-', '');
  if (upper === 'SHA256') return 'SHA256';
  if (upper === 'SHA512') return 'SHA512';
  return 'SHA1';
}

export function normalizeDigits(value: number | string | null | undefined): OtpDigits {
  return Number(value) === 8 ? 8 : 6;
}

export function parseOtpAuthUri(rawUri: string): OtpParameters {
  const trimmed = rawUri.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error('无效的 otpauth:// 链接格式');
  }

  if (url.protocol !== 'otpauth:') {
    throw new Error('仅支持 otpauth:// 协议链接');
  }

  const hostType = url.host.toLowerCase();
  if (hostType !== 'totp' && hostType !== 'hotp') {
    throw new Error(`不支持的 OTP 类型：${url.host}`);
  }
  const type: OtpType = hostType;

  const secretRaw = url.searchParams.get('secret') || '';
  const secret = normalizeBase32(secretRaw);
  // Validate Base32 characters
  decodeBase32(secret);

  const rawPath = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
  let issuerFromLabel = '';
  let accountName = rawPath;
  const colonIdx = rawPath.indexOf(':');
  if (colonIdx >= 0) {
    issuerFromLabel = rawPath.slice(0, colonIdx).trim();
    accountName = rawPath.slice(colonIdx + 1).trim();
  }

  const issuerParam = (url.searchParams.get('issuer') || '').trim();
  const issuer = issuerParam || issuerFromLabel;
  const algorithm = normalizeAlgorithm(url.searchParams.get('algorithm'));
  const digits = normalizeDigits(url.searchParams.get('digits'));

  const periodRaw = Number(url.searchParams.get('period') || 30);
  const period =
    Number.isFinite(periodRaw) && periodRaw >= 5 && periodRaw <= 300
      ? Math.floor(periodRaw)
      : 30;

  const counterRaw = Number(url.searchParams.get('counter') || 0);
  const counter =
    Number.isFinite(counterRaw) && counterRaw >= 0 ? Math.floor(counterRaw) : 0;

  return {
    type,
    issuer,
    accountName: accountName || issuer || '未命名账户',
    secret,
    algorithm,
    digits,
    period,
    counter,
    label: issuer && accountName ? `${issuer}:${accountName}` : accountName || issuer,
  };
}

export function buildOtpAuthUri(params: {
  type: OtpType;
  issuer?: string;
  accountName?: string;
  secret: string;
  algorithm?: OtpAlgorithm;
  digits?: OtpDigits;
  period?: number;
  counter?: number;
  label?: string;
}): string {
  const type: OtpType = params.type === 'hotp' ? 'hotp' : 'totp';
  const issuer = (params.issuer || '').trim();
  const accountName = (params.accountName || params.label || 'account').trim();
  const pathLabel = issuer
    ? `${encodeURIComponent(issuer)}:${encodeURIComponent(accountName)}`
    : encodeURIComponent(accountName);

  const search = new URLSearchParams();
  search.set('secret', normalizeBase32(params.secret));
  if (issuer) search.set('issuer', issuer);
  if (params.algorithm && params.algorithm !== 'SHA1') {
    search.set('algorithm', params.algorithm);
  }
  if (params.digits === 8) {
    search.set('digits', '8');
  }
  if (type === 'totp') {
    if (params.period && params.period !== 30) {
      search.set('period', String(params.period));
    }
  } else {
    search.set('counter', String(params.counter ?? 0));
  }

  return `otpauth://${type}/${pathLabel}?${search.toString()}`;
}

// ---------- Google Authenticator otpauth-migration:// Protobuf Decoder ----------

function base64ToBytes(b64: string): Uint8Array {
  const normalized = b64.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);

  if (typeof globalThis.atob === 'function') {
    const bin = globalThis.atob(padded);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }

  return new Uint8Array(Buffer.from(padded, 'base64'));
}

function readVarint(
  bytes: Uint8Array,
  offset: number
): { value: bigint; nextOffset: number } {
  let result = 0n;
  let shift = 0n;
  let pos = offset;

  while (pos < bytes.length) {
    const byte = bytes[pos];
    pos += 1;
    result |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: result, nextOffset: pos };
    }
    shift += 7n;
    if (shift > 70n) {
      throw new Error('Protobuf varint 溢出');
    }
  }
  throw new Error('Protobuf 数据意外截断');
}

const utf8Decoder = new TextDecoder('utf-8');

function decodeMigrationOtpParameters(bytes: Uint8Array): OtpParameters | null {
  let offset = 0;
  let secretBytes: Uint8Array = new Uint8Array(0);
  let name = '';
  let issuer = '';
  let algorithm: OtpAlgorithm = 'SHA1';
  let digits: OtpDigits = 6;
  let type: OtpType = 'totp';
  let counter = 0;

  while (offset < bytes.length) {
    const keyRes = readVarint(bytes, offset);
    offset = keyRes.nextOffset;
    const fieldNumber = Number(keyRes.value >> 3n);
    const wireType = Number(keyRes.value & 0x7n);

    if (wireType === 2) {
      // length-delimited
      const lenRes = readVarint(bytes, offset);
      offset = lenRes.nextOffset;
      const len = Number(lenRes.value);
      const slice = bytes.subarray(offset, offset + len);
      offset += len;

      if (fieldNumber === 1) {
        secretBytes = slice;
      } else if (fieldNumber === 2) {
        name = utf8Decoder.decode(slice);
      } else if (fieldNumber === 3) {
        issuer = utf8Decoder.decode(slice);
      }
    } else if (wireType === 0) {
      // varint
      const valRes = readVarint(bytes, offset);
      offset = valRes.nextOffset;
      const v = valRes.value;

      if (fieldNumber === 4) {
        // Algorithm enum: 1=SHA1, 2=SHA256, 3=SHA512
        if (v === 2n) algorithm = 'SHA256';
        else if (v === 3n) algorithm = 'SHA512';
        else algorithm = 'SHA1';
      } else if (fieldNumber === 5) {
        // DigitCount enum: 1=SIX, 2=EIGHT
        digits = v === 2n ? 8 : 6;
      } else if (fieldNumber === 6) {
        // OtpType enum: 1=HOTP, 2=TOTP
        type = v === 1n ? 'hotp' : 'totp';
      } else if (fieldNumber === 7) {
        counter = Number(v);
      }
    } else if (wireType === 1) {
      offset += 8;
    } else if (wireType === 5) {
      offset += 4;
    } else {
      throw new Error(`不支持的 Protobuf wire type: ${wireType}`);
    }
  }

  if (secretBytes.length === 0) return null;

  let accountName = name.trim();
  let resolvedIssuer = issuer.trim();
  const colonIdx = accountName.indexOf(':');
  if (!resolvedIssuer && colonIdx >= 0) {
    resolvedIssuer = accountName.slice(0, colonIdx).trim();
    accountName = accountName.slice(colonIdx + 1).trim();
  }

  return {
    type,
    issuer: resolvedIssuer,
    accountName: accountName || resolvedIssuer || '迁移账户',
    secret: encodeBase32(secretBytes),
    algorithm,
    digits,
    period: 30,
    counter,
    label:
      resolvedIssuer && accountName
        ? `${resolvedIssuer}:${accountName}`
        : accountName || resolvedIssuer,
  };
}

export function parseGoogleMigrationUri(rawUri: string): OtpParameters[] {
  const trimmed = rawUri.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error('无效的 otpauth-migration:// 链接');
  }

  if (url.protocol !== 'otpauth-migration:') {
    throw new Error('不是 Google Authenticator 迁移链接');
  }

  const dataParam = url.searchParams.get('data');
  if (!dataParam) {
    throw new Error('迁移链接缺少 data 参数');
  }

  const payload = base64ToBytes(dataParam);
  const results: OtpParameters[] = [];
  let offset = 0;

  while (offset < payload.length) {
    const keyRes = readVarint(payload, offset);
    offset = keyRes.nextOffset;
    const fieldNumber = Number(keyRes.value >> 3n);
    const wireType = Number(keyRes.value & 0x7n);

    if (wireType === 2) {
      const lenRes = readVarint(payload, offset);
      offset = lenRes.nextOffset;
      const len = Number(lenRes.value);
      const slice = payload.subarray(offset, offset + len);
      offset += len;
      if (fieldNumber === 1) {
        const entry = decodeMigrationOtpParameters(slice);
        if (entry) results.push(entry);
      }
    } else if (wireType === 0) {
      const valRes = readVarint(payload, offset);
      offset = valRes.nextOffset;
    } else if (wireType === 1) {
      offset += 8;
    } else if (wireType === 5) {
      offset += 4;
    } else {
      throw new Error(`不支持的迁移数据 wire type: ${wireType}`);
    }
  }

  return results;
}

export interface ParsedImportBundle {
  items: VaultExportEntry[];
  errors: string[];
}

function normalizeJsonEntry(raw: Record<string, unknown>): VaultExportEntry {
  // Lowercase keys for case-insensitive compatibility (e.g. Name/Secret/Issuer/Type)
  const kv: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    const normalizedKey = k.trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (normalizedKey) {
      kv[normalizedKey] = v;
    }
  }

  const secretRaw = String(kv.secret ?? kv.key ?? '').trim();
  const secret = normalizeBase32(secretRaw);
  decodeBase32(secret);

  const otpTypeRaw = String(kv.otptype ?? kv.type ?? 'totp').trim().toLowerCase();
  const otpType: OtpType = otpTypeRaw === 'hotp' ? 'hotp' : 'totp';
  let issuer = String(kv.issuer ?? '').trim();
  let accountName = String(kv.accountname ?? kv.account ?? kv.name ?? '').trim();
  const rawLabel = String(kv.label ?? '').trim();

  if (!issuer && accountName && !accountName.includes('://')) {
    const colonIdx = accountName.indexOf(':');
    if (colonIdx > 0) {
      issuer = accountName.slice(0, colonIdx).trim();
      accountName = accountName.slice(colonIdx + 1).trim();
    }
  }

  const label =
    rawLabel ||
    (issuer && accountName ? `${issuer}:${accountName}` : accountName || issuer);
  const periodNum = Number(kv.period ?? 30);
  const period =
    Number.isFinite(periodNum) && periodNum >= 5 && periodNum <= 300
      ? Math.floor(periodNum)
      : 30;
  const counterNum = Number(kv.counter ?? 0);
  const counter =
    Number.isFinite(counterNum) && counterNum >= 0 ? Math.floor(counterNum) : 0;

  const groupRaw = kv.groupname ?? kv.group ?? kv.category;
  const notesRaw = kv.notes ?? kv.note;
  const favRaw = kv.isfavorite ?? kv.favorite;

  return {
    label,
    issuer,
    accountName: accountName || label || '未命名账户',
    secret,
    otpType,
    algorithm: normalizeAlgorithm(
      (kv.algorithm ?? kv.algo) as string | undefined
    ),
    digits: normalizeDigits(kv.digits as number | string | undefined),
    period,
    counter,
    groupName: typeof groupRaw === 'string' ? groupRaw.trim() : '',
    notes: typeof notesRaw === 'string' ? notesRaw : '',
    isFavorite:
      typeof favRaw === 'string'
        ? favRaw.trim().toLowerCase() === 'true' || favRaw.trim() === '1'
        : Boolean(favRaw ?? false),
  };
}

const KV_LINE_REGEX = /^([a-zA-Z][a-zA-Z0-9_\-\s]{0,30})\s*:\s*(.*)$/;
const KV_KNOWN_KEYS = new Set([
  'name',
  'account',
  'accountname',
  'label',
  'secret',
  'key',
  'issuer',
  'type',
  'otptype',
  'algorithm',
  'algo',
  'digits',
  'period',
  'counter',
  'group',
  'groupname',
  'category',
  'notes',
  'note',
  'favorite',
  'isfavorite',
  'url',
  'uri',
]);

function normalizeKvKey(key: string): string {
  return key.trim().toLowerCase().replace(/[\s_-]+/g, '');
}

function isKeyValueBlockFormat(rawText: string): boolean {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
  if (lines.length === 0) return false;

  let hasSecretOrUri = false;
  let kvCount = 0;
  for (const line of lines) {
    if (line.toLowerCase().startsWith('otpauth://') || line.toLowerCase().startsWith('otpauth-migration://')) {
      continue;
    }
    const match = line.match(KV_LINE_REGEX);
    if (!match) continue;
    const key = normalizeKvKey(match[1]);
    if (KV_KNOWN_KEYS.has(key)) {
      kvCount += 1;
      if (key === 'secret' || key === 'key' || key === 'url' || key === 'uri') {
        hasSecretOrUri = true;
      }
    }
  }
  return hasSecretOrUri && kvCount >= 1;
}

/**
 * Parses blank-line or separator-delimited `Key: Value` text blocks
 * (commonly exported by Google Authenticator migration tools, e.g. Name/Secret/Issuer/Type).
 */
function parseKeyValueBlocks(rawText: string): ParsedImportBundle {
  const lines = rawText.split(/\r?\n/);
  const blocks: Array<Record<string, string>> = [];
  let current: Record<string, string> = {};

  const flush = () => {
    if (Object.keys(current).length > 0) {
      blocks.push(current);
      current = {};
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /^[-=]{3,}$/.test(line)) {
      flush();
      continue;
    }
    if (line.startsWith('#')) {
      continue;
    }

    const match = line.match(KV_LINE_REGEX);
    if (!match) {
      continue;
    }

    const key = normalizeKvKey(match[1]);
    const value = match[2].trim();
    if (!KV_KNOWN_KEYS.has(key)) {
      continue;
    }

    // Auto-split back-to-back records without blank lines
    const hasSecret = 'secret' in current || 'key' in current || 'url' in current || 'uri' in current;
    if (
      hasSecret &&
      (key === 'name' || key === 'secret' || key === 'key' || key === 'url' || key === 'uri' || key in current)
    ) {
      flush();
    }

    current[key] = value;
  }
  flush();

  const items: VaultExportEntry[] = [];
  const errors: string[] = [];

  blocks.forEach((block, idx) => {
    try {
      const uriValue = block.url || block.uri;
      if (uriValue) {
        const lower = uriValue.toLowerCase();
        if (lower.startsWith('otpauth-migration://')) {
          const migrated = parseGoogleMigrationUri(uriValue);
          migrated.forEach((m) =>
            items.push({
              label: m.label,
              issuer: block.issuer || m.issuer,
              accountName: block.name || block.accountname || block.account || m.accountName,
              secret: m.secret,
              otpType: m.type,
              algorithm: m.algorithm,
              digits: m.digits,
              period: m.period,
              counter: m.counter,
              groupName: block.groupname || block.group || block.category || '',
              notes: block.notes || block.note || '',
              isFavorite: false,
            })
          );
          return;
        }
        if (lower.startsWith('otpauth://')) {
          const p = parseOtpAuthUri(uriValue);
          items.push({
            label: block.label || p.label,
            issuer: block.issuer || p.issuer,
            accountName: block.name || block.accountname || block.account || p.accountName,
            secret: p.secret,
            otpType: p.type,
            algorithm: p.algorithm,
            digits: p.digits,
            period: p.period,
            counter: p.counter,
            groupName: block.groupname || block.group || block.category || '',
            notes: block.notes || block.note || '',
            isFavorite: false,
          });
          return;
        }
      }

      items.push(normalizeJsonEntry(block));
    } catch (err) {
      errors.push(
        `第 ${idx + 1} 条记录解析失败：${err instanceof Error ? err.message : '未知错误'}`
      );
    }
  });

  return { items, errors };
}

/**
 * Parses single/multiple `otpauth://` URIs, `otpauth-migration://` URIs,
 * `Key: Value` text blocks (e.g. Name/Secret/Issuer/Type), or plain JSON vault arrays.
 */
export function parseAnyImportInput(rawText: string): ParsedImportBundle {
  const trimmed = rawText.trim();
  const items: VaultExportEntry[] = [];
  const errors: string[] = [];

  if (!trimmed) {
    return { items, errors: ['导入内容为空'] };
  }

  // Try JSON first if it looks like JSON
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      let list: unknown[];
      if (Array.isArray(parsed)) {
        list = parsed;
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.items)) list = obj.items;
        else if (Array.isArray(obj.entries)) list = obj.entries;
        else if (Array.isArray(obj.services)) list = obj.services;
        else list = [parsed];
      } else {
        list = [parsed];
      }

      list.forEach((entry, idx) => {
        if (!entry || typeof entry !== 'object') {
          errors.push(`第 ${idx + 1} 条 JSON 记录格式无效`);
          return;
        }
        try {
          items.push(normalizeJsonEntry(entry as Record<string, unknown>));
        } catch (err) {
          errors.push(
            `第 ${idx + 1} 条记录解析失败：${err instanceof Error ? err.message : '未知错误'}`
          );
        }
      });
      return { items, errors };
    } catch {
      errors.push('JSON 格式解析失败，请检查文件内容是否完整');
      return { items, errors };
    }
  }

  // Support `Name / Secret / Issuer / Type` text block exports (even when saved with .json extension)
  if (isKeyValueBlockFormat(trimmed)) {
    return parseKeyValueBlocks(trimmed);
  }

  // Otherwise parse line-by-line URIs
  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));

  lines.forEach((line, idx) => {
    const lower = line.toLowerCase();
    try {
      if (lower.startsWith('otpauth-migration://')) {
        const migrated = parseGoogleMigrationUri(line);
        if (migrated.length === 0) {
          errors.push(`第 ${idx + 1} 行迁移链接中未包含有效密钥`);
        } else {
          migrated.forEach((m) =>
            items.push({
              label: m.label,
              issuer: m.issuer,
              accountName: m.accountName,
              secret: m.secret,
              otpType: m.type,
              algorithm: m.algorithm,
              digits: m.digits,
              period: m.period,
              counter: m.counter,
              groupName: '',
              notes: '',
              isFavorite: false,
            })
          );
        }
      } else if (lower.startsWith('otpauth://')) {
        const p = parseOtpAuthUri(line);
        items.push({
          label: p.label,
          issuer: p.issuer,
          accountName: p.accountName,
          secret: p.secret,
          otpType: p.type,
          algorithm: p.algorithm,
          digits: p.digits,
          period: p.period,
          counter: p.counter,
          groupName: '',
          notes: '',
          isFavorite: false,
        });
      } else if (lines.length === 1 && isValidBase32(line)) {
        const secret = normalizeBase32(line);
        items.push({
          label: '临时导入账户',
          issuer: '',
          accountName: '临时导入账户',
          secret,
          otpType: 'totp',
          algorithm: 'SHA1',
          digits: 6,
          period: 30,
          counter: 0,
          groupName: '',
          notes: '',
          isFavorite: false,
        });
      } else {
        errors.push(`第 ${idx + 1} 行无法识别：请提供 otpauth://、otpauth-migration:// 或 JSON`);
      }
    } catch (err) {
      errors.push(
        `第 ${idx + 1} 行解析失败：${err instanceof Error ? err.message : '未知错误'}`
      );
    }
  });

  return { items, errors };
}

/**
 * Generates a random Base32 secret of the given byte length (defaults to 20 bytes = 160 bits).
 */
export function generateRandomSecret(byteLength = 20): string {
  const buf = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(buf);
  return encodeBase32(buf);
}
