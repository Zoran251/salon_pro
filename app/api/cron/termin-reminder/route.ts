import crypto from 'node:crypto'
import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getPublicSupabaseEnv } from '@/lib/env-supabase'
import { getServerSupabaseClient, hasServiceRoleKey } from '@/lib/server-supabase'
import { rateLimitByIp } from '@/lib/rate-limit'
import { SUPABASE_SERVICE_ROLE_MISSING } from '@/lib/supabase-service-role-hint'
import { formatDatumVrijemeBelgrad, formatVremeBelgrad } from '@/lib/termin-belgrade-vreme'
import {
  resolveCustomerForTermin,
  sendPushToAuthUser,
  sendPushToSalonOwner,
} from '@/lib/notifications/push-dispatch'

export const dynamic = 'force-dynamic'

type ReminderKind = '24h' | '1h'

interface TerminCandidate {
  id: string
  datum_vrijeme: string
  status: string | null
  ime_klijenta: string | null
  telefon_klijenta: string | null
  client_id: string | null
  salon_id: string
  usluga_id: string | null
  podsjetnik_poslan?: boolean | null
  podsjetnik_24h_poslan?: boolean | null
  podsjetnik_1h_poslan?: boolean | null
}

function timingSafeEquals(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest()
  const hashB = crypto.createHash('sha256').update(b).digest()
  return crypto.timingSafeEqual(hashA, hashB)
}

function verifyCronAuth(request: Request): { ok: true } | { ok: false; status: number; error: string } {
  const secret = process.env.CRON_SECRET?.trim() || ''
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      return { ok: false, status: 503, error: 'CRON_SECRET nije podešen na serveru.' }
    }
    return { ok: true }
  }

  const requestUrl = new URL(request.url)
  const authHeader = request.headers.get('authorization') || ''
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  const keyParam = (requestUrl.searchParams.get('key') || '').trim()

  if (
    (bearerToken && timingSafeEquals(bearerToken, secret)) ||
    (keyParam && timingSafeEquals(keyParam, secret))
  ) {
    return { ok: true }
  }

  return { ok: false, status: 401, error: 'Unauthorized' }
}

async function fetchCandidates(
  srv: SupabaseClient,
  fromIso: string,
  toIso: string,
): Promise<{ rows: TerminCandidate[]; hasFlagColumns: boolean; hasLegacyFlagColumn: boolean; error?: string }> {
  // 1) Pokušaj sa novim kolonama (24h + 1h + legacy)
  const full = await srv
    .from('termini')
    .select(
      'id, datum_vrijeme, status, ime_klijenta, telefon_klijenta, client_id, salon_id, usluga_id, podsjetnik_poslan, podsjetnik_24h_poslan, podsjetnik_1h_poslan',
    )
    .eq('status', 'potvrđen')
    .gte('datum_vrijeme', fromIso)
    .lt('datum_vrijeme', toIso)
    .limit(100)

  if (!full.error) {
    return {
      rows: (full.data || []) as TerminCandidate[],
      hasFlagColumns: true,
      hasLegacyFlagColumn: true,
    }
  }

  // 2) Fallback ako postoji samo stara podsjetnik_poslan kolona
  if (/podsjetnik_24h_poslan|podsjetnik_1h_poslan/i.test(full.error.message)) {
    const legacy = await srv
      .from('termini')
      .select('id, datum_vrijeme, status, ime_klijenta, telefon_klijenta, client_id, salon_id, usluga_id, podsjetnik_poslan')
      .eq('status', 'potvrđen')
      .gte('datum_vrijeme', fromIso)
      .lt('datum_vrijeme', toIso)
      .limit(100)

    if (!legacy.error) {
      return {
        rows: (legacy.data || []) as TerminCandidate[],
        hasFlagColumns: false,
        hasLegacyFlagColumn: true,
      }
    }
  }

  // 3) Fallback ako podsjetnik_* kolone uopšte još nisu dodate u bazu
  if (/podsjetnik_/i.test(full.error.message)) {
    const base = await srv
      .from('termini')
      .select('id, datum_vrijeme, status, ime_klijenta, telefon_klijenta, client_id, salon_id, usluga_id')
      .eq('status', 'potvrđen')
      .gte('datum_vrijeme', fromIso)
      .lt('datum_vrijeme', toIso)
      .limit(100)

    if (!base.error) {
      return {
        rows: (base.data || []) as TerminCandidate[],
        hasFlagColumns: false,
        hasLegacyFlagColumn: false,
      }
    }
    return { rows: [], hasFlagColumns: false, hasLegacyFlagColumn: false, error: base.error.message }
  }

  return { rows: [], hasFlagColumns: false, hasLegacyFlagColumn: false, error: full.error.message }
}

