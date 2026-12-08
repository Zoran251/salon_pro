export type EmployeeScheduleFields = {
  smjena_od?: string | null
  smjena_do?: string | null
  pauza_od?: string | null
  pauza_do?: string | null
}

export function normalizeTimeHHMM(value: string | null | undefined): string | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed) return null
  const m = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (!Number.isInteger(h) || !Number.isInteger(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return null
  }
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
}

export function parseTimeToMinutes(value: string | null | undefined): number | null {
  const norm = normalizeTimeHHMM(value)
  if (!norm) return null
  const [h, m] = norm.split(':').map(Number)
  return h * 60 + m
}

export function validateEmployeeSchedule(input: EmployeeScheduleFields):
  | {
      ok: true
      smjena_od: string | null
      smjena_do: string | null
      pauza_od: string | null
      pauza_do: string | null
    }
  | { ok: false; error: string } {
  const rawSOn = (input.smjena_od ?? '').trim()
  const rawSOff = (input.smjena_do ?? '').trim()
  const rawPOn = (input.pauza_od ?? '').trim()
  const rawPOff = (input.pauza_do ?? '').trim()

  if ((rawSOn && !rawSOff) || (!rawSOn && rawSOff)) {
    return { ok: false, error: 'Unesite i početak i kraj smjene (ili ostavite oba polja prazna).' }
  }

  let smjena_od: string | null = null
  let smjena_do: string | null = null
  let sMinOd: number | null = null
  let sMinDo: number | null = null

  if (rawSOn && rawSOff) {
    smjena_od = normalizeTimeHHMM(rawSOn)
    smjena_do = normalizeTimeHHMM(rawSOff)
    sMinOd = parseTimeToMinutes(smjena_od)
    sMinDo = parseTimeToMinutes(smjena_do)
    if (sMinOd === null || sMinDo === null) {
      return { ok: false, error: 'Neispravan format vremena smjene (koristite HH:MM).' }
    }
    if (sMinDo <= sMinOd) {
      return { ok: false, error: 'Kraj smjene mora biti poslije početka smjene.' }
    }
  }

  if ((rawPOn && !rawPOff) || (!rawPOn && rawPOff)) {
    return { ok: false, error: 'Unesite i početak i kraj pauze (ili ostavite oba polja prazna).' }
  }

  let pauza_od: string | null = null
  let pauza_do: string | null = null
  let pMinOd: number | null = null
  let pMinDo: number | null = null

  if (rawPOn && rawPOff) {
    pauza_od = normalizeTimeHHMM(rawPOn)
    pauza_do = normalizeTimeHHMM(rawPOff)
    pMinOd = parseTimeToMinutes(pauza_od)
    pMinDo = parseTimeToMinutes(pauza_do)
    if (pMinOd === null || pMinDo === null) {
      return { ok: false, error: 'Neispravan format vremena pauze (koristite HH:MM).' }
    }
    if (pMinDo <= pMinOd) {
      return { ok: false, error: 'Kraj pauze mora biti poslije početka pauze.' }
    }
  }

  if (sMinOd !== null && sMinDo !== null && pMinOd !== null && pMinDo !== null) {
    if (pMinOd < sMinOd || pMinDo > sMinDo) {
      return { ok: false, error: 'Pauza mora biti unutar radne smjene zaposlenog.' }
    }
  }

  return { ok: true, smjena_od, smjena_do, pauza_od, pauza_do }
}

const belgradeTimeFmt = new Intl.DateTimeFormat('en', {
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
  timeZone: 'Europe/Belgrade',
})

export function getBelgradeStartMinutes(isoOrDate: string | Date): number | null {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate
  if (Number.isNaN(d.getTime())) return null
  const [h, m] = belgradeTimeFmt.format(d).split(':').map(Number)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null
  return h * 60 + (m || 0)
}

export function checkEmployeeShiftAndBreak(
  startIsoOrDate: string | Date,
  durationMin: number,
  emp: EmployeeScheduleFields | null | undefined,
):
  | { ok: true }
  | { ok: false; reason: 'van_smjene' | 'pauza'; message: string } {
  if (!emp) return { ok: true }
  const startMin = getBelgradeStartMinutes(startIsoOrDate)
  if (startMin === null) return { ok: true }
  const dur = Math.max(1, Math.min(480, Number(durationMin) || 30))
  const endMin = startMin + dur

  const sOd = parseTimeToMinutes(emp.smjena_od)
  const sDo = parseTimeToMinutes(emp.smjena_do)
  if (sOd !== null && sDo !== null) {
    if (sDo <= sOd || startMin < sOd || endMin > sDo) {
      return {
        ok: false,
        reason: 'van_smjene',
        message: `Izabrani zaposleni radi u smjeni ${normalizeTimeHHMM(emp.smjena_od)}–${normalizeTimeHHMM(emp.smjena_do)}. Izaberite termin unutar smjene.`,
      }
    }
  }

  const pOd = parseTimeToMinutes(emp.pauza_od)
  const pDo = parseTimeToMinutes(emp.pauza_do)
  if (pOd !== null && pDo !== null && pDo > pOd) {
    if (startMin < pDo && endMin > pOd) {
      return {
        ok: false,
        reason: 'pauza',
        message: `Izabrani zaposleni ima pauzu od ${normalizeTimeHHMM(emp.pauza_od)} do ${normalizeTimeHHMM(emp.pauza_do)}. Izaberite drugi termin.`,
      }
    }
  }

  return { ok: true }
}

export function formatEmployeeScheduleBadges(emp: EmployeeScheduleFields): string[] {
  const badges: string[] = []
  const sOd = normalizeTimeHHMM(emp.smjena_od)
  const sDo = normalizeTimeHHMM(emp.smjena_do)
  if (sOd && sDo) badges.push(`Smjena: ${sOd}–${sDo}`)
  const pOd = normalizeTimeHHMM(emp.pauza_od)
  const pDo = normalizeTimeHHMM(emp.pauza_do)
  if (pOd && pDo) badges.push(`Pauza: ${pOd}–${pDo}`)
  return badges
}
