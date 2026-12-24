import React, { useState } from 'react';
import { Lock, ShieldCheck, UserPlus, LogIn } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

interface AuthCardProps {
  title?: string;
  subtitle?: string;
  onSuccess?: () => void;
}

export function AuthCard({
  title = '登录多用户密钥库',
  subtitle = '每位用户的 2FA 密钥独立隔离，服务端采用 AES-256-GCM 加密落盘。',
  onSuccess,
}: AuthCardProps) {
  const { login, register } = useAuth();
  const { showToast } = useToast();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(username.trim(), password);
        showToast('登录成功');
      } else {
        await register(username.trim(), password, displayName.trim() || undefined);
        showToast('账户已创建并自动登录');
      }
      onSuccess?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-md mx-auto">
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)] overflow-hidden">
        <div className="px-6 pt-6 pb-4 text-center border-b border-[var(--border)] bg-[var(--surface-subtle)]/50">
          <div className="h-11 w-11 mx-auto rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center mb-3">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-bold text-[var(--text)]">{title}</h2>
          <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">{subtitle}</p>
        </div>

        <div className="p-6 space-y-5">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--surface-subtle)]">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`h-9 rounded-lg text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                mode === 'login'
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <LogIn className="h-4 w-4" />
              登录
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`h-9 rounded-lg text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                mode === 'register'
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <UserPlus className="h-4 w-4" />
              注册新账号
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                用户名
              </label>
              <input
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="例如：alice"
                className="w-full h-11 px-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] text-sm focus:border-[var(--accent)] outline-none"
              />
            </div>

            {mode === 'register' && (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  显示昵称（可选）
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="例如：Alice"
                  className="w-full h-11 px-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] text-sm focus:border-[var(--accent)] outline-none"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                密码
              </label>
              <input
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? '至少 6 位字符' : '输入登录密码'}
                className="w-full h-11 px-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] text-sm focus:border-[var(--accent)] outline-none"
              />
            </div>

            {error && (
              <div className="rounded-xl bg-[var(--danger-soft)] text-[var(--danger)] px-3.5 py-2.5 text-xs">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Lock className="h-4 w-4" />
              {submitting ? '处理中...' : mode === 'login' ? '进入我的密钥库' : '创建账号并进入'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
