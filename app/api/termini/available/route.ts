import { NextRequest, NextResponse } from 'next/server'
import { getServerSupabaseClient } from '@/lib/server-supabase'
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

  let effectiveOpenMin = otvorenoMin
  let effectiveCloseMin = zatvorenoMin
  let breakOdMin: number | null = null
  let breakDoMin: number | null = null

  if (zaposleni_id) {
    const { data: emp, error: empErr } = await (supabase
      .from('zaposleni')
      .select('id, aktivan, smjena_od, smjena_do, pauza_od, pauza_do')
      .eq('id', zaposleni_id)
      .eq('salon_id', salon_id)
      .maybeSingle() as any)

    if (!empErr && emp) {
      if (emp.aktivan === false) {
        return NextResponse.json({ available: [] })
      }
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

  const dayStart = datum + 'T00:00:00.000Z'
  const dayEnd = datum + 'T23:59:59.999Z'

  let query = supabase
    .from('termini')
    .select('datum_vrijeme, usluga_id')
    .eq('salon_id', salon_id)
    .gte('datum_vrijeme', dayStart)
    .lt('datum_vrijeme', dayEnd)
    .not('status', 'in', '("otkazan","nije_dosao")')

  if (zaposleni_id) {
    query = query.eq('zaposleni_id', zaposleni_id)
  }

  const { data: appointments } = await query as any

  /* Učitaj trajanje svih usluga koje se pojavljuju u terminima odjednom */
  const uslugaIds = [...new Set((appointments || []).map((a: any) => a.usluga_id).filter(Boolean))]
  const trajanja: Record<string, number> = {}
  if (uslugaIds.length > 0) {
    const { data: usluge } = await supabase.from('usluge').select('id, trajanje').in('id', uslugaIds) as any
    if (usluge) {
      for (const u of usluge) {
        trajanja[u.id] = u.trajanje ? Math.max(5, Math.min(480, Number(u.trajanje))) : 30
      }
    }
  }

  const fmtTime = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Belgrade' })

  const bookedMinutes = new Set<number>()
  if (breakOdMin !== null && breakDoMin !== null) {
    for (let mm = breakOdMin; mm < breakDoMin; mm++) {
      bookedMinutes.add(mm)
    }
  }
  if (appointments) {
    for (const apt of appointments) {
      const d = new Date(apt.datum_vrijeme)
      const [h, m] = fmtTime.format(d).split(':').map(Number)
      const startMin = h * 60 + (m || 0)
      const aptTrajanje = apt.usluga_id ? (trajanja[apt.usluga_id] || 30) : 30
      for (let mm = startMin; mm < startMin + aptTrajanje; mm++) {
        bookedMinutes.add(mm)
      }
    }
  }

  const available: string[] = []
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

  return NextResponse.json({ available })
}
