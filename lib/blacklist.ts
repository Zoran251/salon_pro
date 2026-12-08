import crypto from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

export type BlacklistLevel = 1 | 2 | 3

export interface BlacklistStatus {
  blocked: boolean
  blacklist_id?: string | null
  nivo?: BlacklistLevel
  broj_prekrsaja?: number
  blocked_until?: string | null
  razlog?: string | null
  salon_id?: string | null
  telefon?: string | null
  ime?: string | null
}

export interface AppealSummary {
  id: string
  status: 'na_cekanju' | 'odobrena' | 'odbijena'
  nivo: number
  razlog_zalbe: string
  admin_napomena?: string | null
  created_at: string
  reviewed_at?: string | null
}

export interface AppealTokenPayload {
  uid?: string | null
  blacklist_id?: string | null
  telefon: string
  ime?: string | null
  email?: string | null
  salon_id?: string | null
  nivo: BlacklistLevel
  razlog_blokade?: string | null
  exp: number
}

function getHmacSecret(): string {
  const envSecret =
    process.env.SUPABASE_SERVICE_ROLE_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.CRON_SECRET ||
    process.env.JWT_SECRET
  if (envSecret && envSecret.trim()) return envSecret.trim()

  const g = globalThis as unknown as { __salonProAppealSecret?: string }
  if (!g.__salonProAppealSecret) {
    g.__salonProAppealSecret = crypto.randomBytes(32).toString('hex')
  }
  return g.__salonProAppealSecret
}

export function normalizePhone(p: string | null | undefined): string {
  return String(p || '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/[^\d+]/g, '')
}

export function normalizeBlacklistLevel(nivo: unknown): BlacklistLevel {
  const n = Number(nivo)
  if (n >= 3) return 3
  if (n === 2) return 2
  return 1
}

export function computeNextStrikeDates(prevCount: number): {
  broj_prekrsaja: number
  nivo: BlacklistLevel
  blocked_until: string | null
} {
  const nextCount = Math.max(0, Math.floor(prevCount)) + 1
  const now = new Date()
  if (nextCount === 1) {
    const until = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
    return { broj_prekrsaja: 1, nivo: 1, blocked_until: until.toISOString() }
  }
  if (nextCount === 2) {
    const until = new Date(now)
    until.setMonth(until.getMonth() + 1)
    return { broj_prekrsaja: 2, nivo: 2, blocked_until: until.toISOString() }
  }
  return { broj_prekrsaja: nextCount, nivo: 3, blocked_until: null }
}

export function formatBlacklistLevelLabel(nivo?: number | null): string {
  if (nivo === 3) return '3. nivo — Trajna blokada'
  if (nivo === 2) return '2. nivo — Blokada 1 mjesec'
  return '1. nivo — Blokada 7 dana'
}

export function formatBlacklistReasonLabel(razlog?: string | null): string {
  if (razlog === 'nije_dosao') return 'Nedolazak na zakazani termin'
  if (razlog === 'ponovljeno_kasno_otkazivanje') return 'Ponovljeno kasno otkazivanje termina'
  if (razlog === 'kasno_otkazivanje') return 'Kasno otkazivanje (manje od 30 min pre termina)'
  if (razlog === 'salon_rucno') return 'Ručna blokada od strane salona'
  return razlog || 'Kršenje pravila zakazivanja'
}

export function formatBlockedUntilText(nivo?: number | null, blockedUntil?: string | null): string {
  if (nivo === 3 || !blockedUntil) {
    return 'Trajna blokada'
  }
  try {
    return new Date(blockedUntil).toLocaleString('sr-RS', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return blockedUntil
  }
}

export function buildBlockedCustomerMessage(status: BlacklistStatus): string {
  if (!status.blocked) return ''
  const nivo = normalizeBlacklistLevel(status.nivo)
  if (nivo === 3) {
    return 'Pristup je trajno blokiran (3. prekršaj). Možete podnijeti žalbu administratoru radi provjere i eventualnog brisanja blokade.'
  }
  if (nivo === 2) {
    const doTekst = status.blocked_until ? ` do ${formatBlockedUntilText(2, status.blocked_until)}` : ' na 1 mjesec'
    return `Nalog je blokiran (2. prekršaj — 1 mjesec${doTekst}). Možete podnijeti žalbu administratoru radi provjere.`
  }
  const doTekst = status.blocked_until ? ` do ${formatBlockedUntilText(1, status.blocked_until)}` : ' na 7 dana'
  return `Nalog je privremeno blokiran (1. prekršaj — 7 dana${doTekst}). Možete podnijeti žalbu administratoru radi provjere.`
}

export function signAppealToken(payload: Omit<AppealTokenPayload, 'exp'>, ttlMinutes = 45): string {
  const full: AppealTokenPayload = {
    ...payload,
    exp: Date.now() + ttlMinutes * 60_000,
  }
  const body = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url')
  const sig = crypto.createHmac('sha256', getHmacSecret()).update(body).digest('base64url')
  return `${body}.${sig}`
}

export function verifyAppealToken(token: string | null | undefined): AppealTokenPayload | null {
  if (!token || typeof token !== 'string') return null
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [body, sig] = parts
  if (!body || !sig) return null

  const expected = crypto.createHmac('sha256', getHmacSecret()).update(body).digest('base64url')
  const sigBuf = Buffer.from(sig)
  const expBuf = Buffer.from(expected)
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as AppealTokenPayload
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null
    }
    if (!parsed.telefon) return null
    return parsed
  } catch {
    return null
  }
}

