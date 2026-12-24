import React, { useEffect, useMemo, useState } from 'react';
import { Camera, Dices, Link2, Save, X } from 'lucide-react';
import type { OtpAlgorithm, OtpDigits, OtpType, SecretItem } from '@shared/types';
import {
  formatOtpCode,
  generateHOTP,
  generateRandomSecret,
  generateTOTP,
  isValidBase32,
  normalizeBase32,
  parseOtpAuthUri,
} from '@shared/otp';
import { ChronoRing } from './ChronoRing';
import { QrScannerModal } from './QrScannerModal';

export interface SecretFormValues {
  issuer: string;
  accountName: string;
  label: string;
  secret: string;
  otpType: OtpType;
  algorithm: OtpAlgorithm;
  digits: OtpDigits;
  period: number;
  counter: number;
  groupName: string;
  notes: string;
  isFavorite: boolean;
}

interface SecretFormModalProps {
  open: boolean;
  editingItem?: SecretItem | null;
  initialValues?: Partial<SecretFormValues> | null;
  existingGroups?: string[];
  nowMs: number;
  onClose: () => void;
  onSubmit: (values: SecretFormValues) => Promise<void>;
}

export function SecretFormModal({
  open,
  editingItem,
  initialValues,
  existingGroups = [],
  nowMs,
  onClose,
  onSubmit,
}: SecretFormModalProps) {
  const [issuer, setIssuer] = useState('');
  const [accountName, setAccountName] = useState('');
  const [secret, setSecret] = useState('');
  const [otpType, setOtpType] = useState<OtpType>('totp');
  const [algorithm, setAlgorithm] = useState<OtpAlgorithm>('SHA1');
  const [digits, setDigits] = useState<OtpDigits>(6);
  const [period, setPeriod] = useState(30);
  const [counter, setCounter] = useState(0);
  const [groupName, setGroupName] = useState('');
  const [notes, setNotes] = useState('');
  const [isFavorite, setIsFavorite] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [uriInput, setUriInput] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setUriInput('');
    if (editingItem) {
      setIssuer(editingItem.issuer);
      setAccountName(editingItem.accountName);
      setSecret(editingItem.secret);
      setOtpType(editingItem.otpType);
      setAlgorithm(editingItem.algorithm);
      setDigits(editingItem.digits);
      setPeriod(editingItem.period);
      setCounter(editingItem.counter);
      setGroupName(editingItem.groupName);
      setNotes(editingItem.notes);
      setIsFavorite(editingItem.isFavorite);
      setShowAdvanced(
        editingItem.otpType === 'hotp' ||
          editingItem.algorithm !== 'SHA1' ||
          editingItem.digits !== 6 ||
          editingItem.period !== 30
      );
    } else {
      setIssuer(initialValues?.issuer || '');
      setAccountName(initialValues?.accountName || '');
      setSecret(initialValues?.secret || '');
      setOtpType(initialValues?.otpType || 'totp');
      setAlgorithm(initialValues?.algorithm || 'SHA1');
      setDigits(initialValues?.digits || 6);
      setPeriod(initialValues?.period || 30);
      setCounter(initialValues?.counter || 0);
      setGroupName(initialValues?.groupName || '');
      setNotes(initialValues?.notes || '');
      setIsFavorite(initialValues?.isFavorite || false);
      setShowAdvanced(
        Boolean(
          initialValues &&
            (initialValues.otpType === 'hotp' ||
              (initialValues.algorithm && initialValues.algorithm !== 'SHA1') ||
              initialValues.digits === 8 ||
              (initialValues.period && initialValues.period !== 30))
        )
      );
    }
  }, [open, editingItem, initialValues]);

  const applyParsedUri = (raw: string) => {
    setError(null);
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (trimmed.toLowerCase().startsWith('otpauth://')) {
      try {
        const parsed = parseOtpAuthUri(trimmed);
        setIssuer(parsed.issuer);
        setAccountName(parsed.accountName);
        setSecret(parsed.secret);
        setOtpType(parsed.type);
        setAlgorithm(parsed.algorithm);
        setDigits(parsed.digits);
        setPeriod(parsed.period);
        setCounter(parsed.counter);
        setUriInput('');
        if (
          parsed.type === 'hotp' ||
          parsed.algorithm !== 'SHA1' ||
          parsed.digits !== 6 ||
          parsed.period !== 30
        ) {
          setShowAdvanced(true);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : '无法解析 otpauth:// 链接');
      }
    } else if (isValidBase32(trimmed)) {
      setSecret(normalizeBase32(trimmed));
      setUriInput('');
    } else {
      setError('请粘贴有效的 otpauth:// 链接或 Base32 密钥');
    }
  };

  const livePreview = useMemo(() => {
    const cleaned = normalizeBase32(secret);
    if (!cleaned || !isValidBase32(cleaned)) return null;
    try {
      if (otpType === 'hotp') {
        return {
          code: generateHOTP({ secret: cleaned, counter, digits, algorithm }),
          remainingRatio: 1,
          remainingSeconds: 0,
        };
      }
      const res = generateTOTP({
        secret: cleaned,
        period,
        digits,
        algorithm,
        timestampMs: nowMs,
      });
      return {
        code: res.code,
        remainingRatio: res.remainingSeconds / res.period,
        remainingSeconds: res.remainingSeconds,
      };
    } catch {
      return null;
    }
  }, [secret, otpType, algorithm, digits, period, counter, nowMs]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleaned = normalizeBase32(secret);
    if (!isValidBase32(cleaned)) {
      setError('请输入有效的 Base32 密钥（仅包含 A-Z 和 2-7）');
      return;
    }
    setSubmitting(true);
    try {
      const trimmedIssuer = issuer.trim();
      const trimmedAccount = accountName.trim() || trimmedIssuer || '未命名账户';
      const label =
        trimmedIssuer && trimmedAccount && trimmedIssuer !== trimmedAccount
          ? `${trimmedIssuer}:${trimmedAccount}`
          : trimmedAccount;
      await onSubmit({
        issuer: trimmedIssuer,
        accountName: trimmedAccount,
        label,
        secret: cleaned,
        otpType,
        algorithm,
        digits,
        period,
        counter,
        groupName: groupName.trim(),
        notes: notes.trim(),
        isFavorite,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-0 sm:p-4"
        onClick={onClose}
      >
        <div
          className="animate-modal-in w-full sm:max-w-lg max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xl overflow-hidden safe-bottom"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)] shrink-0">
            <h2 className="font-bold text-base text-[var(--text)]">
              {editingItem ? '编辑 2FA 密钥' : '添加 2FA 密钥'}
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
              aria-label="关闭弹窗"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-4">
            {!editingItem && (
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Link2 className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    value={uriInput}
                    onChange={(e) => setUriInput(e.target.value)}
                    onPaste={(e) => {
                      const pasted = e.clipboardData.getData('text');
                      if (pasted.trim().toLowerCase().startsWith('otpauth://')) {
                        e.preventDefault();
                        applyParsedUri(pasted);
                      }
                    }}
                    placeholder="快捷粘贴 otpauth:// 链接自动填充"
                    className="w-full h-10 pl-9 pr-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-xs focus:border-[var(--accent)] outline-none"
                  />
                </div>
                {uriInput.trim() && (
                  <button
                    type="button"
                    onClick={() => applyParsedUri(uriInput)}
                    className="h-10 px-3 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-medium shrink-0"
                  >
                    解析
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="h-10 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] text-xs font-medium inline-flex items-center gap-1.5 shrink-0"
                >
                  <Camera className="h-4 w-4" />
                  <span>扫码</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  服务商 / 发行方
                </label>
                <input
                  type="text"
                  value={issuer}
                  onChange={(e) => setIssuer(e.target.value)}
                  placeholder="例如：GitHub、Google、AWS"
                  className="w-full h-10 px-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-sm focus:border-[var(--accent)] outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  账号名称 *
                </label>
                <input
                  type="text"
                  required
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  placeholder="例如：alice@example.com"
                  className="w-full h-10 px-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-sm focus:border-[var(--accent)] outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  Base32 密钥 *
                </label>
                <button
                  type="button"
                  onClick={() => setSecret(generateRandomSecret())}
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline"
                >
                  <Dices className="h-3.5 w-3.5" />
                  随机生成测试密钥
                </button>
              </div>
              <input
                type="text"
                required
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder="例如：JBSWY3DPEHPK3PXP"
                spellCheck={false}
                autoCapitalize="characters"
                className="w-full h-10 px-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-sm otp-digits tracking-wider focus:border-[var(--accent)] outline-none"
              />
            </div>

            {/* Live OTP preview */}
            {livePreview && (
              <div className="flex items-center justify-between rounded-xl border border-[var(--accent)]/20 bg-[var(--accent-soft)] px-4 py-2.5">
                <div>
                  <div className="text-[11px] text-[var(--text-secondary)]">实时预览验证码</div>
                  <div className="text-2xl font-bold otp-digits text-[var(--accent)] leading-tight">
                    {formatOtpCode(livePreview.code)}
                  </div>
                </div>
                {otpType === 'totp' && (
                  <ChronoRing
                    remainingRatio={livePreview.remainingRatio}
                    remainingSeconds={livePreview.remainingSeconds}
                    size={38}
                  />
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-secondary)]">分组标签</label>
                <input
                  type="text"
                  list="chronokey-group-options"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="例如：工作、云服务、个人"
                  className="w-full h-10 px-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-sm focus:border-[var(--accent)] outline-none"
                />
                <datalist id="chronokey-group-options">
                  {existingGroups.map((g) => (
                    <option key={g} value={g} />
                  ))}
                </datalist>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-secondary)]">备注</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="可选备注信息"
                  className="w-full h-10 px-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-sm focus:border-[var(--accent)] outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isFavorite}
                  onChange={(e) => setIsFavorite(e.target.checked)}
                  className="h-4 w-4 rounded accent-[var(--accent)]"
                />
                置顶收藏该账户
              </label>

              <button
                type="button"
                onClick={() => setShowAdvanced((s) => !s)}
                className="text-xs text-[var(--accent)] hover:underline"
              >
                {showAdvanced ? '收起高级参数' : '高级参数 (算法/位数/周期)'}
              </button>
            </div>

            {showAdvanced && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)]">
                <div className="space-y-1">
                  <label className="text-[11px] text-[var(--text-muted)]">类型</label>
                  <select
                    value={otpType}
                    onChange={(e) => setOtpType(e.target.value as OtpType)}
                    className="w-full h-9 px-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs"
                  >
                    <option value="totp">TOTP (时间)</option>
                    <option value="hotp">HOTP (计数)</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-[var(--text-muted)]">哈希算法</label>
                  <select
                    value={algorithm}
                    onChange={(e) => setAlgorithm(e.target.value as OtpAlgorithm)}
                    className="w-full h-9 px-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs"
                  >
                    <option value="SHA1">SHA-1</option>
                    <option value="SHA256">SHA-256</option>
                    <option value="SHA512">SHA-512</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-[var(--text-muted)]">位数</label>
                  <select
                    value={digits}
                    onChange={(e) => setDigits(Number(e.target.value) === 8 ? 8 : 6)}
                    className="w-full h-9 px-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs"
                  >
                    <option value={6}>6 位</option>
                    <option value={8}>8 位</option>
                  </select>
                </div>
                {otpType === 'totp' ? (
                  <div className="space-y-1">
                    <label className="text-[11px] text-[var(--text-muted)]">周期 (秒)</label>
                    <input
                      type="number"
                      min={5}
                      max={300}
                      value={period}
                      onChange={(e) => setPeriod(Math.max(5, Number(e.target.value) || 30))}
                      className="w-full h-9 px-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs otp-digits"
                    />
                  </div>
                ) : (
                  <div className="space-y-1">
                    <label className="text-[11px] text-[var(--text-muted)]">当前计数</label>
                    <input
                      type="number"
                      min={0}
                      value={counter}
                      onChange={(e) => setCounter(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full h-9 px-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs otp-digits"
                    />
                  </div>
                )}
              </div>
            )}

            {error && (
              <div className="rounded-xl bg-[var(--danger-soft)] text-[var(--danger)] px-3.5 py-2.5 text-xs">
                {error}
              </div>
            )}

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 h-11 rounded-xl border border-[var(--border-strong)] text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 h-11 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Save className="h-4 w-4" />
                {submitting ? '保存中...' : editingItem ? '保存修改' : '保存到密钥库'}
              </button>
            </div>
          </form>
        </div>
      </div>

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={applyParsedUri}
      />
    </>
  );
}
