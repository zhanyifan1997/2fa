import pg from 'pg';
import type { OtpAlgorithm, OtpDigits, OtpType } from '@shared/types';
import type {
  CreateSecretInput,
  SecretRecord,
  UpdateSecretInput,
  UserRecord,
  VaultRepository,
} from './types';

const { Pool } = pg;

interface PgUserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  created_at: Date | string;
}

interface PgSecretRow {
  id: string;
  user_id: string;
  label: string;
  issuer: string;
  account_name: string;
  secret_encrypted: string;
  otp_type: string;
  algorithm: string;
  digits: number;
  period: number;
  counter: string | number;
  group_name: string;
  notes: string;
  is_favorite: boolean;
  sort_order: number;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapUser(row: PgUserRow): UserRecord {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    passwordHash: row.password_hash,
    createdAt: toIso(row.created_at),
  };
}

function mapSecret(row: PgSecretRow): SecretRecord {
  return {
    id: row.id,
    userId: row.user_id,
    label: row.label,
    issuer: row.issuer,
    accountName: row.account_name,
    secretEncrypted: row.secret_encrypted,
    otpType: row.otp_type as OtpType,
    algorithm: row.algorithm as OtpAlgorithm,
    digits: (row.digits === 8 ? 8 : 6) as OtpDigits,
    period: Number(row.period),
    counter: Number(row.counter),
    groupName: row.group_name,
    notes: row.notes,
    isFavorite: Boolean(row.is_favorite),
    sortOrder: Number(row.sort_order),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export class PostgresVaultRepository implements VaultRepository {
  readonly dialect = 'postgres' as const;
  private readonly pool: pg.Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString });
  }

  async init(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        display_name TEXT NOT NULL DEFAULT '',
        password_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower
        ON users (LOWER(username));

      CREATE TABLE IF NOT EXISTS totp_secrets (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        label TEXT NOT NULL DEFAULT '',
        issuer TEXT NOT NULL DEFAULT '',
        account_name TEXT NOT NULL DEFAULT '',
        secret_encrypted TEXT NOT NULL,
        otp_type TEXT NOT NULL DEFAULT 'totp' CHECK (otp_type IN ('totp', 'hotp')),
        algorithm TEXT NOT NULL DEFAULT 'SHA1' CHECK (algorithm IN ('SHA1', 'SHA256', 'SHA512')),
        digits INTEGER NOT NULL DEFAULT 6 CHECK (digits IN (6, 8)),
        period INTEGER NOT NULL DEFAULT 30,
        counter BIGINT NOT NULL DEFAULT 0,
        group_name TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_totp_secrets_user_id
        ON totp_secrets(user_id);
    `);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async createUser(user: {
    id: string;
    username: string;
    displayName: string;
    passwordHash: string;
  }): Promise<UserRecord> {
    const result = await this.pool.query<PgUserRow>(
      `
      INSERT INTO users (id, username, display_name, password_hash, created_at)
      VALUES ($1, $2, $3, $4, NOW())
      RETURNING *
      `,
      [user.id, user.username, user.displayName, user.passwordHash]
    );
    return mapUser(result.rows[0]);
  }

  async findUserByUsername(username: string): Promise<UserRecord | null> {
    const result = await this.pool.query<PgUserRow>(
      'SELECT * FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1',
      [username]
    );
    return result.rows[0] ? mapUser(result.rows[0]) : null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const result = await this.pool.query<PgUserRow>(
      'SELECT * FROM users WHERE id = $1 LIMIT 1',
      [id]
    );
    return result.rows[0] ? mapUser(result.rows[0]) : null;
  }

  async updateUserPassword(id: string, passwordHash: string): Promise<void> {
    await this.pool.query(
      'UPDATE users SET password_hash = $1 WHERE id = $2',
      [passwordHash, id]
    );
  }

  async listSecretsByUser(userId: string): Promise<SecretRecord[]> {
    const result = await this.pool.query<PgSecretRow>(
      `
      SELECT * FROM totp_secrets
      WHERE user_id = $1
      ORDER BY is_favorite DESC, sort_order ASC, created_at DESC
      `,
      [userId]
    );
    return result.rows.map(mapSecret);
  }

  async getSecretById(userId: string, id: string): Promise<SecretRecord | null> {
    const result = await this.pool.query<PgSecretRow>(
      'SELECT * FROM totp_secrets WHERE id = $1 AND user_id = $2 LIMIT 1',
      [id, userId]
    );
    return result.rows[0] ? mapSecret(result.rows[0]) : null;
  }

  async createSecret(input: CreateSecretInput): Promise<SecretRecord> {
    const result = await this.pool.query<PgSecretRow>(
      `
      INSERT INTO totp_secrets (
        id, user_id, label, issuer, account_name, secret_encrypted,
        otp_type, algorithm, digits, period, counter,
        group_name, notes, is_favorite, sort_order, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, $11,
        $12, $13, $14, $15, NOW(), NOW()
      )
      RETURNING *
      `,
      [
        input.id,
        input.userId,
        input.label,
        input.issuer,
        input.accountName,
        input.secretEncrypted,
        input.otpType,
        input.algorithm,
        input.digits,
        input.period,
        input.counter,
        input.groupName,
        input.notes,
        input.isFavorite,
        input.sortOrder,
      ]
    );
    return mapSecret(result.rows[0]);
  }

  async updateSecret(
    userId: string,
    id: string,
    input: UpdateSecretInput
  ): Promise<SecretRecord | null> {
    const existing = await this.getSecretById(userId, id);
    if (!existing) return null;

    const result = await this.pool.query<PgSecretRow>(
      `
      UPDATE totp_secrets SET
        label = $1, issuer = $2, account_name = $3, secret_encrypted = $4,
        otp_type = $5, algorithm = $6, digits = $7, period = $8, counter = $9,
        group_name = $10, notes = $11, is_favorite = $12, sort_order = $13,
        updated_at = NOW()
      WHERE id = $14 AND user_id = $15
      RETURNING *
      `,
      [
        input.label ?? existing.label,
        input.issuer ?? existing.issuer,
        input.accountName ?? existing.accountName,
        input.secretEncrypted ?? existing.secretEncrypted,
        input.otpType ?? existing.otpType,
        input.algorithm ?? existing.algorithm,
        input.digits ?? existing.digits,
        input.period ?? existing.period,
        input.counter ?? existing.counter,
        input.groupName ?? existing.groupName,
        input.notes ?? existing.notes,
        input.isFavorite ?? existing.isFavorite,
        input.sortOrder ?? existing.sortOrder,
        id,
        userId,
      ]
    );
    return result.rows[0] ? mapSecret(result.rows[0]) : null;
  }

  async incrementHotpCounter(
    userId: string,
    id: string
  ): Promise<SecretRecord | null> {
    const result = await this.pool.query<PgSecretRow>(
      `
      UPDATE totp_secrets
      SET counter = counter + 1, updated_at = NOW()
      WHERE id = $1 AND user_id = $2
      RETURNING *
      `,
      [id, userId]
    );
    return result.rows[0] ? mapSecret(result.rows[0]) : null;
  }

  async deleteSecret(userId: string, id: string): Promise<boolean> {
    const result = await this.pool.query(
      'DELETE FROM totp_secrets WHERE id = $1 AND user_id = $2',
      [id, userId]
    );
    return (result.rowCount ?? 0) > 0;
  }
}
