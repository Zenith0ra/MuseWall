import { useState } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { loginWithPassword } from '../api';

interface LockScreenProps {
  onUnlocked: () => void;
}

export function LockScreen({ onUnlocked }: LockScreenProps) {
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('请输入访问密码');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await loginWithPassword(password);
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : '验证失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-5 board-bg-dynamic">
      <div
        className="w-full max-w-sm rounded-3xl border p-6 sm:p-7 shadow-2xl glass-panel space-y-5"
        style={{ background: 'var(--bg-card)', borderColor: 'var(--border-strong)', color: 'var(--text)' }}
      >
        <div className="flex flex-col items-center text-center gap-2.5">
          <div className="relative">
            <img src="/icon.png?v=2" alt="MuseWall" className="w-14 h-14 rounded-2xl shadow-lg object-cover bg-white" />
            <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-amber-500 text-black flex items-center justify-center shadow">
              <Lock className="w-3.5 h-3.5" />
            </div>
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">
              Muse<span style={{ color: 'var(--accent)' }}>Wall</span>
            </h1>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-dim)' }}>
              私人画廊展厅 · 请输入访问密码
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="relative">
            <input
              type={showPw ? 'text' : 'password'}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError('');
              }}
              placeholder="输入密码"
              autoFocus
              autoComplete="current-password"
              className="w-full h-11 pl-4 pr-11 rounded-2xl border text-sm outline-none transition-colors"
              style={{
                background: 'var(--bg-chip)',
                borderColor: error ? '#fb7185' : 'var(--border-strong)',
                color: 'var(--text)',
              }}
            />
            <button
              type="button"
              onClick={() => setShowPw((s) => !s)}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-lg hover:bg-white/10 cursor-pointer"
              style={{ color: 'var(--text-dim)' }}
              aria-label={showPw ? '隐藏密码' : '显示密码'}
            >
              {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          {error && <p className="text-xs text-rose-400 text-center">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 rounded-2xl bg-amber-500 hover:bg-amber-400 text-black text-sm font-semibold transition-all cursor-pointer disabled:opacity-60 active:scale-[0.98]"
          >
            {submitting ? '正在解锁…' : '解锁进入（记住 30 天）'}
          </button>
        </form>
      </div>
    </div>
  );
}
