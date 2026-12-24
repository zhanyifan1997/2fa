import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  KeyRound,
  Plus,
  Search,
  Star,
  X,
} from 'lucide-react';
import type { SecretItem } from '@shared/types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { AuthCard } from '../components/AuthCard';
import { VaultCard } from '../components/VaultCard';
import { QrDisplayModal } from '../components/QrDisplayModal';

interface VaultViewProps {
  items: SecretItem[];
  loading: boolean;
  nowMs: number;
  onRefresh: () => Promise<void>;
  onOpenAdd: () => void;
  onOpenEdit: (item: SecretItem) => void;
  onGoTransfer: () => void;
}

export function VaultView({
  items,
  loading,
  nowMs,
  onRefresh,
  onOpenAdd,
  onOpenEdit,
  onGoTransfer,
}: VaultViewProps) {
  const { user, loading: authLoading } = useAuth();
  const { showToast } = useToast();

  const [query, setQuery] = useState('');
  const [activeGroup, setActiveGroup] = useState<string>('__ALL__');
  const [qrItem, setQrItem] = useState<SecretItem | null>(null);

  const groups = useMemo(() => {
    const set = new Set<string>();
    items.forEach((item) => {
      if (item.groupName.trim()) set.add(item.groupName.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (activeGroup === '__FAV__' && !item.isFavorite) return false;
      if (
        activeGroup !== '__ALL__' &&
        activeGroup !== '__FAV__' &&
        item.groupName.trim() !== activeGroup
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.issuer.toLowerCase().includes(q) ||
        item.accountName.toLowerCase().includes(q) ||
        item.label.toLowerCase().includes(q) ||
        item.groupName.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q)
      );
    });
  }, [items, query, activeGroup]);

  const handleToggleFavorite = async (item: SecretItem) => {
    try {
      await api.updateSecret(item.id, { isFavorite: !item.isFavorite });
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '操作失败', 'error');
    }
  };

  const handleIncrementHotp = async (item: SecretItem) => {
    try {
      await api.incrementHotp(item.id);
      await onRefresh();
      showToast('已生成下一组 HOTP 验证码');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '刷新失败', 'error');
    }
  };

  const handleDelete = async (item: SecretItem) => {
    const name = item.issuer || item.accountName || item.label;
    if (!window.confirm(`确认删除「${name}」的 2FA 密钥？删除后无法恢复。`)) {
      return;
    }
    try {
      await api.deleteSecret(item.id);
      await onRefresh();
      showToast('已删除密钥');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除失败', 'error');
    }
  };

  if (authLoading) {
    return (
      <div className="py-20 text-center text-sm text-[var(--text-muted)]">
        正在验证登录状态...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="py-4 md:py-10 space-y-6">
        <div className="text-center max-w-lg mx-auto">
          <h1 className="text-2xl font-bold tracking-tight">多用户加密密钥库</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            每个账号拥有完全隔离的 2FA 密钥空间，支持手机与电脑实时查看、导入及导出备份。
          </p>
        </div>
        <AuthCard onSuccess={onRefresh} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">我的密钥库</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            共 {items.length} 条密钥 · 点击任意卡片即可复制当前验证码
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onGoTransfer}
            className="h-10 px-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] text-sm font-medium inline-flex items-center gap-1.5"
          >
            <ArrowLeftRight className="h-4 w-4" />
            <span>导入导出</span>
          </button>
          <button
            type="button"
            onClick={onOpenAdd}
            className="h-10 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold inline-flex items-center gap-1.5 shadow-sm"
          >
            <Plus className="h-4 w-4" />
            <span>添加密钥</span>
          </button>
        </div>
      </div>

      {/* Search + Group filter chips */}
      {items.length > 0 && (
        <div className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索服务商、账号、分组或备注..."
              className="w-full h-11 pl-10 pr-10 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm focus:border-[var(--accent)] outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 h-6 w-6 rounded-full hover:bg-[var(--surface-subtle)] inline-flex items-center justify-center text-[var(--text-muted)]"
                aria-label="清空搜索"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1 -mx-4 px-4 md:mx-0 md:px-0">
            <button
              type="button"
              onClick={() => setActiveGroup('__ALL__')}
              className={`h-8 px-3.5 rounded-full text-xs font-medium shrink-0 transition-colors ${
                activeGroup === '__ALL__'
                  ? 'bg-[var(--accent)] text-white'
                  : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              全部 ({items.length})
            </button>
            {items.some((i) => i.isFavorite) && (
              <button
                type="button"
                onClick={() => setActiveGroup('__FAV__')}
                className={`h-8 px-3.5 rounded-full text-xs font-medium shrink-0 inline-flex items-center gap-1 transition-colors ${
                  activeGroup === '__FAV__'
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                <Star className="h-3 w-3" />
                收藏
              </button>
            )}
            {groups.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setActiveGroup(g)}
                className={`h-8 px-3.5 rounded-full text-xs font-medium shrink-0 transition-colors ${
                  activeGroup === g
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Grid or Empty State */}
      {loading && items.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="h-40 rounded-2xl border border-[var(--border)] bg-[var(--surface)] animate-pulse"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface)] py-14 px-6 text-center space-y-4">
          <div className="h-12 w-12 mx-auto rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
            <KeyRound className="h-6 w-6" />
          </div>
          <div>
            <h3 className="font-semibold text-base text-[var(--text)]">密钥库还是空的</h3>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              手动添加您的第一个 2FA 密钥，或从 Google Authenticator / 备份文件批量导入。
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onOpenAdd}
              className="h-10 px-5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="h-4 w-4" />
              添加第一个密钥
            </button>
            <button
              type="button"
              onClick={onGoTransfer}
              className="h-10 px-4 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] text-sm font-medium inline-flex items-center gap-1.5"
            >
              <ArrowLeftRight className="h-4 w-4" />
              批量导入
            </button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] py-12 px-6 text-center text-sm text-[var(--text-muted)]">
          没有匹配的密钥，请尝试调整搜索词或分组筛选。
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((item) => (
            <VaultCard
              key={item.id}
              item={item}
              nowMs={nowMs}
              onEdit={onOpenEdit}
              onDelete={handleDelete}
              onShowQr={setQrItem}
              onToggleFavorite={handleToggleFavorite}
              onIncrementHotp={handleIncrementHotp}
            />
          ))}
        </div>
      )}

      <QrDisplayModal item={qrItem} onClose={() => setQrItem(null)} />
    </div>
  );
}
