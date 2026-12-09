import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { sendSalonAdminEmail, sendTransactionalEmail } from '@/lib/email/salon-admin-notify'
import { getPublicSupabaseEnv } from '@/lib/env-supabase'
import { getServerSupabaseClient } from '@/lib/server-supabase'
import { storageTerminStatus } from '@/lib/termin-status'
import { sendPushToAuthUser, sendPushToSalonOwner } from '@/lib/notifications/push-dispatch'
import {
  formatDatumVrijemeBelgrad,
  naivniBelgradDatumVremeUUtcIso,
} from '@/lib/termin-belgrade-vreme'
import {
  buildBlockedCustomerMessage,
  fetchLatestAppeal,
  resolveActiveBlacklistStatus,
  signAppealToken,
} from '@/lib/blacklist'
import { checkEmployeeShiftAndBreak, parseTimeToMinutes } from '@/lib/zaposleni-schedule'

export const dynamic = 'force-dynamic'

/** PostgREST / supabase-js ponekad vraća skalar kao string, a ponekad ugnježđeno. */
function unwrapRpcText(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null
  if (typeof raw === 'string') return raw.length > 0 ? raw : null
  if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw)
  if (Array.isArray(raw)) {
    if (raw.length === 0) return null
    const first = raw[0]
    if (typeof first === 'string') return first.length > 0 ? first : null
    if (first !== null && typeof first === 'object') return unwrapRpcText(first)
  }
  if (typeof raw === 'object') {
    for (const v of Object.values(raw as Record<string, unknown>)) {
      const inner = unwrapRpcText(v)
      if (inner) return inner
    }
  }
  return null
}

function isMissingRpcFunction(message: string): boolean {
  return /function .* does not exist|Could not find the function/i.test(message)
}

function classifyTerminPoslovnaGreška(msg: string): 'radno' | 'van_smjene' | 'pauza' | 'preklapanje' | null {
  if (/PAUZA_ZAPOSLENI/i.test(msg)) return 'pauza'
  if (/RADNO_VREME_ZAPOSLENI/i.test(msg)) return 'van_smjene'
  if (/RADNO_VREME/i.test(msg)) return 'radno'
  if (/SLOT_ZAUZET/i.test(msg)) return 'preklapanje'
  return null
}

