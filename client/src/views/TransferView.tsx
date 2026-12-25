import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Copy,
  Download,
  FileUp,
  Lock,
  Upload,
} from 'lucide-react';
import type { DuplicateStrategy, ImportPreviewItem, SecretItem } from '@shared/types';
import { api, copyToClipboard, triggerDownload } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { AuthCard } from '../components/AuthCard';
import { QrScannerModal } from '../components/QrScannerModal';

interface TransferViewProps {
  items: SecretItem[];
  onRefresh: () => Promise<void>;
}

export function TransferView({ items, onRefresh }: TransferViewProps) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<'import' | 'export'>('import');

  // Import state
  const [importContent, setImportContent] = useState('');
  const [importPassword, setImportPassword] = useState('');
  const [duplicateStrategy, setDuplicateStrategy] = useState<DuplicateStrategy>('skip');
  const [previewItems, setPreviewItems] = useState<ImportPreviewItem[] | null>(null);
  const [previewErrors, setPreviewErrors] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  // Export state
  const [exportFormat, setExportFormat] = useState<'encrypted-json' | 'json' | 'uri'>(
    'encrypted-json'
  );
  const [exportPassword, setExportPassword] = useState('');
  const [exportConfirmPassword, setExportConfirmPassword] = useState('');
  const [exporting, setExporting] = useState(false);

  if (!user) {
    return (
      <div className="py-4 md:py-10 space-y-6">
        <div className="text-center max-w-lg mx-auto">
          <h1 className="text-2xl font-bold tracking-tight">密钥导入与导出</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            登录后可将密钥批量导入或安全导出为加密备份文件。
          </p>
        </div>
        <AuthCard onSuccess={onRefresh} />
      </div>
    );
  }

  const looksEncrypted = (() => {
    const trimmed = importContent.trim();
    if (!trimmed.startsWith('{')) return false;
    try {
      const obj = JSON.parse(trimmed) as { format?: string; encrypted?: boolean };
      return obj?.format === 'chronokey-vault' && obj?.encrypted === true;
    } catch {
      return false;
    }
  })();

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      setImportContent(text);
      setPreviewItems(null);
      setPreviewErrors([]);
      showToast(`已载入文件：${file.name}`, 'info');
    } catch {
      showToast('读取文件失败', 'error');
    }
  };

  const handlePreview = async () => {
    if (!importContent.trim()) {
      showToast('请先上传文件、扫码或粘贴导入内容', 'error');
      return;
    }
    setImporting(true);
    try {
      const res = await api.importVault({
        format: looksEncrypted ? 'encrypted-json' : 'auto',
        content: importContent,
        password: importPassword || undefined,
        duplicateStrategy,
        dryRun: true,
      });
      setPreviewItems(res.items || []);
      setPreviewErrors(res.errors || []);
      if ((res.items?.length ?? 0) === 0) {
        showToast(res.errors?.[0] || '未解析到有效密钥', 'error');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '解析失败', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleCommitImport = async () => {
    setImporting(true);
    try {
      const res = await api.importVault({
        format: looksEncrypted ? 'encrypted-json' : 'auto',
        content: importContent,
        password: importPassword || undefined,
        duplicateStrategy,
        dryRun: false,
      });
      await onRefresh();
      setPreviewItems(null);
      setPreviewErrors([]);
      setImportContent('');
      setImportPassword('');
      showToast(
        `导入完成：新增 ${res.importedCount}，覆盖 ${res.overwrittenCount}，跳过 ${res.skippedCount}`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入失败', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleExport = async (action: 'download' | 'copy') => {
    if (items.length === 0) {
      showToast('密钥库当前为空，没有可导出的内容', 'error');
      return;
    }
    if (exportFormat === 'encrypted-json') {
      if (exportPassword.length < 4) {
        showToast('请设置至少 4 位的备份加密密码', 'error');
        return;
      }
      if (exportPassword !== exportConfirmPassword) {
        showToast('两次输入的备份密码不一致', 'error');
        return;
      }
    }
    setExporting(true);
    try {
      const res = await api.exportVault({
        format: exportFormat,
        password: exportFormat === 'encrypted-json' ? exportPassword : undefined,
      });
      if (action === 'download') {
        triggerDownload(res.filename, res.content, res.mimeType);
        showToast(`已导出 ${res.count} 条密钥至 ${res.filename}`);
      } else {
        const ok = await copyToClipboard(res.content);
        showToast(ok ? `已复制 ${res.count} 条导出内容` : '复制失败', ok ? 'success' : 'error');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导出失败', 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">导入与导出中心</h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1">
          支持 ChronoKey 加密备份（.2favault.json）、明文 JSON、Name/Secret/Issuer/Type 文本块（.json/.txt 均可识别）、otpauth:// 链接及 Google Authenticator 迁移码
        </p>
      </div>

      {/* Mode Switch */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] max-w-sm">
        <button
          type="button"
          onClick={() => setMode('import')}
          className={`h-10 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
            mode === 'import'
              ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
              : 'text-[var(--text-secondary)]'
          }`}
        >
          <Upload className="h-4 w-4" />
          导入密钥
        </button>
        <button
          type="button"
          onClick={() => setMode('export')}
          className={`h-10 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
            mode === 'export'
              ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
              : 'text-[var(--text-secondary)]'
          }`}
        >
          <Download className="h-4 w-4" />
          导出备份
        </button>
      </div>

      {mode === 'import' ? (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap gap-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.txt,application/json,text/plain"
              className="hidden"
              onChange={handleFileUpload}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-10 px-4 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] text-sm font-medium inline-flex items-center gap-2"
            >
              <FileUp className="h-4 w-4 text-[var(--accent)]" />
              <span>选择备份文件 (.json / .txt)</span>
            </button>
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="h-10 px-4 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] text-sm font-medium inline-flex items-center gap-2"
            >
              <Camera className="h-4 w-4 text-[var(--accent)]" />
              <span>扫迁移码 / 二维码图片</span>
            </button>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              粘贴导入内容（每行一条链接或完整 JSON）
            </label>
            <textarea
              rows={6}
              value={importContent}
              onChange={(e) => {
                setImportContent(e.target.value);
                setPreviewItems(null);
              }}
              placeholder={
                'otpauth://totp/GitHub:alice@example.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub\n或 Name: alice / Secret: JBSWY3DPEHPK3PXP / Issuer: Google / Type: totp\n或 otpauth-migration://offline?data=...\n或粘贴 JSON 备份内容'
              }
              className="w-full p-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-xs font-mono leading-relaxed focus:border-[var(--accent)] outline-none resize-y"
            />
          </div>

          {looksEncrypted && (
            <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--accent)]">
                <Lock className="h-4 w-4" />
                <span>检测到 ChronoKey 加密备份文件，请输入解密密码</span>
              </div>
              <input
                type="password"
                value={importPassword}
                onChange={(e) => setImportPassword(e.target.value)}
                placeholder="输入导出时设置的密码"
                className="w-full h-10 px-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm outline-none focus:border-[var(--accent)]"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              遇到重复密钥时
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'skip', label: '跳过重复' },
                  { id: 'overwrite', label: '覆盖更新' },
                  { id: 'keep_both', label: '保留两份' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDuplicateStrategy(opt.id)}
                  className={`h-10 rounded-xl text-xs font-medium border transition-colors ${
                    duplicateStrategy === opt.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={importing || !importContent.trim()}
              onClick={handlePreview}
              className="h-11 px-5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2"
            >
              <CheckCircle2 className="h-4 w-4" />
              {importing ? '解析中...' : '解析并预览'}
            </button>
            {previewItems && previewItems.length > 0 && (
              <button
                type="button"
                disabled={importing}
                onClick={handleCommitImport}
                className="h-11 px-5 rounded-xl bg-[var(--success)] hover:opacity-90 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2"
              >
                <Upload className="h-4 w-4" />
                确认导入 ({previewItems.length} 条)
              </button>
            )}
          </div>

          {previewErrors.length > 0 && (
            <div className="rounded-xl bg-[var(--warning-soft)] text-[var(--warning)] p-3.5 text-xs space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4" />
                <span>部分内容未成功解析：</span>
              </div>
              {previewErrors.map((err, i) => (
                <div key={i} className="pl-5">
                  · {err}
                </div>
              ))}
            </div>
          )}

          {previewItems && previewItems.length > 0 && (
            <div className="border border-[var(--border)] rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-[var(--surface-subtle)] text-xs font-semibold flex items-center justify-between">
                <span>预览结果（共 {previewItems.length} 条）</span>
                <span className="text-[var(--text-muted)] font-normal">
                  其中 {previewItems.filter((i) => i.duplicate).length} 条已存在
                </span>
              </div>
              <div className="divide-y divide-[var(--border)] max-h-64 overflow-y-auto">
                {previewItems.map((item, idx) => (
                  <div key={idx} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--text)] truncate">
                        {item.issuer ? `${item.issuer} · ` : ''}
                        {item.accountName}
                      </div>
                      <div className="text-[var(--text-muted)] mt-0.5">
                        {item.otpType.toUpperCase()} · {item.algorithm} · {item.digits}位
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0 ${
                        item.duplicate
                          ? 'bg-[var(--warning-soft)] text-[var(--warning)]'
                          : 'bg-[var(--success-soft)] text-[var(--success)]'
                      }`}
                    >
                      {item.duplicate ? '已存在' : '新增'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] p-5 sm:p-6 space-y-5">
          <div className="text-sm text-[var(--text-secondary)]">
            当前账户共有 <strong className="text-[var(--text)]">{items.length}</strong> 条可导出密钥。
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(
              [
                {
                  id: 'encrypted-json',
                  title: '加密备份（推荐）',
                  desc: 'PBKDF2 + AES-256-GCM 加密为 .2favault.json',
                },
                {
                  id: 'json',
                  title: '明文 JSON',
                  desc: '结构化标准备份，请勿上传至公开网盘',
                },
                {
                  id: 'uri',
                  title: 'otpauth:// 文本',
                  desc: '通用标准链接，方便导入其他验证器',
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setExportFormat(opt.id)}
                className={`p-3.5 rounded-xl border text-left transition-colors ${
                  exportFormat === opt.id
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                <div className="text-sm font-semibold text-[var(--text)]">{opt.title}</div>
                <div className="text-[11px] text-[var(--text-muted)] mt-1 leading-relaxed">
                  {opt.desc}
                </div>
              </button>
            ))}
          </div>

          {exportFormat === 'encrypted-json' ? (
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  设置备份加密密码
                </label>
                <input
                  type="password"
                  value={exportPassword}
                  onChange={(e) => setExportPassword(e.target.value)}
                  placeholder="至少 4 位，建议更长"
                  className="w-full h-11 px-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-sm outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  确认备份密码
                </label>
                <input
                  type="password"
                  value={exportConfirmPassword}
                  onChange={(e) => setExportConfirmPassword(e.target.value)}
                  placeholder="再次输入以确认"
                  className="w-full h-11 px-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-sm outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--warning-soft)] text-[var(--warning)] px-4 py-3 text-xs leading-relaxed">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                注意：明文格式包含所有原始 2FA 密钥。请妥善离线保存，并在完成迁移后及时清理临时副本。
              </span>
            </div>
          )}

          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              disabled={exporting || items.length === 0}
              onClick={() => handleExport('download')}
              className="h-11 px-5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2"
            >
              <Download className="h-4 w-4" />
              {exporting ? '生成中...' : '下载备份文件'}
            </button>
            <button
              type="button"
              disabled={exporting || items.length === 0}
              onClick={() => handleExport('copy')}
              className="h-11 px-4 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] disabled:opacity-50 text-sm font-medium inline-flex items-center gap-2"
            >
              <Copy className="h-4 w-4" />
              复制到剪贴板
            </button>
          </div>
        </div>
      )}

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        title="扫描二维码 / 迁移码"
        onDetected={(data) => {
          setImportContent((prev) => (prev.trim() ? `${prev.trim()}\n${data}` : data));
          setPreviewItems(null);
          showToast('已识别二维码内容，请点击“解析并预览”');
        }}
      />
    </div>
  );
}
