import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/** JSON vrednost kao u generisanim Supabase tipovima (Json iz novijih verzija paketa nije uvek izvezen). */
type DbJson = string | number | boolean | null | { [key: string]: DbJson | undefined } | DbJson[]
import { getPublicSupabaseEnv } from '@/lib/env-supabase'

export type Database = {
  public: {
    Tables: {
      saloni: {
        Row: {
          id: string
          naziv: string
          slug: string | null
          email: string
          telefon: string | null
          grad: string | null
          tip: string | null
          aktivan: boolean | null
          opis: string | null
          adresa: string | null
          radno_od: string | null
          radno_do: string | null
          radni_dani_od: string | null
          radni_dani_do: string | null
          subota_od: string | null
          subota_do: string | null
          nedelja_od: string | null
          nedelja_do: string | null
          nedelja_zatvoreno: boolean | null
          logo_url: string | null
          boja_primarna: string | null
          boja_sekundarna: string | null
          boja_akcent: string | null
          boja_font: string | null
          landing_page: string | null
          created_at: string | null
          referal_kod: string | null
          preporucio_salon_id: string | null
          referal_kod_prijava: string | null
        }
        Insert: {
          id?: string
          naziv: string
          slug?: string | null
          email: string
          telefon?: string | null
          grad?: string | null
          tip?: string | null
          aktivan?: boolean | null
          opis?: string | null
          adresa?: string | null
          radno_od?: string | null
          radno_do?: string | null
          radni_dani_od?: string | null
          radni_dani_do?: string | null
          subota_od?: string | null
          subota_do?: string | null
          nedelja_od?: string | null
          nedelja_do?: string | null
          nedelja_zatvoreno?: boolean | null
          logo_url?: string | null
          boja_primarna?: string | null
          boja_sekundarna?: string | null
          boja_akcent?: string | null
          boja_font?: string | null
          landing_page?: string | null
          created_at?: string | null
          referal_kod?: string | null
          preporucio_salon_id?: string | null
          referal_kod_prijava?: string | null
        }
        Update: Partial<Database['public']['Tables']['saloni']['Insert']>
        Relationships: []
      }
      usluge: {
        Row: {
          id: string
          salon_id: string
          naziv: string
          cijena: number
          trajanje: number | null
          opis: string | null
          kategorija: string | null
          aktivan: boolean | null
          created_at: string | null
          slika_url: string | null
        }
        Insert: {
          id?: string
          salon_id: string
          naziv: string
          cijena: number
          trajanje?: number | null
          opis?: string | null
          kategorija?: string | null
          aktivan?: boolean | null
          created_at?: string | null
          slika_url?: string | null
        }
        Update: Partial<Database['public']['Tables']['usluge']['Insert']>
        Relationships: []
      }
      lager: {
        Row: {
          id: string
          salon_id: string
          naziv: string
          kategorija: string | null
          kolicina: number
          minimum: number
          jedinica: string | null
          created_at: string | null
        }
        Insert: {
          id?: string
          salon_id: string
          naziv: string
          kategorija?: string | null
          kolicina: number
          minimum?: number
          jedinica?: string | null
          created_at?: string | null
        }
        Update: Partial<Database['public']['Tables']['lager']['Insert']>
        Relationships: []
      }
      usluga_lager_potrosnja: {
        Row: {
          id: string
          salon_id: string
          usluga_id: string
          lager_id: string
          kolicina: number
          created_at: string | null
        }
        Insert: {
          id?: string
          salon_id: string
          usluga_id: string
          lager_id: string
          kolicina: number
          created_at?: string | null
        }
        Update: Partial<Database['public']['Tables']['usluga_lager_potrosnja']['Insert']>
        Relationships: []
      }
      termini: {
        Row: {
          id: string
          salon_id: string
          client_id: string | null
          zaposleni_id: string | null
          usluga_id: string | null
          ime_klijenta: string
          telefon_klijenta: string
          datum_vrijeme: string
          napomena: string | null
          status: string | null
          created_at: string | null
        }
        Insert: {
          id?: string
          salon_id: string
          client_id?: string | null
          zaposleni_id?: string | null
          usluga_id?: string | null
          ime_klijenta: string
          telefon_klijenta: string
          datum_vrijeme: string
          napomena?: string | null
          status?: string | null
          created_at?: string | null
        }
        Update: Partial<Database['public']['Tables']['termini']['Insert']>
        Relationships: []
      }
      zaposleni: {
        Row: {
          id: string
          salon_id: string
          ime: string
          uloga: string | null
          foto_url: string | null
          smjena_od: string | null
          smjena_do: string | null
          pauza_od: string | null
          pauza_do: string | null
          aktivan: boolean
          created_at: string | null
        }
        Insert: {
          id?: string
          salon_id: string
          ime: string
          uloga?: string | null
          foto_url?: string | null
          smjena_od?: string | null
          smjena_do?: string | null
          pauza_od?: string | null
          pauza_do?: string | null
          aktivan?: boolean
          created_at?: string | null
        }
        Update: Partial<Database['public']['Tables']['zaposleni']['Insert']>
        Relationships: []
      }
      lojalnost: {
        Row: {
          id: string
          salon_id: string
          aktivan: boolean
          tip: string
          svaki_koji: number
          vrijednost: number
          created_at: string | null
        }
        Insert: {
          id?: string
          salon_id: string
          aktivan?: boolean
          tip?: string
          svaki_koji?: number
          vrijednost?: number
          created_at?: string | null
        }
        Update: Partial<Database['public']['Tables']['lojalnost']['Insert']>
        Relationships: []
      }
      kupci_crna_lista: {
        Row: {
          id: string
          auth_user_id: string | null
          telefon: string
          ime: string | null
          razlog: string
          minuta_pre_otkazivanja: number | null
          salon_id: string | null
          termin_id: string | null
          nivo?: number
          broj_prekrsaja?: number
          blocked_until?: string | null
          aktivan?: boolean
          created_at: string
          /** Iz .select('*, saloni(naziv)') — samo za čitanje u dashboardu. */
          saloni?: { naziv: string | null } | null
        }
        Insert: {
          id?: string
          auth_user_id?: string | null
          telefon: string
          ime?: string | null
          razlog?: string
          minuta_pre_otkazivanja?: number | null
          salon_id?: string | null
          termin_id?: string | null
          nivo?: number
          broj_prekrsaja?: number
          blocked_until?: string | null
          aktivan?: boolean
          created_at?: string
        }
        Update: Partial<Database['public']['Tables']['kupci_crna_lista']['Insert']>
        Relationships: []
      }
      crna_lista_zalbe: {
        Row: {
          id: string
          blacklist_id: string | null
          auth_user_id: string | null
          telefon: string
          ime: string | null
          email: string | null
          salon_id: string | null
          nivo: number
          razlog_blokade: string | null
          razlog_zalbe: string
          status: 'na_cekanju' | 'odobrena' | 'odbijena'
          admin_napomena: string | null
          reviewed_at: string | null
          created_at: string
        }
        Insert: {
          id?: string
          blacklist_id?: string | null
          auth_user_id?: string | null
          telefon: string
          ime?: string | null
          email?: string | null
          salon_id?: string | null
          nivo?: number
          razlog_blokade?: string | null
          razlog_zalbe: string
          status?: 'na_cekanju' | 'odobrena' | 'odbijena'
          admin_napomena?: string | null
          reviewed_at?: string | null
          created_at?: string
        }
        Update: Partial<Database['public']['Tables']['crna_lista_zalbe']['Insert']>
        Relationships: []
      }
      kupac_nalozi: {
        Row: {
          id: string
          auth_user_id: string
          email: string
          ime: string
          telefon: string
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          auth_user_id: string
          email: string
          ime: string
          telefon: string
          created_at?: string
          updated_at?: string
        }
        Update: Partial<Database['public']['Tables']['kupac_nalozi']['Insert']>
        Relationships: []
      }
      rashodi: {
        Row: {
          id: string
          salon_id: string
          naziv: string
          iznos: number
          kategorija: string
          datum: string
          napomena: string | null
          created_at: string
        }
        Insert: {
          id?: string
          salon_id: string
          naziv: string
          iznos: number
          kategorija?: string
          datum?: string
          napomena?: string | null
          created_at?: string
        }
        Update: Partial<Database['public']['Tables']['rashodi']['Insert']>
        Relationships: []
      }
      salon_notifications: {
        Row: {
          id: string
          salon_id: string
          tip: string | null
          title: string
          body: string
          appointment_id: string | null
          read_at: string | null
          created_at: string
        }
        Insert: {
          id?: string
          salon_id: string
          tip?: string | null
          title: string
          body: string
          appointment_id?: string | null
          read_at?: string | null
          created_at?: string
        }
        Update: Partial<Database['public']['Tables']['salon_notifications']['Insert']>
        Relationships: []
      }
      device_tokens: {
        Row: {
          id: string
          user_id: string
          token: string
          platform: string
          salon_id: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          user_id: string
          token: string
          platform?: string
          salon_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: Partial<Database['public']['Tables']['device_tokens']['Insert']>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: {
      salon_dodaj_kupca_u_crnu_listu: {
        Args: { p_telefon: string; p_ime?: string | null }
        Returns: DbJson
      }
      salon_ukloni_kupca_sa_crne_liste: {
        Args: { p_id: string }
        Returns: DbJson
      }
      get_customer_blacklist_status: {
        Args: { p_uid?: string | null; p_telefon?: string | null }
        Returns: DbJson
      }
      je_telefon_blokiran: {
        Args: { p_telefon: string }
        Returns: boolean
      }
      je_auth_blokiran: {
        Args: { p_uid: string }
        Returns: boolean
      }
      ensure_salon_client_for_booking: {
        Args: {
          p_salon_id: string
          p_ime: string
          p_telefon: string
          p_email: string | null
        }
        Returns: string
      }
      link_salon_client: {
        Args: {
          p_salon_id: string
          p_telefon: string
          p_ime: string
          p_email: string
        }
        Returns: string
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

declare global {
  interface Window {
    __SALON_SUPABASE__?: { url: string; anonKey: string }
  }
}

const PLACEHOLDER_URL = 'https://placeholder.supabase.co'
const PLACEHOLDER_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.build-without-env-placeholder'

const clientOptions = {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: 'pkce' as const,
    // Eksplicitno localStorage — sesija ostaje posle osvežavanja dok korisnik ne klikne „Odjavi se”.
    storage: typeof window !== 'undefined' ? window.localStorage : undefined,
  },
  global: {
    headers: {
      'X-Client-Info': 'salon-pro-web',
    },
  },
} as const

function resolveBrowserConfig(): { url: string; key: string } {
  if (typeof window !== 'undefined') {
    const inj = window.__SALON_SUPABASE__
    if (inj?.url && inj?.anonKey) {
      return { url: inj.url, key: inj.anonKey }
    }
  }
  const { url, anonKey, ok } = getPublicSupabaseEnv()
  if (ok) return { url, key: anonKey }
  const u = process.env.NEXT_PUBLIC_SUPABASE_URL
  const k = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (u && k) return { url: u, key: k }
  return { url: PLACEHOLDER_URL, key: PLACEHOLDER_KEY }
}

let browserClient: SupabaseClient<Database> | null = null

function getSupabaseInternal(): SupabaseClient<Database> {
  if (typeof window === 'undefined') {
    const { url, anonKey, ok } = getPublicSupabaseEnv()
    if (!ok) {
      return createClient<Database>(PLACEHOLDER_URL, PLACEHOLDER_KEY, {
        auth: { persistSession: false },
      })
    }
    return createClient<Database>(url, anonKey, {
      auth: { persistSession: false },
      global: clientOptions.global,
    })
  }
  if (!browserClient) {
    const cfg = resolveBrowserConfig()
    browserClient = createClient<Database>(cfg.url, cfg.key, clientOptions)
  }
  return browserClient
}

if (process.env.NODE_ENV === 'development' && !getPublicSupabaseEnv().ok) {
  console.warn(
    '[SalonPro] Supabase env varijable nisu postavljene (NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY). Funkcionalnosti koje zahtevaju bazu neće raditi.',
  )
}

/** True nakon što layout injektuje window.__SALON_SUPABASE__ ili ako su NEXT_PUBLIC varijable u bundleu. */
export function isSupabaseConfigured(): boolean {
  if (typeof window !== 'undefined') {
    const inj = window.__SALON_SUPABASE__
    if (inj?.url && inj?.anonKey) return true
  }
  return getPublicSupabaseEnv().ok
}

/**
 * Lazy klijent preko Proxy-a: svaki pristup ide na jedan browser singleton (session u localStorage).
 * Funkcije na root nivou moraju imati `this` = client (.from, .rpc).
 */
export const supabase: SupabaseClient<Database> = new Proxy({} as SupabaseClient<Database>, {
  get(_target, prop) {
    const client = getSupabaseInternal()
    const value = Reflect.get(client, prop, client) as unknown
    if (typeof value === 'function') {
      const fn = value as (...args: unknown[]) => unknown
      return (...args: unknown[]) => fn.apply(client, args)
    }
    return value
  },
}) as SupabaseClient<Database>
