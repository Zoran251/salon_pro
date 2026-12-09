import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { sendTransactionalEmail } from '@/lib/email/salon-admin-notify'
import { getPublicSupabaseEnv } from '@/lib/env-supabase'
import { rateLimitByIp } from '@/lib/rate-limit'
import { SUPABASE_PUBLIC_ENV_MISSING } from '@/lib/supabase-service-role-hint'
import { getAppRole } from '@/lib/user-role'
import { formatDatumVrijemeBelgrad } from '@/lib/termin-belgrade-vreme'
import { getServerSupabaseClient, hasServiceRoleKey } from '@/lib/server-supabase'
import { resolveCustomerForTermin, sendPushToAuthUser } from '@/lib/notifications/push-dispatch'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function getAnonClient() {
  const { url: supabaseUrl, anonKey: supabaseAnonKey, ok } = getPublicSupabaseEnv()
  if (!ok) return null
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

function getUserClient(authToken: string) {
  const { url: supabaseUrl, anonKey: supabaseAnonKey, ok } = getPublicSupabaseEnv()
  if (!ok) return null
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${authToken}` } },
  })
}

function getAuthToken(request: Request): string | null {
  const authHeader = request.headers.get('authorization')
  if (authHeader?.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim()
    if (token) return token
  }
  return null
}

/** Posle potvrde termina u dashboardu — šalje korisniku push notifikaciju (uvijek) i mejl (ako postoji email). */
export async function POST(request: Request) {
  const rl = rateLimitByIp(request, 'salon-notify-customer-confirm', { maxRequests: 40, windowMs: 60_000 })
  if (!rl.ok) {
    return NextResponse.json({ error: 'Previše zahteva. Pokušajte za minut.' }, { status: 429 })
  }

  const { ok: envOk } = getPublicSupabaseEnv()
  if (!envOk) {
    return NextResponse.json({ error: SUPABASE_PUBLIC_ENV_MISSING }, { status: 500 })
  }

  const token = getAuthToken(request)
  if (!token) {
    return NextResponse.json({ error: 'Nedostaje Authorization: Bearer token.' }, { status: 401 })
  }

  const anon = getAnonClient()
  if (!anon) {
    return NextResponse.json({ error: SUPABASE_PUBLIC_ENV_MISSING }, { status: 500 })
  }

  const { data: userData, error: userErr } = await anon.auth.getUser(token)
  const user = userData.user
  if (userErr || !user) {
    return NextResponse.json({ error: 'Nevažeća sesija.' }, { status: 401 })
  }
  if (getAppRole(user) === 'customer') {
    return NextResponse.json({ error: 'Samo nalog salona može poslati ovo obaveštenje.' }, { status: 403 })
  }

  let body: { termin_id?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'JSON telo nije važeće.' }, { status: 400 })
  }

  const terminId = typeof body.termin_id === 'string' ? body.termin_id.trim() : ''
  if (!terminId || !UUID_RE.test(terminId)) {
    return NextResponse.json({ error: 'Neispravan termin_id.' }, { status: 400 })
  }

  const userClient = getUserClient(token)
  if (!userClient) {
    return NextResponse.json({ error: SUPABASE_PUBLIC_ENV_MISSING }, { status: 500 })
  }
  const db = hasServiceRoleKey() ? getServerSupabaseClient() || userClient : userClient

  // Pronađi salon u vlasništvu prijavljenog korisnika (id ili fallback po emailu)
  let { data: salonRow } = await db
    .from('saloni')
    .select('id, naziv, slug')
    .eq('id', user.id)
    .maybeSingle()

  if (!salonRow && user.email) {
    const byEmail = await db
      .from('saloni')
      .select('id, naziv, slug')
      .eq('email', user.email)
      .maybeSingle()
    salonRow = byEmail.data
  }

  if (!salonRow) {
    return NextResponse.json({ error: 'Salon nije pronađen za vaš nalog.' }, { status: 403 })
  }

  const salonId = salonRow.id
  const salonNaziv = salonRow.naziv ? String(salonRow.naziv) : 'Salon'
  const salonSlug = salonRow.slug ? String(salonRow.slug) : salonId

  const { data: termin, error: tErr } = await db
    .from('termini')
    .select('id, salon_id, status, datum_vrijeme, ime_klijenta, telefon_klijenta, client_id, usluga_id')
    .eq('id', terminId)
    .eq('salon_id', salonId)
    .maybeSingle()

  if (tErr) {
    return NextResponse.json({ error: tErr.message }, { status: 500 })
  }
  if (!termin) {
    return NextResponse.json({ error: 'Termin nije pronađen.' }, { status: 404 })
  }
  if (termin.status !== 'potvrđen') {
    return NextResponse.json(
      {
        error:
          'Termin još nije označen kao potvrđen u bazi. Osvežite stranicu i pokušajte ponovo, ili potvrdite termin pa ponovo pošaljite obaveštenje.',
      },
      { status: 409 },
    )
  }

  const customer = await resolveCustomerForTermin(db, {
    salon_id: salonId,
    client_id: termin.client_id,
    ime_klijenta: termin.ime_klijenta,
    telefon_klijenta: termin.telefon_klijenta,
  })

  let uslugaNaziv = ''
  if (termin.usluga_id) {
    const { data: u } = await db
      .from('usluge')
      .select('naziv')
      .eq('id', String(termin.usluga_id))
      .eq('salon_id', salonId)
      .maybeSingle()
    if (u?.naziv) uslugaNaziv = String(u.naziv)
  }

  const when = formatDatumVrijemeBelgrad(termin.datum_vrijeme as string)
  const upozorenjeCrnaLista =
    'Vaš termin je potvrđen, ukoliko trebate izmjeniti nešto uradite to najkasnije 6h prije termina.'

  // 1) Push notifikacija klijentu (Web Push + FCM fallback), nezavisno od mejla
  let pushSent = 0
  if (customer.authUserId) {
    try {
      const pushRes = await sendPushToAuthUser(db, customer.authUserId, {
        title: `Termin potvrđen — ${salonNaziv}`,
        body: `${uslugaNaziv ? `${uslugaNaziv} (${when}) — ` : `${when} — `}${upozorenjeCrnaLista}`,
        url: `/salon/${salonSlug}`,
        tag: `termin-potvrda-${termin.id}`,
        fcmData: {
          type: 'appointment_confirmed',
          salon_id: salonId,
          termin_id: termin.id,
        },
      })
      pushSent = pushRes.totalSent
    } catch (pushErr) {
      console.error('[notify-customer] Push error:', pushErr instanceof Error ? pushErr.message : pushErr)
    }
  }

  // 2) Osiguraj in-app notifikaciju ukoliko nije već kreirana DB triggerom
  if (customer.clientId) {
    try {
      const { data: existingNotif } = await db
        .from('notifications')
        .select('id')
        .eq('appointment_id', termin.id)
        .eq('tip', 'appointment_confirmed')
        .limit(1)
        .maybeSingle()

      if (!existingNotif) {
        await db.from('notifications').insert({
          salon_id: salonId,
          client_id: customer.clientId,
          tip: 'appointment_confirmed',
          title: `Termin je potvrđen — ${salonNaziv}`,
          body: `${uslugaNaziv ? `${uslugaNaziv} (${when}) — ` : `${when} — `}${upozorenjeCrnaLista}`,
          appointment_id: termin.id,
        })
      }
    } catch {
      // silent
    }
  }

  // 3) Transakcijski mejl ako kupac ima validan email (greška mejla ne blokira push)
  const customerEmail = customer.email
  let emailSent = false
  let emailSkipped = false
  let emailError: string | undefined

  if (customerEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
    const text = [
      `Poštovani/a ${customer.ime},`,
      '',
      `Salon "${salonNaziv}" je potvrdio vaš termin.`,
      '',
      ...(uslugaNaziv ? [`Usluga: ${uslugaNaziv}`] : []),
      `Datum i vreme: ${when}`,
      '',
      upozorenjeCrnaLista,
      '',
      '— SalonPro',
    ].join('\n')

    const r = await sendTransactionalEmail({
      to: customerEmail,
      subject: `Potvrđen termin — ${salonNaziv}`,
      text,
    })
    emailSent = Boolean(r.ok && !r.skipped)
    emailSkipped = Boolean(r.skipped)
    if (!r.ok && !r.skipped) {
      emailError = r.error || 'Slanje mejla nije uspelo.'
    }
  } else {
    emailSkipped = true
  }

  return NextResponse.json({
    ok: true,
    pushSent,
    emailSent,
    emailSkipped,
    ...(emailError ? { emailError } : {}),
  })
}
