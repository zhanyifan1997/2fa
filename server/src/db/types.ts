import type { OtpAlgorithm, OtpDigits, OtpType } from '@shared/types';

export interface UserRecord {
  id: string;
  username: string;
  displayName: string;
  passwordHash: string;
  createdAt: string;
}

export interface SecretRecord {
  id: string;
  userId: string;
  label: string;
  issuer: string;
  accountName: string;
  secretEncrypted: string;
  otpType: OtpType;
  algorithm: OtpAlgorithm;
  digits: OtpDigits;
  period: number;
  counter: number;
  groupName: string;
  notes: string;
  isFavorite: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSecretInput {
  id: string;
  userId: string;
  label: string;
  issuer: string;
  accountName: string;
  secretEncrypted: string;
  otpType: OtpType;
  algorithm: OtpAlgorithm;
  digits: OtpDigits;
  period: number;
  counter: number;
  groupName: string;
  notes: string;
  isFavorite: boolean;
  sortOrder: number;
}

export interface UpdateSecretInput {
  label?: string;
  issuer?: string;
  accountName?: string;
  secretEncrypted?: string;
  otpType?: OtpType;
  algorithm?: OtpAlgorithm;
  digits?: OtpDigits;
  period?: number;
  counter?: number;
  groupName?: string;
  notes?: string;
  isFavorite?: boolean;
  sortOrder?: number;
}

export interface VaultRepository {
  readonly dialect: 'sqlite' | 'postgres';
  init(): Promise<void>;
  close(): Promise<void>;

  createUser(user: {
    id: string;
    username: string;
    displayName: string;
    passwordHash: string;
  }): Promise<UserRecord>;
  findUserByUsername(username: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;
  updateUserPassword(id: string, passwordHash: string): Promise<void>;

  listSecretsByUser(userId: string): Promise<SecretRecord[]>;
  getSecretById(userId: string, id: string): Promise<SecretRecord | null>;
  createSecret(input: CreateSecretInput): Promise<SecretRecord>;
  updateSecret(
    userId: string,
    id: string,
    input: UpdateSecretInput
  ): Promise<SecretRecord | null>;
  incrementHotpCounter(userId: string, id: string): Promise<SecretRecord | null>;
  deleteSecret(userId: string, id: string): Promise<boolean>;
}
