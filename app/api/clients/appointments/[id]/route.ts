import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { sendSalonAdminEmail } from '@/lib/email/salon-admin-notify'
import { ensureSalonClientForCustomer } from '@/lib/ensure-customer-salon-client'
import { getPublicSupabaseEnv } from '@/lib/env-supabase'
import { SUPABASE_PUBLIC_ENV_MISSING } from '@/lib/supabase-service-role-hint'
import { getServerSupabaseClient, hasServiceRoleKey } from '@/lib/server-supabase'
import { formatDatumVrijemeBelgrad, naivniBelgradDatumVremeUUtcIso } from '@/lib/termin-belgrade-vreme'
import { computeNextStrikeDates, normalizePhone, resolveActiveBlacklistStatus } from '@/lib/blacklist'
import { checkEmployeeShiftAndBreak } from '@/lib/zaposleni-schedule'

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

function classifyTerminPoslovnaGreška(msg: string): 'radno' | 'van_smjene' | 'pauza' | 'preklapanje' | null {
  if (/PAUZA_ZAPOSLENI/i.test(msg)) return 'pauza'
  if (/RADNO_VREME_ZAPOSLENI/i.test(msg)) return 'van_smjene'
  if (/RADNO_VREME/i.test(msg)) return 'radno'
  if (/SLOT_ZAUZET/i.test(msg)) return 'preklapanje'
  return null
}

function getAuthToken(request: Request): string | null {
  const authHeader = request.headers.get('authorization')
  if (authHeader?.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim()
    if (token) return token
  }
  const { searchParams } = new URL(request.url)
  return searchParams.get('auth_token')
}

const MINUTES_WARN = 180
const MINUTES_BLACKLIST = 30

function minutesUntilStart(iso: string): number {
  const start = new Date(iso).getTime()
  return (start - Date.now()) / 60_000
}

function isMissingRpcFunction(message: string): boolean {
  return /function .* does not exist|Could not find the function/i.test(message)
}

type RouteCtx = { params: Promise<{ id: string }> }

