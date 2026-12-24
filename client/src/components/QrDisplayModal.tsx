import React, { useEffect, useState } from 'react';
import { Copy, Eye, EyeOff, QrCode, X } from 'lucide-react';
import type { SecretItem } from '@shared/types';
import { buildOtpAuthUri } from '@shared/otp';
import { generateQrDataUrl } from '../lib/qr';
import { copyToClipboard } from '../lib/api';
import { useToast } from '../context/ToastContext';

interface QrDisplayModalProps {
  item: SecretItem | null;
  onClose: () => void;
}

export function QrDisplayModal({ item, onClose }: QrDisplayModalProps) {
  const { showToast } = useToast();
  const [qrUrl, setQrUrl] = useState<string>('');
  const [showSecret, setShowSecret] = useState(false);

  useEffect(() => {
    setShowSecret(false);
    if (!item) {
      setQrUrl('');
      return;
    }
    const uri = buildOtpAuthUri({
      type: item.otpType,
      issuer: item.issuer,
      accountName: item.accountName || item.label,
      secret: item.secret,
      algorithm: item.algorithm,
      digits: item.digits,
      period: item.period,
      counter: item.counter,
      label: item.label,
    });
    let active = true;
    generateQrDataUrl(uri, 260)
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch(() => {
        if (active) setQrUrl('');
      });
    return () => {
      active = false;
    };
  }, [item]);

  if (!item) return null;

  const uri = buildOtpAuthUri({
    type: item.otpType,
    issuer: item.issuer,
    accountName: item.accountName || item.label,
    secret: item.secret,
    algorithm: item.algorithm,
    digits: item.digits,
    period: item.period,
    counter: item.counter,
    label: item.label,
  });

  const handleCopy = async (value: string, label: string) => {
    const ok = await copyToClipboard(value);
    showToast(ok ? `已复制${label}` : '复制失败，请手动复制', ok ? 'success' : 'error');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="animate-modal-in w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xl overflow-hidden safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
          <div className="flex items-center gap-2 min-w-0">
            <QrCode className="h-4 w-4 text-[var(--accent)] shrink-0" />
            <span className="font-semibold text-[var(--text)] truncate">
              {item.issuer || item.label || '2FA 密钥详情'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
            aria-label="关闭"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="text-center">
            <p className="text-sm font-medium text-[var(--text)]">
              {item.accountName || item.label}
            </p>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              {item.otpType.toUpperCase()} · {item.algorithm} · {item.digits} 位
              {item.otpType === 'totp' ? ` · ${item.period}秒` : ` · 计数 ${item.counter}`}
            </p>
          </div>

          <div className="mx-auto w-56 h-56 rounded-2xl bg-white p-3 border border-[var(--border)] flex items-center justify-center shadow-sm">
            {qrUrl ? (
              <img src={qrUrl} alt="2FA 二维码" className="w-full h-full object-contain" />
            ) : (
              <span className="text-xs text-slate-400">正在生成二维码...</span>
            )}
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3 space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>Base32 密钥</span>
              <button
                type="button"
                onClick={() => setShowSecret((s) => !s)}
                className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
              >
                {showSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                <span>{showSecret ? '隐藏' : '显示'}</span>
              </button>
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs otp-digits tracking-wider text-[var(--text)] break-all select-all">
                {showSecret ? item.secret : '••••••••••••••••••••••••'}
              </code>
              <button
                type="button"
                onClick={() => handleCopy(item.secret, '密钥')}
                className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-xs font-medium text-[var(--text)] hover:border-[var(--border-strong)]"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>复制</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleCopy(uri, ' otpauth 链接')}
            className="w-full h-11 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium transition-colors"
          >
            复制 otpauth:// 标准链接
          </button>
        </div>
      </div>
    </div>
  );
}
