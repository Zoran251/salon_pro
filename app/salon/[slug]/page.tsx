import { cache } from 'react'
import type { Metadata } from 'next'
import { createClient } from '@supabase/supabase-js'
import { getPublicSupabaseEnv } from '@/lib/env-supabase'
import SalonLandingClient from './salon-landing-client'
import type { Lojalnost, RecenzijaItem, Salon, SalonSlika, Usluga, Zaposleni } from './types'

export const dynamic = 'force-dynamic'

function createPublicServerClient() {
  const { url, anonKey, ok } = getPublicSupabaseEnv()
  if (!ok) return null
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

const getSalonPageBundle = cache(async (slug: string) => {
  const supabase = createPublicServerClient()
  if (!supabase || !slug) {
    return {
      salon: null as Salon | null,
      usluge: [] as Usluga[],
      zaposleni: [] as Zaposleni[],
      lojalnost: null as Lojalnost | null,
      slike: [] as SalonSlika[],
      recenzije: [] as RecenzijaItem[],
    }
  }

  const { data: salonData, error: salonError } = await supabase
    .from('saloni')
    .select(
      'id, naziv, slug, telefon, adresa, grad, opis, logo_url, boja_primarna, boja_sekundarna, boja_akcent, boja_font, tip, radno_od, radno_do, radni_dani_od, radni_dani_do, subota_od, subota_do, nedelja_od, nedelja_do, nedelja_zatvoreno'
    )
    .eq('slug', slug)
    .maybeSingle()

  if (salonError || !salonData) {
    return {
      salon: null as Salon | null,
      usluge: [] as Usluga[],
      zaposleni: [] as Zaposleni[],
      lojalnost: null as Lojalnost | null,
      slike: [] as SalonSlika[],
      recenzije: [] as RecenzijaItem[],
    }
  }

  const salon: Salon = {
    ...(salonData as Salon),
    slug: (salonData as Salon).slug || slug,
  }

  const [uslugeRes, zaposleniRes, lojalnostRes, slikeRes, recenzijeRes] = await Promise.allSettled([
    supabase
      .from('usluge')
      .select('id, naziv, cijena, trajanje, opis, kategorija, slika_url, valuta')
      .eq('salon_id', salon.id),
    supabase
      .from('zaposleni')
      .select('id, salon_id, ime, uloga, foto_url, aktivan, smjena_od, smjena_do, pauza_od, pauza_do')
      .eq('salon_id', salon.id)
      .eq('aktivan', true)
      .order('created_at', { ascending: true }),
    supabase
      .from('lojalnost')
      .select('aktivan, tip, svaki_koji, vrijednost')
      .eq('salon_id', salon.id)
      .maybeSingle(),
    supabase
      .from('salon_slike')
      .select('id, url, opis, redoslijed')
      .eq('salon_id', salon.id)
      .order('redoslijed', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('recenzije')
      .select('id, client_id, ocjena, komentar, odgovor, odgovor_created_at, created_at, salon_clients ( ime )')
      .eq('salon_id', salon.id)
      .order('created_at', { ascending: false }),
  ])

  const usluge =
    uslugeRes.status === 'fulfilled' && !uslugeRes.value.error
      ? ((uslugeRes.value.data || []) as Usluga[])
      : []

  let zaposleni: Zaposleni[] = []
  if (zaposleniRes.status === 'fulfilled') {
    if (!zaposleniRes.value.error) {
      zaposleni = (zaposleniRes.value.data || []) as Zaposleni[]
    } else if (/smjena_od|smjena_do|pauza_od|pauza_do|column|schema cache/i.test(zaposleniRes.value.error.message)) {
      const { data: legacyZaposleni, error: legacyErr } = await supabase
        .from('zaposleni')
        .select('id, salon_id, ime, uloga, foto_url, aktivan')
        .eq('salon_id', salon.id)
        .eq('aktivan', true)
        .order('created_at', { ascending: true })
      if (!legacyErr) {
        zaposleni = (legacyZaposleni || []) as Zaposleni[]
      }
    }
  }

  const lojalnost =
    lojalnostRes.status === 'fulfilled' && !lojalnostRes.value.error
      ? ((lojalnostRes.value.data || null) as Lojalnost | null)
      : null

  const slike =
    slikeRes.status === 'fulfilled' && !slikeRes.value.error
      ? ((slikeRes.value.data || []) as SalonSlika[])
      : []

  const recenzije =
    recenzijeRes.status === 'fulfilled' && !recenzijeRes.value.error
      ? ((recenzijeRes.value.data || []) as unknown as RecenzijaItem[])
      : []

  return { salon, usluge, zaposleni, lojalnost, slike, recenzije }
})

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const { salon } = await getSalonPageBundle(slug)
  if (!salon) {
    return {
      title: 'Salon nije pronađen | Salon Pro',
    }
  }
  const location = [salon.adresa, salon.grad].filter(Boolean).join(', ')
  return {
    title: `${salon.naziv} | Salon Pro`,
    description:
      salon.opis?.trim() ||
      `Online zakazivanje termina u salonu ${salon.naziv}${location ? ` (${location})` : ''}.`,
  }
}

export default async function SalonPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const bundle = await getSalonPageBundle(slug)

  return (
    <SalonLandingClient
      initialSlug={slug}
      initialSalon={bundle.salon}
      initialUsluge={bundle.usluge}
      initialZaposleni={bundle.zaposleni}
      initialLojalnost={bundle.lojalnost}
      initialSlike={bundle.slike}
      initialRecenzije={bundle.recenzije}
    />
  )
}