import type { Session } from '@supabase/supabase-js'
import { isInvalidRefreshTokenError } from '@/lib/auth-refresh-errors'
import { supabase } from '@/lib/supabase'

/** Podrazumevano ~6.4s samo kada u localStorage postoji Supabase auth token koji se još hidrira. */
export const AUTH_SESSION_WAIT_ATTEMPTS = 80
export const AUTH_SESSION_WAIT_MS = 80

function hasStoredSupabaseAuthToken(): boolean {
  if (typeof window === 'undefined') return false
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i)
      if (!key) continue
      if (key.startsWith('sb-') && key.endsWith('-auth-token')) {
        const raw = window.localStorage.getItem(key)
        if (raw && raw.trim().length > 2 && raw !== 'null') return true
      }
    }
  } catch {
    return false
  }
  return false
}

/**
 * Čeka dok getSession() ne vrati sesiju iz storage-a (npr. posle prijave ili F5).
 * Ako u localStorage nema sačuvanog auth tokena, vraća null odmah bez čekanja od 6.4s.
 */
export async function waitForClientSession(
  maxAttempts = AUTH_SESSION_WAIT_ATTEMPTS,
  delayMs = AUTH_SESSION_WAIT_MS
): Promise<Session | null> {
  const { data: firstData, error: firstError } = await supabase.auth.getSession()
  if (firstError && isInvalidRefreshTokenError(firstError.message)) {
    await supabase.auth.signOut({ scope: 'local' })
    return null
  }
  if (firstData.session) return firstData.session

  // Ako nema sačuvanog tokena u browser storage-u, nema potrebe za dugim pollingom.
  const effectiveAttempts = hasStoredSupabaseAuthToken() ? maxAttempts : 1

  for (let i = 0; i < effectiveAttempts; i++) {
    await new Promise((r) => setTimeout(r, delayMs))
    const { data, error } = await supabase.auth.getSession()
    if (error && isInvalidRefreshTokenError(error.message)) {
      await supabase.auth.signOut({ scope: 'local' })
      return null
    }
    if (data.session) return data.session
  }

  return null
}