/** Otkazivanje termina od strane kupca (bez posledica ≥3h, upozorenje <3h, crna lista za ponavljanje ili ≤30 min). */
export async function DELETE(request: Request, context: RouteCtx) {
  try {
    const { ok: envOk } = getPublicSupabaseEnv()
    if (!envOk) {
      return NextResponse.json({ error: SUPABASE_PUBLIC_ENV_MISSING }, { status: 500 })
    }

    const terminId = (await context.params).id
    if (!terminId) {
      return NextResponse.json({ error: 'Nedostaje id termina.' }, { status: 400 })
    }

    const authToken = getAuthToken(request)
    const url = new URL(request.url)
    const salonId = url.searchParams.get('salon_id')
    if (!authToken || !salonId) {
      return NextResponse.json({ error: 'Nedostaju auth token ili salon_id.' }, { status: 400 })
    }

    const anonClient = getAnonClient()
    if (!anonClient) {
      return NextResponse.json({ error: SUPABASE_PUBLIC_ENV_MISSING }, { status: 500 })
    }

    const { data: userData, error: userError } = await anonClient.auth.getUser(authToken)
    if (userError || !userData.user) {
      return NextResponse.json({ error: 'Nevažeća sesija.' }, { status: 401 })
    }

    const userClient = getUserClient(authToken)
    if (!userClient) {
      return NextResponse.json({ error: SUPABASE_PUBLIC_ENV_MISSING }, { status: 500 })
    }

    const ensured = await ensureSalonClientForCustomer(userClient, salonId, userData.user)
    if (!ensured.ok) {
      return NextResponse.json({ error: ensured.error }, { status: ensured.status })
    }
    const clientData = ensured.client

    const { data: cancelledRaw, error: cancelRpcError } = await userClient.rpc('cancel_customer_appointment', {
      p_termin_id: terminId,
      p_salon_id: salonId,
    })

    if (cancelRpcError) {
      if (!isMissingRpcFunction(cancelRpcError.message)) {
        const status = /nije pronađen|nije povezan|ne pripada/i.test(cancelRpcError.message) ? 404 : 500
        return NextResponse.json({ error: cancelRpcError.message }, { status })
      }
    }

    const cancelled = !cancelRpcError
      ? (cancelledRaw as {
          success?: boolean
          tier?: string | null
          status?: string | null
          datum_vrijeme?: string | null
          nivo?: number | null
          blocked_until?: string | null
          message?: string | null
        } | null)
      : null

    if (cancelled?.status === 'already_cancelled' || cancelled?.tier === 'already_cancelled') {
      return NextResponse.json({ success: true, tier: 'already_cancelled', message: 'Termin je već otkazan.' })
    }

    const service = getServerSupabaseClient()
    if (!service) {
      return NextResponse.json({ error: 'Server nije konfigurisan.' }, { status: 500 })
    }

    let datumVrijeme = typeof cancelled?.datum_vrijeme === 'string' ? cancelled.datum_vrijeme : ''
    let tier: 'no_penalty' | 'late_warning' | 'blacklist' = 'no_penalty'
    let rpcHandled = false
    let customMessage: string | null = null

    if (cancelled && cancelled.tier) {
      rpcHandled = true
      tier =
        cancelled.tier === 'blacklist' || cancelled.tier === 'blacklist_repeat'
          ? 'blacklist'
          : cancelled.tier === 'late_warning'
            ? 'late_warning'
            : 'no_penalty'
      customMessage = cancelled.message ?? null
      if (!datumVrijeme) {
        const { data: tRow } = await service
          .from('termini')
          .select('datum_vrijeme')
          .eq('id', terminId)
          .maybeSingle()
        datumVrijeme = (tRow?.datum_vrijeme as string) || new Date().toISOString()
      }
    } else {
      const { data: termin, error: terminError } = await service
        .from('termini')
        .select('id, salon_id, client_id, datum_vrijeme, status')
        .eq('id', terminId)
        .maybeSingle()

      if (terminError) return NextResponse.json({ error: terminError.message }, { status: 500 })
      if (!termin || termin.salon_id !== salonId || termin.client_id !== clientData.id) {
        return NextResponse.json({ error: 'Termin nije pronađen.' }, { status: 404 })
      }
      if (termin.status === 'otkazan') {
        return NextResponse.json({ success: true, tier: 'already_cancelled', message: 'Termin je već otkazan.' })
      }
      datumVrijeme = termin.datum_vrijeme as string
    }

    if (!rpcHandled) {
      const minutesBefore = minutesUntilStart(datumVrijeme)

      if (minutesBefore <= MINUTES_BLACKLIST) {
        tier = 'blacklist'
      } else if (minutesBefore < MINUTES_WARN) {
        tier = 'late_warning'
      }

      if (tier === 'blacklist' && !hasServiceRoleKey()) {
        return NextResponse.json(
          {
            error:
              'Kasno otkazivanje zahteva administratorski ključ na serveru (SUPABASE_SERVICE_ROLE_SECRET). Kontaktirajte podršku.',
          },
          { status: 503 }
        )
      }

      await service.from('termini').update({ status: 'otkazan' }).eq('id', terminId)

      if (tier === 'blacklist') {
        const normTel = normalizePhone(clientData.telefon)
        const { data: existingRows } = await service
          .from('kupci_crna_lista')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200)

        const existing = (existingRows || []).find(
          (r: Record<string, unknown>) =>
            r.auth_user_id === userData.user.id ||
            (normTel && normalizePhone(String(r.telefon || '')) === normTel),
        ) as Record<string, unknown> | undefined

        const prevCount = existing ? Number(existing.broj_prekrsaja ?? 1) : 0
        const strike = computeNextStrikeDates(prevCount)

        const { error: blErr } = existing
          ? await service
              .from('kupci_crna_lista')
              .update({
                auth_user_id: existing.auth_user_id ?? userData.user.id,
                telefon: clientData.telefon,
                ime: clientData.ime,
                razlog: 'kasno_otkazivanje',
                minuta_pre_otkazivanja: Math.round(minutesBefore * 10) / 10,
                salon_id: salonId,
                termin_id: terminId,
                nivo: strike.nivo,
                broj_prekrsaja: strike.broj_prekrsaja,
                blocked_until: strike.blocked_until,
                aktivan: true,
                created_at: new Date().toISOString(),
              })
              .eq('id', String(existing.id))
          : await service.from('kupci_crna_lista').insert({
              auth_user_id: userData.user.id,
              telefon: clientData.telefon,
              ime: clientData.ime,
              razlog: 'kasno_otkazivanje',
              minuta_pre_otkazivanja: Math.round(minutesBefore * 10) / 10,
              salon_id: salonId,
              termin_id: terminId,
              nivo: strike.nivo,
              broj_prekrsaja: strike.broj_prekrsaja,
              blocked_until: strike.blocked_until,
              aktivan: true,
            })

        if (blErr) {
          return NextResponse.json(
            { error: `Termin je otkazan, ali zapis u crnoj listi nije uspeo: ${blErr.message}` },
            { status: 500 }
          )
        }
      }
    }

    const blacklistStatus =
      tier === 'blacklist'
        ? await resolveActiveBlacklistStatus(service, {
            authUserId: userData.user.id,
            telefon: clientData.telefon,
          })
        : null

    const warningEmoji = tier === 'blacklist' ? '🚨' : tier === 'late_warning' ? '⚠️' : '❌'
    const adminPoruka = `${warningEmoji} TERMIN OTKAZAN\n\nKlijent: ${clientData.ime}\nVreme: ${formatDatumVrijemeBelgrad(datumVrijeme)}\nTip: ${tier}\n\nProverite dashboard!`
    const emailPredmet =
      tier === 'blacklist'
        ? 'SalonPro: hitno — termin otkazan (kasno otkazivanje)'
        : tier === 'late_warning'
          ? 'SalonPro: termin otkazan — upozorenje'
          : 'SalonPro: termin otkazan'

    // 📧 E-mail salona (Resend) — primarni kanal dok WhatsApp nije aktivan
    try {
      void sendSalonAdminEmail({ subject: emailPredmet, text: adminPoruka }).catch((err) => {
        console.error('[appointments] Email cancellation notification failed:', err)
      })
    } catch (emailErr) {
      console.error('[appointments] Cancellation email error:', emailErr)
    }

    // 🔔 WhatsApp (Twilio) — kada budu podešeni ključevi i broj
    try {
      const adminPhone = process.env.SALON_ADMIN_WHATSAPP_NUMBER
      if (adminPhone && process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
        const { sendNotificationToUser } = await import('@/lib/whatsapp/twilio-config')
        await sendNotificationToUser(adminPhone, adminPoruka, true).catch((err) => {
          console.error('[appointments] WhatsApp cancellation notification failed:', err)
        })
      }
    } catch (notifErr) {
      console.error('[appointments] Cancellation notification error:', notifErr)
    }

    const blacklistLevelText =
      blacklistStatus?.nivo === 3
        ? 'Termin je otkazan kasno (3. prekršaj). Nalog je trajno blokiran. Možete podnijeti žalbu administratoru.'
        : blacklistStatus?.nivo === 2
          ? 'Termin je otkazan kasno (2. prekršaj). Nalog je blokiran na 1 mjesec. Možete podnijeti žalbu administratoru.'
          : 'Termin je otkazan kasno (1. prekršaj). Nalog je blokiran na 7 dana. Možete podnijeti žalbu administratoru.'

    const messages: Record<string, string> = {
      no_penalty:
        'Termin je otkazan. Hvala što ste nas obavestili na vreme.',
      late_warning:
        'Termin je otkazan manje od 3 sata pre početka. Ovo je upozorenje: ako još jednom otkažete kasno, nalog može biti blokiran.',
      blacklist: customMessage || blacklistLevelText,
    }

    return NextResponse.json({
      success: true,
      tier,
      blacklist_status: blacklistStatus,
      message: messages[tier] ?? 'Termin je otkazan.',
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Greška servera.'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

/** Izmena datuma/vremena, usluge ili napomene (samo ako je preostalo više od 30 min do termina). */
export async function PATCH(request: Request, context: RouteCtx) {
  try {
    const { ok: envOk } = getPublicSupabaseEnv()
    if (!envOk) {
      return NextResponse.json({ error: SUPABASE_PUBLIC_ENV_MISSING }, { status: 500 })
    }

    const terminId = (await context.params).id
    if (!terminId) {
      return NextResponse.json({ error: 'Nedostaje id termina.' }, { status: 400 })
    }

    const authToken = getAuthToken(request)
    const url = new URL(request.url)
    const salonId = url.searchParams.get('salon_id')
    if (!authToken || !salonId) {
      return NextResponse.json({ error: 'Nedostaju auth token ili salon_id.' }, { status: 400 })
    }

    const anonClient = getAnonClient()
    if (!anonClient) {
      return NextResponse.json({ error: SUPABASE_PUBLIC_ENV_MISSING }, { status: 500 })
    }

    const { data: userData, error: userError } = await anonClient.auth.getUser(authToken)
    if (userError || !userData.user) {
      return NextResponse.json({ error: 'Nevažeća sesija.' }, { status: 401 })
    }

    const userClient = getUserClient(authToken)
    if (!userClient) {
      return NextResponse.json({ error: SUPABASE_PUBLIC_ENV_MISSING }, { status: 500 })
    }

    const ensured = await ensureSalonClientForCustomer(userClient, salonId, userData.user)
    if (!ensured.ok) {
      return NextResponse.json({ error: ensured.error }, { status: ensured.status })
    }
    const clientData = ensured.client

    const body = (await request.json()) as {
      datum_vrijeme?: string
      usluga_id?: string | null
      zaposleni_id?: string | null
      napomena?: string | null
    }

    const { data: termin, error: terminError } = await userClient
      .from('termini')
      .select('id, salon_id, client_id, datum_vrijeme, status, usluga_id, zaposleni_id')
      .eq('id', terminId)
      .eq('salon_id', salonId)
      .eq('client_id', clientData.id)
      .maybeSingle()

    if (terminError) return NextResponse.json({ error: terminError.message }, { status: 500 })
    if (!termin) {
      return NextResponse.json({ error: 'Termin nije pronađen.' }, { status: 404 })
    }

    if (termin.status === 'otkazan') {
      return NextResponse.json({ error: 'Otkazan termin se ne može menjati.' }, { status: 400 })
    }

    if (minutesUntilStart(termin.datum_vrijeme as string) <= MINUTES_BLACKLIST) {
      return NextResponse.json(
        { error: 'Izmena nije moguća: do termina je ostalo 30 minuta ili manje.' },
        { status: 400 }
      )
    }

    const patch: Record<string, string | null> = {}
    if (typeof body.datum_vrijeme === 'string' && body.datum_vrijeme.trim()) {
      const raw = body.datum_vrijeme.trim()
      patch.datum_vrijeme = naivniBelgradDatumVremeUUtcIso(raw) ?? raw
    }
    if (body.usluga_id !== undefined) {
      patch.usluga_id = body.usluga_id === null || body.usluga_id === '' ? null : String(body.usluga_id)
    }
    if (body.zaposleni_id !== undefined) {
      const zaposleniId = body.zaposleni_id === null || body.zaposleni_id === '' ? null : String(body.zaposleni_id)
      if (zaposleniId) {
        const { data: zaposleni, error: zaposleniError } = await userClient
          .from('zaposleni')
          .select('id')
          .eq('id', zaposleniId)
          .eq('salon_id', salonId)
          .eq('aktivan', true)
          .maybeSingle()
        if (zaposleniError) return NextResponse.json({ error: zaposleniError.message }, { status: 500 })
        if (!zaposleni) return NextResponse.json({ error: 'Zaposleni nije pronađen za ovaj salon.' }, { status: 400 })
      }
      patch.zaposleni_id = zaposleniId
    }
    if (body.napomena !== undefined) {
      patch.napomena = body.napomena === null ? null : String(body.napomena).trim() || null
    }

    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: 'Nema podataka za izmenu.' }, { status: 400 })
    }

    const effectiveZaposleniId =
      patch.zaposleni_id !== undefined
        ? patch.zaposleni_id
        : ((termin.zaposleni_id as string | null) ?? null)
    const effectiveDatumVrijeme = patch.datum_vrijeme ?? (termin.datum_vrijeme as string)
    const effectiveUslugaId =
      patch.usluga_id !== undefined
        ? patch.usluga_id
        : ((termin.usluga_id as string | null) ?? null)

    if (effectiveZaposleniId) {
      const srvClient = getServerSupabaseClient() || userClient
      const { data: empData, error: empErr } = await srvClient
        .from('zaposleni')
        .select('id, aktivan, smjena_od, smjena_do, pauza_od, pauza_do')
        .eq('id', effectiveZaposleniId)
        .eq('salon_id', salonId)
        .maybeSingle()

      if (!empErr && empData) {
        if (empData.aktivan === false) {
          return NextResponse.json({ error: 'Izabrani zaposleni trenutno nije aktivan.' }, { status: 409 })
        }
        let trajanje = 30
        if (effectiveUslugaId) {
          const { data: uRow } = await srvClient
            .from('usluge')
            .select('trajanje')
            .eq('id', effectiveUslugaId)
            .eq('salon_id', salonId)
            .maybeSingle()
          if (uRow?.trajanje) trajanje = Math.max(5, Math.min(480, Number(uRow.trajanje)))
        }
        const schedCheck = checkEmployeeShiftAndBreak(effectiveDatumVrijeme, trajanje, empData)
        if (!schedCheck.ok) {
          return NextResponse.json({ error: schedCheck.message }, { status: 409 })
        }
      }
    }

    const { error: updErr } = await userClient.from('termini').update(patch).eq('id', terminId)

    if (updErr) {
      const biz = classifyTerminPoslovnaGreška(updErr.message)
      if (biz === 'radno') {
        return NextResponse.json(
          { error: 'Salon ne radi u izabrano vreme ili je zatvoren tog dana. Izaberite drugi termin.' },
          { status: 409 }
        )
      }
      if (biz === 'van_smjene') {
        return NextResponse.json(
          { error: 'Izabrani zaposleni ne radi u tom terminu (van smjene). Izaberite drugo vreme.' },
          { status: 409 }
        )
      }
      if (biz === 'pauza') {
        return NextResponse.json(
          { error: 'Izabrani zaposleni je na pauzi u tom terminu. Izaberite drugo vreme.' },
          { status: 409 }
        )
      }
      if (biz === 'preklapanje') {
        return NextResponse.json(
          { error: 'Ovaj termin je zauzet za izabranog zaposlenog. Izaberite drugo vreme.' },
          { status: 409 }
        )
      }
      return NextResponse.json({ error: updErr.message }, { status: 500 })
    }

    if (typeof body.datum_vrijeme === 'string' && body.datum_vrijeme.trim() && patch.datum_vrijeme) {
      const oldTime = termin.datum_vrijeme as string
      const newTime = patch.datum_vrijeme as string
      const adminPoruka = `🔄 PROMENA VREMENA TERMINA\n\nKlijent: ${clientData.ime}\nStaro vreme: ${formatDatumVrijemeBelgrad(oldTime)}\nNovo vreme: ${formatDatumVrijemeBelgrad(newTime)}\n\nProverite dashboard!`

      try {
        void sendSalonAdminEmail({
          subject: 'SalonPro: promena vremena termina',
          text: adminPoruka,
        }).catch((err) => {
          console.error('[appointments] Email reschedule notification failed:', err)
        })
      } catch (emailErr) {
        console.error('[appointments] Reschedule email error:', emailErr)
      }

      try {
        const adminPhone = process.env.SALON_ADMIN_WHATSAPP_NUMBER
        if (adminPhone && process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
          const { sendNotificationToUser } = await import('@/lib/whatsapp/twilio-config')
          await sendNotificationToUser(adminPhone, adminPoruka, true).catch((err) => {
            console.error('[appointments] WhatsApp reschedule notification failed:', err)
          })
        }
      } catch (notifErr) {
        console.error('[appointments] Reschedule notification error:', notifErr)
      }
    }
    
    return NextResponse.json({ success: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Greška servera.'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