async function pronadjiAlternativneTermine(
  supabase: any,
  salon_id: string,
  datumStr: string,
  requestedTimeIso: string,
  usluga_id: string | null,
  zaposleni_id: string | null,
): Promise<string[]> {
  try {
    const datum = datumStr.split('T')[0]

    const queryResult: any = await supabase
      .from('saloni')
      .select('radno_od, radno_do, radni_dani_od, radni_dani_do, subota_od, subota_do, nedelja_od, nedelja_do, nedelja_zatvoreno')
      .eq('id', salon_id)
      .single()
    const rawSalon: any = queryResult.data

    if (!rawSalon) return []

    const datumDate = new Date(datum + 'T12:00:00+02:00')
    const dow = datumDate.getDay()

    if (dow === 0 && rawSalon.nedelja_zatvoreno) return []

    let od: string | null = null
    let do_: string | null = null

    if (dow === 0) {
      od = rawSalon.nedelja_od || rawSalon.radno_od || null
      do_ = rawSalon.nedelja_do || rawSalon.radno_do || null
    } else if (dow === 6) {
      od = rawSalon.subota_od || rawSalon.radni_dani_od || rawSalon.radno_od || null
      do_ = rawSalon.subota_do || rawSalon.radni_dani_do || rawSalon.radno_do || null
    } else {
      od = rawSalon.radni_dani_od || rawSalon.radno_od || null
      do_ = rawSalon.radni_dani_do || rawSalon.radno_do || null
    }

    if (!od || !do_) return []

    const [oh, om] = od.split(':').map(Number)
    const [dh, dm] = do_.split(':').map(Number)
    const otvorenoMin = oh * 60 + (om || 0)
    const zatvorenoMin = dh * 60 + (dm || 0)
    if (zatvorenoMin <= otvorenoMin) return []

    let effectiveOpenMin = otvorenoMin
    let effectiveCloseMin = zatvorenoMin
    let breakOdMin: number | null = null
    let breakDoMin: number | null = null

    if (zaposleni_id) {
      const empRes: any = await supabase
        .from('zaposleni')
        .select('aktivan, smjena_od, smjena_do, pauza_od, pauza_do')
        .eq('id', zaposleni_id)
        .eq('salon_id', salon_id)
        .maybeSingle()
      const emp: any = !empRes?.error ? empRes?.data : null
      if (emp) {
        if (emp.aktivan === false) return []
        const sOd = parseTimeToMinutes(emp.smjena_od)
        const sDo = parseTimeToMinutes(emp.smjena_do)
        if (sOd !== null && sDo !== null) {
          if (sDo <= sOd) return []
          effectiveOpenMin = Math.max(effectiveOpenMin, sOd)
          effectiveCloseMin = Math.min(effectiveCloseMin, sDo)
          if (effectiveCloseMin <= effectiveOpenMin) return []
        }
        const pOd = parseTimeToMinutes(emp.pauza_od)
        const pDo = parseTimeToMinutes(emp.pauza_do)
        if (pOd !== null && pDo !== null && pDo > pOd) {
          breakOdMin = pOd
          breakDoMin = pDo
        }
      }
    }

    // Dohvati trajanje usluge (podrazumijevano 30min)
    let trajanje = 30
    if (usluga_id) {
      const res2: any = await supabase
        .from('usluge')
        .select('trajanje')
        .eq('id', usluga_id)
        .eq('salon_id', salon_id)
        .maybeSingle()
      const usluga: any = res2.data
      if (usluga?.trajanje) trajanje = Math.max(5, Math.min(480, Number(usluga.trajanje)))
    }

    const requestedDate = new Date(requestedTimeIso)
    const requestedBeograd = new Date(requestedDate.toLocaleString('en-US', { timeZone: 'Europe/Belgrade' }))
    const requestedMin = requestedBeograd.getHours() * 60 + requestedBeograd.getMinutes()

    const dayStart = datum + 'T00:00:00.000Z'
    const dayEnd = datum + 'T23:59:59.999Z'

    let query = supabase
      .from('termini')
      .select('datum_vrijeme')
      .eq('salon_id', salon_id)
      .gte('datum_vrijeme', dayStart)
      .lt('datum_vrijeme', dayEnd)
      .not('status', 'in', '("otkazan","nije_dosao")')

    if (zaposleni_id) {
      query = query.eq('zaposleni_id', zaposleni_id)
    }

    const { data: appointments }: { data: any[] | null } = await query as any

    const bookedRanges: { start: number; end: number }[] = []
    if (breakOdMin !== null && breakDoMin !== null) {
      bookedRanges.push({ start: breakOdMin, end: breakDoMin })
    }
    if (appointments) {
      for (const apt of appointments) {
        const d = new Date(apt.datum_vrijeme)
        const bg = new Date(d.toLocaleString('en-US', { timeZone: 'Europe/Belgrade' }))
        const startMin = bg.getHours() * 60 + bg.getMinutes()
        bookedRanges.push({ start: startMin, end: startMin + trajanje })
      }
    }

    const alternatives: { time: string; diff: number }[] = []
    let m = effectiveOpenMin
    while (m + trajanje <= effectiveCloseMin) {
      if (breakOdMin !== null && breakDoMin !== null && m < breakDoMin && m + trajanje > breakOdMin) {
        m = breakDoMin
        continue
      }
      const slotEnd = m + trajanje
      const preklapaSe = bookedRanges.some(b => m < b.end && slotEnd > b.start)
      if (!preklapaSe) {
        const h = Math.floor(m / 60)
        const min = m % 60
        const time = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
        alternatives.push({ time, diff: Math.abs(m - requestedMin) })
      }
      m += 30
    }

    alternatives.sort((a, b) => a.diff - b.diff)
    return alternatives.slice(0, 2).map(a => a.time)
  } catch {
    return []
  }
}

