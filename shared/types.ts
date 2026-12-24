export type OtpType = 'totp' | 'hotp';
export type OtpAlgorithm = 'SHA1' | 'SHA256' | 'SHA512';
export type OtpDigits = 6 | 8;

export interface OtpParameters {
  type: OtpType;
  issuer: string;
  accountName: string;
  secret: string;
  algorithm: OtpAlgorithm;
  digits: OtpDigits;
  period: number;
  counter: number;
  label?: string;
}

export interface SecretItem {
  id: string;
  label: string;
  issuer: string;
  accountName: string;
  secret: string;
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

export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  createdAt: string;
}

export interface VaultExportEntry {
  label?: string;
  issuer: string;
  accountName: string;
  secret: string;
  otpType: OtpType;
  algorithm: OtpAlgorithm;
  digits: OtpDigits;
  period: number;
  counter: number;
  groupName?: string;
  notes?: string;
  isFavorite?: boolean;
}

export interface PlainVaultExport {
  format: 'chronokey-vault';
  version: 1;
  encrypted: false;
  exportedAt: string;
  items: VaultExportEntry[];
}

export interface EncryptedVaultExport {
  format: 'chronokey-vault';
  version: 1;
  encrypted: true;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  cipher: 'AES-256-GCM';
  iv: string;
  tag: string;
  ciphertext: string;
  exportedAt: string;
  count: number;
}

export type DuplicateStrategy = 'skip' | 'overwrite' | 'keep_both';

export interface ImportPreviewItem extends VaultExportEntry {
  duplicate: boolean;
  existingId?: string;
  existingLabel?: string;
}

export interface ImportResult {
  dryRun: boolean;
  totalParsed: number;
  importedCount: number;
  overwrittenCount: number;
  skippedCount: number;
  errors: string[];
  items?: ImportPreviewItem[];
}
