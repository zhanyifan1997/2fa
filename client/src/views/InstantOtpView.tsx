import React, { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Camera,
  Check,
  Copy,
  Dices,
  Eraser,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import type { OtpAlgorithm, OtpDigits, OtpType } from '@shared/types';
import {
  formatOtpCode,
  generateHOTP,
  generateRandomSecret,
  generateTOTP,
  isValidBase32,
  normalizeBase32,
  parseGoogleMigrationUri,
  parseOtpAuthUri,
} from '@shared/otp';
import { ChronoBar, ChronoRing } from '../components/ChronoRing';
import { QrScannerModal } from '../components/QrScannerModal';
import { copyToClipboard } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { SecretFormValues } from '../components/SecretFormModal';

interface InstantOtpViewProps {
  nowMs: number;
  onSaveToVault: (values: Partial<SecretFormValues>) => void;
}

const DEMO_SECRET = 'JBSWY3DPEHPK3PXP';

export function InstantOtpView({ nowMs, onSaveToVault }: InstantOtpViewProps) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [rawInput, setRawInput] = useState('');
  const [issuer, setIssuer] = useState('');
  const [accountName, setAccountName] = useState('');
  const [otpType, setOtpType] = useState<OtpType>('totp');
  const [algorithm, setAlgorithm] = useState<OtpAlgorithm>('SHA1');
  const [digits, setDigits] = useState<OtpDigits>(6);
  const [period, setPeriod] = useState(30);
  const [counter, setCounter] = useState(0);
  const [showParams, setShowParams] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleApplyUriOrText = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) {
      setRawInput('');
      return;
    }

    if (trimmed.toLowerCase().startsWith('otpauth://')) {
      try {
        const parsed = parseOtpAuthUri(trimmed);
        setRawInput(parsed.secret);
        setIssuer(parsed.issuer);
        setAccountName(parsed.accountName);
        setOtpType(parsed.type);
        setAlgorithm(parsed.algorithm);
        setDigits(parsed.digits);
        setPeriod(parsed.period);
        setCounter(parsed.counter);
        showToast('已自动解析 otpauth:// 链接');
        return;
      } catch (err) {
        showToast(err instanceof Error ? err.message : '链接解析失败', 'error');
        return;
      }
    }

    if (trimmed.toLowerCase().startsWith('otpauth-migration://')) {
      try {
        const list = parseGoogleMigrationUri(trimmed);
        if (list.length > 0) {
          const first = list[0];
          setRawInput(first.secret);
          setIssuer(first.issuer);
          setAccountName(first.accountName);
          setOtpType(first.type);
          setAlgorithm(first.algorithm);
          setDigits(first.digits);
          setPeriod(first.period);
          setCounter(first.counter);
          showToast(
            list.length > 1
              ? `迁移码包含 ${list.length} 个账户，已加载第 1 个（全部导入请前往“导入导出”）`
              : '已解析迁移码中的密钥',
            'info'
          );
          return;
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '迁移码解析失败', 'error');
        return;
      }
    }

    setRawInput(value);
  };

  const state = useMemo(() => {
    const trimmed = rawInput.trim();
    if (!trimmed) return { status: 'empty' as const };

    if (trimmed.toLowerCase().startsWith('otpauth://')) {
      try {
        const parsed = parseOtpAuthUri(trimmed);
        if (parsed.type === 'hotp') {
          const code = generateHOTP({
            secret: parsed.secret,
            counter: parsed.counter,
            digits: parsed.digits,
            algorithm: parsed.algorithm,
          });
          return {
            status: 'ready' as const,
            secret: parsed.secret,
            issuer: parsed.issuer,
            accountName: parsed.accountName,
            type: 'hotp' as const,
            algorithm: parsed.algorithm,
            digits: parsed.digits,
            period: parsed.period,
            counter: parsed.counter,
            code,
            nextCode: '',
            remainingSeconds: 0,
            remainingRatio: 1,
          };
        }
        const totp = generateTOTP({
          secret: parsed.secret,
          period: parsed.period,
          digits: parsed.digits,
          algorithm: parsed.algorithm,
          timestampMs: nowMs,
        });
        return {
          status: 'ready' as const,
          secret: parsed.secret,
          issuer: parsed.issuer,
          accountName: parsed.accountName,
          type: 'totp' as const,
          algorithm: parsed.algorithm,
          digits: parsed.digits,
          period: totp.period,
          counter: totp.counter,
          code: totp.code,
          nextCode: totp.nextCode,
          remainingSeconds: totp.remainingSeconds,
          remainingRatio: totp.remainingSeconds / totp.period,
        };
      } catch (err) {
        return {
          status: 'error' as const,
          message: err instanceof Error ? err.message : '无效的 otpauth:// 链接',
        };
      }
    }

    const cleaned = normalizeBase32(trimmed);
    if (!isValidBase32(cleaned)) {
      return {
        status: 'error' as const,
        message: '密钥包含非 Base32 字符（仅允许字母 A-Z 与数字 2-7，自动忽略空格与连字符）',
      };
    }

    if (otpType === 'hotp') {
      const code = generateHOTP({
        secret: cleaned,
        counter,
        digits,
        algorithm,
      });
      return {
        status: 'ready' as const,
        secret: cleaned,
        issuer,
        accountName,
        type: 'hotp' as const,
        algorithm,
        digits,
        period,
        counter,
        code,
        nextCode: '',
        remainingSeconds: 0,
        remainingRatio: 1,
      };
    }

    const totp = generateTOTP({
      secret: cleaned,
      period,
      digits,
      algorithm,
      timestampMs: nowMs,
    });
    return {
      status: 'ready' as const,
      secret: cleaned,
      issuer,
      accountName,
      type: 'totp' as const,
      algorithm,
      digits,
      period: totp.period,
      counter: totp.counter,
      code: totp.code,
      nextCode: totp.nextCode,
      remainingSeconds: totp.remainingSeconds,
      remainingRatio: totp.remainingSeconds / totp.period,
    };
  }, [rawInput, issuer, accountName, otpType, algorithm, digits, period, counter, nowMs]);

  const handleCopy = async () => {
    if (state.status !== 'ready') return;
    const ok = await copyToClipboard(state.code);
    if (ok) {
      setCopied(true);
      showToast('验证码已复制到剪贴板');
      window.setTimeout(() => setCopied(false), 1500);
    } else {
      showToast('复制失败，请手动选中数字', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">一次性 2FA 验证码</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            无需登录、不会保存密钥。粘贴 Base32 密钥、otpauth:// 链接或扫码即可实时算码。
          </p>
        </div>
      </div>

      {/* Main Instrument Panel */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] overflow-hidden">
        {/* Live Code Readout Area */}
        <div
          className={`instrument-grid-bg px-5 py-8 sm:px-8 sm:py-10 text-center border-b border-[var(--border)] relative ${
            state.status === 'ready' ? 'cursor-pointer select-none' : ''
          }`}
          onClick={state.status === 'ready' ? handleCopy : undefined}
        >
          {state.status === 'ready' ? (
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[var(--border)] bg-[var(--surface)] text-xs font-medium text-[var(--text-secondary)]">
                <span>
                  {state.issuer || state.accountName
                    ? [state.issuer, state.accountName].filter(Boolean).join(' · ')
                    : `${state.type.toUpperCase()} · ${state.algorithm} · ${state.digits}位`}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-center gap-4 sm:gap-6">
                <div
                  className={`otp-digits text-[46px] sm:text-[64px] font-bold leading-none tracking-[0.1em] transition-colors ${
                    state.type === 'totp' && state.remainingSeconds <= 3
                      ? 'text-[var(--danger)]'
                      : state.type === 'totp' && state.remainingSeconds <= 7
                        ? 'text-[var(--warning)]'
                        : 'text-[var(--text)]'
                  }`}
                >
                  {formatOtpCode(state.code)}
                </div>

                {state.type === 'totp' && (
                  <ChronoRing
                    remainingRatio={state.remainingRatio}
                    remainingSeconds={state.remainingSeconds}
                    size={54}
                    strokeWidth={4}
                  />
                )}
              </div>

              {state.type === 'totp' && (
                <div className="max-w-sm mx-auto space-y-2.5">
                  <ChronoBar
                    remainingRatio={state.remainingRatio}
                    remainingSeconds={state.remainingSeconds}
                    height={4}
                  />
                  <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                    <span>点击数字即可复制</span>
                    <span className="otp-digits">
                      下一组: {formatOtpCode(state.nextCode)}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCopy();
                  }}
                  className="h-10 px-5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold inline-flex items-center gap-2 shadow-sm transition-colors"
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  <span>{copied ? '已复制' : '复制验证码'}</span>
                </button>

                {state.type === 'hotp' && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setCounter((c) => c + 1);
                    }}
                    className="h-10 px-4 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] text-sm font-medium inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="h-4 w-4" />
                    <span>下一码 (#{state.counter + 1})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSaveToVault({
                      issuer: state.issuer,
                      accountName: state.accountName || state.issuer || '新账户',
                      secret: state.secret,
                      otpType: state.type,
                      algorithm: state.algorithm,
                      digits: state.digits,
                      period: state.period,
                      counter: state.counter,
                    });
                  }}
                  className="h-10 px-4 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] text-sm font-medium inline-flex items-center gap-1.5"
                >
                  <BookmarkPlus className="h-4 w-4 text-[var(--accent)]" />
                  <span>{user ? '保存到我的密钥库' : '登录并保存'}</span>
                </button>
              </div>
            </div>
          ) : state.status === 'error' ? (
            <div className="space-y-3 py-4">
              <div className="otp-digits text-4xl sm:text-5xl font-bold text-[var(--border-strong)] tracking-[0.14em]">
                --- ---
              </div>
              <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[var(--danger-soft)] text-[var(--danger)] text-xs font-medium">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>{state.message}</span>
              </div>
            </div>
          ) : (
            <div className="space-y-3 py-4">
              <div className="otp-digits text-[46px] sm:text-[60px] font-bold text-[var(--border-strong)] leading-none tracking-[0.12em]">
                000 000
              </div>
              <p className="text-sm text-[var(--text-muted)]">
                在下方输入 2FA 密钥，立即查看实时动态验证码
              </p>
            </div>
          )}
        </div>

        {/* Input & Controls Area */}
        <div className="p-5 sm:p-6 space-y-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="instant-secret-input"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Base32 密钥或 otpauth:// 链接
              </label>
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setRawInput(DEMO_SECRET);
                    setIssuer('Demo');
                    setAccountName('example@chronokey.local');
                    setOtpType('totp');
                    setAlgorithm('SHA1');
                    setDigits(6);
                    setPeriod(30);
                  }}
                  className="text-[var(--accent)] hover:underline font-medium"
                >
                  填入示例密钥
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRawInput(generateRandomSecret());
                    setIssuer('');
                    setAccountName('');
                    showToast('已生成随机 160-bit 密钥', 'info');
                  }}
                  className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text)]"
                >
                  <Dices className="h-3.5 w-3.5" />
                  <span>随机生成</span>
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                id="instant-secret-input"
                type="text"
                value={rawInput}
                onChange={(e) => handleApplyUriOrText(e.target.value)}
                placeholder="例如：JBSWY3DPEHPK3PXP 或 otpauth://totp/..."
                spellCheck={false}
                autoCapitalize="characters"
                className="flex-1 h-12 px-4 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-sm otp-digits tracking-wider focus:border-[var(--accent)] outline-none"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="flex-1 sm:flex-none h-12 px-4 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] text-sm font-medium inline-flex items-center justify-center gap-2 shrink-0"
                >
                  <Camera className="h-4 w-4 text-[var(--accent)]" />
                  <span>扫码 / 传图</span>
                </button>
                {rawInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setRawInput('');
                      setIssuer('');
                      setAccountName('');
                    }}
                    className="h-12 w-12 rounded-xl border border-[var(--border)] hover:bg-[var(--surface-subtle)] text-[var(--text-muted)] inline-flex items-center justify-center shrink-0"
                    aria-label="清空"
                    title="清空"
                  >
                    <Eraser className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => setShowParams((s) => !s)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text)]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>
                {showParams ? '收起参数' : `参数设置（${otpType.toUpperCase()} · ${algorithm} · ${digits}位${otpType === 'totp' ? ` · ${period}s` : ` · #${counter}`}）`}
              </span>
            </button>
          </div>

          {showParams && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)]">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--text-muted)]">模式</label>
                <select
                  value={otpType}
                  onChange={(e) => setOtpType(e.target.value as OtpType)}
                  className="w-full h-10 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm"
                >
                  <option value="totp">TOTP (时间)</option>
                  <option value="hotp">HOTP (计数)</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--text-muted)]">算法</label>
                <select
                  value={algorithm}
                  onChange={(e) => setAlgorithm(e.target.value as OtpAlgorithm)}
                  className="w-full h-10 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm"
                >
                  <option value="SHA1">SHA-1</option>
                  <option value="SHA256">SHA-256</option>
                  <option value="SHA512">SHA-512</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--text-muted)]">位数</label>
                <select
                  value={digits}
                  onChange={(e) => setDigits(Number(e.target.value) === 8 ? 8 : 6)}
                  className="w-full h-10 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm"
                >
                  <option value={6}>6 位</option>
                  <option value={8}>8 位</option>
                </select>
              </div>
              {otpType === 'totp' ? (
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-[var(--text-muted)]">
                    周期 (秒)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    value={period}
                    onChange={(e) => setPeriod(Math.max(5, Number(e.target.value) || 30))}
                    className="w-full h-10 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm otp-digits"
                  />
                </div>
              ) : (
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-[var(--text-muted)]">计数器</label>
                  <input
                    type="number"
                    min={0}
                    value={counter}
                    onChange={(e) => setCounter(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full h-10 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm otp-digits"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Feature highlights — minimal, calm, informative */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="font-semibold text-[var(--text)]">标准 RFC 算法</div>
          <p className="text-[var(--text-muted)] mt-1 leading-relaxed">
            完整兼容 RFC 6238 (TOTP) 与 RFC 4226 (HOTP)，支持 SHA-1 / SHA-256 / SHA-512。
          </p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="font-semibold text-[var(--text)]">本地即时运算</div>
          <p className="text-[var(--text-muted)] mt-1 leading-relaxed">
            一次性算码全程在当前浏览器完成，密钥不会上传或写入数据库，离线也可用。
          </p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="font-semibold text-[var(--text)]">零顿挫校时</div>
          <p className="text-[var(--text-muted)] mt-1 leading-relaxed">
            自动与服务端对齐时钟偏差，高帧率平滑倒计时环精准提示换码时机。
          </p>
        </div>
      </div>

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleApplyUriOrText}
      />
    </div>
  );
}
