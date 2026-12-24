import React from 'react';
import {
  ArrowLeftRight,
  KeyRound,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
  Zap,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';

export type NavTab = 'instant' | 'vault' | 'transfer' | 'settings';

interface AppShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  clockSynced: boolean;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'instant', label: '一次性获取', shortLabel: '一次性', icon: Zap },
  { id: 'vault', label: '密钥库', shortLabel: '密钥库', icon: KeyRound },
  { id: 'transfer', label: '导入导出', shortLabel: '导入导出', icon: ArrowLeftRight },
  { id: 'settings', label: '账户与设置', shortLabel: '我的', icon: Settings },
];

export function AppShell({ activeTab, onSelectTab, clockSynced, children }: AppShellProps) {
  const { theme, toggleTheme } = useTheme();
  const { user } = useAuth();

  return (
    <div className="min-h-[100dvh] flex flex-col md:flex-row bg-[var(--bg)] text-[var(--text)]">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col md:w-64 md:shrink-0 border-r border-[var(--border)] bg-[var(--surface)] sticky top-0 h-screen">
        <div className="px-5 h-16 flex items-center gap-3 border-b border-[var(--border)]">
          <div className="h-9 w-9 rounded-xl bg-[var(--accent)] text-white flex items-center justify-center shadow-sm">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-[15px] tracking-tight leading-tight">ChronoKey</div>
            <div className="text-[11px] text-[var(--text-muted)]">时钥 · 2FA 验证器</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`w-full h-11 px-3.5 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
                }`}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[var(--border)] space-y-3">
          <div className="flex items-center justify-between text-xs">
            <div className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
              <span
                className={`h-2 w-2 rounded-full ${
                  clockSynced ? 'bg-[var(--success)]' : 'bg-[var(--warning)]'
                }`}
              />
              <span>{clockSynced ? '已同步标准时间' : '使用本机时钟'}</span>
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[var(--border)] hover:bg-[var(--surface-subtle)] text-[var(--text-secondary)]"
              aria-label="切换深浅色主题"
              title="切换深浅色主题"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>

          {user ? (
            <button
              type="button"
              onClick={() => onSelectTab('settings')}
              className="w-full flex items-center gap-2.5 p-2 rounded-xl bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] text-left transition-colors"
            >
              <div className="h-8 w-8 rounded-full bg-[var(--accent)] text-white flex items-center justify-center text-xs font-bold shrink-0">
                {(user.displayName || user.username).slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold truncate">{user.displayName}</div>
                <div className="text-[11px] text-[var(--text-muted)] truncate">@{user.username}</div>
              </div>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onSelectTab('vault')}
              className="w-full h-9 rounded-xl border border-[var(--border-strong)] text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-subtle)] transition-colors"
            >
              登录 / 注册管理密钥库
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="md:hidden sticky top-0 z-30 safe-top bg-[var(--surface)]/92 backdrop-blur-md border-b border-[var(--border)]">
        <div className="h-14 px-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-[var(--accent)] text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="h-[18px] w-[18px]" />
            </div>
            <div className="min-w-0">
              <span className="font-bold text-[15px] tracking-tight">ChronoKey</span>
              <span className="ml-1.5 text-xs text-[var(--text-muted)]">时钥</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[var(--surface-subtle)] text-[10px] font-medium text-[var(--text-muted)]"
              title={clockSynced ? '已与服务端标准时间对齐' : '使用本机时间'}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  clockSynced ? 'bg-[var(--success)]' : 'bg-[var(--warning)]'
                }`}
              />
              {clockSynced ? '已校时' : '本地'}
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-[var(--border)] text-[var(--text-secondary)]"
              aria-label="切换主题"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-w-0 pb-24 md:pb-10">
        <div className="max-w-5xl mx-auto px-4 py-5 md:px-8 md:py-8">{children}</div>
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[var(--surface)]/95 backdrop-blur-md border-t border-[var(--border)] safe-bottom"
        aria-label="主导航"
      >
        <div className="grid grid-cols-4 h-16">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors ${
                  active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                }`}
              >
                <Icon className={`h-5 w-5 ${active ? 'stroke-[2.3]' : ''}`} />
                <span className="text-[11px] font-medium leading-none">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
