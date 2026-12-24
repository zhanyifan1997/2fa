import React, { useState } from 'react';
import {
  Clock,
  KeyRound,
  LogOut,
  Moon,
  Shield,
  Smartphone,
  Sun,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { AuthCard } from '../components/AuthCard';

interface SettingsViewProps {
  clockSynced: boolean;
  offsetMs: number;
  onResyncClock: () => void;
}

export function SettingsView({
  clockSynced,
  offsetMs,
  onResyncClock,
}: SettingsViewProps) {
  const { user, logout } = useAuth();
  const { theme, setTheme, showNextCode, setShowNextCode } = useTheme();
  const { showToast } = useToast();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changing, setChanging] = useState(false);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChanging(true);
    try {
      await api.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      showToast('密码已更新');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '修改密码失败', 'error');
    } finally {
      setChanging(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    showToast('已退出登录', 'info');
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">账户与设置</h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1">
          管理登录账户、显示偏好、时间同步以及手机 App 安装方式
        </p>
      </div>

      {/* Account section */}
      {user ? (
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] overflow-hidden">
          <div className="p-5 flex items-center justify-between gap-4 border-b border-[var(--border)]">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="h-12 w-12 rounded-2xl bg-[var(--accent)] text-white flex items-center justify-center text-lg font-bold shrink-0">
                {(user.displayName || user.username).slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="font-bold text-base truncate">{user.displayName}</div>
                <div className="text-xs text-[var(--text-muted)] truncate">
                  @{user.username} · 注册于 {new Date(user.createdAt).toLocaleDateString('zh-CN')}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="h-10 px-3.5 rounded-xl border border-[var(--border-strong)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] hover:border-[var(--danger)]/30 text-sm font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <LogOut className="h-4 w-4" />
              <span>退出登录</span>
            </button>
          </div>

          <form onSubmit={handleChangePassword} className="p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <KeyRound className="h-4 w-4 text-[var(--accent)]" />
              <span>修改登录密码</span>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="当前密码"
                autoComplete="current-password"
                className="h-11 px-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-sm focus:border-[var(--accent)] outline-none"
              />
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="新密码（至少 6 位）"
                autoComplete="new-password"
                className="h-11 px-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-sm focus:border-[var(--accent)] outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={changing}
              className="h-10 px-5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-sm font-medium transition-colors"
            >
              {changing ? '保存中...' : '更新密码'}
            </button>
          </form>
        </section>
      ) : (
        <AuthCard
          title="尚未登录"
          subtitle="登录后即可在不同设备间同步您的专属加密 2FA 密钥库。"
        />
      )}

      {/* Display Preferences */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] divide-y divide-[var(--border)]">
        <div className="p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-semibold">界面外观</div>
            <div className="text-xs text-[var(--text-muted)] mt-0.5">
              切换明亮精密仪表模式或夜间深色模式
            </div>
          </div>
          <div className="inline-flex p-1 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)]">
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 ${
                theme === 'light'
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              浅色
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 ${
                theme === 'dark'
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Moon className="h-3.5 w-3.5" />
              深色
            </button>
          </div>
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-semibold">预览下一个验证码</div>
            <div className="text-xs text-[var(--text-muted)] mt-0.5">
              倒计时剩余不足 8 秒时提前显示下一周期验证码
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={showNextCode}
            onClick={() => setShowNextCode(!showNextCode)}
            className={`relative h-7 w-12 rounded-full transition-colors shrink-0 ${
              showNextCode ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
            }`}
          >
            <span
              className={`absolute top-1 left-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                showNextCode ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-sm font-semibold flex items-center gap-2">
              <Clock className="h-4 w-4 text-[var(--accent)]" />
              <span>时间校准状态</span>
            </div>
            <div className="text-xs text-[var(--text-muted)] mt-0.5">
              {clockSynced
                ? `已与服务端对齐（本机偏差约 ${Math.round(offsetMs)} ms）`
                : '暂未连接服务端，当前使用本机系统时间'}
            </div>
          </div>
          <button
            type="button"
            onClick={async () => {
              await onResyncClock();
              showToast('已重新校准时钟');
            }}
            className="h-9 px-3.5 rounded-xl border border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] text-xs font-medium shrink-0"
          >
            重新校准
          </button>
        </div>
      </section>

      {/* PWA & Security info */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Smartphone className="h-4 w-4 text-[var(--accent)]" />
          <span>安装到手机桌面（PWA 原生体验）</span>
        </div>
        <ul className="text-xs text-[var(--text-secondary)] space-y-2 leading-relaxed">
          <li>
            <strong className="text-[var(--text)]">iPhone / iPad (Safari)：</strong>
            点击 Safari 浏览器自带的底部工具栏“分享”按钮（方框带向上箭头图标，非页面内导航栏）→ 选择“添加到主屏幕”，即可全屏无地址栏启动。若在微信/QQ 内置浏览器打开，请先选择“在 Safari 中打开”。
          </li>
          <li>
            <strong className="text-[var(--text)]">Android (Chrome / Edge)：</strong>
            点击浏览器右上角菜单 → 选择“添加到主屏幕”或“安装应用”，支持离线外壳缓存。
          </li>
          <li>
            <strong className="text-[var(--text)]">电脑 Chrome / Edge：</strong>
            在 HTTPS 或 <code className="px-1 py-0.5 rounded bg-[var(--surface-subtle)]">localhost</code> 地址下访问时，点击地址栏右侧的“安装应用”图标即可安装为桌面窗口；非 HTTPS 局域网 IP 地址仅支持作为网页访问。
          </li>
        </ul>

        <div className="pt-3 border-t border-[var(--border)] flex items-start gap-2.5 text-xs text-[var(--text-muted)] leading-relaxed">
          <Shield className="h-4 w-4 text-[var(--success)] shrink-0 mt-0.5" />
          <span>
            安全说明：所有 2FA 密钥在服务端均使用 AES-256-GCM 独立随机 IV 加密存储，用户密码采用 scrypt 哈希加盐，导出加密备份使用 PBKDF2-SHA256（210,000 次迭代）。
          </span>
        </div>
      </section>
    </div>
  );
}
