import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getPublicSupabaseEnv } from '@/lib/env-supabase'
import { getServerSupabaseClient } from '@/lib/server-supabase'
import { rateLimitByIp } from '@/lib/rate-limit'
import { getAppRole } from '@/lib/user-role'
import { SUPABASE_PUBLIC_ENV_MISSING } from '@/lib/supabase-service-role-hint'
import {
  datumKljucBelgrad,
  formatDatumVrijemeBelgrad,
  naivniBelgradDatumVremeUUtcIso,
} from '@/lib/termin-belgrade-vreme'
import { checkEmployeeShiftAndBreak, parseTimeToMinutes } from '@/lib/zaposleni-schedule'
import { resolveCustomerForTermin, sendPushToAuthUser } from '@/lib/notifications/push-dispatch'

export const dynamic = 'force-dynamic'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function getAuthToken(request: Request): string | null {
  const authHeader = request.headers.get('authorization')
  if (!authHeader?.toLowerCase().startsWith('bearer ')) return null
  const token = authHeader.slice(7).trim()
  return token || null
}

function getAnonClient() {
  const { url, anonKey, ok } = getPublicSupabaseEnv()
  if (!ok) return null
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

function getUserClient(authToken: string) {
  const { url, anonKey, ok } = getPublicSupabaseEnv()
  if (!ok) return null
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${authToken}` } },
  })
}

function belgradeMinutesFromIso(iso: string): number {
  const d = new Date(iso)
  const fmt = new Intl.DateTimeFormat('en', {
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
    timeZone: 'Europe/Belgrade',
  })
  const [h, m] = fmt.format(d).split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

function belgradeDayWindowUtc(datumKey: string): { startUtc: string; endUtc: string } {
  const center = new Date(`${datumKey}T12:00:00.000Z`)
  const prev = new Date(center.getTime() - 24 * 60 * 60 * 1000)
  const next = new Date(center.getTime() + 24 * 60 * 60 * 1000)
  return {
    startUtc: prev.toISOString(),
    endUtc: next.toISOString(),
  }
}

function normalizePhoneCompare(phone: string): string {
  return phone.replace(/[\s\-()]/g, '').replace(/^\+/, '').trim()
}

function classifyBusinessError(message: string): 'radno' | 'van_smjene' | 'pauza' | 'preklapanje' | null {
  if (/PAUZA_ZAPOSLENI/i.test(message)) return 'pauza'
  if (/RADNO_VREME_ZAPOSLENI/i.test(message)) return 'van_smjene'
  if (/RADNO_VREME/i.test(message)) return 'radno'
  if (/SLOT_ZAUZET/i.test(message)) return 'preklapanje'
  return null
}

function checkSalonWorkingHours(
  salon: {
    radno_od?: string | null
    radno_do?: string | null
    radni_dani_od?: string | null
    radni_dani_do?: string | null
    subota_od?: string | null
    subota_do?: string | null
    nedelja_od?: string | null
    nedelja_do?: string | null
    nedelja_zatvoreno?: boolean | null
  },
  datumKey: string,
  reqStartMin: number,
  reqEndMin: number
): boolean {
  const dow = new Date(`${datumKey}T12:00:00+02:00`).getDay()
  if (dow === 0 && salon.nedelja_zatvoreno) return false

  let od: string | null = null
  let do_: string | null = null

  if (dow === 0) {
    od = salon.nedelja_od || salon.radno_od || null
    do_ = salon.nedelja_do || salon.radno_do || null
  } else if (dow === 6) {
    od = salon.subota_od || salon.radni_dani_od || salon.radno_od || null
    do_ = salon.subota_do || salon.radni_dani_do || salon.radno_do || null
  } else {
    od = salon.radni_dani_od || salon.radno_od || null
    do_ = salon.radni_dani_do || salon.radno_do || null
  }

  if (!od || !do_) return false

  const openMin = parseTimeToMinutes(od)
  const closeMin = parseTimeToMinutes(do_)
  if (openMin === null || closeMin === null || closeMin <= openMin) return false

  return reqStartMin >= openMin && reqEndMin <= closeMin
}

export async function POST(request: Request) {
  const rl = rateLimitByIp(request, 'salon-manual-termin', { maxRequests: 60, windowMs: 60_000 })
  if (!rl.ok) {
    return NextResponse.json({ error: 'Previše zahteva. Pokušajte ponovo za minut.' }, { status: 429 })
  }

  const { ok: envOk } = getPublicSupabaseEnv()
  if (!envOk) {
    return NextResponse.json({ error: SUPABASE_PUBLIC_ENV_MISSING }, { status: 500 })
  }

  const token = getAuthToken(request)
  if (!token) {
    return NextResponse.json({ error: 'Niste prijavljeni kao salon.' }, { status: 401 })
  }

  const anon = getAnonClient()
  const userClient = getUserClient(token)
  if (!anon || !userClient) {
    return NextResponse.json({ error: SUPABASE_PUBLIC_ENV_MISSING }, { status: 500 })
  }

  const { data: userData, error: userErr } = await anon.auth.getUser(token)
  const user = userData.user
  if (userErr || !user) {
    return NextResponse.json({ error: 'Sesija je istekla. Prijavite se ponovo.' }, { status: 401 })
  }
  if (getAppRole(user) === 'customer') {
    return NextResponse.json({ error: 'Samo vlasnik salona može ručno unijeti termin.' }, { status: 403 })
  }

  let body: {
    salon_id?: string
    ime_klijenta?: string
    telefon_klijenta?: string
    usluga_id?: string | null
    zaposleni_id?: string | null
    datum?: string
    vrijeme?: string
    datum_vrijeme?: string
    napomena?: string | null
  }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Neispravan format zahteva.' }, { status: 400 })
  }

  const srv = getServerSupabaseClient()
  const db = srv || userClient

  // Pronađi salon u vlasništvu prijavljenog korisnika (id ili fallback po emailu)
  const salonFields =
    'id, naziv, slug, radno_od, radno_do, radni_dani_od, radni_dani_do, subota_od, subota_do, nedelja_od, nedelja_do, nedelja_zatvoreno'

  let { data: salonRow } = await db
    .from('saloni')
    .select(salonFields)
    .eq('id', user.id)
    .maybeSingle()

  if (!salonRow && user.email) {
    const byEmail = await db
      .from('saloni')
      .select(salonFields)
      .eq('email', user.email)
      .maybeSingle()
    salonRow = byEmail.data
  }

  if (!salonRow) {
    return NextResponse.json({ error: 'Salon nije pronađen za vaš nalog.' }, { status: 403 })
  }

  const requestedSalonId = typeof body.salon_id === 'string' ? body.salon_id.trim() : ''
  if (requestedSalonId && requestedSalonId !== salonRow.id) {
    return NextResponse.json({ error: 'Nemate dozvolu za izabrani salon.' }, { status: 403 })
  }

  const salonId = salonRow.id
  const imeKlijenta = typeof body.ime_klijenta === 'string' ? body.ime_klijenta.trim() : ''
  const telefonKlijenta = typeof body.telefon_klijenta === 'string' ? body.telefon_klijenta.trim() : ''
  const napomena = typeof body.napomena === 'string' ? body.napomena.trim().slice(0, 500) : ''

  if (imeKlijenta.length < 2 || imeKlijenta.length > 120) {
    return NextResponse.json({ error: 'Unesite ispravno ime i prezime klijenta.' }, { status: 400 })
  }

  const phoneDigits = telefonKlijenta.replace(/\D/g, '')
  if (phoneDigits.length < 5 || telefonKlijenta.length > 40) {
    return NextResponse.json({ error: 'Unesite ispravan broj telefona klijenta.' }, { status: 400 })
  }

  const uslugaIdRaw = typeof body.usluga_id === 'string' ? body.usluga_id.trim() : ''
  if (!uslugaIdRaw || !UUID_RE.test(uslugaIdRaw)) {
    return NextResponse.json({ error: 'Izaberite uslugu.' }, { status: 400 })
  }

  const { data: uslugaRow, error: uslugaErr } = await db
    .from('usluge')
    .select('id, naziv, trajanje, aktivan')
    .eq('id', uslugaIdRaw)
    .eq('salon_id', salonId)
    .maybeSingle()

  if (uslugaErr || !uslugaRow || uslugaRow.aktivan === false) {
    return NextResponse.json({ error: 'Izabrana usluga nije pronađena u ovom salonu.' }, { status: 400 })
  }

  const uslugaTrajanje = Math.max(5, Math.min(480, Number(uslugaRow.trajanje) || 30))

  // Zaposleni provera
  const { data: allActiveStaff } = await db
    .from('zaposleni')
    .select('id, aktivan, smjena_od, smjena_do, pauza_od, pauza_do')
    .eq('salon_id', salonId)
    .eq('aktivan', true)

  const activeStaffList = (allActiveStaff || []) as Array<{
    id: string
    aktivan: boolean
    smjena_od?: string | null
    smjena_do?: string | null
    pauza_od?: string | null
    pauza_do?: string | null
  }>

  let zapId: string | null =
    typeof body.zaposleni_id === 'string' && body.zaposleni_id.trim()
      ? body.zaposleni_id.trim()
      : null

  if (zapId && !UUID_RE.test(zapId)) {
    return NextResponse.json({ error: 'Neispravan ID zaposlenog.' }, { status: 400 })
  }

  if (!zapId) {
    if (activeStaffList.length === 1) {
      zapId = activeStaffList[0].id
    } else if (activeStaffList.length > 1) {
      return NextResponse.json(
        { error: 'Izaberite zaposlenog kako bi se spriječilo preklapanje termina.' },
        { status: 400 }
      )
    }
  }

  const selectedStaff = zapId ? activeStaffList.find((z) => z.id === zapId) || null : null
  if (zapId && !selectedStaff) {
    return NextResponse.json(
      { error: 'Izabrani zaposleni nije aktivan ili ne pripada ovom salonu.' },
      { status: 400 }
    )
  }

  // Datum i vrijeme normalizacija
  let rawDatumVrijeme = typeof body.datum_vrijeme === 'string' ? body.datum_vrijeme.trim() : ''
  if (!rawDatumVrijeme && typeof body.datum === 'string' && typeof body.vrijeme === 'string') {
    const d = body.datum.trim()
    const v = body.vrijeme.trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && /^\d{2}:\d{2}$/.test(v)) {
      rawDatumVrijeme = `${d}T${v}:00`
    }
  }

  if (!rawDatumVrijeme) {
    return NextResponse.json({ error: 'Izaberite datum i slobodan termin.' }, { status: 400 })
  }

  const datumVrijemeUtc = naivniBelgradDatumVremeUUtcIso(rawDatumVrijeme) ?? rawDatumVrijeme
  const parsedDate = new Date(datumVrijemeUtc)
  if (Number.isNaN(parsedDate.getTime())) {
    return NextResponse.json({ error: 'Datum ili vreme termina nije ispravno.' }, { status: 400 })
  }

  const datumKey = datumKljucBelgrad(datumVrijemeUtc)
  const reqStartMin = belgradeMinutesFromIso(datumVrijemeUtc)
  const reqEndMin = reqStartMin + uslugaTrajanje

  // 1) Provera radnog vremena salona
  if (!checkSalonWorkingHours(salonRow, datumKey, reqStartMin, reqEndMin)) {
    return NextResponse.json(
      { error: 'Salon ne radi u izabranom terminu ili je zatvoren tog dana.' },
      { status: 409 }
    )
  }

  // 2) Provera smjene i pauze zaposlenog
  if (selectedStaff) {
    const sched = checkEmployeeShiftAndBreak(datumVrijemeUtc, uslugaTrajanje, selectedStaff)
    if (!sched.ok) {
      return NextResponse.json({ error: sched.message }, { status: 409 })
    }
  }

  // 3) Provera preklapanja sa postojećim terminima u bazi (za osoblje i usluge)
  const { startUtc, endUtc } = belgradeDayWindowUtc(datumKey)
  const { data: dayAppointments, error: dayErr } = await db
    .from('termini')
    .select('id, datum_vrijeme, usluga_id, zaposleni_id, status')
    .eq('salon_id', salonId)
    .gte('datum_vrijeme', startUtc)
    .lte('datum_vrijeme', endUtc)
    .not('status', 'in', '("otkazan","nije_dosao")')

  if (dayErr) {
    console.error('[salon/termini] greška pri proveri zauzetih termina:', dayErr.message)
    return NextResponse.json({ error: 'Provera zauzetih termina nije uspela.' }, { status: 500 })
  }

  const sameDayAppointments = (dayAppointments || []).filter(
    (apt) => datumKljucBelgrad(apt.datum_vrijeme) === datumKey
  )

  const aptUslugaIds = [...new Set(sameDayAppointments.map((a) => a.usluga_id).filter(Boolean) as string[])]
  const trajanjeMap = new Map<string, number>()
  if (aptUslugaIds.length > 0) {
    const { data: uRows } = await db
      .from('usluge')
      .select('id, trajanje')
      .eq('salon_id', salonId)
      .in('id', aptUslugaIds)
    for (const u of uRows || []) {
      trajanjeMap.set(u.id, Math.max(5, Math.min(480, Number(u.trajanje) || 30)))
    }
  }

  for (const apt of sameDayAppointments) {
    const aptStartMin = belgradeMinutesFromIso(apt.datum_vrijeme)
    const aptDur = apt.usluga_id ? trajanjeMap.get(apt.usluga_id) || 30 : 30
    const aptEndMin = aptStartMin + aptDur

    const overlaps = reqStartMin < aptEndMin && reqEndMin > aptStartMin
    if (!overlaps) continue

    const sameStaff = Boolean(zapId && apt.zaposleni_id === zapId)
    const unassignedConflict =
      !apt.zaposleni_id && (apt.usluga_id === uslugaIdRaw || activeStaffList.length <= 1)
    const noStaffModeConflict = !zapId

    if (sameStaff || unassignedConflict || noStaffModeConflict) {
      return NextResponse.json(
        { error: 'Izabrani termin se preklapa sa postojećim terminom u bazi. Osvežite i izaberite drugi slobodan termin.' },
        { status: 409 }
      )
    }
  }

  // Opciono poveži postojećeg kupca po telefonu ako već postoji u salon_clients
  let matchedClientId: string | null = null
  const targetPhoneNorm = normalizePhoneCompare(telefonKlijenta)
  if (targetPhoneNorm) {
    const { data: clients } = await db
      .from('salon_clients')
      .select('id, telefon')
      .eq('salon_id', salonId)
      .limit(200)
    const foundClient = (clients || []).find(
      (c) => c.telefon && normalizePhoneCompare(c.telefon) === targetPhoneNorm
    )
    if (foundClient) matchedClientId = foundClient.id
  }

  const { data: inserted, error: insertErr } = await db
    .from('termini')
    .insert({
      salon_id: salonId,
      usluga_id: uslugaIdRaw,
      zaposleni_id: zapId,
      client_id: matchedClientId,
      ime_klijenta: imeKlijenta,
      telefon_klijenta: telefonKlijenta,
      datum_vrijeme: datumVrijemeUtc,
      napomena: napomena || 'Ručni unos (salon)',
      status: 'ceka',
    })
    .select('*, usluge(naziv)')
    .single()

  if (insertErr || !inserted) {
    const biz = insertErr ? classifyBusinessError(insertErr.message) : null
    if (biz === 'radno') {
      return NextResponse.json(
        { error: 'Salon ne radi u izabranom terminu ili je zatvoren tog dana.' },
        { status: 409 }
      )
    }
    if (biz === 'van_smjene') {
      return NextResponse.json(
        { error: 'Izabrani zaposleni ne radi u tom terminu (van smjene).' },
        { status: 409 }
      )
    }
    if (biz === 'pauza') {
      return NextResponse.json(
        { error: 'Izabrani zaposleni je na pauzi u tom terminu.' },
        { status: 409 }
      )
    }
    if (biz === 'preklapanje') {
      return NextResponse.json(
        { error: 'Izabrani termin je već zauzet u bazi. Izaberite drugi slobodan termin.' },
        { status: 409 }
      )
    }
    console.error('[salon/termini] insert error:', insertErr?.message)
    return NextResponse.json(
      { error: insertErr?.message || 'Upis termina nije uspio.' },
      { status: 500 }
    )
  }

  // Odmah potvrdi ručno unesen termin (pokreće i trigere za lager i lojalnost ako postoje)
  const { data: confirmedRow, error: confirmErr } = await db
    .from('termini')
    .update({ status: 'potvrđen' })
    .eq('id', inserted.id)
    .eq('salon_id', salonId)
    .select('*, usluge(naziv)')
    .single()

  if (confirmErr) {
    console.error('[salon/termini] confirm update error:', confirmErr.message)
  }

  // Ako kupac ima registrovan nalog sa ovim brojem, pošalji mu push potvrdu
  try {
    const customer = await resolveCustomerForTermin(db, {
      salon_id: salonId,
      client_id: matchedClientId,
      ime_klijenta: imeKlijenta,
      telefon_klijenta: telefonKlijenta,
    })
    if (customer.authUserId) {
      const when = formatDatumVrijemeBelgrad(datumVrijemeUtc)
      const salonSlug = (salonRow as { slug?: string | null }).slug || salonId
      await sendPushToAuthUser(db, customer.authUserId, {
        title: `Termin potvrđen — ${salonRow.naziv || 'Salon'}`,
        body: `${uslugaRow.naziv} (${when}) — Vaš termin je potvrđen, ukoliko trebate izmjeniti nešto uradite to najkasnije 6h prije termina.`,
        url: `/salon/${salonSlug}`,
        tag: `termin-potvrda-${inserted.id}`,
        fcmData: {
          type: 'appointment_confirmed',
          salon_id: salonId,
          termin_id: inserted.id,
        },
      })
    }
  } catch (pushErr) {
    console.warn('[salon/termini] Push potvrda greška:', pushErr instanceof Error ? pushErr.message : pushErr)
  }

  return NextResponse.json(
    {
      success: true,
      termin: confirmedRow || { ...inserted, status: 'potvrđen' },
    },
    { status: 201 }
  )
}
