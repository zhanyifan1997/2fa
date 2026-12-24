import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Pencil,
  QrCode,
  RefreshCw,
  Star,
  Trash2,
} from 'lucide-react';
import type { SecretItem } from '@shared/types';
import { formatOtpCode, generateHOTP, generateTOTP } from '@shared/otp';
import { ChronoBar, ChronoRing } from './ChronoRing';
import { copyToClipboard } from '../lib/api';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';

interface VaultCardProps {
  item: SecretItem;
  nowMs: number;
  onEdit: (item: SecretItem) => void;
  onDelete: (item: SecretItem) => void;
  onShowQr: (item: SecretItem) => void;
  onToggleFavorite: (item: SecretItem) => void;
  onIncrementHotp: (item: SecretItem) => void;
}

const ISSUER_COLORS = [
  'bg-blue-600',
  'bg-indigo-600',
  'bg-emerald-600',
  'bg-sky-600',
  'bg-slate-700',
  'bg-teal-600',
  'bg-cyan-700',
  'bg-amber-600',
];

function getAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return ISSUER_COLORS[hash % ISSUER_COLORS.length];
}

export function VaultCard({
  item,
  nowMs,
  onEdit,
  onDelete,
  onShowQr,
  onToggleFavorite,
  onIncrementHotp,
}: VaultCardProps) {
  const { showNextCode } = useTheme();
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);
  const [pulse, setPulse] = useState(false);
  const prevCounterRef = useRef<number | null>(null);

  const computed = useMemo(() => {
    try {
      if (item.otpType === 'hotp') {
        return {
          code: generateHOTP({
            secret: item.secret,
            counter: item.counter,
            digits: item.digits,
            algorithm: item.algorithm,
          }),
          nextCode: '',
          remainingSeconds: 0,
          remainingRatio: 1,
          counter: item.counter,
          error: false,
        };
      }
      const totp = generateTOTP({
        secret: item.secret,
        period: item.period,
        digits: item.digits,
        algorithm: item.algorithm,
        timestampMs: nowMs,
      });
      return {
        code: totp.code,
        nextCode: totp.nextCode,
        remainingSeconds: totp.remainingSeconds,
        remainingRatio: totp.remainingSeconds / totp.period,
        counter: totp.counter,
        error: false,
      };
    } catch {
      return {
        code: '------',
        nextCode: '',
        remainingSeconds: 0,
        remainingRatio: 0,
        counter: 0,
        error: true,
      };
    }
  }, [item, nowMs]);

  useEffect(() => {
    if (prevCounterRef.current !== null && prevCounterRef.current !== computed.counter) {
      setPulse(true);
      const t = window.setTimeout(() => setPulse(false), 650);
      return () => window.clearTimeout(t);
    }
    prevCounterRef.current = computed.counter;
  }, [computed.counter]);

  const handleCopy = async () => {
    if (computed.error) return;
    const ok = await copyToClipboard(computed.code);
    if (ok) {
      setCopied(true);
      showToast(`已复制 ${item.issuer || item.accountName} 验证码`);
      window.setTimeout(() => setCopied(false), 1400);
    } else {
      showToast('复制失败，请手动选中复制', 'error');
    }
  };

  const title = item.issuer || item.accountName || item.label || '未命名';
  const subtitle = item.issuer ? item.accountName || item.label : item.groupName || item.otpType.toUpperCase();
  const initial = title.slice(0, 1).toUpperCase();
  const isExpiringSoon = item.otpType === 'totp' && computed.remainingSeconds <= 5;
  const shouldShowNext =
    showNextCode && item.otpType === 'totp' && computed.remainingSeconds <= 8 && !computed.error;

  return (
    <article
      className={`group relative rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] hover:border-[var(--border-strong)] transition-all overflow-hidden flex flex-col ${
        pulse ? 'animate-otp-roll' : ''
      }`}
    >
      {/* Top clickable copy surface */}
      <button
        type="button"
        onClick={handleCopy}
        className="w-full text-left p-4 pb-3 flex-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-inset active:bg-[var(--surface-subtle)]/70 transition-colors"
        title="点击复制验证码"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`h-10 w-10 rounded-xl text-white font-bold text-sm flex items-center justify-center shrink-0 ${getAvatarColor(
                title
              )}`}
            >
              {initial}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="font-semibold text-[15px] text-[var(--text)] truncate">
                  {title}
                </h3>
                {item.groupName && (
                  <span className="hidden sm:inline-flex px-1.5 py-0.5 rounded-md bg-[var(--surface-subtle)] text-[10px] font-medium text-[var(--text-muted)] shrink-0">
                    {item.groupName}
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-muted)] truncate mt-0.5">{subtitle}</p>
            </div>
          </div>

          {item.otpType === 'totp' ? (
            <ChronoRing
              remainingRatio={computed.remainingRatio}
              remainingSeconds={computed.remainingSeconds}
              size={38}
              strokeWidth={3.2}
            />
          ) : (
            <span className="px-2 py-1 rounded-lg bg-[var(--surface-subtle)] text-[10px] font-semibold text-[var(--text-secondary)] shrink-0 otp-digits">
              #{item.counter}
            </span>
          )}
        </div>

        <div className="mt-4 flex items-baseline justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`otp-digits text-[30px] sm:text-[32px] font-bold leading-none tracking-[0.08em] transition-colors ${
                computed.error
                  ? 'text-[var(--danger)]'
                  : isExpiringSoon && computed.remainingSeconds <= 3
                    ? 'text-[var(--danger)]'
                    : isExpiringSoon
                      ? 'text-[var(--warning)]'
                      : 'text-[var(--text)]'
              }`}
            >
              {formatOtpCode(computed.code)}
            </span>
            {copied && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--success-soft)] text-[var(--success)] text-[11px] font-medium shrink-0">
                <Check className="h-3 w-3" />
                已复制
              </span>
            )}
          </div>

          {shouldShowNext && (
            <div className="text-right shrink-0">
              <div className="text-[10px] text-[var(--text-muted)] leading-none">下一组</div>
              <div className="otp-digits text-xs font-medium text-[var(--text-secondary)] mt-0.5">
                {formatOtpCode(computed.nextCode)}
              </div>
            </div>
          )}
        </div>
      </button>

      {/* Smooth countdown progress line */}
      {item.otpType === 'totp' && (
        <div className="px-4">
          <ChronoBar
            remainingRatio={computed.remainingRatio}
            remainingSeconds={computed.remainingSeconds}
            height={2.5}
          />
        </div>
      )}

      {/* Action bar */}
      <div className="px-3 py-2 flex items-center justify-between gap-1 text-[var(--text-muted)]">
        <div className="flex items-center gap-1.5 text-[10px] font-medium px-1">
          <span>{item.otpType.toUpperCase()}</span>
          {item.algorithm !== 'SHA1' && <span>· {item.algorithm}</span>}
          {item.digits === 8 && <span>· 8位</span>}
          {item.groupName && (
            <span className="sm:hidden px-1.5 py-0.5 rounded bg-[var(--surface-subtle)]">
              {item.groupName}
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5">
          {item.otpType === 'hotp' && (
            <button
              type="button"
              onClick={() => onIncrementHotp(item)}
              className="h-8 px-2 inline-flex items-center gap-1 rounded-lg hover:bg-[var(--surface-subtle)] hover:text-[var(--accent)] text-[11px] font-medium transition-colors"
              title="生成下一组 HOTP 验证码"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>下一码</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onToggleFavorite(item)}
            className={`h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-[var(--surface-subtle)] transition-colors ${
              item.isFavorite ? 'text-amber-500' : 'hover:text-[var(--text)]'
            }`}
            aria-label={item.isFavorite ? '取消置顶' : '置顶收藏'}
            title={item.isFavorite ? '取消置顶' : '置顶收藏'}
          >
            <Star className={`h-3.5 w-3.5 ${item.isFavorite ? 'fill-current' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => onShowQr(item)}
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] transition-colors"
            aria-label="查看二维码"
            title="查看二维码与密钥"
          >
            <QrCode className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onEdit(item)}
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] transition-colors"
            aria-label="编辑密钥"
            title="编辑"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(item)}
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] transition-colors"
            aria-label="删除密钥"
            title="删除"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </article>
  );
}
