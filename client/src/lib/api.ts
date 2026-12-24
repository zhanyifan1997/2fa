import { useEffect, useState } from 'react';
import type {
  DuplicateStrategy,
  ImportResult,
  OtpAlgorithm,
  OtpDigits,
  OtpParameters,
  OtpType,
  SecretItem,
  UserProfile,
} from '@shared/types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(path, {
    credentials: 'include',
    ...init,
    headers,
  });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!res.ok) {
    const message =
      (data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : null) || `请求失败 (${res.status})`;
    throw new ApiError(message, res.status);
  }
  return data as T;
}

export const api = {
  getTime: () => request<{ serverTimeMs: number }>('/api/time'),
  getHealth: () => request<{ ok: boolean; dialect: string; serverTimeMs: number }>('/api/health'),

  // Auth
  me: () => request<{ user: UserProfile }>('/api/auth/me'),
  register: (body: { username: string; displayName?: string; password: string }) =>
    request<{ user: UserProfile; token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  login: (body: { username: string; password: string }) =>
    request<{ user: UserProfile; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  logout: () =>
    request<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    request<{ ok: boolean }>('/api/auth/password', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  // Instant OTP
  generateOtp: (body: {
    secret?: string;
    uri?: string;
    type?: OtpType;
    algorithm?: OtpAlgorithm;
    digits?: OtpDigits;
    period?: number;
    counter?: number;
  }) =>
    request<{
      type: OtpType;
      algorithm: OtpAlgorithm;
      digits: OtpDigits;
      period?: number;
      counter: number;
      issuer: string;
      accountName: string;
      code: string;
      nextCode?: string;
      remainingSeconds?: number;
      progress?: number;
      serverTimeMs: number;
    }>('/api/otp/generate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  parseOtpInput: (raw: string) =>
    request<{ items: OtpParameters[]; errors: string[] }>('/api/otp/parse', {
      method: 'POST',
      body: JSON.stringify({ raw }),
    }),

  // Vault
  listSecrets: () => request<{ items: SecretItem[] }>('/api/vault'),
  createSecret: (body: {
    label?: string;
    issuer?: string;
    accountName?: string;
    secret: string;
    otpType?: OtpType;
    algorithm?: OtpAlgorithm;
    digits?: OtpDigits;
    period?: number;
    counter?: number;
    groupName?: string;
    notes?: string;
    isFavorite?: boolean;
  }) =>
    request<{ item: SecretItem }>('/api/vault', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateSecret: (
    id: string,
    body: Partial<{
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
    }>
  ) =>
    request<{ item: SecretItem }>(`/api/vault/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  incrementHotp: (id: string) =>
    request<{ item: SecretItem }>(`/api/vault/${encodeURIComponent(id)}/increment`, {
      method: 'POST',
    }),
  deleteSecret: (id: string) =>
    request<{ ok: boolean }>(`/api/vault/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  importVault: (body: {
    format: 'auto' | 'json' | 'encrypted-json' | 'uri';
    content: string;
    password?: string;
    duplicateStrategy?: DuplicateStrategy;
    dryRun?: boolean;
  }) =>
    request<ImportResult>('/api/vault/import', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  exportVault: (body: {
    format: 'encrypted-json' | 'json' | 'uri';
    password?: string;
    secretIds?: string[];
  }) =>
    request<{
      format: 'encrypted-json' | 'json' | 'uri';
      filename: string;
      mimeType: string;
      content: string;
      count: number;
    }>('/api/vault/export', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};

/**
 * Copies text with fallback for non-HTTPS LAN mobile access.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '0';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Syncs local wall clock offset with server `/api/time` to avoid mobile clock skew.
 */
export function useServerClock() {
  const [offsetMs, setOffsetMs] = useState(0);
  const [synced, setSynced] = useState(false);

  const sync = async () => {
    try {
      const t0 = Date.now();
      const { serverTimeMs } = await api.getTime();
      const t1 = Date.now();
      const rttMid = t0 + (t1 - t0) / 2;
      setOffsetMs(serverTimeMs - rttMid);
      setSynced(true);
    } catch {
      // Offline fallback uses device clock
    }
  };

  useEffect(() => {
    sync();
    const timer = window.setInterval(sync, 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);

  return { offsetMs, synced, resync: sync };
}

/**
 * High-precision smooth clock driven by requestAnimationFrame for crisp countdown rings/bars.
 */
export function useSmoothNow(offsetMs: number): number {
  const [now, setNow] = useState(() => Date.now() + offsetMs);

  useEffect(() => {
    let rafId = 0;
    let lastEmit = 0;

    const tick = (ts: number) => {
      // ~30fps is silky smooth for circular countdown arcs and saves mobile battery
      if (ts - lastEmit >= 33) {
        setNow(Date.now() + offsetMs);
        lastEmit = ts;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [offsetMs]);

  return now;
}
