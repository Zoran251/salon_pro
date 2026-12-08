import type { AppealSummary, BlacklistStatus } from '@/lib/blacklist'

export interface Usluga {
  id: string
  naziv: string
  cijena: number
  trajanje: number
  opis?: string | null
  kategorija?: string | null
  slika_url?: string | null
  valuta?: string | null
}

export interface Salon {
  id: string
  naziv: string
  slug: string
  telefon?: string | null
  adresa?: string | null
  grad?: string | null
  opis?: string | null
  logo_url?: string | null
  boja_primarna?: string | null
  boja_sekundarna?: string | null
  boja_akcent?: string | null
  boja_font?: string | null
  tip?: string | null
  radno_od?: string | null
  radno_do?: string | null
  radni_dani_od?: string | null
  radni_dani_do?: string | null
  subota_od?: string | null
  subota_do?: string | null
  nedelja_od?: string | null
  nedelja_do?: string | null
  nedelja_zatvoreno?: boolean | null
}

export interface Zaposleni {
  id: string
  salon_id: string
  ime: string
  uloga?: string | null
  foto_url?: string | null
  smjena_od?: string | null
  smjena_do?: string | null
  pauza_od?: string | null
  pauza_do?: string | null
  aktivan: boolean
}

export interface Lojalnost {
  aktivan: boolean
  tip: string
  svaki_koji: number
  vrijednost: number
}

export interface SalonSlika {
  id: string
  url: string
  opis: string
  redoslijed: number
}

export interface RecenzijaItem {
  id: string
  client_id: string
  ocjena: number
  komentar: string
  odgovor: string
  odgovor_created_at: string | null
  created_at: string
  salon_clients: { ime: string } | null
}

export interface BookingNotification {
  salon_id: string
  ime: string
  telefon: string
  datum_vrijeme: string
  status: string
  termin_id?: string
}

export type PageView = 'booking' | 'profile'

export interface ClientNotification {
  id: string
  title: string
  body: string
  tip: string
  created_at: string
  read_at: string | null
  appointment_id?: string | null
}

export interface ClientSummary {
  client: {
    ime: string
    telefon: string
    email?: string | null
  }
  stats: {
    ukupnoTermina: number
    potvrdjeni: number
    cekaju: number
  }
  booking_blocked?: boolean
  blacklist_status?: BlacklistStatus | null
  latest_appeal?: AppealSummary | null
  loyalty: {
    visits_count: number
    progress_percent: number
    reward_ready: boolean
  }
  appointments: Array<{
    id: string
    datum_vrijeme: string
    status: string
    ime_klijenta?: string
    telefon_klijenta?: string | null
    usluga_id?: string | null
    zaposleni_id?: string | null
    napomena?: string | null
    usluge?: { naziv?: string } | null
    zaposleni?: { ime?: string; foto_url?: string | null } | null
  }>
  notifications?: ClientNotification[]
}

export type TerminPregled = ClientSummary['appointments'][number]

export function employeeInitials(name: string | null | undefined): string {
  const parts = (name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  const initials = parts.slice(0, 2).map((part) => part[0]?.toUpperCase()).join('')
  return initials || 'SP'
}