function getAuthHeaderToken(request: Request): string | null {
  const authHeader = request.headers.get('authorization')
  if (!authHeader?.toLowerCase().startsWith('bearer ')) return null
  const token = authHeader.slice(7).trim()
  return token || null
}

function getAnonSupabaseClient() {
  const { url, anonKey, ok } = getPublicSupabaseEnv()
  if (!ok) return null
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

function getUserSupabaseClient(authToken: string) {
  const { url, anonKey, ok } = getPublicSupabaseEnv()
  if (!ok) return null
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: { Authorization: `Bearer ${authToken}` },
    },
  })
}

async function posaljiEmailNoviTermin(params: {
  salonId: string
  terminId: string | null
  ime: string
  telefon: string
  datumVrijeme: string
  uslugaId: string | null
  napomena: string | null
  klijentEmail: string
}) {
  try {
    const srv = getServerSupabaseClient()
    let salonNaziv = 'Salon'
    let uslugaNaziv: string | null = null
    if (srv) {
      const { data: sal } = await srv.from('saloni').select('naziv').eq('id', params.salonId).maybeSingle()
      if (sal?.naziv) salonNaziv = String(sal.naziv)
      if (params.uslugaId) {
        const { data: us } = await srv
          .from('usluge')
          .select('naziv')
          .eq('id', params.uslugaId)
          .eq('salon_id', params.salonId)
          .maybeSingle()
        if (us?.naziv) uslugaNaziv = String(us.naziv)
      }
    }
    const when = formatDatumVrijemeBelgrad(params.datumVrijeme)
    const redovi = [
      'Novi zakazan termin.',
      '',
      `Salon: ${salonNaziv}`,
      `Klijent: ${params.ime}`,
      `Telefon: ${params.telefon}`,
      ...(params.klijentEmail ? [`Email klijenta: ${params.klijentEmail}`] : []),
      ...(uslugaNaziv ? [`Usluga: ${uslugaNaziv}`] : []),
      `Datum i vreme: ${when}`,
      ...(params.napomena ? [`Napomena: ${params.napomena}`] : []),
      ...(params.terminId ? [`ID termina: ${params.terminId}`] : []),
      '',
      'Proverite dashboard.',
    ]
    await sendSalonAdminEmail({
      subject: `SalonPro: novi termin — ${salonNaziv}`,
      text: redovi.join('\n'),
    })
  } catch (err) {
    console.error('[termini] Email novi termin:', err)
  }
}

async function posaljiPushNotifikacijuSalonu(params: {
  salonId: string
  ime: string
  datumVrijeme: string
}) {
  try {
    const srv = getServerSupabaseClient()
    if (!srv) return
    const when = formatDatumVrijemeBelgrad(params.datumVrijeme)
    await sendPushToSalonOwner(srv, params.salonId, {
      title: 'Novi termin! 📅',
      body: `${params.ime} — ${when}`,
      url: '/dashboard',
      tag: `novi-termin-${params.salonId}`,
      fcmData: {
        type: 'new_appointment',
        salon_id: params.salonId,
      },
    })
  } catch (err) {
    console.error('[termini] Push notifikacija:', err)
  }
}

/** Ako salon ima auto_confirm, postavi termin na potvrđen i pošalji push kupcu */
async function autoConfirmTermin(
  srv: NonNullable<ReturnType<typeof getServerSupabaseClient>>,
  terminId: string | null,
  salonId: string,
  authUserId: string | null,
  salonNaziv: string,
  salonSlug: string,
  uslugaId: string | null,
  datumVrijeme: string,
) {
  if (!terminId) return
  try {
    await srv.from('termini').update({ status: 'potvrđen' }).eq('id', terminId).eq('salon_id', salonId)
    if (!authUserId) return

    let uslugaNaziv = ''
    if (uslugaId) {
      const { data: uRow } = await srv
        .from('usluge')
        .select('naziv')
        .eq('id', uslugaId)
        .eq('salon_id', salonId)
        .maybeSingle()
      if (uRow?.naziv) uslugaNaziv = String(uRow.naziv)
    }

    const when = formatDatumVrijemeBelgrad(datumVrijeme)
    await sendPushToAuthUser(srv, authUserId, {
      title: `Termin potvrđen — ${salonNaziv}`,
      body: `${uslugaNaziv ? `${uslugaNaziv} (${when}) — ` : `${when} — `}Vaš termin je automatski potvrđen. Ukoliko trebate izmjene, javite najkasnije 6h prije termina.`,
      url: `/salon/${salonSlug || salonId}`,
      tag: `termin-potvrda-${terminId}`,
      fcmData: {
        type: 'appointment_confirmed',
        salon_id: salonId,
        termin_id: terminId,
      },
    })
  } catch (err) {
    console.error('[termini] autoConfirmTermin push:', err)
  }
}

