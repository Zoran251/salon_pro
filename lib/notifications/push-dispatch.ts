import type { SupabaseClient } from '@supabase/supabase-js'
import { sendPushToSubscriptions } from '@/lib/web-push/server'
import { sendMulticastNotification } from '@/lib/notifications/firebase-config'

export function normalizePhoneForMatch(phone: string | null | undefined): string {
  return String(phone || '')
    .replace(/[\s\-()]/g, '')
    .replace(/^\+/, '')
    .trim()
}

export interface ResolvedCustomer {
  clientId: string | null
  authUserId: string | null
  email: string
  ime: string
}

/**
 * Pouzdano pronalazi klijenta (salon_clients.id, auth_user_id, email, ime) za dati termin.
 * Radi i kad je termin.client_id null (npr. ručni unos po broju telefona).
 */
export async function resolveCustomerForTermin(
  db: SupabaseClient,
  termin: {
    salon_id: string
    client_id?: string | null
    ime_klijenta?: string | null
    telefon_klijenta?: string | null
  },
): Promise<ResolvedCustomer> {
  let clientId: string | null = termin.client_id || null
  let authUserId: string | null = null
  let email = ''
  let ime = String(termin.ime_klijenta || '').trim()

  if (clientId) {
    const { data: c } = await db
      .from('salon_clients')
      .select('id, auth_user_id, email, ime, telefon')
      .eq('id', clientId)
      .maybeSingle()

    if (c) {
      authUserId = typeof c.auth_user_id === 'string' ? c.auth_user_id : null
      email = typeof c.email === 'string' ? c.email.trim() : ''
      if (typeof c.ime === 'string' && c.ime.trim()) ime = c.ime.trim()
    }
  }

  const targetPhone = normalizePhoneForMatch(termin.telefon_klijenta)

  if ((!clientId || !authUserId) && targetPhone.length >= 5) {
    const { data: salonClients } = await db
      .from('salon_clients')
      .select('id, auth_user_id, email, ime, telefon')
      .eq('salon_id', termin.salon_id)
      .limit(300)

    const matched = (salonClients || []).find(
      (row) => normalizePhoneForMatch(row.telefon) === targetPhone,
    )

    if (matched) {
      if (!clientId) clientId = matched.id
      if (!authUserId && typeof matched.auth_user_id === 'string') authUserId = matched.auth_user_id
      if (!email && typeof matched.email === 'string') email = matched.email.trim()
      if (!ime && typeof matched.ime === 'string' && matched.ime.trim()) ime = matched.ime.trim()
    }
  }

  // Fallback ako kupac ima nalog povezan sa istim brojem u drugom salonu (samo za auth_user_id radi push isporuke)
  if (!authUserId && targetPhone.length >= 7) {
    const { data: linkedClients } = await db
      .from('salon_clients')
      .select('auth_user_id, telefon, email')
      .not('auth_user_id', 'is', null)
      .limit(400)

    const matchedAny = (linkedClients || []).find(
      (row) => normalizePhoneForMatch(row.telefon) === targetPhone,
    )

    if (matchedAny?.auth_user_id) {
      authUserId = String(matchedAny.auth_user_id)
      if (!email && typeof matchedAny.email === 'string') email = matchedAny.email.trim()
    }
  }

  return {
    clientId,
    authUserId,
    email,
    ime: ime || 'korisniče',
  }
}

export async function sendPushToAuthUser(
  db: SupabaseClient,
  authUserId: string,
  payload: {
    title: string
    body: string
    url?: string
    tag?: string
    fcmData?: Record<string, string>
  },
): Promise<{ webSent: number; fcmSent: number; totalSent: number }> {
  let webSent = 0
  let fcmSent = 0

  const { data: webSubs, error: webErr } = await db
    .from('device_tokens')
    .select('endpoint, auth_key, p256dh_key')
    .eq('user_id', authUserId)
    .not('endpoint', 'is', null)

  if (webErr) {
    console.warn('[push-dispatch] Čitanje web pretplata greška:', webErr.message)
  }

  const validWebSubs = (webSubs || []).filter(
    (s): s is { endpoint: string; auth_key: string; p256dh_key: string } =>
      Boolean(s.endpoint && s.auth_key && s.p256dh_key),
  )

  if (validWebSubs.length > 0) {
    const res = await sendPushToSubscriptions(
      validWebSubs,
      {
        title: payload.title,
        body: payload.body,
        url: payload.url || '/',
        ...(payload.tag ? { tag: payload.tag } : {}),
      },
      async (expiredEndpoint) => {
        await db.from('device_tokens').delete().eq('endpoint', expiredEndpoint)
      },
    )
    webSent = res.sent
  }

  // Legacy FCM fallback ako uređaj nema Web Push subscription
  const { data: fcmRows } = await db
    .from('device_tokens')
    .select('token')
    .eq('user_id', authUserId)
    .is('endpoint', null)

  const fcmTokens = (fcmRows || []).map((r) => r.token).filter(Boolean) as string[]
  if (fcmTokens.length > 0) {
    try {
      const fcmRes = await sendMulticastNotification(
        fcmTokens,
        payload.title,
        payload.body,
        payload.fcmData,
      )
      fcmSent = Number((fcmRes as { successCount?: number } | null)?.successCount || 0)
    } catch {
      // FCM nije konfigurisan ili neaktivan
    }
  }

  return { webSent, fcmSent, totalSent: webSent + fcmSent }
}

export async function sendPushToSalonOwner(
  db: SupabaseClient,
  salonId: string,
  payload: {
    title: string
    body: string
    url?: string
    tag?: string
    fcmData?: Record<string, string>
  },
): Promise<{ webSent: number; fcmSent: number; totalSent: number }> {
  let webSent = 0
  let fcmSent = 0

  const { data: webRows } = await db
    .from('device_tokens')
    .select('endpoint, auth_key, p256dh_key')
    .or(`salon_id.eq.${salonId},user_id.eq.${salonId}`)
    .not('endpoint', 'is', null)

  const dedupMap = new Map<string, { endpoint: string; auth_key: string; p256dh_key: string }>()
  for (const row of webRows || []) {
    if (row.endpoint && row.auth_key && row.p256dh_key && !dedupMap.has(row.endpoint)) {
      dedupMap.set(row.endpoint, {
        endpoint: row.endpoint,
        auth_key: row.auth_key,
        p256dh_key: row.p256dh_key,
      })
    }
  }

  const validWebSubs = [...dedupMap.values()]
  if (validWebSubs.length > 0) {
    const res = await sendPushToSubscriptions(
      validWebSubs,
      {
        title: payload.title,
        body: payload.body,
        url: payload.url || '/dashboard',
        ...(payload.tag ? { tag: payload.tag } : {}),
      },
      async (expiredEndpoint) => {
        await db.from('device_tokens').delete().eq('endpoint', expiredEndpoint)
      },
    )
    webSent = res.sent
  }

  const { data: fcmRows } = await db
    .from('device_tokens')
    .select('token')
    .or(`salon_id.eq.${salonId},user_id.eq.${salonId}`)
    .is('endpoint', null)

  const fcmTokens = [...new Set((fcmRows || []).map((r) => r.token).filter(Boolean) as string[])]
  if (fcmTokens.length > 0) {
    try {
      const fcmRes = await sendMulticastNotification(
        fcmTokens,
        payload.title,
        payload.body,
        payload.fcmData,
      )
      fcmSent = Number((fcmRes as { successCount?: number } | null)?.successCount || 0)
    } catch {
      // FCM nije konfigurisan ili neaktivan
    }
  }

  return { webSent, fcmSent, totalSent: webSent + fcmSent }
}
