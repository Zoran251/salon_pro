import { NextRequest, NextResponse } from 'next/server'
import { getServerSupabaseClient } from '@/lib/server-supabase'
import { datumKljucBelgrad } from '@/lib/termin-belgrade-vreme'
import { parseTimeToMinutes } from '@/lib/zaposleni-schedule'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const salon_id = request.nextUrl.searchParams.get('salon_id')
  const datum = request.nextUrl.searchParams.get('datum')
  const usluga_id = request.nextUrl.searchParams.get('usluga_id')
  const zaposleni_id = request.nextUrl.searchParams.get('zaposleni_id')

  if (!salon_id || !datum) {
    return NextResponse.json({ error: 'salon_id i datum su obavezni' }, { status: 400 })
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) {
    return NextResponse.json({ error: 'Neispravan format datuma' }, { status: 400 })
  }

  const supabase = getServerSupabaseClient()
  if (!supabase) return NextResponse.json({ error: 'Server config error' }, { status: 500 })

  const { data: rawSalon } = await supabase
    .from('saloni')
    .select('radno_od, radno_do, radni_dani_od, radni_dani_do, subota_od, subota_do, nedelja_od, nedelja_do, nedelja_zatvoreno')
    .eq('id', salon_id)
    .single() as any

  if (!rawSalon) return NextResponse.json({ available: [] })

  const datumDate = new Date(datum + 'T12:00:00+02:00')
  const dow = datumDate.getDay()

  if (dow === 0 && rawSalon.nedelja_zatvoreno) return NextResponse.json({ available: [] })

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

  if (!od || !do_) return NextResponse.json({ available: [] })

  const [oh, om] = od.split(':').map(Number)
  const [dh, dm] = do_.split(':').map(Number)
  const otvorenoMin = oh * 60 + (om || 0)
  const zatvorenoMin = dh * 60 + (dm || 0)
  if (zatvorenoMin <= otvorenoMin) return NextResponse.json({ available: [] })

  // Učitaj aktivne zaposlene za provjeru smjena, pauza i raspodjele termina
  let activeStaff: Array<{
    id: string
    aktivan?: boolean
    smjena_od?: string | null
    smjena_do?: string | null
    pauza_od?: string | null
    pauza_do?: string | null
  }> = []

  const staffRes = await (supabase
    .from('zaposleni')
    .select('id, aktivan, smjena_od, smjena_do, pauza_od, pauza_do')
    .eq('salon_id', salon_id)
    .eq('aktivan', true) as any)

  if (!staffRes.error && Array.isArray(staffRes.data)) {
    activeStaff = staffRes.data
  } else if (staffRes.error && /smjena_od|smjena_do|pauza_od|pauza_do|column|schema cache/i.test(staffRes.error.message)) {
    const legacyStaff = await (supabase
      .from('zaposleni')
      .select('id, aktivan')
      .eq('salon_id', salon_id)
      .eq('aktivan', true) as any)
    if (!legacyStaff.error && Array.isArray(legacyStaff.data)) {
      activeStaff = legacyStaff.data
    }
  }

  let effectiveOpenMin = otvorenoMin
  let effectiveCloseMin = zatvorenoMin
  let breakOdMin: number | null = null
  let breakDoMin: number | null = null

  const effectiveEmpId = zaposleni_id || (activeStaff.length === 1 ? activeStaff[0].id : null)

  if (effectiveEmpId) {
    const emp = activeStaff.find((z) => z.id === effectiveEmpId) || null
    if (!emp && zaposleni_id) {
      const { data: specificEmp } = await (supabase
        .from('zaposleni')
        .select('id, aktivan')
        .eq('id', zaposleni_id)
        .eq('salon_id', salon_id)
        .maybeSingle() as any)
      if (specificEmp && specificEmp.aktivan === false) {
        return NextResponse.json({ available: [] })
      }
    }
    if (emp) {
      const sOd = parseTimeToMinutes(emp.smjena_od)
      const sDo = parseTimeToMinutes(emp.smjena_do)
      if (sOd !== null && sDo !== null) {
        if (sDo <= sOd) return NextResponse.json({ available: [] })
        effectiveOpenMin = Math.max(effectiveOpenMin, sOd)
        effectiveCloseMin = Math.min(effectiveCloseMin, sDo)
        if (effectiveCloseMin <= effectiveOpenMin) {
          return NextResponse.json({ available: [] })
        }
      }
      const pOd = parseTimeToMinutes(emp.pauza_od)
      const pDo = parseTimeToMinutes(emp.pauza_do)
      if (pOd !== null && pDo !== null && pDo > pOd) {
        breakOdMin = pOd
        breakDoMin = pDo
      }
    }
  }

  let trajanje = 30
  if (usluga_id) {
    const { data: usluga } = await supabase
      .from('usluge')
      .select('trajanje')
      .eq('id', usluga_id)
      .eq('salon_id', salon_id)
      .maybeSingle() as any
    if (usluga?.trajanje) trajanje = Math.max(5, Math.min(480, Number(usluga.trajanje)))
  }

  const centerUtc = new Date(`${datum}T12:00:00.000Z`)
  const dayStart = new Date(centerUtc.getTime() - 24 * 60 * 60 * 1000).toISOString()
  const dayEnd = new Date(centerUtc.getTime() + 24 * 60 * 60 * 1000).toISOString()

  const { data: allDayAppointments } = await (supabase
    .from('termini')
    .select('datum_vrijeme, usluga_id, zaposleni_id')
    .eq('salon_id', salon_id)
    .gte('datum_vrijeme', dayStart)
    .lte('datum_vrijeme', dayEnd)
    .not('status', 'in', '("otkazan","nije_dosao")') as any)

  const appointments = ((allDayAppointments || []) as Array<{
    datum_vrijeme: string
    usluga_id?: string | null
    zaposleni_id?: string | null
  }>).filter((apt) => datumKljucBelgrad(apt.datum_vrijeme) === datum)

  /* Učitaj trajanje svih usluga koje se pojavljuju u terminima odjednom */
  const uslugaIds = [...new Set(appointments.map((a) => a.usluga_id).filter(Boolean) as string[])]
  const trajanja: Record<string, number> = {}
  if (uslugaIds.length > 0) {
    const { data: usluge } = await supabase
      .from('usluge')
      .select('id, trajanje')
      .eq('salon_id', salon_id)
      .in('id', uslugaIds) as any
    if (usluge) {
      for (const u of usluge) {
        trajanja[u.id] = u.trajanje ? Math.max(5, Math.min(480, Number(u.trajanje))) : 30
      }
    }
  }

  const fmtTime = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Belgrade' })

  const toMinRange = (apt: { datum_vrijeme: string; usluga_id?: string | null }) => {
    const d = new Date(apt.datum_vrijeme)
    const [h, m] = fmtTime.format(d).split(':').map(Number)
    const startMin = (h || 0) * 60 + (m || 0)
    const aptTrajanje = apt.usluga_id ? (trajanja[apt.usluga_id] || 30) : 30
    return { start: startMin, end: startMin + aptTrajanje }
  }

  const available: string[] = []

  if (zaposleni_id || activeStaff.length <= 1) {
    const bookedMinutes = new Set<number>()
    if (breakOdMin !== null && breakDoMin !== null) {
      for (let mm = breakOdMin; mm < breakDoMin; mm++) {
        bookedMinutes.add(mm)
      }
    }
    for (const apt of appointments) {
      const relevant = zaposleni_id
        ? apt.zaposleni_id === zaposleni_id ||
          (!apt.zaposleni_id && (apt.usluga_id === usluga_id || activeStaff.length <= 1))
        : true
      if (!relevant) continue
      const { start, end } = toMinRange(apt)
      for (let mm = start; mm < end; mm++) {
        bookedMinutes.add(mm)
      }
    }

    let m = effectiveOpenMin
    while (m + trajanje <= effectiveCloseMin) {
      if (breakOdMin !== null && breakDoMin !== null && m < breakDoMin && m + trajanje > breakOdMin) {
        m = breakDoMin
        continue
      }
      let preklapaSe = false
      for (let offset = 0; offset < trajanje; offset++) {
        if (bookedMinutes.has(m + offset)) {
          preklapaSe = true
          break
        }
      }
      if (!preklapaSe) {
        const h = Math.floor(m / 60)
        const min = m % 60
        available.push(`${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`)
      }
      m += trajanje
    }
  } else {
    // Nije izabran zaposleni, a salon ima više aktivnih zaposlenih:
    // termin je dostupan ako bar jedan zaposleni radi u tom prozoru i nema preklapanja.
    const unassignedSameServiceRanges = appointments
      .filter((apt) => !apt.zaposleni_id && apt.usluga_id === usluga_id)
      .map(toMinRange)

    const staffBookedById = new Map<string, Array<{ start: number; end: number }>>()
    for (const s of activeStaff) {
      staffBookedById.set(s.id, [])
    }
    for (const apt of appointments) {
      if (apt.zaposleni_id && staffBookedById.has(apt.zaposleni_id)) {
        staffBookedById.get(apt.zaposleni_id)!.push(toMinRange(apt))
      }
    }

    let m = effectiveOpenMin
    while (m + trajanje <= effectiveCloseMin) {
      const slotStart = m
      const slotEnd = m + trajanje
      const unassignedConflict = unassignedSameServiceRanges.some((r) => slotStart < r.end && slotEnd > r.start)

      if (!unassignedConflict) {
        const anyStaffFree = activeStaff.some((emp) => {
          const sOd = parseTimeToMinutes(emp.smjena_od)
          const sDo = parseTimeToMinutes(emp.smjena_do)
          if (sOd !== null && sDo !== null) {
            if (sDo <= sOd || slotStart < sOd || slotEnd > sDo) return false
          }
          const pOd = parseTimeToMinutes(emp.pauza_od)
          const pDo = parseTimeToMinutes(emp.pauza_do)
          if (pOd !== null && pDo !== null && pDo > pOd) {
            if (slotStart < pDo && slotEnd > pOd) return false
          }
          const empRanges = staffBookedById.get(emp.id) || []
          return !empRanges.some((r) => slotStart < r.end && slotEnd > r.start)
        })

        if (anyStaffFree) {
          const h = Math.floor(m / 60)
          const min = m % 60
          available.push(`${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`)
        }
      }
      m += trajanje
    }
  }

  return NextResponse.json({ available })
}