export async function resolveActiveBlacklistStatus(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAdmin: SupabaseClient<any, any, any>,
  opts: { authUserId?: string | null; telefon?: string | null },
): Promise<BlacklistStatus> {
  const uid = opts.authUserId || null
  const normTel = normalizePhone(opts.telefon)

  // 1) Pokušaj novu RPC funkciju ako je migracija primijenjena
  const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc('get_customer_blacklist_status', {
    p_uid: uid,
    p_telefon: normTel || null,
  })

  if (!rpcErr && rpcData && typeof rpcData === 'object') {
    const d = rpcData as Record<string, unknown>
    if (d.blocked === true) {
      return {
        blocked: true,
        blacklist_id: typeof d.blacklist_id === 'string' ? d.blacklist_id : null,
        nivo: normalizeBlacklistLevel(d.nivo),
        broj_prekrsaja: typeof d.broj_prekrsaja === 'number' ? d.broj_prekrsaja : 1,
        blocked_until: typeof d.blocked_until === 'string' ? d.blocked_until : null,
        razlog: typeof d.razlog === 'string' ? d.razlog : null,
        salon_id: typeof d.salon_id === 'string' ? d.salon_id : null,
        telefon: typeof d.telefon === 'string' ? d.telefon : null,
        ime: typeof d.ime === 'string' ? d.ime : null,
      }
    }
    return { blocked: false }
  }

  // 2) Fallback upit direktno nad kupci_crna_lista (radi i ako RPC još nije u bazi)
  let lookupPhone = normTel
  if (!lookupPhone && uid) {
    const { data: kn } = await supabaseAdmin
      .from('kupac_nalozi')
      .select('telefon')
      .eq('auth_user_id', uid)
      .maybeSingle()
    if (kn?.telefon) lookupPhone = normalizePhone(String(kn.telefon))
  }

  const { data: rows, error: selErr } = await supabaseAdmin
    .from('kupci_crna_lista')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200)

  if (selErr || !rows) {
    return { blocked: false }
  }

  const nowMs = Date.now()
  for (const row of rows as Array<Record<string, unknown>>) {
    const isActiveFlag = row.aktivan === undefined || row.aktivan === null ? true : Boolean(row.aktivan)
    if (!isActiveFlag) continue
    const until = typeof row.blocked_until === 'string' ? row.blocked_until : null
    if (until && new Date(until).getTime() <= nowMs) continue

    const matchUid = uid && row.auth_user_id === uid
    const matchTel = lookupPhone && normalizePhone(String(row.telefon || '')) === lookupPhone
    if (matchUid || matchTel) {
      return {
        blocked: true,
        blacklist_id: String(row.id),
        nivo: normalizeBlacklistLevel(row.nivo ?? 1),
        broj_prekrsaja: typeof row.broj_prekrsaja === 'number' ? row.broj_prekrsaja : 1,
        blocked_until: until,
        razlog: typeof row.razlog === 'string' ? row.razlog : null,
        salon_id: typeof row.salon_id === 'string' ? row.salon_id : null,
        telefon: typeof row.telefon === 'string' ? row.telefon : null,
        ime: typeof row.ime === 'string' ? row.ime : null,
      }
    }
  }

  return { blocked: false }
}

export async function fetchLatestAppeal(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAdmin: SupabaseClient<any, any, any>,
  opts: { blacklistId?: string | null; authUserId?: string | null; telefon?: string | null },
): Promise<AppealSummary | null> {
  try {
    let query = supabaseAdmin
      .from('crna_lista_zalbe')
      .select('id, status, nivo, razlog_zalbe, admin_napomena, created_at, reviewed_at')
      .order('created_at', { ascending: false })
      .limit(1)

    if (opts.blacklistId) {
      query = query.eq('blacklist_id', opts.blacklistId)
    } else if (opts.authUserId) {
      query = query.eq('auth_user_id', opts.authUserId)
    } else if (opts.telefon) {
      query = query.eq('telefon', opts.telefon)
    } else {
      return null
    }

    const { data, error } = await query
    if (error || !data || data.length === 0) return null
    return data[0] as AppealSummary
  } catch {
    return null
  }
}
