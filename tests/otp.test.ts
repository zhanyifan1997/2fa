import { describe, expect, it } from 'vitest';
import {
  buildOtpAuthUri,
  decodeBase32,
  encodeBase32,
  formatOtpCode,
  generateHOTP,
  generateTOTP,
  normalizeBase32,
  parseAnyImportInput,
  parseGoogleMigrationUri,
  parseOtpAuthUri,
} from '@shared/otp';

// Helper to encode a minimal Google Authenticator Migration protobuf payload
function encodeVarint(value: number): number[] {
  const out: number[] = [];
  let v = value >>> 0;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
  return out;
}

function encodeLengthDelimited(fieldNumber: number, data: Uint8Array): number[] {
  const tag = (fieldNumber << 3) | 2;
  return [...encodeVarint(tag), ...encodeVarint(data.length), ...Array.from(data)];
}

function encodeVarintField(fieldNumber: number, value: number): number[] {
  const tag = (fieldNumber << 3) | 0;
  return [...encodeVarint(tag), ...encodeVarint(value)];
}

function buildMigrationUri(
  entries: Array<{
    secret: string;
    name: string;
    issuer: string;
    algorithm?: 1 | 2 | 3;
    digits?: 1 | 2;
    type?: 1 | 2;
    counter?: number;
  }>
): string {
  const encoder = new TextEncoder();
  const payloadBytes: number[] = [];
  for (const e of entries) {
    const paramBytes: number[] = [
      ...encodeLengthDelimited(1, decodeBase32(e.secret)),
      ...encodeLengthDelimited(2, encoder.encode(e.name)),
      ...encodeLengthDelimited(3, encoder.encode(e.issuer)),
      ...encodeVarintField(4, e.algorithm ?? 1),
      ...encodeVarintField(5, e.digits ?? 1),
      ...encodeVarintField(6, e.type ?? 2),
    ];
    if (e.counter !== undefined) {
      paramBytes.push(...encodeVarintField(7, e.counter));
    }
    payloadBytes.push(...encodeLengthDelimited(1, new Uint8Array(paramBytes)));
  }
  const b64 = Buffer.from(payloadBytes).toString('base64');
  return `otpauth-migration://offline?data=${encodeURIComponent(b64)}`;
}

describe('Base32 codec', () => {
  it('normalizes whitespace, hyphens, lowercase, and padding', () => {
    expect(normalizeBase32('jbsw-y3dp ehpk 3pxp==')).toBe('JBSWY3DPEHPK3PXP');
  });

  it('round-trips arbitrary bytes accurately', () => {
    const input = new TextEncoder().encode('12345678901234567890');
    const encoded = encodeBase32(input);
    expect(encoded).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(decodeBase32(encoded)).toEqual(input);
  });

  it('rejects invalid Base32 characters', () => {
    expect(() => decodeBase32('JBSWY3DP0189')).toThrow();
  });
});

describe('RFC 4226 Appendix D HOTP test vectors', () => {
  const secret = encodeBase32(new TextEncoder().encode('12345678901234567890'));
  const expected = [
    '755224',
    '287082',
    '359152',
    '969429',
    '338314',
    '254676',
    '287922',
    '162583',
    '399871',
    '520489',
  ];

  expected.forEach((code, counter) => {
    it(`matches counter=${counter} -> ${code}`, () => {
      expect(generateHOTP({ secret, counter, digits: 6, algorithm: 'SHA1' })).toBe(code);
    });
  });
});

describe('RFC 6238 Appendix B TOTP test vectors', () => {
  const secretSha1 = encodeBase32(new TextEncoder().encode('12345678901234567890'));
  const secretSha256 = encodeBase32(
    new TextEncoder().encode('12345678901234567890123456789012')
  );
  const secretSha512 = encodeBase32(
    new TextEncoder().encode(
      '1234567890123456789012345678901234567890123456789012345678901234'
    )
  );

  const vectors: Array<[number, string, string, string]> = [
    [59, '94287082', '46119246', '90693936'],
    [1111111109, '07081804', '68084774', '25091201'],
    [1111111111, '14050471', '67062674', '99943326'],
    [1234567890, '89005924', '91819424', '93441116'],
    [2000000000, '69279037', '90698825', '38618901'],
    [20000000000, '65353130', '77737706', '47863826'],
  ];

  for (const [sec, exp1, exp256, exp512] of vectors) {
    it(`matches SHA1/SHA256/SHA512 at t=${sec}`, () => {
      const timestampMs = sec * 1000;
      expect(
        generateTOTP({
          secret: secretSha1,
          period: 30,
          digits: 8,
          algorithm: 'SHA1',
          timestampMs,
        }).code
      ).toBe(exp1);
      expect(
        generateTOTP({
          secret: secretSha256,
          period: 30,
          digits: 8,
          algorithm: 'SHA256',
          timestampMs,
        }).code
      ).toBe(exp256);
      expect(
        generateTOTP({
          secret: secretSha512,
          period: 30,
          digits: 8,
          algorithm: 'SHA512',
          timestampMs,
        }).code
      ).toBe(exp512);
    });
  }

  it('formats 6-digit and 8-digit codes properly', () => {
    expect(formatOtpCode('123456')).toBe('123 456');
    expect(formatOtpCode('12345678')).toBe('1234 5678');
  });
});