async function posaljiEmailKorisnikuNakonZakazivanja(params: {
  toEmail: string
  salonId: string
  datumVrijeme: string
  ime: string
  uslugaId: string | null
}) {
  const to = params.toEmail.trim()
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return
  try {
    const srv = getServerSupabaseClient()
    let salonNaziv = 'Salon'
    let uslugaNaziv: string | null = null
    if (srv) {
      const { data: sal } = await srv.from('saloni').select('naziv').eq('id', params.salonId).maybeSingle()
      if (sal?.naziv) salonNaziv = String(sal.naziv)
      if (params.uslugaId) {
        const { data: us } = await srv
          .from('usluge')
          .select('naziv')
          .eq('id', params.uslugaId)
          .eq('salon_id', params.salonId)
          .maybeSingle()
        if (us?.naziv) uslugaNaziv = String(us.naziv)
      }
    }
    const when = formatDatumVrijemeBelgrad(params.datumVrijeme)
    const text = [
      `Poštovani/a ${params.ime},`,
      '',
      'Primili smo vaš zahtev za termin.',
      '',
      `Salon: ${salonNaziv}`,
      ...(uslugaNaziv ? [`Usluga: ${uslugaNaziv}`] : []),
      `Datum i vreme: ${when}`,
      '',
      'Kada salon potvrdi termin, dobićete još jednu poruku na ovu adresu.',
      '',
      '— SalonPro',
    ].join('\n')
    await sendTransactionalEmail({
      to,
      subject: `SalonPro: zahtev za termin — ${salonNaziv}`,
      text,
    })
  } catch (err) {
    console.error('[termini] Email korisniku (zakazivanje):', err)
  }
}

