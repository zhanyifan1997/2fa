import crypto from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/src/app';
import { SqliteVaultRepository } from '../server/src/db/sqlite';
import { decryptSecret, encryptSecret } from '../server/src/lib/crypto';
import { encodeBase32 } from '@shared/otp';

describe('ChronoKey API integration', () => {
  let repo: SqliteVaultRepository;
  let encryptionKey: Buffer;
  let jwtSecret: string;
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    repo = new SqliteVaultRepository(':memory:');
    await repo.init();
    encryptionKey = crypto.randomBytes(32);
    jwtSecret = crypto.randomBytes(32).toString('hex');
    app = createApp({ repo, encryptionKey, jwtSecret });
  });

  afterEach(async () => {
    await repo.close();
  });

  it('exposes /api/health and /api/time', async () => {
    const health = await request(app).get('/api/health').expect(200);
    expect(health.body.ok).toBe(true);
    expect(health.body.dialect).toBe('sqlite');

    const time = await request(app).get('/api/time').expect(200);
    expect(typeof time.body.serverTimeMs).toBe('number');
  });

  it('supports one-time OTP generation without auth or DB persistence', async () => {
    const secret = encodeBase32(new TextEncoder().encode('12345678901234567890'));
    const res = await request(app)
      .post('/api/otp/generate')
      .send({ secret, digits: 8, algorithm: 'SHA1', timestampMs: 59_000 })
      .expect(200);

    expect(res.body.code).toBe('94287082');
    expect(res.body.period).toBe(30);
    expect(typeof res.body.nextCode).toBe('string');
  });

  it('detects AES-256-GCM ciphertext tampering', () => {
    const ct = encryptSecret('JBSWY3DPEHPK3PXP', encryptionKey);
    expect(ct).not.toContain('JBSWY3DPEHPK3PXP');
    expect(decryptSecret(ct, encryptionKey)).toBe('JBSWY3DPEHPK3PXP');

    const parts = ct.split(':');
    const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:${parts[3].slice(0, -2)}00`;
    expect(() => decryptSecret(tampered, encryptionKey)).toThrow();
  });

  it('enforces multi-user registration, authentication, and strict data isolation', async () => {
    // Unauthenticated vault access is denied
    await request(app).get('/api/vault').expect(401);

    // Register Alice
    const aliceReg = await request(app)
      .post('/api/auth/register')
      .send({ username: 'alice', password: 'password123', displayName: 'Alice' })
      .expect(201);
    const aliceToken = aliceReg.body.token as string;
    const aliceId = aliceReg.body.user.id as string;

    // Duplicate username rejected
    await request(app)
      .post('/api/auth/register')
      .send({ username: 'ALICE', password: 'password456' })
      .expect(409);

    // Register Bob
    const bobReg = await request(app)
      .post('/api/auth/register')
      .send({ username: 'bob', password: 'password456' })
      .expect(201);
    const bobToken = bobReg.body.token as string;

    // Alice creates a secret
    const createRes = await request(app)
      .post('/api/vault')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        issuer: 'GitHub',
        accountName: 'alice@example.com',
        secret: 'jbsw y3dp ehpk 3pxp',
        groupName: '工作',
      })
      .expect(201);
    const secretId = createRes.body.item.id as string;
    expect(createRes.body.item.secret).toBe('JBSWY3DPEHPK3PXP');

    // Verify encrypted at rest in repository
    const rawRecord = await repo.getSecretById(aliceId, secretId);
    expect(rawRecord).not.toBeNull();
    expect(rawRecord!.secretEncrypted).toMatch(/^v1:/);
    expect(rawRecord!.secretEncrypted).not.toContain('JBSWY3DPEHPK3PXP');

    // Bob cannot see, update, or delete Alice's secret
    const bobList = await request(app)
      .get('/api/vault')
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);
    expect(bobList.body.items).toHaveLength(0);

    await request(app)
      .put(`/api/vault/${secretId}`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ issuer: 'Hacked' })
      .expect(404);

    await request(app)
      .delete(`/api/vault/${secretId}`)
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(404);

    // Alice updates & deletes her own secret
    const updated = await request(app)
      .put(`/api/vault/${secretId}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ isFavorite: true })
      .expect(200);
    expect(updated.body.item.isFavorite).toBe(true);

    // HOTP increment
    const hotpRes = await request(app)
      .post('/api/vault')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        issuer: 'Corp',
        accountName: 'token',
        secret: 'GEZDGNBVGY3TQOJQ',
        otpType: 'hotp',
        counter: 2,
      })
      .expect(201);

    const incRes = await request(app)
      .post(`/api/vault/${hotpRes.body.item.id}/increment`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(incRes.body.item.counter).toBe(3);

    await request(app)
      .delete(`/api/vault/${secretId}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
  });

  it('supports encrypted-json, plain json, and uri import/export with dryRun and dedupe', async () => {
    const regAlice = await request(app)
      .post('/api/auth/register')
      .send({ username: 'importer', password: 'secretPassword1' })
      .expect(201);
    const token = regAlice.body.token as string;

    // Import via otpauth:// lines
    const uriInput = [
      'otpauth://totp/GitHub:dev@example.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub',
      'otpauth://totp/Cloudflare:ops@example.com?secret=GEZDGNBVGY3TQOJQ&issuer=Cloudflare',
    ].join('\n');

    const preview = await request(app)
      .post('/api/vault/import')
      .set('Authorization', `Bearer ${token}`)
      .send({ format: 'uri', content: uriInput, dryRun: true })
      .expect(200);
    expect(preview.body.totalParsed).toBe(2);
    expect(preview.body.importedCount).toBe(2);

    // Still empty after dryRun
    const beforeCommit = await request(app)
      .get('/api/vault')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(beforeCommit.body.items).toHaveLength(0);

    // Commit import
    const commit = await request(app)
      .post('/api/vault/import')
      .set('Authorization', `Bearer ${token}`)
      .send({ format: 'uri', content: uriInput, duplicateStrategy: 'skip' })
      .expect(200);
    expect(commit.body.importedCount).toBe(2);

    // Re-import with skip
    const skipRes = await request(app)
      .post('/api/vault/import')
      .set('Authorization', `Bearer ${token}`)
      .send({ format: 'auto', content: uriInput, duplicateStrategy: 'skip' })
      .expect(200);
    expect(skipRes.body.skippedCount).toBe(2);
    expect(skipRes.body.importedCount).toBe(0);

    // Export as encrypted-json
    const encExport = await request(app)
      .post('/api/vault/export')
      .set('Authorization', `Bearer ${token}`)
      .send({ format: 'encrypted-json', password: 'backup-password-123' })
      .expect(200);
    expect(encExport.body.count).toBe(2);
    expect(encExport.body.content).not.toContain('JBSWY3DPEHPK3PXP');

    // Export as plain uri & json
    const uriExport = await request(app)
      .post('/api/vault/export')
      .set('Authorization', `Bearer ${token}`)
      .send({ format: 'uri' })
      .expect(200);
    expect(uriExport.body.content).toContain('otpauth://totp/');

    const jsonExport = await request(app)
      .post('/api/vault/export')
      .set('Authorization', `Bearer ${token}`)
      .send({ format: 'json' })
      .expect(200);
    expect(JSON.parse(jsonExport.body.content).items).toHaveLength(2);

    // Second user imports encrypted backup with wrong password -> 400
    const regUser2 = await request(app)
      .post('/api/auth/register')
      .send({ username: 'restorer', password: 'secretPassword2' })
      .expect(201);
    const token2 = regUser2.body.token as string;

    await request(app)
      .post('/api/vault/import')
      .set('Authorization', `Bearer ${token2}`)
      .send({
        format: 'encrypted-json',
        content: encExport.body.content,
        password: 'wrong-password',
      })
      .expect(400);

    // Correct password restores both items
    const restoreRes = await request(app)
      .post('/api/vault/import')
      .set('Authorization', `Bearer ${token2}`)
      .send({
        format: 'auto',
        content: encExport.body.content,
        password: 'backup-password-123',
      })
      .expect(200);
    expect(restoreRes.body.importedCount).toBe(2);
  });

  it('imports Key: Value text block format via /api/vault/import auto mode', async () => {
    const reg = await request(app)
      .post('/api/auth/register')
      .send({ username: 'kvuser', password: 'secretPassword3' })
      .expect(201);
    const token = reg.body.token as string;

    const kvContent = [
      'Name:    hvbut',
      'Secret:  JBSWY3DPEHPK3PXP',
      'Type:    totp',
      '',
      'Name:    yiqi42322@gmail.com',
      'Secret:  GEZDGNBVGY3TQOJQ',
      'Issuer:  Google',
      'Type:    totp',
    ].join('\n');

    const preview = await request(app)
      .post('/api/vault/import')
      .set('Authorization', `Bearer ${token}`)
      .send({ format: 'auto', content: kvContent, dryRun: true })
      .expect(200);
    expect(preview.body.totalParsed).toBe(2);
    expect(preview.body.errors).toEqual([]);

    const commit = await request(app)
      .post('/api/vault/import')
      .set('Authorization', `Bearer ${token}`)
      .send({ format: 'auto', content: kvContent, duplicateStrategy: 'skip' })
      .expect(200);
    expect(commit.body.importedCount).toBe(2);

    const list = await request(app)
      .get('/api/vault')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(list.body.items).toHaveLength(2);
  });
});
