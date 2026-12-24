import type { AppConfig } from '../config';
import { PostgresVaultRepository } from './postgres';
import { SqliteVaultRepository } from './sqlite';
import type { VaultRepository } from './types';

export function createRepository(
  config: Pick<AppConfig, 'databaseUrl' | 'sqlitePath'>
): VaultRepository {
  if (config.databaseUrl) {
    return new PostgresVaultRepository(config.databaseUrl);
  }
  return new SqliteVaultRepository(config.sqlitePath);
}

export * from './types';
export { SqliteVaultRepository } from './sqlite';
export { PostgresVaultRepository } from './postgres';
