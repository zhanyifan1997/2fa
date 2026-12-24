import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { OtpAlgorithm, OtpDigits, OtpType } from '@shared/types';
import type {
  CreateSecretInput,
  SecretRecord,
  UpdateSecretInput,
  UserRecord,
  VaultRepository,
} from './types';

interface SqliteUserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  created_at: string;
}

interface SqliteSecretRow {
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
  counter: number;
  group_name: string;
  notes: string;
  is_favorite: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

function mapUser(row: SqliteUserRow): UserRecord {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    passwordHash: row.password_hash,
    createdAt: row.created_at,
  };
}

function mapSecret(row: SqliteSecretRow): SecretRecord {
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
    period: row.period,
    counter: row.counter,
    groupName: row.group_name,
    notes: row.notes,
    isFavorite: row.is_favorite === 1,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class SqliteVaultRepository implements VaultRepository {
  readonly dialect = 'sqlite' as const;
  private readonly dbPath: string;
  private db: DatabaseSync | null = null;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
  }

  private getDb(): DatabaseSync {
    if (!this.db) {
      throw new Error('SQLite database not initialized');
    }
    return this.db;
  }

  async init(): Promise<void> {
    if (this.dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    if (this.dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
    this.db.exec('PRAGMA foreign_keys = ON;');

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        display_name TEXT NOT NULL DEFAULT '',
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS totp_secrets (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        label TEXT NOT NULL DEFAULT '',
        issuer TEXT NOT NULL DEFAULT '',
        account_name TEXT NOT NULL DEFAULT '',
        secret_encrypted TEXT NOT NULL,
        otp_type TEXT NOT NULL DEFAULT 'totp' CHECK (otp_type IN ('totp', 'hotp')),
        algorithm TEXT NOT NULL DEFAULT 'SHA1' CHECK (algorithm IN ('SHA1', 'SHA256', 'SHA512')),
        digits INTEGER NOT NULL DEFAULT 6 CHECK (digits IN (6, 8)),
        period INTEGER NOT NULL DEFAULT 30,
        counter INTEGER NOT NULL DEFAULT 0,
        group_name TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        is_favorite INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_totp_secrets_user_id ON totp_secrets(user_id);
    `);
  }

  async close(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  async createUser(user: {
    id: string;
    username: string;
    displayName: string;
    passwordHash: string;
  }): Promise<UserRecord> {
    const now = new Date().toISOString();
    const stmt = this.getDb().prepare(`
      INSERT INTO users (id, username, display_name, password_hash, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    stmt.run(user.id, user.username, user.displayName, user.passwordHash, now);
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      passwordHash: user.passwordHash,
      createdAt: now,
    };
  }

  async findUserByUsername(username: string): Promise<UserRecord | null> {
    const row = this.getDb()
      .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE')
      .get(username) as SqliteUserRow | undefined;
    return row ? mapUser(row) : null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const row = this.getDb()
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(id) as SqliteUserRow | undefined;
    return row ? mapUser(row) : null;
  }

  async updateUserPassword(id: string, passwordHash: string): Promise<void> {
    this.getDb()
      .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
      .run(passwordHash, id);
  }

  async listSecretsByUser(userId: string): Promise<SecretRecord[]> {
    const rows = this.getDb()
      .prepare(`
        SELECT * FROM totp_secrets
        WHERE user_id = ?
        ORDER BY is_favorite DESC, sort_order ASC, created_at DESC
      `)
      .all(userId) as unknown as SqliteSecretRow[];
    return rows.map(mapSecret);
  }

  async getSecretById(userId: string, id: string): Promise<SecretRecord | null> {
    const row = this.getDb()
      .prepare('SELECT * FROM totp_secrets WHERE id = ? AND user_id = ?')
      .get(id, userId) as SqliteSecretRow | undefined;
    return row ? mapSecret(row) : null;
  }

  async createSecret(input: CreateSecretInput): Promise<SecretRecord> {
    const now = new Date().toISOString();
    this.getDb()
      .prepare(`
        INSERT INTO totp_secrets (
          id, user_id, label, issuer, account_name, secret_encrypted,
          otp_type, algorithm, digits, period, counter,
          group_name, notes, is_favorite, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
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
        input.isFavorite ? 1 : 0,
        input.sortOrder,
        now,
        now
      );
    return {
      ...input,
      createdAt: now,
      updatedAt: now,
    };
  }

  async updateSecret(
    userId: string,
    id: string,
    input: UpdateSecretInput
  ): Promise<SecretRecord | null> {
    const existing = await this.getSecretById(userId, id);
    if (!existing) return null;

    const now = new Date().toISOString();
    const merged: SecretRecord = {
      ...existing,
      label: input.label ?? existing.label,
      issuer: input.issuer ?? existing.issuer,
      accountName: input.accountName ?? existing.accountName,
      secretEncrypted: input.secretEncrypted ?? existing.secretEncrypted,
      otpType: input.otpType ?? existing.otpType,
      algorithm: input.algorithm ?? existing.algorithm,
      digits: input.digits ?? existing.digits,
      period: input.period ?? existing.period,
      counter: input.counter ?? existing.counter,
      groupName: input.groupName ?? existing.groupName,
      notes: input.notes ?? existing.notes,
      isFavorite: input.isFavorite ?? existing.isFavorite,
      sortOrder: input.sortOrder ?? existing.sortOrder,
      updatedAt: now,
    };

    this.getDb()
      .prepare(`
        UPDATE totp_secrets SET
          label = ?, issuer = ?, account_name = ?, secret_encrypted = ?,
          otp_type = ?, algorithm = ?, digits = ?, period = ?, counter = ?,
          group_name = ?, notes = ?, is_favorite = ?, sort_order = ?, updated_at = ?
        WHERE id = ? AND user_id = ?
      `)
      .run(
        merged.label,
        merged.issuer,
        merged.accountName,
        merged.secretEncrypted,
        merged.otpType,
        merged.algorithm,
        merged.digits,
        merged.period,
        merged.counter,
        merged.groupName,
        merged.notes,
        merged.isFavorite ? 1 : 0,
        merged.sortOrder,
        merged.updatedAt,
        id,
        userId
      );

    return merged;
  }

  async incrementHotpCounter(
    userId: string,
    id: string
  ): Promise<SecretRecord | null> {
    const existing = await this.getSecretById(userId, id);
    if (!existing) return null;
    const now = new Date().toISOString();
    const nextCounter = existing.counter + 1;
    this.getDb()
      .prepare(
        'UPDATE totp_secrets SET counter = ?, updated_at = ? WHERE id = ? AND user_id = ?'
      )
      .run(nextCounter, now, id, userId);
    return {
      ...existing,
      counter: nextCounter,
      updatedAt: now,
    };
  }

  async deleteSecret(userId: string, id: string): Promise<boolean> {
    const result = this.getDb()
      .prepare('DELETE FROM totp_secrets WHERE id = ? AND user_id = ?')
      .run(id, userId);
    return Number(result.changes) > 0;
  }
}
