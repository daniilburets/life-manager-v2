import React, { useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

interface AuthGateProps {
  onLocalMode: () => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({ onLocalMode }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const { error: authErr } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (authErr) setError(authErr.message);
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-surface-muted p-4">
      <div className="card w-full max-w-md space-y-5">
        <div>
          <p className="text-xs uppercase tracking-widest text-ink-muted">LifeOS 2.0 · MVP</p>
          <h1 className="text-xl font-semibold mt-1">Менеджер управления жизнью</h1>
          <p className="text-sm text-ink-muted mt-1">
            Персональный Local-First PWA. Публичная регистрация отключена политикой безопасности (§ 1.3).
          </p>
        </div>

        {isSupabaseConfigured ? (
          <form onSubmit={handleLogin} className="space-y-3">
            <div>
              <label className="block text-xs font-medium mb-1">Email владельца</label>
              <input
                type="email"
                required
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Пароль</label>
              <input
                type="password"
                required
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {error && <p className="text-xs text-red-700 border border-red-300 bg-red-50 p-2">{error}</p>}
            <button type="submit" disabled={loading} className="btn-primary w-full">
              {loading ? 'Вход...' : 'Войти через Supabase Auth'}
            </button>
          </form>
        ) : (
          <div className="border border-border bg-surface-muted p-3 text-xs space-y-1">
            <p className="font-semibold">Supabase еще не подключен</p>
            <p className="text-ink-muted">
              Задайте <code>VITE_SUPABASE_URL</code> и <code>VITE_SUPABASE_ANON_KEY</code> в <code>.env</code> или в GitHub Secrets для облачной синхронизации.
            </p>
          </div>
        )}

        <div className="pt-2 border-t border-border">
          <button type="button" onClick={onLocalMode} className="btn-secondary w-full">
            Открыть в локальном офлайн-режиме (IndexedDB)
          </button>
        </div>
      </div>
    </div>
  );
};
