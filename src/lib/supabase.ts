import { createClient, SupabaseClient } from '@supabase/supabase-js';

const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
const supabaseUrl = env.VITE_SUPABASE_URL;
const supabaseAnonKey = env.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('YOUR_PROJECT_REF')
);

// Supabase's default storage key. Check presence only: do not copy tokens,
 // treat them as a valid server session, or resurrect revoked credentials.
export function hasPersistedAuthSession(): boolean {
  if (!supabaseUrl) return false;
  try {
    const projectRef = new URL(supabaseUrl).hostname.split('.')[0];
    return Boolean(localStorage.getItem('sb-' + projectRef + '-auth-token'));
  } catch {
    return false;
  }
}

// Only explicit server-side session rejection should send a user to login.
export function isTerminalSessionError(error: unknown): boolean {
  const value = error as { name?: string; code?: string } | null;
  return value?.name === 'AuthSessionMissingError' ||
    ['refresh_token_not_found', 'refresh_token_already_used', 'session_not_found',
      'session_expired', 'invalid_grant', 'user_not_found', 'user_banned'].includes(value?.code ?? '');
}

// Bound auth requests on interrupted mobile/VPN connections. Leave database
// and other requests unchanged; the SDK handles token refresh/retry itself.
const authFetch: typeof fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!url.includes('/auth/v1/')) return fetch(input, init);
  const controller = new AbortController();
  const parent = init?.signal ?? (input instanceof Request ? input.signal : undefined);
  const abort = () => controller.abort();
  if (parent?.aborted) abort();
  else parent?.addEventListener('abort', abort, { once: true });
  const timer = window.setTimeout(abort, 15000);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
    parent?.removeEventListener('abort', abort);
  }
};

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      global: { fetch: authFetch },
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;