export async function POST(request: Request) {
  try {
    const anonClient = getAnonSupabaseClient()
    if (!anonClient) {
      return NextResponse.json(
        { error: 'Server nije konfigurisan: nedostaje Supabase URL ili API key.' },
        { status: 500 }
      )
    }

    const body = await request.json()
    const { salon_id, usluga_id, zaposleni_id, ime_klijenta, telefon_klijenta, datum_vrijeme, napomena, email } = body

    if (!salon_id || !ime_klijenta || !telefon_klijenta || !datum_vrijeme) {
      return NextResponse.json({ error: 'Nedostaju obavezni podaci' }, { status: 400 })
    }

    const imeKlijenta = String(ime_klijenta).trim()
    const telefonKlijenta = String(telefon_klijenta).trim()

    const authToken = getAuthHeaderToken(request)
    if (!authToken) {
      return NextResponse.json(
        { error: 'Za zakazivanje termina morate biti prijavljeni kao kupac.' },
        { status: 401 }
      )
    }

    const { data: userRes, error: userErr } = await anonClient.auth.getUser(authToken)
    const authUserId = userRes.user?.id ?? null
    if (userErr || !authUserId) {
      return NextResponse.json(
        { error: 'Sesija kupca nije važeća. Prijavite se ponovo.' },
        { status: 401 }
      )
    }

    const userClient = getUserSupabaseClient(authToken)
    if (!userClient) {
      return NextResponse.json(
        { error: 'Server nije konfigurisan: nedostaje Supabase URL ili API key.' },
        { status: 500 }
      )
    }

    const srvForBl = getServerSupabaseClient()
    if (srvForBl) {
      const blStatus = await resolveActiveBlacklistStatus(srvForBl, {
        authUserId,
        telefon: telefonKlijenta,
      })
      if (blStatus.blocked) {
        const latestAppeal = await fetchLatestAppeal(srvForBl, {
          blacklistId: blStatus.blacklist_id,
          authUserId,
          telefon: blStatus.telefon || telefonKlijenta,
        })
        const appealToken = signAppealToken({
          uid: authUserId,
          blacklist_id: blStatus.blacklist_id ?? null,
          telefon: blStatus.telefon || telefonKlijenta,
          ime: blStatus.ime || imeKlijenta,
          email: (typeof email === 'string' && email.trim() ? email.trim() : userRes.user.email || '') || null,
          salon_id: blStatus.salon_id ?? String(salon_id),
          nivo: blStatus.nivo ?? 1,
          razlog_blokade: blStatus.razlog ?? null,
        })
        return NextResponse.json(
          {
            error: buildBlockedCustomerMessage(blStatus),
            blacklist_status: blStatus,
            appeal_token: appealToken,
            latest_appeal: latestAppeal,
          },
          { status: 403 }
        )
      }
    } else {
      const { data: blockedPhone, error: rpcPhoneErr } = await userClient.rpc('je_telefon_blokiran', {
        p_telefon: telefonKlijenta,
      })
      if (!rpcPhoneErr && blockedPhone === true) {
        return NextResponse.json(
          { error: 'Zakazivanje nije moguće: ovaj broj telefona je privremeno ili trajno blokiran.' },
          { status: 403 }
        )
      }

      const { data: blockedAuth, error: rpcAuthErr } = await userClient.rpc('je_auth_blokiran', {
        p_uid: authUserId,
      })
      if (!rpcAuthErr && blockedAuth === true) {
        return NextResponse.json(
          { error: 'Zakazivanje nije moguće: vaš nalog je privremeno ili trajno blokiran.' },
          { status: 403 }
        )
      }
    }

    const { data: clientIdRaw, error: clientRpcError } = await userClient.rpc('link_salon_client', {
      p_salon_id: salon_id,
      p_telefon: telefonKlijenta,
      p_ime: imeKlijenta,
      p_email: typeof email === 'string' && email.trim() ? email.trim() : userRes.user.email || '',
    })

    if (clientRpcError) {
      const missingFn = /function .* does not exist|Could not find the function/i.test(clientRpcError.message)
      console.error('[termini] link_salon_client RPC error:', clientRpcError.message)
      return NextResponse.json(
        {
          error: missingFn
            ? 'Baza nije ažurirana. Kontaktirajte administratora.'
            : 'Povezivanje kupca sa salonom nije uspelo.',
        },
        { status: 500 }
      )
    }

    const clientId = typeof clientIdRaw === 'string' ? clientIdRaw : null
    if (!clientId) {
      return NextResponse.json({ error: 'Neuspešno povezivanje kupca sa salonom.' }, { status: 500 })
    }

    const uslugaIdZaObavestenje =
      usluga_id && String(usluga_id).trim() ? String(usluga_id).trim() : null
    const klijentEmailZaObavestenje =
      (typeof email === 'string' && email.trim() ? email.trim() : userRes.user.email || '') || ''
    const napomenaZaMail =
      typeof napomena === 'string' && napomena.trim() ? napomena.trim() : null
    const datumVrijemeStr =
      naivniBelgradDatumVremeUUtcIso(String(datum_vrijeme).trim()) ?? String(datum_vrijeme).trim()

    // Dohvati auto_confirm i slug (server client da zaobiđe RLS — kupac nema SELECT na saloni)
    const srvClient = getServerSupabaseClient()
    let salonCfg: { auto_confirm: boolean; naziv: string; slug: string | null } | null = null
    if (srvClient) {
      const { data } = await srvClient
        .from('saloni')
        .select('auto_confirm, naziv, slug')
        .eq('id', salon_id)
        .single()
      salonCfg = data as { auto_confirm: boolean; naziv: string; slug: string | null } | null
    }

    // Provera smjene i pauze zaposlenog na serveru (odbrana i kad SQL migracija još nije pokrenuta)
    const zapId = zaposleni_id && String(zaposleni_id).trim() ? String(zaposleni_id).trim() : null
    if (zapId) {
      const lookupClient = srvClient || userClient
      const { data: empData, error: empErr } = await lookupClient
        .from('zaposleni')
        .select('id, aktivan, smjena_od, smjena_do, pauza_od, pauza_do')
        .eq('id', zapId)
        .eq('salon_id', salon_id)
        .maybeSingle()

      if (!empErr && empData) {
        if (empData.aktivan === false) {
          return NextResponse.json(
            { error: 'Izabrani zaposleni trenutno nije dostupan za zakazivanje.' },
            { status: 409 },
          )
        }
        let uslugaTrajanje = 30
        if (uslugaIdZaObavestenje) {
          const { data: uRow } = await lookupClient
            .from('usluge')
            .select('trajanje')
            .eq('id', uslugaIdZaObavestenje)
            .eq('salon_id', salon_id)
            .maybeSingle()
          if (uRow?.trajanje) {
            uslugaTrajanje = Math.max(5, Math.min(480, Number(uRow.trajanje)))
          }
        }
        const schedCheck = checkEmployeeShiftAndBreak(datumVrijemeStr, uslugaTrajanje, empData)
        if (!schedCheck.ok) {
          const alt = await pronadjiAlternativneTermine(
            lookupClient,
            String(salon_id),
            String(datum_vrijeme),
            datumVrijemeStr,
            uslugaIdZaObavestenje,
            zapId,
          )
          return NextResponse.json(
            {
              error: schedCheck.message,
              alternative_times: alt,
            },
            { status: 409 },
          )
        }
      }
    }

    const bookingPayload = {
      p_salon_id: salon_id,
      p_client_id: clientId,
      p_usluga_id: usluga_id || null,
      p_zaposleni_id: zaposleni_id || null,
      p_ime: imeKlijenta,
      p_telefon: telefonKlijenta,
      p_datum_vrijeme: datumVrijemeStr,
      p_napomena: napomena || null,
    }
    const { data: rpcBookingId, error: bookingRpcError } = await userClient.rpc('create_authenticated_booking', bookingPayload)

    if (!bookingRpcError) {
      const terminIdOut = typeof rpcBookingId === 'string' ? rpcBookingId : null
      const notifyTasks: Array<Promise<unknown>> = [
        posaljiEmailNoviTermin({
          salonId: String(salon_id),
          terminId: terminIdOut,
          ime: imeKlijenta,
          telefon: telefonKlijenta,
          datumVrijeme: datumVrijemeStr,
          uslugaId: uslugaIdZaObavestenje,
          napomena: napomenaZaMail,
          klijentEmail: klijentEmailZaObavestenje,
        }),
        posaljiEmailKorisnikuNakonZakazivanja({
          toEmail: klijentEmailZaObavestenje,
          salonId: String(salon_id),
          datumVrijeme: datumVrijemeStr,
          ime: imeKlijenta,
          uslugaId: uslugaIdZaObavestenje,
        }),
        posaljiPushNotifikacijuSalonu({
          salonId: String(salon_id),
          ime: imeKlijenta,
          datumVrijeme: datumVrijemeStr,
        }),
      ]
      if (salonCfg?.auto_confirm) {
        const srv = getServerSupabaseClient()
        if (srv) {
          notifyTasks.push(
            autoConfirmTermin(
              srv,
              terminIdOut,
              String(salon_id),
              authUserId,
              salonCfg.naziv || 'Salon',
              salonCfg.slug || String(salon_id),
              uslugaIdZaObavestenje,
              datumVrijemeStr,
            ),
          )
        }
      }
      await Promise.allSettled(notifyTasks)
      return NextResponse.json({ success: true, termin_id: terminIdOut })
    }

    const biz = classifyTerminPoslovnaGreška(bookingRpcError.message)
    if (biz === 'radno') {
      return NextResponse.json(
        { error: 'Salon ne radi u izabrano vreme ili je zatvoren tog dana. Izaberite drugi termin.' },
        { status: 409 }
      )
    }
    if (biz === 'van_smjene' || biz === 'pauza') {
      const alt = await pronadjiAlternativneTermine(
        srvClient || userClient,
        String(salon_id),
        String(datum_vrijeme),
        datumVrijemeStr,
        usluga_id ? String(usluga_id) : null,
        zaposleni_id ? String(zaposleni_id) : null,
      )
      return NextResponse.json(
        {
          error:
            biz === 'pauza'
              ? 'Izabrani zaposleni je na pauzi u tom terminu. Izaberite drugo vrijeme.'
              : 'Izabrani zaposleni ne radi u tom terminu (van smjene). Izaberite drugo vrijeme.',
          alternative_times: alt,
        },
        { status: 409 }
      )
    }
    if (biz === 'preklapanje') {
      const alt = await pronadjiAlternativneTermine(
        userClient, String(salon_id), String(datum_vrijeme), datumVrijemeStr,
        usluga_id ? String(usluga_id) : null,
        zaposleni_id ? String(zaposleni_id) : null,
      )
      return NextResponse.json(
        {
          error: alt.length > 0
            ? 'Željeni termin je zauzet. Predlažemo sljedeće slobodne termine:'
            : 'Željeni termin je zauzet. Izaberite drugo vrijeme.',
          alternative_times: alt,
        },
        { status: 409 }
      )
    }

    if (isMissingRpcFunction(bookingRpcError.message) && !zaposleni_id) {
      const { data: legacyBookingId, error: legacyBookingError } = await userClient.rpc('create_authenticated_booking', {
        p_salon_id: salon_id,
        p_client_id: clientId,
        p_usluga_id: usluga_id || null,
        p_ime: imeKlijenta,
        p_telefon: telefonKlijenta,
        p_datum_vrijeme: datumVrijemeStr,
        p_napomena: napomena || null,
      })
      if (!legacyBookingError) {
        const terminIdOut = typeof legacyBookingId === 'string' ? legacyBookingId : null
        const legacyNotifyTasks: Array<Promise<unknown>> = [
          posaljiEmailNoviTermin({
            salonId: String(salon_id),
            terminId: terminIdOut,
            ime: imeKlijenta,
            telefon: telefonKlijenta,
            datumVrijeme: datumVrijemeStr,
            uslugaId: uslugaIdZaObavestenje,
            napomena: napomenaZaMail,
            klijentEmail: klijentEmailZaObavestenje,
          }),
          posaljiEmailKorisnikuNakonZakazivanja({
            toEmail: klijentEmailZaObavestenje,
            salonId: String(salon_id),
            datumVrijeme: datumVrijemeStr,
            ime: imeKlijenta,
            uslugaId: uslugaIdZaObavestenje,
          }),
          posaljiPushNotifikacijuSalonu({
            salonId: String(salon_id),
            ime: imeKlijenta,
            datumVrijeme: datumVrijemeStr,
          }),
        ]
        if (salonCfg?.auto_confirm) {
          const srv = getServerSupabaseClient()
          if (srv) {
            legacyNotifyTasks.push(
              autoConfirmTermin(
                srv,
                terminIdOut,
                String(salon_id),
                authUserId,
                salonCfg.naziv || 'Salon',
                salonCfg.slug || String(salon_id),
                uslugaIdZaObavestenje,
                datumVrijemeStr,
              ),
            )
          }
        }
        await Promise.allSettled(legacyNotifyTasks)
        return NextResponse.json({ success: true, termin_id: terminIdOut })
      }
      const legacyBiz = classifyTerminPoslovnaGreška(legacyBookingError.message)
      if (legacyBiz === 'radno') {
        return NextResponse.json(
          { error: 'Salon ne radi u izabrano vreme ili je zatvoren tog dana. Izaberite drugi termin.' },
          { status: 409 }
        )
      }
      if (legacyBiz === 'preklapanje') {
        const alt = await pronadjiAlternativneTermine(
          userClient, String(salon_id), String(datum_vrijeme), datumVrijemeStr,
          usluga_id ? String(usluga_id) : null, null,
        )
        return NextResponse.json(
          {
            error: alt.length > 0
              ? 'Željeni termin je zauzet. Predlažemo sljedeće slobodne termine:'
              : 'Željeni termin je zauzet. Izaberite drugo vrijeme.',
            alternative_times: alt,
          },
          { status: 409 }
        )
      }
    }

    console.error('[termini] booking RPC error:', bookingRpcError.message)
    return NextResponse.json(
      {
        error: isMissingRpcFunction(bookingRpcError.message)
          ? 'Baza nije ažurirana. Kontaktirajte administratora.'
          : 'Zakazivanje termina nije uspelo.',
      },
      { status: isMissingRpcFunction(bookingRpcError.message) ? 503 : 500 }
    )
  } catch (error) {
    console.error('[termini] unexpected error:', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'Greška servera.' }, { status: 500 })
  }
}