async function insertCustomerReminderNotification(
  srv: SupabaseClient,
  params: {
    salonId: string
    clientId: string
    appointmentId: string
    kind: ReminderKind
    title: string
    body: string
  },
) {
  const primaryTip = params.kind === '24h' ? 'appointment_reminder_24h' : 'appointment_reminder_1h'
  const { error } = await srv.from('notifications').insert({
    salon_id: params.salonId,
    client_id: params.clientId,
    tip: primaryTip,
    title: params.title,
    body: params.body,
    appointment_id: params.appointmentId,
  })

  if (!error) return

  // Ako DB check constraint još nije proširen na reminder tipove, sačuvaj pod 'appointment_updated'
  if (/notifications_tip_check|23514|check constraint/i.test(error.message)) {
    await srv.from('notifications').insert({
      salon_id: params.salonId,
      client_id: params.clientId,
      tip: 'appointment_updated',
      title: params.title,
      body: params.body,
      appointment_id: params.appointmentId,
    })
  }
}

export async function GET(request: Request) {
  const rl = rateLimitByIp(request, 'cron-termin-reminder', { maxRequests: 120, windowMs: 60_000 })
  if (!rl.ok) {
    return NextResponse.json({ error: 'Previše zahtjeva.' }, { status: 429 })
  }

  const auth = verifyCronAuth(request)
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  const { ok: pubOk } = getPublicSupabaseEnv()
  if (!pubOk) return NextResponse.json({ error: 'Supabase env nedostaje.' }, { status: 500 })

  if (!hasServiceRoleKey()) {
    return NextResponse.json({ error: SUPABASE_SERVICE_ROLE_MISSING }, { status: 503 })
  }

  const srv = getServerSupabaseClient()
  if (!srv) return NextResponse.json({ error: 'Server client nije dostupan.' }, { status: 503 })

  const now = Date.now()

  // Prozor za 24h podsjetnik: termini koji počinju za 22h - 26h (toleriše 15min do 1h cron interval bez propuštanja)
  const from24h = new Date(now + 22 * 60 * 60 * 1000).toISOString()
  const to24h = new Date(now + 26 * 60 * 60 * 1000).toISOString()

  // Prozor za 1h podsjetnik: termini koji počinju za 20min - 95min
  const from1h = new Date(now + 20 * 60 * 1000).toISOString()
  const to1h = new Date(now + 95 * 60 * 1000).toISOString()

  const [res24h, res1h] = await Promise.all([
    fetchCandidates(srv, from24h, to24h),
    fetchCandidates(srv, from1h, to1h),
  ])

  if (res24h.error && res1h.error) {
    console.error('[cron-termin-reminder] Greška upita:', res24h.error, res1h.error)
    return NextResponse.json({ error: res24h.error || res1h.error }, { status: 500 })
  }

  const allCandidateIds = [...new Set([...res24h.rows, ...res1h.rows].map((t) => t.id))]

  const sent24hIds = new Set<string>()
  const sent1hIds = new Set<string>()

  if (allCandidateIds.length > 0) {
    const [{ data: existingNotifs }, { data: existingSalonNotifs }] = await Promise.all([
      srv
        .from('notifications')
        .select('appointment_id, tip, title')
        .in('appointment_id', allCandidateIds),
      srv
        .from('salon_notifications')
        .select('appointment_id, tip')
        .in('appointment_id', allCandidateIds)
        .in('tip', ['appointment_reminder_24h', 'appointment_reminder_1h']),
    ])

    for (const n of existingNotifs || []) {
      const aid = typeof n.appointment_id === 'string' ? n.appointment_id : ''
      if (!aid) continue
      const tip = String(n.tip || '')
      const title = String(n.title || '')
      if (tip === 'appointment_reminder_24h' || (tip === 'appointment_updated' && title.startsWith('Podsjetnik (24h)'))) {
        sent24hIds.add(aid)
      }
      if (
        tip === 'appointment_reminder_1h' ||
        tip === 'appointment_reminder' ||
        (tip === 'appointment_updated' && title.startsWith('Podsjetnik (1h)'))
      ) {
        sent1hIds.add(aid)
      }
    }

    for (const sn of existingSalonNotifs || []) {
      const aid = typeof sn.appointment_id === 'string' ? sn.appointment_id : ''
      if (!aid) continue
      if (sn.tip === 'appointment_reminder_24h') sent24hIds.add(aid)
      if (sn.tip === 'appointment_reminder_1h') sent1hIds.add(aid)
    }
  }

  // Keš za salone i usluge u okviru istog izvršavanja
  const salonCache = new Map<string, { naziv: string; slug: string }>()
  const uslugaCache = new Map<string, string>()

  async function getSalonMeta(salonId: string) {
    const cached = salonCache.get(salonId)
    if (cached) return cached
    const { data } = await srv!.from('saloni').select('naziv, slug').eq('id', salonId).maybeSingle()
    const meta = {
      naziv: data?.naziv ? String(data.naziv) : 'Salon',
      slug: data?.slug ? String(data.slug) : salonId,
    }
    salonCache.set(salonId, meta)
    return meta
  }

  async function getUslugaName(uslugaId: string | null, salonId: string) {
    if (!uslugaId) return ''
    const key = `${salonId}:${uslugaId}`
    if (uslugaCache.has(key)) return uslugaCache.get(key) || ''
    const { data } = await srv!
      .from('usluge')
      .select('naziv')
      .eq('id', uslugaId)
      .eq('salon_id', salonId)
      .maybeSingle()
    const name = data?.naziv ? String(data.naziv) : ''
    uslugaCache.set(key, name)
    return name
  }

  async function processReminderBatch(
    rows: TerminCandidate[],
    kind: ReminderKind,
    hasFlagColumns: boolean,
    hasLegacyFlagColumn: boolean,
  ) {
    let sentPushCount = 0
    let processedCount = 0
    let skippedAlreadySent = 0

    for (const termin of rows) {
      const alreadyByFlag =
        kind === '24h'
          ? Boolean(termin.podsjetnik_24h_poslan)
          : Boolean(termin.podsjetnik_1h_poslan || termin.podsjetnik_poslan)
      const alreadyByNotif = kind === '24h' ? sent24hIds.has(termin.id) : sent1hIds.has(termin.id)

      if (alreadyByFlag || alreadyByNotif) {
        skippedAlreadySent++
        continue
      }

      try {
        const [salonMeta, uslugaNaziv, customer] = await Promise.all([
          getSalonMeta(termin.salon_id),
          getUslugaName(termin.usluga_id, termin.salon_id),
          resolveCustomerForTermin(srv!, {
            salon_id: termin.salon_id,
            client_id: termin.client_id,
            ime_klijenta: termin.ime_klijenta,
            telefon_klijenta: termin.telefon_klijenta,
          }),
        ])

        const whenTime = formatVremeBelgrad(termin.datum_vrijeme)
        const whenFull = formatDatumVrijemeBelgrad(termin.datum_vrijeme)

        const title =
          kind === '24h'
            ? `Podsjetnik (24h) — ${salonMeta.naziv}`
            : `Podsjetnik (1h) — ${salonMeta.naziv}`

        const body =
          kind === '24h'
            ? `Sutra u ${whenTime} imate zakazan termin${uslugaNaziv ? ` (${uslugaNaziv})` : ''} u salonu ${salonMeta.naziv}.`
            : `Vaš termin${uslugaNaziv ? ` (${uslugaNaziv})` : ''} počinje za oko 1 sat (u ${whenTime}). Hvala vam što koristite naše usluge.`

        // 1) Upis u deduplikacione tabele i in-app inbox prije slanja push-a
        if (customer.clientId) {
          await insertCustomerReminderNotification(srv!, {
            salonId: termin.salon_id,
            clientId: customer.clientId,
            appointmentId: termin.id,
            kind,
            title,
            body,
          })
        }

        if (kind === '24h') {
          sent24hIds.add(termin.id)
        } else {
          sent1hIds.add(termin.id)
        }

        // Dodatni zapis u salon_notifications za 1h podsjetnik i kao deduplikacija kad client_id ne postoji
        if (kind === '1h' || !customer.clientId) {
          await srv!.from('salon_notifications').insert({
            salon_id: termin.salon_id,
            tip: kind === '24h' ? 'appointment_reminder_24h' : 'appointment_reminder_1h',
            title: kind === '24h' ? `Podsjetnik (24h) — ${customer.ime}` : `Podsjetnik za 1h — ${customer.ime}`,
            body: `${uslugaNaziv ? `${uslugaNaziv} — ` : ''}${whenFull}`,
            appointment_id: termin.id,
          })
        }

        if (hasFlagColumns) {
          await srv!
            .from('termini')
            .update(
              kind === '24h'
                ? { podsjetnik_24h_poslan: true }
                : { podsjetnik_1h_poslan: true, podsjetnik_poslan: true },
            )
            .eq('id', termin.id)
        } else if (hasLegacyFlagColumn && kind === '1h') {
          await srv!.from('termini').update({ podsjetnik_poslan: true }).eq('id', termin.id)
        }

        // 2) Web Push / FCM klijentu
        if (customer.authUserId) {
          const pushRes = await sendPushToAuthUser(srv!, customer.authUserId, {
            title,
            body,
            url: `/salon/${salonMeta.slug}`,
            tag: `termin-podsjetnik-${kind}-${termin.id}`,
            fcmData: {
              type: kind === '24h' ? 'appointment_reminder_24h' : 'appointment_reminder_1h',
              salon_id: termin.salon_id,
              termin_id: termin.id,
            },
          })
          sentPushCount += pushRes.totalSent
        }

        // 3) Kod 1h podsjetnika obavijesti i vlasnika salona
        if (kind === '1h') {
          await sendPushToSalonOwner(srv!, termin.salon_id, {
            title: `Podsjetnik za 1h — ${customer.ime}`,
            body: `${uslugaNaziv ? `${uslugaNaziv} u ${whenTime}` : `Termin u ${whenTime}`} (${customer.ime})`,
            url: '/dashboard',
            tag: `salon-podsjetnik-1h-${termin.id}`,
            fcmData: {
              type: 'appointment_reminder_1h',
              salon_id: termin.salon_id,
              termin_id: termin.id,
            },
          })
        }

        processedCount++
      } catch (err) {
        console.error(`[cron-termin-reminder] Greška (${kind}) za termin ${termin.id}:`, err)
      }
    }

    return {
      checked: rows.length,
      processed: processedCount,
      sent: sentPushCount,
      skippedAlreadySent,
    }
  }

  const [summary24h, summary1h] = await Promise.all([
    processReminderBatch(res24h.rows, '24h', res24h.hasFlagColumns, res24h.hasLegacyFlagColumn),
    processReminderBatch(res1h.rows, '1h', res1h.hasFlagColumns, res1h.hasLegacyFlagColumn),
  ])

  return NextResponse.json({
    ok: true,
    window24h: summary24h,
    window1h: summary1h,
    totalSent: summary24h.sent + summary1h.sent,
  })
}
