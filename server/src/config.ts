import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface AppConfig {
  port: number;
  dataDir: string;
  sqlitePath: string;
  databaseUrl: string | undefined;
  encryptionKey: Buffer;
  jwtSecret: string;
  cookieSecure: boolean;
}

function loadOrCreateHexSecret(
  envValue: string | undefined,
  filePath: string,
  byteLength: number
): string {
  const trimmed = envValue?.trim();
  if (trimmed) {
    return trimmed;
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  if (fs.existsSync(filePath)) {
    const existing = fs.readFileSync(filePath, 'utf8').trim();
    if (existing.length > 0) {
      return existing;
    }
  }

  const generated = crypto.randomBytes(byteLength).toString('hex');
  fs.writeFileSync(filePath, generated, { mode: 0o600, encoding: 'utf8' });
  return generated;
}

function parseEncryptionKey(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const b64 = Buffer.from(trimmed, 'base64');
  if (b64.length === 32) {
    return b64;
  }
  // Derive deterministic 32-byte key if user supplied an arbitrary passphrase
  return crypto.createHash('sha256').update(trimmed, 'utf8').digest();
}

export function loadConfig(): AppConfig {
  const dataDir = path.resolve(process.env.DATA_DIR || './data');
  const sqlitePath = path.resolve(
    process.env.SQLITE_PATH || path.join(dataDir, '2fa.db')
  );
  const databaseUrl = process.env.DATABASE_URL?.trim() || undefined;
  const port = Number(process.env.PORT || 3000);
  const cookieSecure = process.env.COOKIE_SECURE === 'true';

  const rawEncKey = loadOrCreateHexSecret(
    process.env.ENCRYPTION_KEY,
    path.join(dataDir, '.master.key'),
    32
  );
  const jwtSecret = loadOrCreateHexSecret(
    process.env.JWT_SECRET,
    path.join(dataDir, '.jwt.key'),
    32
  );

  return {
    port: Number.isFinite(port) && port > 0 ? port : 3000,
    dataDir,
    sqlitePath,
    databaseUrl,
    encryptionKey: parseEncryptionKey(rawEncKey),
    jwtSecret,
    cookieSecure,
  };
}