export async function GET(request: Request) {
  const supabase = getAnonSupabaseClient()
  if (!supabase) {
    return NextResponse.json(
      { error: 'Server nije konfigurisan: nedostaje Supabase URL ili API key.' },
      { status: 500 }
    )
  }

  const { searchParams } = new URL(request.url)
  const statusCheck = searchParams.get('status_check')
  const salon_id = searchParams.get('salon_id')

  if (!salon_id) return NextResponse.json({ error: 'Nedostaje salon_id' }, { status: 400 })

  if (statusCheck === '1') {
    const termin_id_raw = searchParams.get('termin_id')
    const ime = searchParams.get('ime')
    const telefon = searchParams.get('telefon')
    const datum_vrijeme = searchParams.get('datum_vrijeme')

    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    const termin_id = termin_id_raw && uuidRe.test(termin_id_raw.trim()) ? termin_id_raw.trim() : null

    if (!termin_id && (!ime || !telefon || !datum_vrijeme)) {
      return NextResponse.json({ error: 'Nedostaju podaci za proveru statusa termina.' }, { status: 400 })
    }

    const datumNorm =
      datum_vrijeme && datum_vrijeme.trim()
        ? naivniBelgradDatumVremeUUtcIso(datum_vrijeme.trim()) ?? datum_vrijeme.trim()
        : null

    const { data: rpcStatus, error: rpcErr } = await supabase.rpc('get_public_termin_status', {
      p_salon_id: salon_id,
      p_termin_id: termin_id,
      p_ime: termin_id ? null : ime,
      p_telefon: termin_id ? null : telefon,
      p_datum_vrijeme: termin_id ? null : datumNorm,
    })

    if (rpcErr) {
      const missingFn =
        /get_public_termin_status|does not exist/i.test(rpcErr.message) &&
        /function|Could not find/i.test(rpcErr.message)
      console.error('[termini] get_public_termin_status RPC error:', rpcErr.message)
      return NextResponse.json(
        {
          error: missingFn
            ? 'Baza nije ažurirana. Kontaktirajte administratora.'
            : 'Provera statusa termina nije uspela.',
        },
        { status: missingFn ? 503 : 500 }
      )
    }

    const rawStatus = unwrapRpcText(rpcStatus)
    const status = rawStatus != null ? storageTerminStatus(rawStatus) : null
    return NextResponse.json(
      { status: status ?? null },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
          Pragma: 'no-cache',
        },
      }
    )
  }

  const { data, error } = await supabase
    .from('termini')
    .select('*, usluge(naziv, cijena)')
    .eq('salon_id', salon_id)
    .order('datum_vrijeme', { ascending: true })

  if (error) {
    console.error('[termini] GET query error:', error.message)
    return NextResponse.json({ error: 'Učitavanje termina nije uspelo.' }, { status: 500 })
  }
  return NextResponse.json({ termini: data })
}