describe('otpauth URI and Google migration decoding', () => {
  it('round-trips otpauth://totp URI', () => {
    const uri = buildOtpAuthUri({
      type: 'totp',
      issuer: 'GitHub',
      accountName: 'alice@example.com',
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA256',
      digits: 8,
      period: 60,
    });
    const parsed = parseOtpAuthUri(uri);
    expect(parsed.type).toBe('totp');
    expect(parsed.issuer).toBe('GitHub');
    expect(parsed.accountName).toBe('alice@example.com');
    expect(parsed.secret).toBe('JBSWY3DPEHPK3PXP');
    expect(parsed.algorithm).toBe('SHA256');
    expect(parsed.digits).toBe(8);
    expect(parsed.period).toBe(60);
  });

  it('decodes Google Authenticator otpauth-migration:// payload', () => {
    const migrationUri = buildMigrationUri([
      {
        secret: 'JBSWY3DPEHPK3PXP',
        name: 'alice@google.com',
        issuer: 'Google',
        algorithm: 1,
        digits: 1,
        type: 2,
      },
      {
        secret: 'GEZDGNBVGY3TQOJQ',
        name: 'ops-token',
        issuer: 'Corp',
        algorithm: 2,
        digits: 2,
        type: 1,
        counter: 7,
      },
    ]);

    const parsed = parseGoogleMigrationUri(migrationUri);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      issuer: 'Google',
      accountName: 'alice@google.com',
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA1',
      digits: 6,
      type: 'totp',
    });
    expect(parsed[1]).toMatchObject({
      issuer: 'Corp',
      accountName: 'ops-token',
      secret: 'GEZDGNBVGY3TQOJQ',
      algorithm: 'SHA256',
      digits: 8,
      type: 'hotp',
      counter: 7,
    });
  });

  it('parses mixed line-separated import bundle', () => {
    const raw = [
      '# Comment line',
      'otpauth://totp/AWS:dev?secret=JBSWY3DPEHPK3PXP&issuer=AWS',
      buildMigrationUri([
        { secret: 'GEZDGNBVGY3TQOJQ', name: 'bob', issuer: 'GitLab' },
      ]),
    ].join('\n');

    const bundle = parseAnyImportInput(raw);
    expect(bundle.errors).toEqual([]);
    expect(bundle.items).toHaveLength(2);
  });

  it('parses Key: Value text blocks (blank-line separated, with optional Issuer and extended fields)', () => {
    const raw = [
      'Name:    hvbut',
      'Secret:  jbsw y3dp ehpk 3pxp',
      'Type:    totp',
      '',
      'Name:    yiqi42322@gmail.com',
      'Secret:  GEZDGNBVGY3TQOJQ',
      'Issuer:  Google',
      'Type:    totp',
      '',
      'Name:    ops-token',
      'Secret:  GEZDGNBVGY3TQOJQ',
      'Issuer:  Corp',
      'Type:    hotp',
      'Algorithm: SHA256',
      'Digits:  8',
      'Counter: 5',
      'Group:   工作',
      'Notes:   prod token',
    ].join('\n');

    const bundle = parseAnyImportInput(raw);
    expect(bundle.errors).toEqual([]);
    expect(bundle.items).toHaveLength(3);
    expect(bundle.items[0]).toMatchObject({
      accountName: 'hvbut',
      issuer: '',
      secret: 'JBSWY3DPEHPK3PXP',
      otpType: 'totp',
    });
    expect(bundle.items[1]).toMatchObject({
      accountName: 'yiqi42322@gmail.com',
      issuer: 'Google',
      secret: 'GEZDGNBVGY3TQOJQ',
      otpType: 'totp',
    });
    expect(bundle.items[2]).toMatchObject({
      accountName: 'ops-token',
      issuer: 'Corp',
      otpType: 'hotp',
      algorithm: 'SHA256',
      digits: 8,
      counter: 5,
      groupName: '工作',
      notes: 'prod token',
    });
  });

  it('splits back-to-back Key: Value records even without blank lines', () => {
    const raw = [
      'Name: alice',
      'Secret: JBSWY3DPEHPK3PXP',
      'Type: totp',
      'Name: bob@example.com',
      'Secret: GEZDGNBVGY3TQOJQ',
      'Issuer: GitHub',
      'Type: totp',
    ].join('\n');

    const bundle = parseAnyImportInput(raw);
    expect(bundle.errors).toEqual([]);
    expect(bundle.items).toHaveLength(2);
    expect(bundle.items[0].accountName).toBe('alice');
    expect(bundle.items[1]).toMatchObject({
      accountName: 'bob@example.com',
      issuer: 'GitHub',
    });
  });

  it('accepts capitalized keys in standard JSON arrays and entries wrapper', () => {
    const raw = JSON.stringify([
      {
        Name: 'alice@example.com',
        Secret: 'JBSWY3DPEHPK3PXP',
        Issuer: 'Google',
        Type: 'totp',
      },
    ]);

    const bundle = parseAnyImportInput(raw);
    expect(bundle.errors).toEqual([]);
    expect(bundle.items).toHaveLength(1);
    expect(bundle.items[0]).toMatchObject({
      accountName: 'alice@example.com',
      secret: 'JBSWY3DPEHPK3PXP',
      issuer: 'Google',
      otpType: 'totp',
    });
  });
});
