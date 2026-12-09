'use client'
import React, { useState, useEffect, useMemo, useRef } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { waitForClientSession } from '@/lib/wait-client-session'
import { buildSalonSlug, fallbackSalonSlug } from '@/lib/slug'
import { getAppRole } from '@/lib/user-role'
import { isPlatformAdminEmail } from '@/lib/platform-admin'
import { DEFAULT_BRAND_COLORS } from '@/lib/hex-color'
import { getPublicSiteBase } from '@/lib/public-site-url'
import {
  datumKljucBelgrad,
  formatDatumBelgrad,
  formatDateLabelBelgrade,
  formatVremeBelgrad,
} from '@/lib/termin-belgrade-vreme'
import { fileToUslugaSlikaDataUrl } from '@/lib/usluga-slika'
import { formatEmployeeScheduleBadges, normalizeTimeHHMM, validateEmployeeSchedule } from '@/lib/zaposleni-schedule'
import type {
  AnalitikaPeriod,
  CrnaListaRow,
  DashboardStyles,
  LagerRow,
  LojalnostForm,
  NovaUslugaLagerItem,
  RashodRow,
  RecenzijaRow,
  SalonNotification,
  SalonRow,
  SalonSlikaRow,
  TerminFilter,
  TerminRow,
  UslugaLagerConsumption,
  UslugaRow,
  ZaposleniRow,
} from './types'

const TabFallback = () => (
  <p style={{ fontSize: '13px', color: 'rgba(245,240,232,.45)' }}>Učitavanje…</p>
)

const AnalitikaTab = dynamic(() => import('./components/analitika-tab'), { loading: TabFallback })
const LagerTab = dynamic(() => import('./components/lager-tab'), { loading: TabFallback })
const RecenzijeTab = dynamic(() => import('./components/recenzije-tab'), { loading: TabFallback })
const LojalnostTab = dynamic(() => import('./components/lojalnost-tab'), { loading: TabFallback })
const StranicaTab = dynamic(() => import('./components/stranica-tab'), { loading: TabFallback })
type ProfilForm = {
  naziv: string
  opis: string
  telefon: string
  adresa: string
  grad: string
  radno_od: string
  radno_do: string
  radni_dani_od: string
  radni_dani_do: string
  subota_od: string
  subota_do: string
  nedelja_od: string
  nedelja_do: string
  nedelja_zatvoreno: boolean
  auto_confirm: boolean
  logo: string
  boja_primarna: string
  boja_sekundarna: string
  boja_akcent: string
  boja_font: string
}
const defaultLojalnost: LojalnostForm = { aktivan: false, tip: 'popust', svaki_koji: 5, vrijednost: 20 }
type ProfilTextField = {
  label: string
  key: keyof Pick<ProfilForm, 'naziv' | 'telefon' | 'adresa' | 'grad'>
  placeholder: string
}

/** FK na saloni(id) — čest problem kad u bazi nema reda za auth.uid(). */
function formatSalonFkErrorMessage(message: string | undefined): string {
  if (!message) return 'Operacija nije uspjela.'
  const m = message.toLowerCase()
  if (m.includes('foreign key') && (m.includes('salon_id') || m.includes('saloni'))) {
    return (
      'U tabeli saloni nema reda čiji id odgovara vašem nalogu (usluge/lager/termini moraju biti vezani na salon). ' +
      'Dovršite registraciju (/registracija) ili u Supabase SQL Editor dodajte jedan red u public.saloni gdje je id = uuid vlasnika iz Authentication.'
    )
  }
  return message
}

/** Naziv usluge na terminu bez PostgREST embed-a (manje konflikata sa RLS / status kodovima). */
function terminiSaUslugaNazivom(termini: TerminRow[] | null, uslugeLista: UslugaRow[] | null): TerminRow[] {
  const map = new Map((uslugeLista || []).map((u: { id: string }) => [u.id, u]))
  return (termini || []).map((t) => ({
    ...t,
    usluge:
      t.usluga_id && map.has(t.usluga_id)
        ? { naziv: (map.get(t.usluga_id) as { naziv?: string | null }).naziv ?? null }
        : null,
  }))
}

function getLocalDateKey(value: Date | string): string {
  if (typeof value === 'string') return datumKljucBelgrad(value)
  return datumKljucBelgrad(value.toISOString())
}

function formatDateLabel(dateKey: string): string {
  return formatDateLabelBelgrade(dateKey)
}

function skratiNotifTekst(s: string, max = 220): string {
  const t = s.trim()
  if (t.length <= max) return t
  return `${t.slice(0, max - 1)}…`
}

function formatSalonTipZaPrikaz(tip: string | null | undefined): string {
  if (!tip?.trim()) return '—'
  return tip
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' · ')
}

function employeeInitials(name: string | null | undefined): string {
  const parts = (name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  const initials = parts.slice(0, 2).map((part) => part[0]?.toUpperCase()).join('')
  return initials || 'SP'
}

const navItems = [
  { id: 'pregled', icon: '🏠', label: 'Pregled' },
  { id: 'analitika', icon: '📊', label: 'Analitika' },
  { id: 'nalog', icon: '👤', label: 'Nalog' },
  { id: 'usluge', icon: '💈', label: 'Usluge' },
  { id: 'zaposleni', icon: '✂️', label: 'Zaposleni' },
  { id: 'lager', icon: '📦', label: 'Lager' },
  { id: 'termini', icon: '📅', label: 'Termini' },
  { id: 'recenzije', icon: '⭐', label: 'Recenzije' },
  { id: 'stranica', icon: '🔗', label: 'Moja stranica' },
  { id: 'lojalnost', icon: '🎁', label: 'Lojalnost' },
]

export default function Dashboard() {
  const router = useRouter()
  const [aktivan, setAktivan] = useState('pregled')
  const [ucitavanje, setUcitavanje] = useState(true)
  const [autentifikovan, setAutentifikovan] = useState(false)
  const [salon, setSalon] = useState<SalonRow | null>(null)
  const [usluge, setUsluge] = useState<UslugaRow[]>([])
  const [lager, setLager] = useState<LagerRow[]>([])
  const [termini, setTermini] = useState<TerminRow[]>([])
  const [salonNotifications, setSalonNotifications] = useState<SalonNotification[]>([])
  const [notifMenuOpen, setNotifMenuOpen] = useState(false)
  const [notifStarijeOtvoreno, setNotifStarijeOtvoreno] = useState(false)
  const notifMenuRef = useRef<HTMLDivElement>(null)
  const [crnaLista, setCrnaLista] = useState<CrnaListaRow[]>([])
  const [crnaRučnoTelefon, setCrnaRučnoTelefon] = useState('')
  const [crnaRučnoIme, setCrnaRučnoIme] = useState('')
  const [crnaRučnoLoading, setCrnaRučnoLoading] = useState(false)
  const [crnaRučnoGreska, setCrnaRučnoGreska] = useState('')
  const [crnaUkloniLoadingId, setCrnaUkloniLoadingId] = useState<string | null>(null)
  const [lojalnost, setLojalnost] = useState<LojalnostForm>(defaultLojalnost)
  const [resolvedSlug, setResolvedSlug] = useState('')
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [qrSvg, setQrSvg] = useState('')
  const [qrLoading, setQrLoading] = useState(false)
  const [qrError, setQrError] = useState('')
  // ...ostatak state-a ostaje isti...
  const [novaUsluga, setNovaUsluga] = useState({ naziv: '', cijena: '', trajanje: '', opis: '', slika_url: '', valuta: 'RSD' })
  /** Dva skrivena inputa: nova usluga (uvek cilj „nova”) i postojeća (cilj = id pre klika). */
  const uslugaSlikaNovaInputRef = useRef<HTMLInputElement>(null)
  const uslugaSlikaPostojecaInputRef = useRef<HTMLInputElement>(null)
  const galerijaSlikaInputRef = useRef<HTMLInputElement>(null)
  const [galerijaUploading, setGalerijaUploading] = useState(false)
  const [showNovaGalSlika, setShowNovaGalSlika] = useState(false)
  const [novaGalSlika, setNovaGalSlika] = useState({ opis: '', url: '' })
  const uslugaSlikaPostojecaCiljRef = useRef<string | null>(null)
  const [uslugaSlikaBusyId, setUslugaSlikaBusyId] = useState<string | null>(null)
  const [novaUslugaLager, setNovaUslugaLager] = useState<NovaUslugaLagerItem[]>([])
  const [uslugaLager, setUslugaLager] = useState<UslugaLagerConsumption[]>([])
  const [noviLager, setNoviLager] = useState({ naziv: '', kategorija: '', kolicina: '', minimum: '', jedinica: 'kom' })
  const [showNovaUsluga, setShowNovaUsluga] = useState(false)
  const [showNoviLager, setShowNoviLager] = useState(false)
  const [uslugaGreska, setUslugaGreska] = useState('')
  const [uslugaLoading, setUslugaLoading] = useState(false)
  const [lagerGreska, setLagerGreska] = useState('')
  /** Prijem zalihe za već postojeći artikal (ne novi red u tabeli). */
  const [lagerPrijem, setLagerPrijem] = useState<{ lagerId: string | null; kolicina: string }>({
    lagerId: null,
    kolicina: '',
  })
  const [lagerPrijemGreska, setLagerPrijemGreska] = useState('')
  const [lagerPrijemLoading, setLagerPrijemLoading] = useState(false)
  const [terminiPotvrdaGreska, setTerminiPotvrdaGreska] = useState('')
  const [terminFilter, setTerminFilter] = useState<TerminFilter>('danas')
  const [izabraniDatum, setIzabraniDatum] = useState(() => getLocalDateKey(new Date()))
  const [rashodi, setRashodi] = useState<RashodRow[]>([])
  const [analitikaPeriod, setAnalitikaPeriod] = useState<AnalitikaPeriod>('mesec')
  const [preporuceneSalone, setPreporuceneSalone] = useState<{ naziv: string; created_at: string | null }[]>([])
  const [searchUsluge, setSearchUsluge] = useState('')
  const [searchLager, setSearchLager] = useState('')
  const [searchZaposleni, setSearchZaposleni] = useState('')
  const [salonSlike, setSalonSlike] = useState<SalonSlikaRow[]>([])
  const [recenzije, setRecenzije] = useState<RecenzijaRow[]>([])
  const [recenzijeLoading, setRecenzijeLoading] = useState(true)
  const qrGeneratedForSlugRef = useRef('')
  const [recenzijaOdgovorId, setRecenzijaOdgovorId] = useState<string | null>(null)
  const [recenzijaOdgovorText, setRecenzijaOdgovorText] = useState('')
  const [referalKopiran, setReferalKopiran] = useState(false)
  const [analitikaZaposleniDetaljKljuc, setAnalitikaZaposleniDetaljKljuc] = useState<string | null>(null)
  const [analitikaKlijentDetaljKljuc, setAnalitikaKlijentDetaljKljuc] = useState<string | null>(null)
  const [showNoviRashod, setShowNoviRashod] = useState(false)
  const [noviRashod, setNoviRashod] = useState({ naziv: '', iznos: '', kategorija: 'Ostalo', datum: getLocalDateKey(new Date()), napomena: '' })
  const [rashodGreska, setRashodGreska] = useState('')
  const [sauvano, setSacuvano] = useState('')
  const [profil, setProfil] = useState<ProfilForm>({
    naziv: '', opis: '', telefon: '', adresa: '', grad: '',
    radno_od: '', radno_do: '', radni_dani_od: '', radni_dani_do: '',
    subota_od: '', subota_do: '', nedelja_od: '', nedelja_do: '', nedelja_zatvoreno: false, auto_confirm: false,
    logo: '',
    boja_primarna: DEFAULT_BRAND_COLORS.primarna,
    boja_sekundarna: DEFAULT_BRAND_COLORS.sekundarna,
    boja_akcent: DEFAULT_BRAND_COLORS.akcent,
    boja_font: DEFAULT_BRAND_COLORS.font,
  })
  const [zaposleni, setZaposleni] = useState<ZaposleniRow[]>([])
  const [noviZaposleni, setNoviZaposleni] = useState({
    ime: '',
    uloga: '',
    foto_url: '',
    smjena_od: '',
    smjena_do: '',
    pauza_od: '',
    pauza_do: '',
  })
  const [showNoviZaposleni, setShowNoviZaposleni] = useState(false)
  const [editingZaposleniId, setEditingZaposleniId] = useState<string | null>(null)
  const [editZaposleni, setEditZaposleni] = useState({
    ime: '',
    uloga: '',
    foto_url: '',
    smjena_od: '',
    smjena_do: '',
    pauza_od: '',
    pauza_do: '',
  })
  const [zaposleniSaving, setZaposleniSaving] = useState(false)
  const [zaposleniGreska, setZaposleniGreska] = useState('')
  const [nalogEmail, setNalogEmail] = useState('')
  const [showPasswordModal, setShowPasswordModal] = useState(false)
  const [passwordData, setPasswordData] = useState({ current: '', new: '', confirm: '' })
  const [passwordGreska, setPasswordGreska] = useState('')
  const [passwordUspjeh, setPasswordUspjeh] = useState('')
  const [passwordLoading, setPasswordLoading] = useState(false)

  // Ručni unos termina (sekcija Pregled)
  const [showRucniTerminModal, setShowRucniTerminModal] = useState(false)
  const [rucniTermin, setRucniTermin] = useState({
    telefon: '',
    ime: '',
    usluga_id: '',
    zaposleni_id: '',
    datum: getLocalDateKey(new Date()),
    vrijeme: '',
    napomena: '',
  })
  const [rucniDostupniTermini, setRucniDostupniTermini] = useState<string[]>([])
  const [rucniTerminiLoading, setRucniTerminiLoading] = useState(false)
  const [rucniTerminSaving, setRucniTerminSaving] = useState(false)
  const [rucniTerminGreska, setRucniTerminGreska] = useState('')
  const [rucniTerminUspjeh, setRucniTerminUspjeh] = useState('')
  const [rucniSlotsReloadNonce, setRucniSlotsReloadNonce] = useState(0)

  const gold = '#d4af37'
  const goldFaint = 'rgba(212,175,55,.12)'
  const goldBorder = 'rgba(212,175,55,.25)'
  const muted = 'rgba(245,240,232,.45)'
  const text = '#f5f0e8'
  const todayKey = getLocalDateKey(new Date())
  const nowTime = Date.now()
  const danasnjiTermini = termini.filter((t) => getLocalDateKey(t.datum_vrijeme) === todayKey)
  const terminiZaIzabraniDatum = termini.filter((t) => getLocalDateKey(t.datum_vrijeme) === izabraniDatum)
  const buduciTermini = termini.filter(
    (t) => new Date(t.datum_vrijeme).getTime() >= nowTime && t.status !== 'otkazan' && t.status !== 'nije_dosao',
  )
  const prosliTermini = termini.filter((t) => new Date(t.datum_vrijeme).getTime() < nowTime)
  const filtriraniTermini =
    terminFilter === 'danas'
      ? danasnjiTermini
      : terminFilter === 'datum'
      ? terminiZaIzabraniDatum
      : terminFilter === 'buduci'
        ? buduciTermini
        : terminFilter === 'prosli'
          ? prosliTermini
          : termini
  const terminFilterLabel =
    terminFilter === 'danas'
      ? `Danas - ${formatDateLabel(todayKey)}`
      : terminFilter === 'datum'
        ? formatDateLabel(izabraniDatum)
        : terminFilter === 'buduci'
          ? 'Budući termini'
          : terminFilter === 'prosli'
            ? 'Prošli termini'
            : 'Svi termini'
  const kupacIzmijenioPotvrdjen = termini.filter(
    (t) => t.status === 'potvrđen' && Boolean((t as { last_updated_by_client?: boolean }).last_updated_by_client),
  ).length
  const neprocitaniTermini =
    termini.filter((t) => t.status !== 'potvrđen' && t.status !== 'otkazan').length + kupacIzmijenioPotvrdjen

  const NAJNOVIJE_SALON_NOTIF = 3
  const najnovijeSalonNotifikacije = useMemo(
    () => salonNotifications.slice(0, NAJNOVIJE_SALON_NOTIF),
    [salonNotifications],
  )
  const starijeSalonNotifikacije = useMemo(
    () => salonNotifications.slice(NAJNOVIJE_SALON_NOTIF),
    [salonNotifications],
  )
  const obavestenjaVidljivaUMeniju = useMemo(
    () => (notifStarijeOtvoreno ? salonNotifications : najnovijeSalonNotifikacije),
    [notifStarijeOtvoreno, salonNotifications, najnovijeSalonNotifikacije],
  )
  const zvonacBroj = Math.max(neprocitaniTermini, salonNotifications.length)

  useEffect(() => {
    setAnalitikaZaposleniDetaljKljuc(null)
    setAnalitikaKlijentDetaljKljuc(null)
  }, [analitikaPeriod])

  useEffect(() => {
    if (!analitikaKlijentDetaljKljuc) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAnalitikaKlijentDetaljKljuc(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [analitikaKlijentDetaljKljuc])

  useEffect(() => {
    if (!notifMenuOpen) return
    const close = (e: MouseEvent) => {
      const el = notifMenuRef.current
      if (el && !el.contains(e.target as Node)) setNotifMenuOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [notifMenuOpen])

  useEffect(() => {
    if (!notifMenuOpen) setNotifStarijeOtvoreno(false)
  }, [notifMenuOpen])

  const aktivniZaposleni = useMemo(
    () => zaposleni.filter((z) => z.aktivan !== false),
    [zaposleni],
  )
  const aktivneUsluge = useMemo(
    () => usluge.filter((u) => (u as { aktivan?: boolean | null }).aktivan !== false),
    [usluge],
  )

  const rucniMozeUcitatiTermine = Boolean(
    showRucniTerminModal &&
      salon?.id &&
      rucniTermin.datum &&
      rucniTermin.usluga_id &&
      !(aktivniZaposleni.length > 1 && !rucniTermin.zaposleni_id),
  )

  useEffect(() => {
    if (!rucniMozeUcitatiTermine || !salon?.id) return

    const controller = new AbortController()
    const effectiveZapId =
      rucniTermin.zaposleni_id || (aktivniZaposleni.length === 1 ? aktivniZaposleni[0].id : '')
    const params = new URLSearchParams({
      salon_id: salon.id,
      datum: rucniTermin.datum,
      usluga_id: rucniTermin.usluga_id,
    })
    if (effectiveZapId) params.set('zaposleni_id', effectiveZapId)

    ;(async () => {
      await Promise.resolve()
      if (controller.signal.aborted) return
      setRucniTerminiLoading(true)
      try {
        const r = await fetch(`/api/termini/available?${params.toString()}`, {
          signal: controller.signal,
          cache: 'no-store',
        })
        const data = (await r.json()) as { available?: string[] }
        if (controller.signal.aborted) return
        const slots = Array.isArray(data.available) ? data.available : []
        setRucniDostupniTermini(slots)
        setRucniTermin((prev) =>
          prev.vrijeme && !slots.includes(prev.vrijeme) ? { ...prev, vrijeme: '' } : prev,
        )
      } catch {
        if (!controller.signal.aborted) setRucniDostupniTermini([])
      } finally {
        if (!controller.signal.aborted) setRucniTerminiLoading(false)
      }
    })()

    return () => controller.abort()
  }, [
    rucniMozeUcitatiTermine,
    salon?.id,
    rucniTermin.datum,
    rucniTermin.usluga_id,
    rucniTermin.zaposleni_id,
    aktivniZaposleni,
    rucniSlotsReloadNonce,
  ])

  // getSession() pri prvom renderu često vrati null dok Supabase ne učita sesiju iz localStorage.
  // onAuthStateChange + kratki retry sprječavaju lažni redirect na /login nakon uspješne prijave.
  useEffect(() => {
    let cancelled = false
    let loaded = false

    const loadDashboard = async (sessionUser: {
      id: string
      email?: string | null
      user_metadata?: Record<string, unknown>
    }) => {
      if (cancelled || loaded) return
      loaded = true
      setAutentifikovan(true)
      await ucitajPodatke(sessionUser)

      ;(async () => {
        try {
          const { registerServiceWorker, subscribeToPush, sendSubscriptionToServer } = await import('@/lib/web-push/client')
          const reg = await registerServiceWorker()
          if (reg) {
            const existing = await reg.pushManager.getSubscription()
            if (!existing) return // ne traži dozvolu – čekamo da korisnik sam klikne
            const sub = await subscribeToPush(reg)
            if (sub) {
              const { data: { session } } = await supabase.auth.getSession()
              if (session?.access_token) {
                await sendSubscriptionToServer(sub, session.access_token, sessionUser.id)
              }
            }
          }
        } catch (e) {
          console.error('[push] Greška pri registraciji:', e)
        }
      })()
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) return
      if (event === 'SIGNED_OUT') {
        loaded = false
        setAutentifikovan(false)
        router.push('/login')
        return
      }
      if (
        session?.user &&
        (event === 'INITIAL_SESSION' ||
          event === 'SIGNED_IN' ||
          event === 'TOKEN_REFRESHED')
      ) {
        void loadDashboard(session.user)
      }
    })

    ;(async () => {
      try {
        const session = await waitForClientSession()
        if (cancelled || loaded) return
        if (session?.user) {
          await loadDashboard(session.user)
        } else {
          router.push('/login')
        }
      } catch (err) {
        console.error('Greška pri proveri autentifikacije:', err)
        if (!cancelled) router.push('/login')
      }
    })()

    return () => {
      cancelled = true
      subscription.unsubscribe()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- jednokratan auth bootstrap; ucitajPodatke je definisan ispod i ne sme u dependency
  }, [router])

  const ucitajPodatke = async (sessionUser: {
    id: string
    email?: string | null
    user_metadata?: Record<string, unknown>
  }) => {
    const userId = sessionUser.id
    let userEmail = sessionUser.email ?? null
    if (userEmail) setNalogEmail(userEmail)

    try {
      setUcitavanje(true)

      // Učitaj salon podatke
      let { data: salonData, error: salonError } = await supabase
        .from('saloni')
        .select('*')
        .eq('id', userId)
        .single()

      if (salonError || !salonData) {
        let userMetaTarget: { user_metadata?: Record<string, unknown> } = sessionUser
        if (!userEmail) {
          const { data: userData } = await supabase.auth.getUser()
          userEmail = userData.user?.email ?? null
          if (userData.user) userMetaTarget = userData.user
          if (userEmail) setNalogEmail(userEmail)
        }

        if (userEmail) {
          const { data: salonByEmail } = await supabase
            .from('saloni')
            .select('*')
            .eq('email', userEmail)
            .maybeSingle()
          if (salonByEmail) {
            salonData = salonByEmail
          } else {
            if (isPlatformAdminEmail(userEmail)) {
              router.replace('/admin')
              return
            }
            const role = getAppRole(userMetaTarget)
            if (role === 'customer') {
              router.replace('/')
              return
            }
            router.push('/registracija')
            return
          }
        } else {
          router.push('/login')
          return
        }
      }

      const salonId = salonData.id
      let workingSlug = buildSalonSlug(salonData.slug || '')
      if (!workingSlug) {
        const landingPage = typeof salonData.landing_page === 'string' ? salonData.landing_page : ''
        const pathSlug = landingPage.split('/salon/')[1]?.split('?')[0] || ''
        workingSlug = buildSalonSlug(pathSlug) || fallbackSalonSlug(salonData.naziv || salonId)

        void supabase
          .from('saloni')
          .update({ slug: workingSlug })
          .eq('id', salonId)
          .then(({ error: slugUpdateError }) => {
            if (slugUpdateError) {
              console.error('Greška pri automatskom popravku sluga:', slugUpdateError)
            }
          })
      }

      setResolvedSlug(workingSlug)
      setSalon(salonData)
      setProfil({
        naziv: salonData.naziv || '',
        opis: salonData.opis || '',
        telefon: salonData.telefon || '',
        adresa: salonData.adresa || '',
        grad: salonData.grad || '',
        radno_od: salonData.radno_od || '',
        radno_do: salonData.radno_do || '',
        radni_dani_od: salonData.radni_dani_od || salonData.radno_od || '',
        radni_dani_do: salonData.radni_dani_do || salonData.radno_do || '',
        subota_od: salonData.subota_od || '',
        subota_do: salonData.subota_do || '',
        nedelja_od: salonData.nedelja_od || '',
        nedelja_do: salonData.nedelja_do || '',
        nedelja_zatvoreno: Boolean(salonData.nedelja_zatvoreno),
        auto_confirm: Boolean((salonData as Record<string, unknown>).auto_confirm),
        logo: salonData.logo_url || '',
        boja_primarna: salonData.boja_primarna || DEFAULT_BRAND_COLORS.primarna,
        boja_sekundarna: salonData.boja_sekundarna || DEFAULT_BRAND_COLORS.sekundarna,
        boja_akcent: salonData.boja_akcent || DEFAULT_BRAND_COLORS.akcent,
        boja_font: salonData.boja_font || DEFAULT_BRAND_COLORS.font,
      })

      // Pokreni oba paralelna batch-a istovremeno: prioritetni odblokira UI, sekundarni puni analitiku/recenzije/galeriju
      const priorityPromise = Promise.allSettled([
        supabase.from('usluge').select('*').eq('salon_id', salonId).order('created_at', { ascending: true }),
        supabase.from('zaposleni').select('*').eq('salon_id', salonId).order('created_at', { ascending: true }),
        supabase.from('lager').select('*').eq('salon_id', salonId).order('created_at', { ascending: true }),
        supabase.from('usluga_lager_potrosnja').select('id, usluga_id, lager_id, kolicina').eq('salon_id', salonId).order('created_at', { ascending: true }),
        supabase.from('termini').select('*').eq('salon_id', salonId).order('datum_vrijeme', { ascending: true }),
        supabase.from('salon_notifications').select('id, title, body, created_at, appointment_id, read_at, tip').eq('salon_id', salonId).is('read_at', null).order('created_at', { ascending: false }).limit(50),
        supabase.from('lojalnost').select('*').eq('salon_id', salonId).maybeSingle(),
      ])

      const secondaryPromise = Promise.allSettled([
        supabase
          .from('kupci_crna_lista')
          .select('*, saloni ( naziv )')
          .eq('salon_id', salonId)
          .order('created_at', { ascending: false }),
        supabase.from('rashodi').select('*').eq('salon_id', salonId).order('datum', { ascending: false }),
        supabase.from('saloni').select('naziv, created_at').eq('preporucio_salon_id', salonId).order('created_at', { ascending: true }),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- tabela nije u generisanim Database tipovima
        (supabase.from('salon_slike') as any).select('id, url, opis, redoslijed').eq('salon_id', salonId).order('redoslijed', { ascending: true }).order('created_at', { ascending: true }),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- tabela nije u generisanim Database tipovima
        (supabase.from('recenzije') as any).select('id, client_id, ocjena, komentar, odgovor, odgovor_created_at, created_at, salon_clients ( ime )').eq('salon_id', salonId).order('created_at', { ascending: false }),
      ])

      void secondaryPromise
        .then(([crnaRes, rashodiRes, prefRes, slikeRes, recRes]) => {
          if (crnaRes.status === 'fulfilled' && !crnaRes.value.error) {
            const nowMs = Date.now()
            const aktivni = (crnaRes.value.data || []).filter(
              (r) => r.aktivan !== false && (!r.blocked_until || new Date(r.blocked_until).getTime() > nowMs),
            )
            setCrnaLista(aktivni)
          }
          if (rashodiRes.status === 'fulfilled') {
            if (rashodiRes.value.error) {
              const missingTable = /relation .*rashodi.* does not exist/i.test(rashodiRes.value.error.message)
              if (!missingTable) console.error('[dashboard] Rashodi:', rashodiRes.value.error.message)
            }
            setRashodi(rashodiRes.value.data || [])
          }
          if (prefRes.status === 'fulfilled') {
            if (prefRes.value.error) {
              const missingCol = /preporucio_salon_id|column .* does not exist|schema cache/i.test(prefRes.value.error.message)
              if (!missingCol) console.error('[dashboard] Preporuke salona:', prefRes.value.error.message)
              setPreporuceneSalone([])
            } else {
              setPreporuceneSalone(prefRes.value.data || [])
            }
          }
          if (slikeRes.status === 'fulfilled') {
            setSalonSlike((slikeRes.value.data || []) as SalonSlikaRow[])
          }
          if (recRes.status === 'fulfilled') {
            setRecenzije((recRes.value.data || []) as RecenzijaRow[])
          }
        })
        .finally(() => {
          setRecenzijeLoading(false)
        })

      const [uslugeRes, zaposleniRes, lagerRes, potrosnjaRes, terminiRes, notifRes, lojalnostRes] =
        await priorityPromise

      const uslugeData =
        uslugeRes.status === 'fulfilled' && !uslugeRes.value.error ? uslugeRes.value.data || [] : []
      if (uslugeRes.status === 'fulfilled' && uslugeRes.value.error) {
        console.error('[dashboard] Usluge:', uslugeRes.value.error.message, uslugeRes.value.error)
      }
      setUsluge(uslugeData)

      if (zaposleniRes.status === 'fulfilled') {
        if (zaposleniRes.value.error) {
          const missingTable = /relation .*zaposleni.* does not exist|schema cache/i.test(zaposleniRes.value.error.message)
          if (!missingTable) {
            console.error('[dashboard] Zaposleni:', zaposleniRes.value.error.message, zaposleniRes.value.error)
          }
          setZaposleni([])
        } else {
          setZaposleni(zaposleniRes.value.data || [])
        }
      }

      const lagerData =
        lagerRes.status === 'fulfilled' && !lagerRes.value.error ? lagerRes.value.data || [] : []
      if (lagerRes.status === 'fulfilled' && lagerRes.value.error) {
        console.error('[dashboard] Lager:', lagerRes.value.error.message, lagerRes.value.error)
      }
      setLager(lagerData)

      const potrosnjaData =
        potrosnjaRes.status === 'fulfilled' && !potrosnjaRes.value.error ? potrosnjaRes.value.data || [] : []
      if (potrosnjaRes.status === 'fulfilled' && potrosnjaRes.value.error) {
        const missingTable = /relation .*usluga_lager_potrosnja.* does not exist/i.test(potrosnjaRes.value.error.message)
        if (!missingTable) {
          console.error('[dashboard] Potrošnja lagera:', potrosnjaRes.value.error.message, potrosnjaRes.value.error)
        }
      }
      const lagerMap = new Map(lagerData.map((l) => [l.id, l]))
      setUslugaLager(
        potrosnjaData.map((p) => {
          const item = lagerMap.get(p.lager_id)
          return {
            id: p.id,
            usluga_id: p.usluga_id,
            lager_id: p.lager_id,
            kolicina: p.kolicina,
            lager: item ? { naziv: item.naziv, jedinica: item.jedinica } : null,
          }
        }),
      )

      const terminiData =
        terminiRes.status === 'fulfilled' && !terminiRes.value.error ? terminiRes.value.data || [] : []
      if (terminiRes.status === 'fulfilled' && terminiRes.value.error) {
        console.error('[dashboard] Termini:', terminiRes.value.error.message, terminiRes.value.error)
      }
      setTermini(terminiSaUslugaNazivom(terminiData, uslugeData))

      if (notifRes.status === 'fulfilled') {
        if (notifRes.value.error) {
          const missingTable = /relation .*salon_notifications.* does not exist/i.test(notifRes.value.error.message)
          if (!missingTable) {
            console.error('[dashboard] Obaveštenja salona:', notifRes.value.error.message, notifRes.value.error)
          }
        } else {
          setSalonNotifications((notifRes.value.data || []) as SalonNotification[])
        }
      }

      if (lojalnostRes.status === 'fulfilled' && !lojalnostRes.value.error) {
        setLojalnost(lojalnostRes.value.data || defaultLojalnost)
      } else {
        setLojalnost(defaultLojalnost)
      }
    } catch (err) {
      console.error('Greška pri učitavanju podataka:', err)
    } finally {
      setUcitavanje(false)
    }
  }

  const oznaciSalonNotifikacijuProcitanom = async (notifId: string) => {
    const sid = salon?.id
    if (!sid) return
    const readAt = new Date().toISOString()
    const { error } = await supabase
      .from('salon_notifications')
      .update({ read_at: readAt })
      .eq('id', notifId)
      .eq('salon_id', sid)
    if (error) {
      console.error('[dashboard] Označavanje obaveštenja:', error.message)
      return
    }
    setSalonNotifications((prev) => prev.filter((n) => n.id !== notifId))
  }

  useEffect(() => {
    if (!resolvedSlug) {
      qrGeneratedForSlugRef.current = ''
      setQrDataUrl('')
      setQrSvg('')
      setQrError('')
      setQrLoading(false)
      return
    }
    if (aktivan !== 'stranica' || typeof window === 'undefined') return
    if (qrGeneratedForSlugRef.current === resolvedSlug) return

    let cancelled = false
    setQrLoading(true)
    setQrError('')
    const fullUrl = `${getPublicSiteBase()}/salon/${resolvedSlug}`

    ;(async () => {
      try {
        const QR = (await import('qrcode')).default
        const [png, svg] = await Promise.all([
          QR.toDataURL(fullUrl, {
            width: 240,
            margin: 2,
            errorCorrectionLevel: 'M',
            color: { dark: '#0a0a0a', light: '#ffffff' },
          }),
          QR.toString(fullUrl, {
            type: 'svg',
            margin: 2,
            color: { dark: '#0a0a0a', light: '#ffffff' },
          }),
        ])
        if (!cancelled) {
          qrGeneratedForSlugRef.current = resolvedSlug
          setQrDataUrl(png)
          setQrSvg(svg)
        }
      } catch (e) {
        if (!cancelled) {
          setQrError(e instanceof Error ? e.message : 'QR kod se nije mogao generisati.')
          setQrDataUrl('')
          setQrSvg('')
        }
      } finally {
        if (!cancelled) setQrLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [aktivan, resolvedSlug])

  const preuzmiQrPng = () => {
    if (!qrDataUrl || !resolvedSlug) return
    const a = document.createElement('a')
    a.href = qrDataUrl
    a.download = `salon-${resolvedSlug}-qr.png`
    a.rel = 'noopener'
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  const preuzmiQrSvg = () => {
    if (!qrSvg || !resolvedSlug) return
    const blob = new Blob([qrSvg], { type: 'image/svg+xml;charset=utf-8' })
    const u = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = u
    a.download = `salon-${resolvedSlug}-qr.svg`
    a.rel = 'noopener'
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(u)
  }

  const sacuvajProfil = async () => {
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser()

      if (!user || userError) {
        console.error('Greška pri dohvatanju korisnika')
        return
      }

      const radniDaniOd = profil.radni_dani_od.trim() || null
      const radniDaniDo = profil.radni_dani_do.trim() || null
      const subotaOd = profil.subota_od.trim() || null
      const subotaDo = profil.subota_do.trim() || null
      const nedeljaOd = profil.nedelja_zatvoreno ? null : profil.nedelja_od.trim() || null
      const nedeljaDo = profil.nedelja_zatvoreno ? null : profil.nedelja_do.trim() || null
      const updateData = {
        naziv: profil.naziv,
        opis: profil.opis,
        telefon: profil.telefon,
        adresa: profil.adresa,
        grad: profil.grad,
        radno_od: radniDaniOd,
        radno_do: radniDaniDo,
        radni_dani_od: radniDaniOd,
        radni_dani_do: radniDaniDo,
        subota_od: subotaOd,
        subota_do: subotaDo,
        nedelja_od: nedeljaOd,
        nedelja_do: nedeljaDo,
        nedelja_zatvoreno: profil.nedelja_zatvoreno,
        auto_confirm: profil.auto_confirm,
        logo_url: profil.logo,
        boja_primarna: profil.boja_primarna,
        boja_sekundarna: profil.boja_sekundarna,
        boja_akcent: profil.boja_akcent,
        boja_font: profil.boja_font,
      }

      const { error } = await supabase
        .from('saloni')
        .update(updateData as any)
        .eq('id', user.id)

      if (!error) {
        setSacuvano('profil')
        setTimeout(() => setSacuvano(''), 3000)
      } else {
        console.error('Greška pri čuvanju:', error)
        setSacuvano('greska')
        setTimeout(() => setSacuvano(''), 4000)
      }
    } catch (err) {
      console.error('Catch error:', err)
      setSacuvano('greska')
      setTimeout(() => setSacuvano(''), 4000)
    }
  }

  // ...ostatak funkcija ostaje isti (dodajUslugu, obrisiUslugu, itd.)...
  
  const dodajUslugu = async () => {
    const naziv = novaUsluga.naziv.trim()
    const cijena = parseFloat(novaUsluga.cijena.replace(',', '.'))
    const trajanje = parseInt(novaUsluga.trajanje, 10) || 30
    const potrosnja = novaUslugaLager
      .map((item) => ({
        lager_id: item.lager_id,
        kolicina: parseFloat(item.kolicina.replace(',', '.')),
      }))
      .filter((item) => item.lager_id && !Number.isNaN(item.kolicina) && item.kolicina > 0)

    if (!naziv || Number.isNaN(cijena) || cijena <= 0) {
      setUslugaGreska('Unesite naziv i ispravnu cenu.')
      return
    }
    if (novaUslugaLager.length !== potrosnja.length) {
      setUslugaGreska('Za svaku stavku lagera izaberite artikal i unesite količinu veću od nule.')
      return
    }
    if (new Set(potrosnja.map((item) => item.lager_id)).size !== potrosnja.length) {
      setUslugaGreska('Isti artikal iz lagera dodajte samo jednom po usluzi.')
      return
    }

    setUslugaGreska('')
    setUslugaLoading(true)

    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser()
      if (userError || !user) {
        setUslugaGreska('Sesija je istekla. Prijavi se ponovo.')
        return
      }

      if (!salon?.id) {
        setUslugaGreska('Salon nije učitan. Osvežite stranicu ili se ponovo prijavite.')
        return
      }

      const basePayload = {
        salon_id: salon.id,
        naziv,
        cijena,
        trajanje,
        opis: novaUsluga.opis.trim(),
        aktivan: true,
        slika_url: novaUsluga.slika_url?.trim() || null,
      }

      let { data, error } = await (supabase.from('usluge') as any)
        .insert({ ...basePayload, valuta: novaUsluga.valuta })
        .select()
        .single()

      if (error && /valuta|column .* does not exist|schema cache/i.test(error.message)) {
        const retry = await (supabase.from('usluge') as any)
          .insert(basePayload)
          .select()
          .single()
        data = retry.data
        error = retry.error
      }

      if (error || !data) {
        setUslugaGreska(formatSalonFkErrorMessage(error?.message) || 'Dodavanje usluge nije uspelo.')
        return
      }

      let novaPotrosnja: UslugaLagerConsumption[] = []
      if (potrosnja.length > 0) {
        const { data: potrosnjaRows, error: potrosnjaError } = await supabase
          .from('usluga_lager_potrosnja')
          .insert(
            potrosnja.map((item) => ({
              salon_id: salon.id,
              usluga_id: data.id,
              lager_id: item.lager_id,
              kolicina: item.kolicina,
            })),
          )
          .select('id, usluga_id, lager_id, kolicina')

        if (potrosnjaError) {
          setUslugaGreska(
            /relation .*usluga_lager_potrosnja.* does not exist/i.test(potrosnjaError.message)
              ? 'U Supabase pokrenite migraciju 2026-05-07_service_lager_consumption.sql, pa pokušajte ponovo.'
              : potrosnjaError.message,
          )
          await supabase.from('usluge').delete().eq('id', data.id)
          return
        }
        novaPotrosnja = (potrosnjaRows || []).map((row) => {
          const lagerRow = lager.find((l) => l.id === row.lager_id)
          return {
            ...row,
            lager: lagerRow ? { naziv: lagerRow.naziv, jedinica: lagerRow.jedinica } : null,
          }
        }) as UslugaLagerConsumption[]
      }

      setUsluge((prev) => [...prev, data])
      setUslugaLager((prev) => [...prev, ...novaPotrosnja])
      setNovaUsluga({ naziv: '', cijena: '', trajanje: '', opis: '', slika_url: '', valuta: 'RSD' })
      setNovaUslugaLager([])
      setShowNovaUsluga(false)
    } catch {
      setUslugaGreska('Došlo je do greške. Pokušajte ponovo.')
    } finally {
      setUslugaLoading(false)
    }
  }

  const obrisiUslugu = async (id: string) => {
    await supabase.from('usluge').delete().eq('id', id)
    setUsluge(usluge.filter(u => u.id !== id))
    setUslugaLager((prev) => prev.filter((p) => p.usluga_id !== id))
  }

  const otvoriUslugaSlikuPickerNova = () => {
    uslugaSlikaNovaInputRef.current?.click()
  }

  const otvoriUslugaSlikuPickerPostojeca = (uslugaId: string) => {
    uslugaSlikaPostojecaCiljRef.current = uslugaId
    uslugaSlikaPostojecaInputRef.current?.click()
  }

  const handleUslugaSlikaFajlNova = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUslugaGreska('')
    try {
      const dataUrl = await fileToUslugaSlikaDataUrl(file)
      setNovaUsluga((prev) => ({ ...prev, slika_url: dataUrl }))
    } catch (err) {
      setUslugaGreska(err instanceof Error ? err.message : 'Slika nije učitana.')
    }
  }

  const handleUslugaSlikaFajlPostojeca = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const cilj = uslugaSlikaPostojecaCiljRef.current
    uslugaSlikaPostojecaCiljRef.current = null
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !cilj) return
    setUslugaGreska('')
    setUslugaSlikaBusyId(cilj)
    try {
      const dataUrl = await fileToUslugaSlikaDataUrl(file)
      const { data: updatedRows, error } = await supabase
        .from('usluge')
        .update({ slika_url: dataUrl })
        .eq('id', cilj)
        .select('id, slika_url')
      if (error) {
        const msg = /slika_url|column .* does not exist|schema cache/i.test(error.message)
          ? 'U Supabase pokrenite migracije 2026-05-21_usluge_slika_url.sql ili 2026-05-22_usluge_slika_url_ensure.sql, pa pokušajte ponovo.'
          : error.message
        setUslugaGreska(msg)
        return
      }
      const updated = updatedRows?.[0]
      if (!updated) {
        setUslugaGreska(
          'Slika nije sačuvana (baza nije vratila ažuriran red). Proverite da li ste prijavljeni kao vlasnik ovog salona, osvežite stranicu, pa u Supabase proverite migraciju za kolonu slika_url.',
        )
        return
      }
      setUsluge((prev) => prev.map((u) => (u.id === cilj ? { ...u, slika_url: updated.slika_url } : u)))
    } catch (err) {
      setUslugaGreska(err instanceof Error ? err.message : 'Slika nije učitana.')
    } finally {
      setUslugaSlikaBusyId(null)
    }
  }

  const ukloniSlikuUsluge = async (id: string) => {
    setUslugaGreska('')
    setUslugaSlikaBusyId(id)
    try {
      const { data: clearedRows, error } = await supabase
        .from('usluge')
        .update({ slika_url: null })
        .eq('id', id)
        .select('id, slika_url')
      if (error) {
        const msg = /slika_url|column .* does not exist|schema cache/i.test(error.message)
          ? 'U Supabase pokrenite migracije 2026-05-21_usluge_slika_url.sql ili 2026-05-22_usluge_slika_url_ensure.sql, pa pokušajte ponovo.'
          : error.message
        setUslugaGreska(msg)
        return
      }
      if (!clearedRows?.[0]) {
        setUslugaGreska('Uklanjanje slike nije uspelo. Osvežite stranicu i pokušajte ponovo.')
        return
      }
      setUsluge((prev) => prev.map((u) => (u.id === id ? { ...u, slika_url: null } : u)))
    } finally {
      setUslugaSlikaBusyId(null)
    }
  }

  const dodajZaposlenog = async () => {
    const ime = noviZaposleni.ime.trim()
    const uloga = noviZaposleni.uloga.trim()
    setZaposleniGreska('')
    if (!ime) {
      setZaposleniGreska('Unesite ime zaposlenog.')
      return
    }
    if (!salon?.id) {
      setZaposleniGreska('Salon nije učitan. Osvežite stranicu.')
      return
    }
    const sched = validateEmployeeSchedule(noviZaposleni)
    if (!sched.ok) {
      setZaposleniGreska(sched.error)
      return
    }
    setZaposleniSaving(true)
    try {
      const hasSchedule = Boolean(sched.smjena_od || sched.smjena_do || sched.pauza_od || sched.pauza_do)
      let { data, error } = await supabase
        .from('zaposleni')
        .insert({
          salon_id: salon.id,
          ime,
          uloga: uloga || null,
          foto_url: noviZaposleni.foto_url || null,
          smjena_od: sched.smjena_od,
          smjena_do: sched.smjena_do,
          pauza_od: sched.pauza_od,
          pauza_do: sched.pauza_do,
          aktivan: true,
        })
        .select()
        .single()

      if (error && /smjena_od|smjena_do|pauza_od|pauza_do|column|schema cache/i.test(error.message)) {
        if (!hasSchedule) {
          const fallback = await supabase
            .from('zaposleni')
            .insert({ salon_id: salon.id, ime, uloga: uloga || null, foto_url: noviZaposleni.foto_url || null, aktivan: true })
            .select()
            .single()
          data = fallback.data
          error = fallback.error
        } else {
          setZaposleniGreska('U Supabase pokrenite migraciju 2026-08-27_zaposleni_smjena_pauza.sql da biste sačuvali smjenu i pauzu.')
          return
        }
      }

      if (error || !data) {
        setZaposleniGreska(
          error && /zaposleni|schema cache|does not exist/i.test(error.message)
            ? 'U Supabase pokrenite migraciju 2026-05-13_salon_hours_staff_booking.sql, pa pokušajte ponovo.'
            : error?.message || 'Dodavanje zaposlenog nije uspjelo.',
        )
        return
      }
      setZaposleni((prev) => [...prev, data])
      setNoviZaposleni({ ime: '', uloga: '', foto_url: '', smjena_od: '', smjena_do: '', pauza_od: '', pauza_do: '' })
      setShowNoviZaposleni(false)
      setSacuvano('Zaposleni dodat!')
      setTimeout(() => setSacuvano(''), 2500)
    } finally {
      setZaposleniSaving(false)
    }
  }

  const otvoriUredjivanjeZaposlenog = (z: ZaposleniRow) => {
    setZaposleniGreska('')
    setEditingZaposleniId(z.id)
    setEditZaposleni({
      ime: z.ime || '',
      uloga: z.uloga || '',
      foto_url: z.foto_url || '',
      smjena_od: normalizeTimeHHMM(z.smjena_od) || '',
      smjena_do: normalizeTimeHHMM(z.smjena_do) || '',
      pauza_od: normalizeTimeHHMM(z.pauza_od) || '',
      pauza_do: normalizeTimeHHMM(z.pauza_do) || '',
    })
  }

  const sacuvajIzmjenuZaposlenog = async () => {
    if (!editingZaposleniId) return
    const ime = editZaposleni.ime.trim()
    const uloga = editZaposleni.uloga.trim()
    setZaposleniGreska('')
    if (!ime) {
      setZaposleniGreska('Unesite ime zaposlenog.')
      return
    }
    const sched = validateEmployeeSchedule(editZaposleni)
    if (!sched.ok) {
      setZaposleniGreska(sched.error)
      return
    }
    setZaposleniSaving(true)
    try {
      const hasSchedule = Boolean(sched.smjena_od || sched.smjena_do || sched.pauza_od || sched.pauza_do)
      let { data, error } = await supabase
        .from('zaposleni')
        .update({
          ime,
          uloga: uloga || null,
          foto_url: editZaposleni.foto_url || null,
          smjena_od: sched.smjena_od,
          smjena_do: sched.smjena_do,
          pauza_od: sched.pauza_od,
          pauza_do: sched.pauza_do,
        })
        .eq('id', editingZaposleniId)
        .select()
        .single()

      if (error && /smjena_od|smjena_do|pauza_od|pauza_do|column|schema cache/i.test(error.message)) {
        if (!hasSchedule) {
          const fallback = await supabase
            .from('zaposleni')
            .update({
              ime,
              uloga: uloga || null,
              foto_url: editZaposleni.foto_url || null,
            })
            .eq('id', editingZaposleniId)
            .select()
            .single()
          data = fallback.data
          error = fallback.error
        } else {
          setZaposleniGreska('U Supabase pokrenite migraciju 2026-08-27_zaposleni_smjena_pauza.sql da biste sačuvali smjenu i pauzu.')
          return
        }
      }

      if (error || !data) {
        setZaposleniGreska(error?.message || 'Čuvanje izmjena nije uspjelo.')
        return
      }
      setZaposleni((prev) => prev.map((z) => (z.id === editingZaposleniId ? data : z)))
      setEditingZaposleniId(null)
      setSacuvano('Izmjene zaposlenog su sačuvane!')
      setTimeout(() => setSacuvano(''), 2500)
    } finally {
      setZaposleniSaving(false)
    }
  }

  const podesiAktivnostZaposlenog = async (id: string, aktivan: boolean) => {
    const { error } = await supabase.from('zaposleni').update({ aktivan }).eq('id', id)
    if (error) {
      setZaposleniGreska(error.message)
      return
    }
    setZaposleni((prev) => prev.map((z) => (z.id === id ? { ...z, aktivan } : z)))
  }

  const obrisiZaposlenog = async (id: string) => {
    const { error } = await supabase.from('zaposleni').delete().eq('id', id)
    if (error) {
      setZaposleniGreska(error.message)
      return
    }
    if (editingZaposleniId === id) setEditingZaposleniId(null)
    setZaposleni((prev) => prev.filter((z) => z.id !== id))
  }

  const dodajLager = async () => {
    if (!noviLager.naziv || !noviLager.kolicina) return
    setLagerGreska('')
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    if (!salon?.id) {
      setLagerGreska('Salon nije učitan. Osvežite stranicu.')
      return
    }
    const kol = parseInt(noviLager.kolicina)
    const min = parseInt(noviLager.minimum) || 0
    const { data, error } = await supabase.from('lager').insert({
      salon_id: salon.id,
      naziv: noviLager.naziv,
      kategorija: noviLager.kategorija || 'Ostalo',
      kolicina: kol,
      minimum: min,
      jedinica: noviLager.jedinica
    }).select().single()
    if (error) {
      setLagerGreska(formatSalonFkErrorMessage(error.message))
      return
    }
    if (data) {
      setLager([...lager, data])
      setNoviLager({ naziv: '', kategorija: '', kolicina: '', minimum: '', jedinica: 'kom' })
      setShowNoviLager(false)
    }
  }

  const potvrdiPrijemZalihe = async () => {
    const id = lagerPrijem.lagerId
    if (!id) return
    const sid = salon?.id
    if (!sid) {
      setLagerPrijemGreska('Salon nije učitan. Osvežite stranicu.')
      return
    }
    const dodatak = parseInt(lagerPrijem.kolicina, 10)
    if (!Number.isFinite(dodatak) || dodatak <= 0 || dodatak > 1_000_000) {
      setLagerPrijemGreska('Unesite celu pozitivnu količinu koju dodajete na zalihu (npr. 5).')
      return
    }
    const row = lager.find((x) => x.id === id)
    if (!row) return
    setLagerPrijemGreska('')
    setLagerPrijemLoading(true)
    const nova = Number(row.kolicina) + dodatak
    const { data, error } = await supabase
      .from('lager')
      .update({ kolicina: nova })
      .eq('id', id)
      .eq('salon_id', sid)
      .select()
      .single()
    setLagerPrijemLoading(false)
    if (error) {
      setLagerPrijemGreska(formatSalonFkErrorMessage(error.message))
      return
    }
    if (data) {
      setLager((prev) => prev.map((x) => (x.id === id ? { ...x, kolicina: data.kolicina } : x)))
      setLagerPrijem({ lagerId: null, kolicina: '' })
      setLagerPrijemGreska('')
    }
  }

  const obrisiLager = async (id: string) => {
    if (lagerPrijem.lagerId === id) {
      setLagerPrijem({ lagerId: null, kolicina: '' })
      setLagerPrijemGreska('')
    }
    await supabase.from('lager').delete().eq('id', id)
    setLager(lager.filter(l => l.id !== id))
  }

  const potvrdiTermin = async (id: string) => {
    setTerminiPotvrdaGreska('')
    const { data: { user } } = await supabase.auth.getUser()
    if (!user?.id) {
      setTerminiPotvrdaGreska('Sesija je istekla. Prijavi se ponovo.')
      return
    }
    const sid = salon?.id ?? user.id
    const { error } = await supabase
      .from('termini')
      .update({ status: 'potvrđen' })
      .eq('id', id)
      .eq('salon_id', sid)
    if (error) {
      setTerminiPotvrdaGreska(formatSalonFkErrorMessage(error.message))
      return
    }
    const { data: sessionData } = await supabase.auth.getSession()
    const accessTok = sessionData.session?.access_token
    if (accessTok) {
      try {
        await fetch('/api/salon/notify-customer-termin-potvrden', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessTok}`,
          },
          body: JSON.stringify({ termin_id: id }),
        })
      } catch {
        // Ne blokiraj osvežavanje liste termina ako push/mejl servis privremeno nije dostupan
      }
    }
    const { data: refreshed, error: refErr } = await supabase
      .from('termini')
      .select('*')
      .eq('salon_id', sid)
      .order('datum_vrijeme', { ascending: true })
    const { data: refreshedLager } = await supabase
      .from('lager')
      .select('*')
      .eq('salon_id', sid)
      .order('created_at', { ascending: true })
    if (refErr) {
      setTermini(terminiSaUslugaNazivom(termini.map((t) => (t.id === id ? { ...t, status: 'potvrđen' } : t)), usluge))
      if (refreshedLager) setLager(refreshedLager)
      return
    }
    if (refreshed) setTermini(terminiSaUslugaNazivom(refreshed, usluge))
    if (refreshedLager) setLager(refreshedLager)
  }

  const oznaciDaNijeDosao = async (id: string) => {
    setTerminiPotvrdaGreska('')
    if (!window.confirm('Označiti da se kupac nije pojavio? Kupac dobija blokadu (1. prekršaj 7 dana, 2. prekršaj 1 mjesec, 3. trajna blokada).')) return
    const { data: { session } } = await supabase.auth.getSession()
    const token = session?.access_token
    if (!token) {
      setTerminiPotvrdaGreska('Sesija je istekla. Prijavi se ponovo.')
      return
    }
    const res = await fetch(`/api/appointments/${id}/no-show`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    })
    const data = (await res.json()) as { error?: string }
    if (!res.ok || data.error) {
      setTerminiPotvrdaGreska(data.error || 'Označavanje nedolaska nije uspelo.')
      return
    }
    const sid = salon?.id ?? session.user.id
    const { data: refreshed } = await supabase
      .from('termini')
      .select('*')
      .eq('salon_id', sid)
      .order('datum_vrijeme', { ascending: true })
    if (refreshed) setTermini(terminiSaUslugaNazivom(refreshed, usluge))
    await osveziCrnuListu()
  }

  const sacuvajLojalnost = async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    const payload = {
      aktivan: lojalnost.aktivan,
      tip: lojalnost.tip,
      svaki_koji: lojalnost.svaki_koji,
      vrijednost: lojalnost.vrijednost,
    }
    const { data: existing } = await supabase.from('lojalnost').select('id').eq('salon_id', user.id).single()
    if (existing) {
      await supabase.from('lojalnost').update(payload).eq('salon_id', user.id)
    } else {
      await supabase.from('lojalnost').insert({ ...payload, salon_id: user.id })
    }
    setSacuvano('lojalnost')
    setTimeout(() => setSacuvano(''), 3000)
  }

  const osveziCrnuListu = async () => {
    const sid = salon?.id || (await supabase.auth.getUser()).data.user?.id
    if (!sid) return
    const { data, error } = await supabase
      .from('kupci_crna_lista')
      .select('*, saloni ( naziv )')
      .eq('salon_id', sid)
      .order('created_at', { ascending: false })
    if (!error && data) {
      const nowMs = Date.now()
      setCrnaLista(
        data.filter((r) => r.aktivan !== false && (!r.blocked_until || new Date(r.blocked_until).getTime() > nowMs)),
      )
    }
  }

  const ukloniSaCrneListe = async (id: string) => {
    setCrnaRučnoGreska('')
    setCrnaUkloniLoadingId(id)
    try {
      const { data, error } = await supabase.rpc('salon_ukloni_kupca_sa_crne_liste', { p_id: id })
      if (error) {
        const missingFn = /salon_ukloni_kupca_sa_crne_liste|function .* does not exist|Could not find the function/i.test(error.message)
        if (!missingFn) {
          setCrnaRučnoGreska(error.message)
          return
        }
        const sid = salon?.id || (await supabase.auth.getUser()).data.user?.id
        if (!sid) return
        const { error: delErr } = await supabase.from('kupci_crna_lista').delete().eq('id', id).eq('salon_id', sid)
        if (delErr) {
          setCrnaRučnoGreska(delErr.message)
          return
        }
      } else {
        const r = data as { ok?: boolean; error?: string } | null
        if (r && r.ok === false) {
          setCrnaRučnoGreska(r.error || 'Uklanjanje blokade nije uspjelo.')
          return
        }
      }
      setCrnaLista((prev) => prev.filter((item) => item.id !== id))
    } finally {
      setCrnaUkloniLoadingId(null)
    }
  }

  const dodajNaCrnuListu = async () => {
    setCrnaRučnoGreska('')
    const tel = crnaRučnoTelefon.trim()
    if (!tel) {
      setCrnaRučnoGreska('Unesite broj telefona.')
      return
    }
    setCrnaRučnoLoading(true)
    try {
      const { data, error } = await supabase.rpc('salon_dodaj_kupca_u_crnu_listu', {
        p_telefon: tel,
        p_ime: crnaRučnoIme.trim() || null,
      })
      if (error) {
        setCrnaRučnoGreska(error.message)
        return
      }
      const r = data as { ok?: boolean; error?: string } | null
      if (r && r.ok === false) {
        setCrnaRučnoGreska(r.error || 'Dodavanje nije uspelo.')
        return
      }
      setCrnaRučnoTelefon('')
      setCrnaRučnoIme('')
      await osveziCrnuListu()
    } finally {
      setCrnaRučnoLoading(false)
    }
  }

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      if (file.size > 2 * 1024 * 1024) { alert('Fajl je prevelik! Maksimalno 2MB.'); return }
      const reader = new FileReader()
      reader.onload = ev => setProfil({ ...profil, logo: ev.target?.result as string })
      reader.readAsDataURL(file)
    }
  }

  const obrisiGalerijuSliku = async (id: string) => {
    if (!salon?.id) return
    try {
      await (supabase.from('salon_slike') as any).delete().eq('id', id).eq('salon_id', salon.id)
      setSalonSlike(prev => prev.filter(s => s.id !== id))
    } catch (err) {
      console.error('Delete error:', err)
    }
  }

  const handleZaposleniFotoUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'new' | 'edit' = 'new',
  ) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 2 * 1024 * 1024) {
      setZaposleniGreska('Fotografija je prevelika. Maksimalno 2MB.')
      e.target.value = ''
      return
    }
    const reader = new FileReader()
    reader.onload = ev => {
      const result = String(ev.target?.result || '')
      if (target === 'edit') {
        setEditZaposleni((prev) => ({ ...prev, foto_url: result }))
      } else {
        setNoviZaposleni((prev) => ({ ...prev, foto_url: result }))
      }
      setZaposleniGreska('')
    }
    reader.readAsDataURL(file)
  }

  const handleOdjava = async () => {
    await supabase.auth.signOut()
    router.push('/')
  }

  const promijeniLozinku = async () => {
    setPasswordGreska('')
    setPasswordUspjeh('')
    if (!passwordData.new || passwordData.new.length < 6) {
      setPasswordGreska('Nova lozinka mora imati najmanje 6 znakova.')
      return
    }
    if (passwordData.new !== passwordData.confirm) {
      setPasswordGreska('Lozinke se ne podudaraju.')
      return
    }
    setPasswordLoading(true)
    try {
      const { error } = await supabase.auth.updateUser({ password: passwordData.new })
      if (error) {
        setPasswordGreska(error.message)
        return
      }
      setPasswordUspjeh('Lozinka je uspješno promijenjena!')
      setPasswordData({ current: '', new: '', confirm: '' })
      setTimeout(() => { setShowPasswordModal(false); setPasswordUspjeh('') }, 2000)
    } catch (e) {
      setPasswordGreska(e instanceof Error ? e.message : 'Greška pri promjeni lozinke.')
    } finally {
      setPasswordLoading(false)
    }
  }

  // Stiilo definicije
  const inputStyle: React.CSSProperties = {
    outline: 'none', width: '100%', fontSize: '14px', background: '#1a1a1a',
    border: `0.5px solid ${goldBorder}`, color: text, padding: '12px 14px',
    borderRadius: '10px', fontFamily: 'sans-serif'
  }
  const labelStyle: React.CSSProperties = {
    fontSize: '11px', color: muted, display: 'block', marginBottom: '5px', letterSpacing: '.3px'
  }
  const cardStyle: React.CSSProperties = {
    background: '#161616', border: `0.5px solid ${goldBorder}`, borderRadius: '16px', padding: '24px'
  }
  const btnGold: React.CSSProperties = {
    background: `linear-gradient(135deg,${gold},#b8960c)`, color: '#0a0a0a',
    border: 'none', padding: '10px 20px', borderRadius: '10px',
    fontWeight: 600, fontSize: '13px', cursor: 'pointer', fontFamily: 'sans-serif'
  }
  const btnOutline: React.CSSProperties = {
    background: 'transparent', color: muted, border: `0.5px solid ${goldBorder}`,
    padding: '10px 20px', borderRadius: '10px', fontSize: '13px',
    cursor: 'pointer', fontFamily: 'sans-serif'
  }
  const dashboardStyles: DashboardStyles = {
    gold,
    goldFaint,
    goldBorder,
    muted,
    text,
    inputStyle,
    labelStyle,
    cardStyle,
    btnGold,
    btnOutline,
  }

  const renderEmployeeAvatar = (z: Pick<ZaposleniRow, 'ime' | 'foto_url'>, size = 46) => (
    z.foto_url ? (
      // eslint-disable-next-line @next/next/no-img-element -- spoljni URL zaposlenog; Image zahteva konfiguraciju domena
      <img
        src={z.foto_url}
        alt={z.ime}
        style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', border: `1px solid ${goldBorder}`, flexShrink: 0 }}
      />
    ) : (
      <div
        style={{
          width: size,
          height: size,
          borderRadius: '50%',
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: `linear-gradient(135deg,${goldFaint},rgba(212,175,55,.04))`,
          border: `1px solid ${goldBorder}`,
          color: gold,
          fontSize: Math.max(12, Math.round(size * 0.32)),
          fontWeight: 700,
          letterSpacing: -1,
        }}
      >
        {employeeInitials(z.ime)}
      </div>
    )
  )

  const otvoriRucniUnosTermina = () => {
    setRucniTerminGreska('')
    setRucniTerminUspjeh('')
    setRucniTermin({
      telefon: '',
      ime: '',
      usluga_id: aktivneUsluge[0]?.id || '',
      zaposleni_id: aktivniZaposleni.length === 1 ? aktivniZaposleni[0].id : '',
      datum: getLocalDateKey(new Date()),
      vrijeme: '',
      napomena: '',
    })
    setShowRucniTerminModal(true)
  }

  const sacuvajRucniTermin = async () => {
    setRucniTerminGreska('')
    const telefon = rucniTermin.telefon.trim()
    const ime = rucniTermin.ime.trim()
    if (telefon.replace(/\D/g, '').length < 5) {
      setRucniTerminGreska('Unesite ispravan broj telefona klijenta.')
      return
    }
    if (ime.length < 2) {
      setRucniTerminGreska('Unesite ime i prezime klijenta.')
      return
    }
    if (!rucniTermin.usluga_id) {
      setRucniTerminGreska('Izaberite uslugu.')
      return
    }
    const effectiveZapId =
      rucniTermin.zaposleni_id || (aktivniZaposleni.length === 1 ? aktivniZaposleni[0].id : '')
    if (aktivniZaposleni.length > 1 && !effectiveZapId) {
      setRucniTerminGreska('Izaberite zaposlenog kako bi se spriječilo preklapanje termina.')
      return
    }
    if (!rucniTermin.datum || !rucniTermin.vrijeme) {
      setRucniTerminGreska('Izaberite datum i slobodan termin.')
      return
    }
    if (!salon?.id) {
      setRucniTerminGreska('Salon nije učitan. Osvežite stranicu.')
      return
    }

    setRucniTerminSaving(true)
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token
      if (!token) {
        setRucniTerminGreska('Sesija je istekla. Prijavite se ponovo.')
        return
      }

      const res = await fetch('/api/salon/termini', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          salon_id: salon.id,
          ime_klijenta: ime,
          telefon_klijenta: telefon,
          usluga_id: rucniTermin.usluga_id,
          zaposleni_id: effectiveZapId || null,
          datum: rucniTermin.datum,
          vrijeme: rucniTermin.vrijeme,
          napomena: rucniTermin.napomena.trim(),
        }),
      })

      const data = (await res.json()) as { error?: string; termin?: TerminRow }
      if (!res.ok || data.error) {
        setRucniTerminGreska(data.error || 'Upis termina nije uspio.')
        if (res.status === 409) {
          setRucniSlotsReloadNonce((n) => n + 1)
        }
        return
      }

      const [{ data: refreshedTermini }, { data: refreshedLager }] = await Promise.all([
        supabase
          .from('termini')
          .select('*')
          .eq('salon_id', salon.id)
          .order('datum_vrijeme', { ascending: true }),
        supabase
          .from('lager')
          .select('*')
          .eq('salon_id', salon.id)
          .order('created_at', { ascending: true }),
      ])

      if (refreshedTermini) {
        setTermini(terminiSaUslugaNazivom(refreshedTermini, usluge))
      } else if (data.termin) {
        setTermini((prev) => terminiSaUslugaNazivom([...prev, data.termin as TerminRow], usluge))
      }
      if (refreshedLager) setLager(refreshedLager)

      setShowRucniTerminModal(false)
      setRucniTerminUspjeh(`Termin za ${ime} (${rucniTermin.datum} u ${rucniTermin.vrijeme}) je uspješno upisan i potvrđen!`)
      setTimeout(() => setRucniTerminUspjeh(''), 4500)
    } catch {
      setRucniTerminGreska('Došlo je do greške pri upisu termina.')
    } finally {
      setRucniTerminSaving(false)
    }
  }

  // Render funkcije ostaju identične...
  const renderPregled = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {rucniTerminUspjeh && (
        <div style={{ background: 'rgba(50,200,100,.1)', border: '0.5px solid rgba(50,200,100,.3)', borderRadius: '12px', padding: '12px 16px', fontSize: '13px', color: '#4caf81' }}>
          ✓ {rucniTerminUspjeh}
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: '12px' }}>
        {[
          { label: 'Termini danas', value: danasnjiTermini.length.toString(), icon: '📅' },
          { label: 'Budući termini', value: buduciTermini.length.toString(), icon: '⏭️' },
          { label: 'Prošli termini', value: prosliTermini.length.toString(), icon: '↩️' },
          { label: 'Ukupno termina', value: termini.length.toString(), icon: '📋' },
        ].map((s, i) => (
          <div key={i} style={{ ...cardStyle, textAlign: 'center' }}>
            <div style={{ fontSize: '24px', marginBottom: '8px' }}>{s.icon}</div>
            <div style={{ fontSize: '20px', fontWeight: 500, color: gold, marginBottom: '4px' }}>{s.value}</div>
            <div style={{ fontSize: '11px', color: muted }}>{s.label}</div>
          </div>
        ))}
      </div>

      <div style={cardStyle}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '16px' }}>
          <div>
            <h3 style={{ fontSize: '15px', fontWeight: 500, color: text, marginBottom: '4px' }}>Današnji termini</h3>
            <p style={{ fontSize: '12px', color: muted }}>{formatDateLabel(todayKey)}</p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              style={{ ...btnGold, padding: '8px 14px', fontSize: '12px' }}
              onClick={otvoriRucniUnosTermina}
            >
              + Ručni unos termina
            </button>
            <button
              type="button"
              style={{ ...btnOutline, padding: '8px 12px', fontSize: '12px' }}
              onClick={() => {
                setAktivan('termini')
                setTerminFilter('danas')
                setIzabraniDatum(todayKey)
              }}
            >
              Otvori kalendar →
            </button>
          </div>
        </div>
        {danasnjiTermini.length === 0
          ? <p style={{ fontSize: '13px', color: muted }}>Za danas nema zakazanih termina.</p>
          : danasnjiTermini.slice(0, 6).map((t, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 0', borderBottom: i < 4 ? `0.5px solid rgba(255,255,255,.06)` : 'none', gap: '12px', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{ width: '44px', height: '44px', background: goldFaint, borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px', fontWeight: 600, color: gold, flexShrink: 0, textAlign: 'center' }}>
                  {formatVremeBelgrad(t.datum_vrijeme)}
                </div>
                <div>
                  <div style={{ fontSize: '14px', color: text, fontWeight: 500 }}>{t.ime_klijenta}</div>
                  <div style={{ fontSize: '12px', color: muted }}>{t.usluge?.naziv || 'Bez usluge'} · {formatDatumBelgrad(t.datum_vrijeme)}</div>
                </div>
              </div>
              <div
                style={{
                  fontSize: '11px',
                  padding: '4px 10px',
                  borderRadius: '20px',
                  background:
                    t.status === 'potvrđen'
                      ? 'rgba(50,200,100,.1)'
                      : t.status === 'otkazan'
                        ? 'rgba(200,80,80,.12)'
                        : goldFaint,
                  color: t.status === 'potvrđen' ? '#4caf81' : t.status === 'otkazan' ? '#e07a7a' : gold,
                  border: `0.5px solid ${
                    t.status === 'potvrđen'
                      ? 'rgba(50,200,100,.2)'
                      : t.status === 'otkazan'
                        ? 'rgba(220,100,100,.3)'
                        : goldBorder
                  }`,
                }}
              >
                {t.status}
              </div>
            </div>
          ))
        }
      </div>

      <div style={cardStyle}>
        <h3 style={{ fontSize: '15px', fontWeight: 500, color: text, marginBottom: '12px' }}>⚠️ Upozorenja lagera</h3>
        {lager.filter(l => l.kolicina <= l.minimum).length === 0
          ? <p style={{ fontSize: '13px', color: muted }}>Sve zalihe su uredne ✓</p>
          : lager.filter(l => l.kolicina <= l.minimum).map((l, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 14px', background: 'rgba(220,80,50,.08)', border: '0.5px solid rgba(220,80,50,.2)', borderRadius: '10px', marginBottom: '8px' }}>
              <span style={{ fontSize: '13px', color: '#ff6b6b' }}>⚠️ {l.naziv} — samo {l.kolicina} {l.jedinica} (min: {l.minimum})</span>
            </div>
          ))
        }
      </div>
    </div>
  )

  const renderNalog = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {sauvano === 'profil' && (
        <div style={{ background: 'rgba(50,200,100,.1)', border: '0.5px solid rgba(50,200,100,.3)', borderRadius: '12px', padding: '12px 16px', fontSize: '13px', color: '#4caf81' }}>
          ✓ Podaci su uspešno sačuvani!
        </div>
      )}
      {sauvano === 'greska' && (
        <div style={{ background: 'rgba(220,50,50,.1)', border: '0.5px solid rgba(220,50,50,.3)', borderRadius: '12px', padding: '12px 16px', fontSize: '13px', color: '#ff6b6b' }}>
          ✗ Greška pri čuvanju podataka. Provjerite da li je migracija pokrenuta u Supabase bazi.
        </div>
      )}

      <div style={cardStyle}>
        <h3 style={{ fontSize: '15px', fontWeight: 500, color: text, marginBottom: '16px' }}>Nalog (account)</h3>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
          <div>
            <label style={labelStyle}>EMAIL</label>
            <div style={{ fontSize: '14px', color: text, padding: '8px 0' }}>{nalogEmail || 'Učitavanje…'}</div>
          </div>
          <button
            style={btnOutline}
            onClick={() => { setShowPasswordModal(true); setPasswordGreska(''); setPasswordUspjeh(''); setPasswordData({ current: '', new: '', confirm: '' }) }}
          >
            Promijeni lozinku
          </button>
        </div>
      </div>

      {showPasswordModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px' }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowPasswordModal(false) }}>
          <div style={{ ...cardStyle, maxWidth: '420px', width: '100%' }}>
            <h3 style={{ fontSize: '15px', fontWeight: 500, color: text, marginBottom: '16px' }}>Promjena lozinke</h3>
            {passwordGreska && (
              <div style={{ background: 'rgba(220,50,50,.1)', border: '0.5px solid rgba(220,50,50,.3)', borderRadius: '10px', padding: '10px 12px', fontSize: '12px', color: '#ff6b6b', marginBottom: '12px' }}>{passwordGreska}</div>
            )}
            {passwordUspjeh && (
              <div style={{ background: 'rgba(50,200,100,.1)', border: '0.5px solid rgba(50,200,100,.3)', borderRadius: '10px', padding: '10px 12px', fontSize: '12px', color: '#4caf81', marginBottom: '12px' }}>{passwordUspjeh}</div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <input style={inputStyle} type="password" placeholder="Nova lozinka (min 6 znakova)" value={passwordData.new}
                onChange={e => setPasswordData({ ...passwordData, new: e.target.value })} />
              <input style={inputStyle} type="password" placeholder="Potvrdi novu lozinku" value={passwordData.confirm}
                onChange={e => setPasswordData({ ...passwordData, confirm: e.target.value })} />
              <div style={{ display: 'flex', gap: '10px' }}>
                <button style={{ ...btnGold, flex: 1 }} onClick={promijeniLozinku} disabled={passwordLoading}>
                  {passwordLoading ? 'Čuvanje…' : 'Sačuvaj'}
                </button>
                <button style={btnOutline} onClick={() => setShowPasswordModal(false)}>Odustani</button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div style={cardStyle}>
        <h3 style={{ fontSize: '15px', fontWeight: 500, color: text, marginBottom: '20px' }}>Logo salona</h3>
        <div style={{ display: 'flex', alignItems: 'center', gap: '20px', flexWrap: 'wrap' }}>
          <div style={{ width: '100px', height: '100px', borderRadius: '16px', background: goldFaint, border: `0.5px dashed ${gold}`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, overflow: 'hidden', cursor: 'pointer' }}
            onClick={() => document.getElementById('logo-upload')?.click()}>
            {profil.logo
              // eslint-disable-next-line @next/next/no-img-element -- logo kao data URL ili spoljni fajl
              ? <img src={profil.logo} alt="logo" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              : <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: '28px', marginBottom: '4px' }}>📷</div>
                <div style={{ fontSize: '10px', color: muted }}>Dodaj logo</div>
              </div>
            }
          </div>
          <div>
            <p style={{ fontSize: '13px', color: muted, lineHeight: 1.7, marginBottom: '12px' }}>
              Preporučena veličina: 400x400px<br />Format: JPG, PNG · Max: 2MB
            </p>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button style={btnGold} onClick={() => document.getElementById('logo-upload')?.click()}>Učitaj logo</button>
              {profil.logo && <button style={btnOutline} onClick={() => setProfil({ ...profil, logo: '' })}>Ukloni</button>}
            </div>
          </div>
          <input id="logo-upload" type="file" accept="image/*" style={{ display: 'none' }} onChange={handleLogoUpload} />
        </div>
      </div>

      <div style={cardStyle}>
        <h3 style={{ fontSize: '15px', fontWeight: 500, color: text, marginBottom: '20px' }}>Informacije o salonu</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: '14px' }}>
          {([
            { label: 'NAZIV SALONA', key: 'naziv', placeholder: 'Ime vašeg salona' },
            { label: 'TELEFON', key: 'telefon', placeholder: '+381 60 000 000' },
            { label: 'ADRESA', key: 'adresa', placeholder: 'Ulica i broj' },
            { label: 'GRAD', key: 'grad', placeholder: 'Vaš grad' },
          ] satisfies ProfilTextField[]).map(f => (
            <div key={f.key}>
              <label style={labelStyle}>{f.label}</label>
              <input style={inputStyle} value={profil[f.key]} placeholder={f.placeholder}
                onChange={e => setProfil({ ...profil, [f.key]: e.target.value })} />
            </div>
          ))}
          <div style={{ gridColumn: '1/-1' }}>
            <label style={labelStyle}>OPIS SALONA</label>
            <textarea style={{ ...inputStyle, height: '80px', resize: 'none' } as React.CSSProperties}
              value={profil.opis} placeholder="Kratki opis vašeg salona..."
              onChange={e => setProfil({ ...profil, opis: e.target.value })} />
          </div>
        </div>
      </div>

      <div style={cardStyle}>
        <h3 style={{ fontSize: '15px', fontWeight: 500, color: text, marginBottom: '20px' }}>Brend boje</h3>
        <p style={{ fontSize: '12px', color: muted, marginBottom: '16px', lineHeight: 1.6 }}>
          Boje se primjenjuju na javnoj stranici vašeg salona (/salon/slug).
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: '14px' }}>
          {([
            { label: 'PRIMARNA', key: 'boja_primarna' as const },
            { label: 'SEKUNDARNA', key: 'boja_sekundarna' as const },
            { label: 'AKCENT', key: 'boja_akcent' as const },
            { label: 'BOJA TEKSTA', key: 'boja_font' as const },
          ]).map(f => (
            <div key={f.key}>
              <label style={labelStyle}>{f.label}</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <input
                  type="color"
                  value={profil[f.key]}
                  onChange={e => setProfil({ ...profil, [f.key]: e.target.value })}
                  style={{ width: '44px', height: '44px', padding: 0, border: `0.5px solid ${goldBorder}`, borderRadius: '10px', cursor: 'pointer', background: 'transparent' }}
                />
                <input
                  style={{ ...inputStyle, flex: 1 }}
                  value={profil[f.key]}
                  placeholder="#d4af37"
                  onChange={e => setProfil({ ...profil, [f.key]: e.target.value })}
                />
              </div>
            </div>
          ))}
        </div>
        <div style={{ marginTop: '16px', display: 'flex', gap: '8px', flexWrap: 'wrap', padding: '14px', borderRadius: '12px', background: profil.boja_sekundarna, border: `0.5px solid ${goldBorder}` }}>
          <span style={{ padding: '8px 14px', borderRadius: '8px', background: profil.boja_primarna, color: '#0a0a0a', fontSize: '12px', fontWeight: 600 }}>Primarna</span>
          <span style={{ padding: '8px 14px', borderRadius: '8px', background: profil.boja_akcent, color: '#0a0a0a', fontSize: '12px', fontWeight: 600 }}>Akcent</span>
          <span style={{ padding: '8px 14px', borderRadius: '8px', color: profil.boja_font, fontSize: '13px' }}>Primjer teksta</span>
        </div>
      </div>

      <div style={cardStyle}>
        <h3 style={{ fontSize: '15px', fontWeight: 500, color: text, marginBottom: '20px' }}>Radno vreme</h3>
        <p style={{ fontSize: '12px', color: muted, lineHeight: 1.6, marginBottom: '14px' }}>
          Polja su opciona. Unesi ponedeljak-petak, subotu posebno, a za nedelju izaberi vreme ili označi da ne radiš.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: '14px' }}>
          <div>
            <label style={labelStyle}>PON-PET OD</label>
            <input style={inputStyle} type="time" value={profil.radni_dani_od} onChange={e => setProfil({ ...profil, radni_dani_od: e.target.value })} />
          </div>
          <div>
            <label style={labelStyle}>PON-PET DO</label>
            <input style={inputStyle} type="time" value={profil.radni_dani_do} onChange={e => setProfil({ ...profil, radni_dani_do: e.target.value })} />
          </div>
          <div>
            <label style={labelStyle}>SUBOTA OD</label>
            <input style={inputStyle} type="time" value={profil.subota_od} onChange={e => setProfil({ ...profil, subota_od: e.target.value })} />
          </div>
          <div>
            <label style={labelStyle}>SUBOTA DO</label>
            <input style={inputStyle} type="time" value={profil.subota_do} onChange={e => setProfil({ ...profil, subota_do: e.target.value })} />
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: '10px', gridColumn: '1/-1', color: text, fontSize: '13px' }}>
            <input
              type="checkbox"
              checked={profil.nedelja_zatvoreno}
              onChange={e => setProfil({ ...profil, nedelja_zatvoreno: e.target.checked })}
            />
            Nedeljom ne radimo
          </label>
          {!profil.nedelja_zatvoreno && (
            <>
              <div>
                <label style={labelStyle}>NEDELJA OD</label>
                <input style={inputStyle} type="time" value={profil.nedelja_od} onChange={e => setProfil({ ...profil, nedelja_od: e.target.value })} />
              </div>
              <div>
                <label style={labelStyle}>NEDELJA DO</label>
                <input style={inputStyle} type="time" value={profil.nedelja_do} onChange={e => setProfil({ ...profil, nedelja_do: e.target.value })} />
              </div>
            </>
          )}
        </div>
      </div>

      <div style={cardStyle}>
        <h3 style={{ fontSize: '15px', fontWeight: 500, color: text, marginBottom: '12px' }}>Potvrda termina</h3>
        <label style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer', color: text, fontSize: '13px' }}>
          <input
            type="checkbox"
            checked={profil.auto_confirm}
            onChange={e => setProfil({ ...profil, auto_confirm: e.target.checked })}
            style={{ width: '18px', height: '18px', accentColor: gold, cursor: 'pointer' }}
          />
          <div>
            <div style={{ fontWeight: 500 }}>Automatska potvrda termina</div>
            <div style={{ fontSize: '11px', color: muted, marginTop: '2px' }}>
              Novi termini se automatski potvrđuju bez ručnog odobrenja
            </div>
          </div>
        </label>
      </div>

      {/* Galerija slika */}
      <div style={{ ...cardStyle, maxWidth: '520px' }}>
        <h3 style={{ fontSize: '15px', fontWeight: 500, color: text, marginBottom: '12px' }}>🏆 Istaknuti radovi</h3>
        <p style={{ fontSize: '12px', color: muted, lineHeight: 1.55, marginBottom: '14px' }}>
          Slike će biti prikazane na tvojoj javnoj stranici. Maksimalna veličina: 5 MB.
        </p>
        <input
          ref={galerijaSlikaInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (!file) return
            if (file.size > 5 * 1024 * 1024) {
              alert('Slika je prevelika. Maksimalno 5 MB.')
              if (galerijaSlikaInputRef.current) galerijaSlikaInputRef.current.value = ''
              return
            }
            setGalerijaUploading(true)
            const reader = new FileReader()
            reader.onload = (ev) => {
              setNovaGalSlika(prev => ({ ...prev, url: String(ev.target?.result || '') }))
              setGalerijaUploading(false)
            }
            reader.onerror = () => { alert('Greška pri učitavanju slike.'); setGalerijaUploading(false) }
            reader.readAsDataURL(file)
          }}
        />
        {/* Lista postojećih slika */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '14px' }}>
          {salonSlike.map(s => (
            <div key={s.id} style={{ display: 'flex', gap: '12px', alignItems: 'center', background: '#1e1e1e', borderRadius: '10px', padding: '10px' }}>
              <div style={{ width: '70px', height: '52px', borderRadius: '6px', overflow: 'hidden', flexShrink: 0, background: '#111' }}>
                <img src={s.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
              </div>
              <div style={{ flex: 1, fontSize: '12px', color: text, fontWeight: s.opis ? 500 : 400 }}>{s.opis || '—'}</div>
              <button style={{ ...btnOutline, padding: '6px 12px', fontSize: '11px' }} onClick={() => obrisiGalerijuSliku(s.id)}>Obriši</button>
            </div>
          ))}
        </div>
        {/* Forma za novu sliku */}
        {showNovaGalSlika ? (
          <div style={{ background: '#1e1e1e', borderRadius: '10px', padding: '14px' }}>
            <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
              <div
                onClick={() => galerijaSlikaInputRef.current?.click()}
                style={{ width: '90px', height: '60px', borderRadius: '8px', overflow: 'hidden', border: `0.5px solid ${goldBorder}`, background: goldFaint, flexShrink: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                {novaGalSlika.url ? (
                  <img src={novaGalSlika.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                ) : (
                  <span style={{ fontSize: '22px', color: 'rgba(212,175,55,.3)' }}>📷</span>
                )}
              </div>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <input style={inputStyle} placeholder="Opis (opciono)" value={novaGalSlika.opis} onChange={(e) => setNovaGalSlika(prev => ({ ...prev, opis: e.target.value }))} />
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="button" style={{ ...btnGold, padding: '8px 14px', fontSize: '12px' }} disabled={!novaGalSlika.url} onClick={async () => {
                    if (!salon?.id || !novaGalSlika.url) return
                    try {
                      const { error: insertErr } = await (supabase.from('salon_slike') as any).insert({
                        salon_id: salon.id, url: novaGalSlika.url, opis: novaGalSlika.opis.trim(), redoslijed: 0,
                      })
                      if (insertErr) { alert('Greška: ' + insertErr.message); return }
                      const { data: refreshed } = await (supabase.from('salon_slike') as any)
                        .select('id, url, opis, redoslijed')
                        .eq('salon_id', salon.id)
                        .order('redoslijed', { ascending: true })
                        .order('created_at', { ascending: true })
                      setSalonSlike(refreshed || [])
                      setShowNovaGalSlika(false)
                      setNovaGalSlika({ opis: '', url: '' })
                    } catch { alert('Greška pri čuvanju.') }
                  }}>
                    {galerijaUploading ? '…' : 'Sačuvaj'}
                  </button>
                  <button type="button" style={{ ...btnOutline, padding: '8px 14px', fontSize: '12px' }} onClick={() => { setShowNovaGalSlika(false); setNovaGalSlika({ opis: '', url: '' }) }}>
                    Odustani
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: '8px' }}>
            <button style={{ ...btnGold, padding: '9px 16px', fontSize: '12px' }} onClick={() => { setNovaGalSlika({ opis: '', url: '' }); setShowNovaGalSlika(true) }}>
              ➕ Dodaj sliku
            </button>
          </div>
        )}
      </div>

      <button style={{...btnGold, padding:'14px', borderRadius:'12px', fontSize:'14px', width:'100%'}} onClick={sacuvajProfil}>
        Sačuvaj izmjene ✓
      </button>
    </div>
  )

  const renderUsluge = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', position: 'relative' }}>
      {/* display:none blokira programski click() na nekim pregledačima; ostaje u DOM-u van ekrana */}
      <input
        ref={uslugaSlikaNovaInputRef}
        id="usluga-slika-nova-input"
        type="file"
        accept="image/*,.jpg,.jpeg,.jfif,.pjpeg,.png,.apng,.gif,.webp,.bmp,.tif,.tiff,.svg,.heic,.heif,.avif,.ico"
        style={{
          position: 'absolute',
          left: '-9999px',
          top: 0,
          width: '1px',
          height: '1px',
          opacity: 0,
          overflow: 'hidden',
        }}
        tabIndex={-1}
        aria-label="Izaberi sliku za novu uslugu"
        onChange={(e) => void handleUslugaSlikaFajlNova(e)}
      />
      <input
        ref={uslugaSlikaPostojecaInputRef}
        type="file"
        accept="image/*,.jpg,.jpeg,.jfif,.pjpeg,.png,.apng,.gif,.webp,.bmp,.tif,.tiff,.svg,.heic,.heif,.avif,.ico"
        style={{
          position: 'absolute',
          left: '-9999px',
          top: 0,
          width: '1px',
          height: '1px',
          opacity: 0,
          overflow: 'hidden',
        }}
        tabIndex={-1}
        aria-label="Izaberi sliku za postojeću uslugu"
        onChange={(e) => void handleUslugaSlikaFajlPostojeca(e)}
      />
      {uslugaGreska ? (
        <div
          role="alert"
          style={{
            background: 'rgba(220,50,50,.1)',
            border: '0.5px solid rgba(220,50,50,.3)',
            borderRadius: '10px',
            padding: '10px 12px',
            fontSize: '12px',
            color: '#ff6b6b',
            lineHeight: 1.5,
          }}
        >
          ⚠️ {uslugaGreska}
        </div>
      ) : null}
      {usluge.length === 0 && !showNovaUsluga && (
        <div style={{ ...cardStyle, textAlign: 'center', padding: '40px' }}>
          <div style={{ fontSize: '32px', marginBottom: '12px' }}>💈</div>
          <p style={{ fontSize: '14px', color: muted, marginBottom: '16px' }}>Još nemaš dodanih usluga.</p>
        </div>
      )}
      {usluge.length > 0 ? (
        <>
          <style>{`
            .dash-usluge-grid{display:grid;width:100%;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr));}
            @media(min-width:900px){.dash-usluge-grid{gap:14px;grid-template-columns:repeat(3,minmax(0,1fr));}}
            .dash-usluga-card{display:flex;flex-direction:column;max-width:100%;overflow:hidden;border-radius:14px;background:#161616;border:0.5px solid rgba(212,175,55,.15);}
            .dash-usluga-media{position:relative;width:100%;aspect-ratio:1/1;background:linear-gradient(145deg,${goldFaint},rgba(18,16,12,.95));border-bottom:0.5px solid ${goldBorder};}
            .dash-usluga-media--busy{cursor:default;opacity:0.65;}
            .dash-usluga-media--ok{cursor:pointer;}
            .dash-usluga-media img{width:100%;height:100%;object-fit:cover;display:block;}
            .dash-usluga-ph{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:clamp(18px,11vw,28px);font-weight:700;color:rgba(212,175,55,.35);letter-spacing:0.04em;}
            .dash-usluga-body{padding:10px 11px 12px;display:flex;flex-direction:column;gap:6px;min-height:0;}
            .dash-usluga-title{font-size:clamp(12px,3vw,14px);font-weight:600;color:${text};line-height:1.25;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}
            .dash-usluga-meta{font-size:10px;color:${muted};margin-top:2px;line-height:1.35;}
            .dash-usluga-opis{font-size:10px;color:rgba(245,240,232,.32);margin-top:4px;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}
            .dash-usluga-lager{font-size:10px;color:rgba(245,240,232,.45);margin-top:6px;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}
            .dash-usluga-hint{font-size:9px;color:rgba(245,240,232,.32);line-height:1.45;}
          `}</style>
          <input
            type="text"
            placeholder="🔍 Pretraži usluge..."
            value={searchUsluge}
            onChange={e => setSearchUsluge(e.target.value)}
            style={{ width: '100%', background: '#1a1a1a', border: '0.5px solid rgba(212,175,55,.2)', borderRadius: '10px', padding: '10px 14px', fontSize: '13px', color: text, marginBottom: '10px', boxSizing: 'border-box' }}
          />
          <div className="dash-usluge-grid">
            {usluge
              .filter(u => {
                if (!searchUsluge.trim()) return true
                const t = searchUsluge.toLowerCase()
                return (u.naziv || '').toLowerCase().includes(t)
                  || (u.kategorija || '').toLowerCase().includes(t)
                  || (u.opis || '').toLowerCase().includes(t)
              })
              .map((u) => {
              const busy = uslugaSlikaBusyId === u.id
              const inicijal = (u.naziv || '?').trim().charAt(0).toUpperCase() || '•'
              return (
                <div key={u.id} className="dash-usluga-card">
                  <div
                    role="presentation"
                    onClick={() => {
                      if (!busy) otvoriUslugaSlikuPickerPostojeca(u.id)
                    }}
                    className={`dash-usluga-media${busy ? ' dash-usluga-media--busy' : ' dash-usluga-media--ok'}`}
                    title={busy ? '' : 'Klikni da dodaš ili promeniš sliku'}
                  >
                    {u.slika_url ? (
                      // eslint-disable-next-line @next/next/no-img-element -- data URL ili spoljni URL
                      <img src={u.slika_url} alt="" loading="lazy" decoding="async" />
                    ) : (
                      <div className="dash-usluga-ph" aria-hidden>
                        {inicijal}
                      </div>
                    )}
                  </div>
                  <div className="dash-usluga-body">
                    <div className="dash-usluga-title">{u.naziv}</div>
                    <div className="dash-usluga-meta">
                      {u.trajanje} min · {Number(u.cijena).toLocaleString()} {(u as any).valuta || 'RSD'}
                    </div>
                    {u.opis ? <div className="dash-usluga-opis">{u.opis}</div> : null}
                    {uslugaLager.filter((p) => p.usluga_id === u.id).length > 0 ? (
                      <div className="dash-usluga-lager">
                        Troši:{' '}
                        {uslugaLager
                          .filter((p) => p.usluga_id === u.id)
                          .map((p) => `${p.lager?.naziv || 'Artikal'} ${p.kolicina} ${p.lager?.jedinica || ''}`.trim())
                          .join(' · ')}
                      </div>
                    ) : null}
                    <div className="dash-usluga-hint">
                      Slika do 4 MB (JPG, PNG…). Klik na sličicu ili dugme ispod.
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '2px' }}>
                      <button type="button" style={{ ...btnGold, padding: '8px 10px', fontSize: '11px', opacity: busy ? 0.65 : 1 }} disabled={busy} onClick={() => otvoriUslugaSlikuPickerPostojeca(u.id)}>
                        {busy ? 'Obrada…' : u.slika_url ? 'Promeni' : 'Dodaj sliku'}
                      </button>
                      {u.slika_url ? (
                        <button type="button" style={{ ...btnOutline, padding: '8px 10px', fontSize: '11px' }} disabled={busy} onClick={() => void ukloniSlikuUsluge(u.id)}>
                          Ukloni
                        </button>
                      ) : null}
                      <button type="button" style={{ ...btnOutline, padding: '8px 10px', fontSize: '11px', marginLeft: 'auto' }} disabled={busy} onClick={() => obrisiUslugu(u.id)}>
                        Obriši
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      ) : null}
      {showNovaUsluga ? (
        <div style={cardStyle}>
          <h3 style={{ fontSize: '14px', fontWeight: 500, color: text, marginBottom: '16px' }}>Nova usluga</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: '12px', marginBottom: '14px' }}>
            <div><label style={labelStyle}>NAZIV</label><input style={inputStyle} placeholder="Šišanje" value={novaUsluga.naziv} onChange={(e) => setNovaUsluga((prev) => ({ ...prev, naziv: e.target.value }))} /></div>
            <div>
              <label style={labelStyle}>CIJENA</label>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <input style={{...inputStyle, flex: 1}} placeholder="1500" value={novaUsluga.cijena} onChange={(e) => setNovaUsluga((prev) => ({ ...prev, cijena: e.target.value }))} />
                <select
                  style={{...inputStyle, width: '80px', flexShrink: 0}}
                  value={novaUsluga.valuta}
                  onChange={(e) => setNovaUsluga((prev) => ({ ...prev, valuta: e.target.value }))}
                >
                  <option value="RSD">RSD</option>
                  <option value="KM">KM</option>
                  <option value="EUR">EUR</option>
                  <option value="USD">USD</option>
                </select>
              </div>
            </div>
            <div><label style={labelStyle}>TRAJANJE (min)</label><input style={inputStyle} placeholder="45" value={novaUsluga.trajanje} onChange={(e) => setNovaUsluga((prev) => ({ ...prev, trajanje: e.target.value }))} /></div>
            <div style={{ gridColumn: '1/-1' }}><label style={labelStyle}>OPIS (opciono)</label><input style={inputStyle} placeholder="Kratki opis usluge" value={novaUsluga.opis} onChange={(e) => setNovaUsluga((prev) => ({ ...prev, opis: e.target.value }))} /></div>
          </div>
          <div
            style={{
              marginBottom: '16px',
              padding: '14px',
              borderRadius: '12px',
              border: `0.5px solid ${goldBorder}`,
              background: 'rgba(255,255,255,.03)',
            }}
          >
            <div style={{ ...labelStyle, marginBottom: '10px' }}>SLIKA USLUGE (OPCIONO)</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', alignItems: 'center' }}>
              <div
                role="button"
                tabIndex={0}
                onClick={() => otvoriUslugaSlikuPickerNova()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    otvoriUslugaSlikuPickerNova()
                  }
                }}
                title="Klikni da izabereš sliku (file input)"
                style={{
                  width: '120px',
                  height: '75px',
                  borderRadius: '10px',
                  overflow: 'hidden',
                  border: `0.5px solid ${goldBorder}`,
                  background: `linear-gradient(145deg,${goldFaint},#141210)`,
                  flexShrink: 0,
                  cursor: 'pointer',
                }}
              >
                {novaUsluga.slika_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={novaUsluga.slika_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', pointerEvents: 'none' }} />
                ) : (
                  <div
                    style={{
                      width: '100%',
                      height: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '22px',
                      fontWeight: 700,
                      color: 'rgba(212,175,55,.3)',
                      pointerEvents: 'none',
                    }}
                    aria-hidden
                  >
                    {(novaUsluga.naziv || '?').trim().charAt(0).toUpperCase() || '•'}
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0 }}>
                <button type="button" style={{ ...btnGold, padding: '9px 14px', fontSize: '12px', alignSelf: 'flex-start' }} onClick={() => otvoriUslugaSlikuPickerNova()}>
                  Izaberi sliku
                </button>
                {novaUsluga.slika_url ? (
                  <button type="button" style={{ ...btnOutline, padding: '9px 14px', fontSize: '12px', alignSelf: 'flex-start' }} onClick={() => setNovaUsluga((prev) => ({ ...prev, slika_url: '' }))}>
                    Ukloni pregled
                  </button>
                ) : null}
                <span style={{ fontSize: '11px', color: 'rgba(245,240,232,.38)', maxWidth: '280px', lineHeight: 1.45 }}>
                  Klik na pregled ili „Izaberi sliku“ otvara izbor fajla (isti princip kao logo). Do 4 MB.
                </span>
              </div>
            </div>
          </div>
          <div style={{ background: 'rgba(255,255,255,.03)', border: `0.5px solid ${goldBorder}`, borderRadius: '12px', padding: '14px', marginBottom: '14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: '12px', fontWeight: 600, color: text }}>Potrošnja lagera</div>
                <div style={{ fontSize: '11px', color: muted, marginTop: '3px' }}>Izaberi artikle koji se skidaju kada potvrdiš termin za ovu uslugu.</div>
              </div>
              <button
                style={{ ...btnOutline, padding: '8px 12px', fontSize: '12px', opacity: lager.length === 0 ? 0.5 : 1 }}
                disabled={lager.length === 0}
                onClick={() => setNovaUslugaLager([...novaUslugaLager, { lager_id: lager[0]?.id || '', kolicina: '' }])}
              >
                + Dodaj potrošnju
              </button>
            </div>
            {lager.length === 0 ? (
              <p style={{ fontSize: '12px', color: muted }}>Prvo dodaj artikle u lager, pa ih možeš vezati za uslugu.</p>
            ) : novaUslugaLager.length === 0 ? (
              <p style={{ fontSize: '12px', color: muted }}>Nije dodata potrošnja. Usluga neće automatski skidati lager.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {novaUslugaLager.map((item, idx) => {
                  const selected = lager.find((l) => l.id === item.lager_id)
                  return (
                    <div key={idx} style={{ display: 'grid', gridTemplateColumns: 'minmax(160px,1fr) minmax(100px,140px) auto', gap: '8px', alignItems: 'end' }}>
                      <div>
                        <label style={labelStyle}>ARTIKAL</label>
                        <select
                          style={inputStyle}
                          value={item.lager_id}
                          onChange={(e) =>
                            setNovaUslugaLager(novaUslugaLager.map((row, i) => (i === idx ? { ...row, lager_id: e.target.value } : row)))
                          }
                        >
                          {lager.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.naziv} ({l.kolicina} {l.jedinica})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label style={labelStyle}>KOLIČINA</label>
                        <input
                          style={inputStyle}
                          placeholder={selected?.jedinica ? `npr. 20 ${selected.jedinica}` : 'npr. 1'}
                          value={item.kolicina}
                          onChange={(e) =>
                            setNovaUslugaLager(novaUslugaLager.map((row, i) => (i === idx ? { ...row, kolicina: e.target.value } : row)))
                          }
                        />
                      </div>
                      <button
                        style={{ ...btnOutline, padding: '11px 12px' }}
                        onClick={() => setNovaUslugaLager(novaUslugaLager.filter((_, i) => i !== idx))}
                      >
                        Ukloni
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: '10px' }}>
            <button style={btnGold} disabled={uslugaLoading} onClick={dodajUslugu}>{uslugaLoading ? 'Dodavanje...' : 'Dodaj uslugu'}</button>
            <button
              type="button"
              style={btnOutline}
              onClick={() => {
                setShowNovaUsluga(false)
                setUslugaGreska('')
                setNovaUslugaLager([])
      setNovaUsluga({ naziv: '', cijena: '', trajanje: '', opis: '', slika_url: '', valuta: 'RSD' })
              }}
            >
              Odustani
            </button>
          </div>
        </div>
      ) : (
        <button style={{ ...btnGold, padding: '14px', borderRadius: '12px', fontSize: '14px', width: '100%' }} onClick={() => { setShowNovaUsluga(true); setUslugaGreska('') }}>
          + Dodaj novu uslugu
        </button>
      )}
    </div>
  )

  const renderZaposleni = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div style={cardStyle}>
        <h3 style={{ fontSize: '15px', fontWeight: 500, color: text, marginBottom: '8px' }}>Zaposleni</h3>
        <p style={{ fontSize: '12px', color: muted, lineHeight: 1.6 }}>
          Ako salon ima više zaposlenih, kupac će pri zakazivanju izabrati kod koga želi termin. Možete podesiti radnu smjenu i pauzu za svakog zaposlenog — u periodu van smjene i tokom pauze rezervacije neće biti moguće.
        </p>
      </div>
      {zaposleniGreska && (
        <div style={{ background: 'rgba(220,50,50,.1)', border: '0.5px solid rgba(220,50,50,.3)', borderRadius: '10px', padding: '10px 12px', fontSize: '12px', color: '#ff6b6b' }}>
          ⚠️ {zaposleniGreska}
        </div>
      )}
      <input
        type="text"
        placeholder="🔍 Pretraži zaposlene..."
        value={searchZaposleni}
        onChange={e => setSearchZaposleni(e.target.value)}
        style={{ width: '100%', background: '#1a1a1a', border: '0.5px solid rgba(212,175,55,.2)', borderRadius: '10px', padding: '10px 14px', fontSize: '13px', color: text, boxSizing: 'border-box' }}
      />
      {zaposleni.length === 0 && !showNoviZaposleni && (
        <div style={{ ...cardStyle, textAlign: 'center', padding: '34px' }}>
          <div style={{ fontSize: '30px', marginBottom: '10px' }}>✂️</div>
          <p style={{ fontSize: '14px', color: muted }}>Dodaj zaposlene da bi kupci mogli da biraju osobu za termin.</p>
        </div>
      )}
      {zaposleni
        .filter(z => {
          if (!searchZaposleni.trim()) return true
          const t = searchZaposleni.toLowerCase()
          return (z.ime || '').toLowerCase().includes(t) || (z.uloga || '').toLowerCase().includes(t)
        })
        .map((z) => {
          const isEditing = editingZaposleniId === z.id
          const badges = formatEmployeeScheduleBadges(z)
          return (
            <div key={z.id} style={{ ...cardStyle, opacity: z.aktivan || isEditing ? 1 : 0.62 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                  {renderEmployeeAvatar(z, 46)}
                  <div>
                    <div style={{ fontSize: '15px', fontWeight: 500, color: text }}>{z.ime}</div>
                    <div style={{ fontSize: '12px', color: muted, marginTop: '3px' }}>
                      {z.uloga || 'Zaposleni'} · {z.aktivan ? 'aktivan' : 'sakriven za kupce'}
                    </div>
                    <div style={{ fontSize: '11px', color: badges.length > 0 ? gold : 'rgba(245,240,232,.35)', marginTop: '4px' }}>
                      {badges.length > 0 ? badges.join(' · ') : 'Smjena: po radnom vremenu salona'}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    style={btnOutline}
                    onClick={() => (isEditing ? setEditingZaposleniId(null) : otvoriUredjivanjeZaposlenog(z))}
                  >
                    {isEditing ? 'Zatvori' : 'Uredi'}
                  </button>
                  <button style={btnOutline} onClick={() => void podesiAktivnostZaposlenog(z.id, !z.aktivan)}>
                    {z.aktivan ? 'Sakrij' : 'Aktiviraj'}
                  </button>
                  <button style={btnOutline} onClick={() => void obrisiZaposlenog(z.id)}>Obriši</button>
                </div>
              </div>

              {isEditing && (
                <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: `0.5px solid ${goldBorder}` }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: '12px', marginBottom: '12px' }}>
                    <div>
                      <label style={labelStyle}>IME</label>
                      <input
                        style={inputStyle}
                        value={editZaposleni.ime}
                        onChange={e => setEditZaposleni({ ...editZaposleni, ime: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={labelStyle}>ULOGA</label>
                      <input
                        style={inputStyle}
                        placeholder="Frizer, barber, kozmetičar..."
                        value={editZaposleni.uloga}
                        onChange={e => setEditZaposleni({ ...editZaposleni, uloga: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={labelStyle}>SMJENA OD</label>
                      <input
                        type="time"
                        style={inputStyle}
                        value={editZaposleni.smjena_od}
                        onChange={e => setEditZaposleni({ ...editZaposleni, smjena_od: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={labelStyle}>SMJENA DO</label>
                      <input
                        type="time"
                        style={inputStyle}
                        value={editZaposleni.smjena_do}
                        onChange={e => setEditZaposleni({ ...editZaposleni, smjena_do: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={labelStyle}>PAUZA OD</label>
                      <input
                        type="time"
                        style={inputStyle}
                        value={editZaposleni.pauza_od}
                        onChange={e => setEditZaposleni({ ...editZaposleni, pauza_od: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={labelStyle}>PAUZA DO</label>
                      <input
                        type="time"
                        style={inputStyle}
                        value={editZaposleni.pauza_do}
                        onChange={e => setEditZaposleni({ ...editZaposleni, pauza_do: e.target.value })}
                      />
                    </div>
                    <div style={{ gridColumn: '1/-1' }}>
                      <label style={labelStyle}>FOTOGRAFIJA (OPCIONO)</label>
                      <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
                        {renderEmployeeAvatar({ ime: editZaposleni.ime || 'Zaposleni', foto_url: editZaposleni.foto_url } as ZaposleniRow, 52)}
                        <input
                          id={`zaposleni-edit-photo-${z.id}`}
                          type="file"
                          accept="image/*"
                          style={{ display: 'none' }}
                          onChange={e => handleZaposleniFotoUpload(e, 'edit')}
                        />
                        <button style={btnOutline} onClick={() => document.getElementById(`zaposleni-edit-photo-${z.id}`)?.click()}>
                          Učitaj fotografiju
                        </button>
                        {editZaposleni.foto_url && (
                          <button style={btnOutline} onClick={() => setEditZaposleni({ ...editZaposleni, foto_url: '' })}>
                            Ukloni
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  <p style={{ fontSize: '11px', color: muted, marginBottom: '12px', lineHeight: 1.5 }}>
                    Ostavite polja za smjenu prazna ako zaposleni radi tokom cijelog radnog vremena salona. Tokom pauze i van smjene kupci neće moći da zakažu termin.
                  </p>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      style={{ ...btnGold, opacity: zaposleniSaving ? 0.6 : 1 }}
                      disabled={zaposleniSaving}
                      onClick={() => void sacuvajIzmjenuZaposlenog()}
                    >
                      {zaposleniSaving ? 'Čuvanje…' : 'Sačuvaj izmjene'}
                    </button>
                    {(editZaposleni.smjena_od || editZaposleni.smjena_do || editZaposleni.pauza_od || editZaposleni.pauza_do) && (
                      <button
                        style={btnOutline}
                        type="button"
                        onClick={() => setEditZaposleni({ ...editZaposleni, smjena_od: '', smjena_do: '', pauza_od: '', pauza_do: '' })}
                      >
                        Poništi smjenu i pauzu
                      </button>
                    )}
                    <button style={btnOutline} onClick={() => { setEditingZaposleniId(null); setZaposleniGreska('') }}>
                      Odustani
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      {showNoviZaposleni ? (
        <div style={cardStyle}>
          <h3 style={{ fontSize: '14px', fontWeight: 500, color: text, marginBottom: '16px' }}>Novi zaposleni</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: '12px', marginBottom: '14px' }}>
            <div>
              <label style={labelStyle}>IME</label>
              <input style={inputStyle} placeholder="Ana Marković" value={noviZaposleni.ime} onChange={e => setNoviZaposleni({ ...noviZaposleni, ime: e.target.value })} />
            </div>
            <div>
              <label style={labelStyle}>ULOGA</label>
              <input style={inputStyle} placeholder="Frizer, barber, kozmetičar..." value={noviZaposleni.uloga} onChange={e => setNoviZaposleni({ ...noviZaposleni, uloga: e.target.value })} />
            </div>
            <div>
              <label style={labelStyle}>SMJENA OD (OPCIONO)</label>
              <input type="time" style={inputStyle} value={noviZaposleni.smjena_od} onChange={e => setNoviZaposleni({ ...noviZaposleni, smjena_od: e.target.value })} />
            </div>
            <div>
              <label style={labelStyle}>SMJENA DO (OPCIONO)</label>
              <input type="time" style={inputStyle} value={noviZaposleni.smjena_do} onChange={e => setNoviZaposleni({ ...noviZaposleni, smjena_do: e.target.value })} />
            </div>
            <div>
              <label style={labelStyle}>PAUZA OD (OPCIONO)</label>
              <input type="time" style={inputStyle} value={noviZaposleni.pauza_od} onChange={e => setNoviZaposleni({ ...noviZaposleni, pauza_od: e.target.value })} />
            </div>
            <div>
              <label style={labelStyle}>PAUZA DO (OPCIONO)</label>
              <input type="time" style={inputStyle} value={noviZaposleni.pauza_do} onChange={e => setNoviZaposleni({ ...noviZaposleni, pauza_do: e.target.value })} />
            </div>
            <div style={{ gridColumn: '1/-1' }}>
              <label style={labelStyle}>FOTOGRAFIJA (OPCIONO)</label>
              <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
                {renderEmployeeAvatar({ ime: noviZaposleni.ime || 'Zaposleni', foto_url: noviZaposleni.foto_url } as ZaposleniRow, 58)}
                <input id="zaposleni-photo-upload" type="file" accept="image/*" style={{ display: 'none' }} onChange={e => handleZaposleniFotoUpload(e, 'new')} />
                <button style={btnOutline} onClick={() => document.getElementById('zaposleni-photo-upload')?.click()}>Učitaj fotografiju</button>
                {noviZaposleni.foto_url && (
                  <button style={btnOutline} onClick={() => setNoviZaposleni({ ...noviZaposleni, foto_url: '' })}>Ukloni</button>
                )}
              </div>
            </div>
          </div>
          <p style={{ fontSize: '11px', color: muted, marginBottom: '12px', lineHeight: 1.5 }}>
            Ostavite polja za smjenu prazna ako zaposleni radi tokom cijelog radnog vremena salona. U periodu van smjene i tokom pauze kupci neće moći da zakažu termin.
          </p>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button style={{ ...btnGold, opacity: zaposleniSaving ? 0.6 : 1 }} disabled={zaposleniSaving} onClick={() => void dodajZaposlenog()}>
              {zaposleniSaving ? 'Dodavanje…' : 'Dodaj zaposlenog'}
            </button>
            <button style={btnOutline} onClick={() => { setShowNoviZaposleni(false); setZaposleniGreska('') }}>Odustani</button>
          </div>
        </div>
      ) : (
        <button style={{ ...btnGold, padding: '14px', borderRadius: '12px', fontSize: '14px', width: '100%' }} onClick={() => { setShowNoviZaposleni(true); setZaposleniGreska('') }}>
          + Dodaj zaposlenog
        </button>
      )}
    </div>
  )

  const renderTermini = () => {
    const filterTabs: Array<{ id: TerminFilter; label: string; count: number }> = [
      { id: 'danas', label: 'Danas', count: danasnjiTermini.length },
      { id: 'buduci', label: 'Budući', count: buduciTermini.length },
      { id: 'prosli', label: 'Prošli', count: prosliTermini.length },
      { id: 'svi', label: 'Svi', count: termini.length },
    ]

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'flex-start', flexWrap: 'wrap', marginBottom: '16px' }}>
            <div>
              <h3 style={{ fontSize: '16px', fontWeight: 600, color: text, marginBottom: '6px' }}>
                Termini po datumu
              </h3>
              <p style={{ fontSize: '12px', color: muted, lineHeight: 1.5 }}>
                Primarno vidiš današnji raspored, a po potrebi možeš otvoriti prošle, buduće ili sve termine.
              </p>
            </div>
            <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <button
                type="button"
                style={{ ...btnGold, padding: '11px 14px', fontSize: '12px' }}
                onClick={otvoriRucniUnosTermina}
              >
                + Ručni unos termina
              </button>
              <div style={{ minWidth: 190 }}>
                <label style={labelStyle}>IZABERI DATUM</label>
                <input
                  style={inputStyle}
                  type="date"
                  value={izabraniDatum}
                  onChange={(e) => {
                    setIzabraniDatum(e.target.value || todayKey)
                    setTerminFilter('datum')
                  }}
                />
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
            {filterTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTerminFilter(tab.id)}
                style={{
                  ...(terminFilter === tab.id ? btnGold : btnOutline),
                  padding: '9px 13px',
                  fontSize: '12px',
                }}
              >
                {tab.label} ({tab.count})
              </button>
            ))}
            <button
              type="button"
              onClick={() => setTerminFilter('datum')}
              style={{
                ...(terminFilter === 'datum' ? btnGold : btnOutline),
                padding: '9px 13px',
                fontSize: '12px',
              }}
            >
              Datum ({terminiZaIzabraniDatum.length})
            </button>
          </div>

          {terminiPotvrdaGreska && (
            <div style={{ background: 'rgba(220,50,50,.1)', border: '0.5px solid rgba(220,50,50,.3)', borderRadius: '10px', padding: '10px 12px', marginBottom: '14px', fontSize: '12px', color: '#ff6b6b' }}>
              ⚠️ {terminiPotvrdaGreska}
            </div>
          )}

          <div style={{ marginBottom: '12px', fontSize: '12px', color: muted }}>
            Prikaz: <span style={{ color: gold }}>{terminFilterLabel}</span>
          </div>

          {filtriraniTermini.length === 0 ? (
            <p style={{ fontSize: '13px', color: muted }}>Nema termina za ovaj prikaz.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {filtriraniTermini.map((t) => {
                const terminVrijeme = formatVremeBelgrad(t.datum_vrijeme)
                const terminDatum = formatDatumBelgrad(t.datum_vrijeme)
                const statusColor =
                  t.status === 'potvrđen'
                    ? '#4caf81'
                    : t.status === 'otkazan'
                      ? '#e07a7a'
                      : t.status === 'nije_dosao'
                        ? '#ff8a8a'
                        : gold
                return (
                  <div
                    key={t.id}
                    style={{
                      display: 'flex',
                      alignItems: 'stretch',
                      justifyContent: 'space-between',
                      gap: '12px',
                      flexWrap: 'wrap',
                      padding: '14px',
                      border: `0.5px solid ${goldBorder}`,
                      borderRadius: '14px',
                      background: 'rgba(255,255,255,.018)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 220, flex: '1 1 260px' }}>
                      <div style={{ width: '52px', minHeight: '52px', background: goldFaint, borderRadius: '12px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: gold, textAlign: 'center' }}>
                        <span style={{ fontSize: '13px', fontWeight: 700 }}>{terminVrijeme}</span>
                        <span style={{ fontSize: '9px', color: muted, marginTop: 2 }}>{terminDatum}</span>
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '14px', fontWeight: 600, color: text }}>{t.ime_klijenta}</div>
                        <div style={{ fontSize: '12px', color: muted, marginTop: 3 }}>{t.usluge?.naziv || 'Bez usluge'}</div>
                        {t.zaposleni_id && (
                          <div style={{ fontSize: '11px', color: 'rgba(245,240,232,.45)', marginTop: 3 }}>
                            Kod: {zaposleni.find((z) => z.id === t.zaposleni_id)?.ime || 'zaposleni'}
                          </div>
                        )}
                        <div style={{ fontSize: '11px', color: 'rgba(245,240,232,.35)', marginTop: 3 }}>{t.telefon_klijenta}</div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end', flex: '1 1 220px' }}>
                      <div
                        style={{
                          fontSize: '11px',
                          padding: '5px 10px',
                          borderRadius: '20px',
                          background: 'rgba(255,255,255,.035)',
                          color: statusColor,
                          border: `0.5px solid ${goldBorder}`,
                        }}
                      >
                        {t.status}
                      </div>
                      {t.status !== 'potvrđen' && t.status !== 'otkazan' && t.status !== 'nije_dosao' && (
                        <button style={btnGold} onClick={() => potvrdiTermin(t.id)}>Potvrdi</button>
                      )}
                      {t.status !== 'otkazan' && t.status !== 'nije_dosao' && (
                        <button style={btnOutline} onClick={() => void oznaciDaNijeDosao(t.id)}>Nije došao</button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    )
  }

  const dodajRashod = async () => {
    const naziv = noviRashod.naziv.trim()
    const iznos = parseFloat(noviRashod.iznos.replace(',', '.'))
    if (!naziv || Number.isNaN(iznos) || iznos <= 0) {
      setRashodGreska('Unesite naziv i ispravan iznos.')
      return
    }
    setRashodGreska('')
    const { data: { user } } = await supabase.auth.getUser()
    if (!user || !salon?.id) return
    const { data, error } = await supabase.from('rashodi').insert({
      salon_id: salon.id,
      naziv,
      iznos,
      kategorija: noviRashod.kategorija || 'Ostalo',
      datum: noviRashod.datum || getLocalDateKey(new Date()),
      napomena: noviRashod.napomena.trim() || null,
    }).select().single()
    if (error) {
      setRashodGreska(formatSalonFkErrorMessage(error.message))
      return
    }
    if (data) {
      setRashodi(prev => [data, ...prev])
      setNoviRashod({ naziv: '', iznos: '', kategorija: 'Ostalo', datum: getLocalDateKey(new Date()), napomena: '' })
      setShowNoviRashod(false)
    }
  }

  const obrisiRashod = async (id: string) => {
    await supabase.from('rashodi').delete().eq('id', id)
    setRashodi(prev => prev.filter(r => r.id !== id))
  }

  const sections: Record<string, () => React.ReactElement> = {
    pregled: renderPregled,
    analitika: () => (
      <AnalitikaTab
        styles={dashboardStyles}
        salon={salon}
        usluge={usluge}
        termini={termini}
        rashodi={rashodi}
        zaposleni={zaposleni}
        preporuceneSalone={preporuceneSalone}
        analitikaPeriod={analitikaPeriod}
        setAnalitikaPeriod={setAnalitikaPeriod}
        referalKopiran={referalKopiran}
        setReferalKopiran={setReferalKopiran}
        analitikaZaposleniDetaljKljuc={analitikaZaposleniDetaljKljuc}
        setAnalitikaZaposleniDetaljKljuc={setAnalitikaZaposleniDetaljKljuc}
        analitikaKlijentDetaljKljuc={analitikaKlijentDetaljKljuc}
        setAnalitikaKlijentDetaljKljuc={setAnalitikaKlijentDetaljKljuc}
        showNoviRashod={showNoviRashod}
        setShowNoviRashod={setShowNoviRashod}
        noviRashod={noviRashod}
        setNoviRashod={setNoviRashod}
        rashodGreska={rashodGreska}
        setRashodGreska={setRashodGreska}
        dodajRashod={dodajRashod}
        obrisiRashod={obrisiRashod}
      />
    ),
    nalog: renderNalog,
    usluge: renderUsluge,
    zaposleni: renderZaposleni,
    lager: () => (
      <LagerTab
        styles={dashboardStyles}
        lager={lager}
        searchLager={searchLager}
        setSearchLager={setSearchLager}
        showNoviLager={showNoviLager}
        setShowNoviLager={setShowNoviLager}
        noviLager={noviLager}
        setNoviLager={setNoviLager}
        lagerGreska={lagerGreska}
        setLagerGreska={setLagerGreska}
        lagerPrijem={lagerPrijem}
        setLagerPrijem={setLagerPrijem}
        lagerPrijemGreska={lagerPrijemGreska}
        setLagerPrijemGreska={setLagerPrijemGreska}
        lagerPrijemLoading={lagerPrijemLoading}
        dodajLager={dodajLager}
        potvrdiPrijemZalihe={potvrdiPrijemZalihe}
        obrisiLager={obrisiLager}
      />
    ),
    termini: renderTermini,
    recenzije: () => (
      <RecenzijeTab
        styles={dashboardStyles}
        recenzije={recenzije}
        setRecenzije={setRecenzije}
        recenzijeLoading={recenzijeLoading}
        recenzijaOdgovorId={recenzijaOdgovorId}
        setRecenzijaOdgovorId={setRecenzijaOdgovorId}
        recenzijaOdgovorText={recenzijaOdgovorText}
        setRecenzijaOdgovorText={setRecenzijaOdgovorText}
      />
    ),
    stranica: () => (
      <StranicaTab
        styles={dashboardStyles}
        resolvedSlug={resolvedSlug}
        qrLoading={qrLoading}
        qrError={qrError}
        qrDataUrl={qrDataUrl}
        qrSvg={qrSvg}
        preuzmiQrPng={preuzmiQrPng}
        preuzmiQrSvg={preuzmiQrSvg}
      />
    ),
    lojalnost: () => (
      <LojalnostTab
        styles={dashboardStyles}
        sauvano={sauvano}
        lojalnost={lojalnost}
        setLojalnost={setLojalnost}
        sacuvajLojalnost={sacuvajLojalnost}
        crnaLista={crnaLista}
        crnaRučnoTelefon={crnaRučnoTelefon}
        setCrnaRučnoTelefon={setCrnaRučnoTelefon}
        crnaRučnoIme={crnaRučnoIme}
        setCrnaRučnoIme={setCrnaRučnoIme}
        crnaRučnoLoading={crnaRučnoLoading}
        crnaRučnoGreska={crnaRučnoGreska}
        setCrnaRučnoGreska={setCrnaRučnoGreska}
        dodajNaCrnuListu={dodajNaCrnuListu}
        ukloniSaCrneListe={ukloniSaCrneListe}
        crnaUkloniLoadingId={crnaUkloniLoadingId}
      />
    ),
  }

  // Ako nije autentifikovan - loading screen
  if (!autentifikovan || ucitavanje) return (
    <div style={{ background: '#0a0a0a', minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ textAlign: 'center' }}>
        <div style={{ width: '40px', height: '40px', border: '2px solid rgba(212,175,55,.2)', borderTop: '2px solid #d4af37', borderRadius: '50%', animation: 'spin .8s linear infinite', margin: '0 auto 16px' }} />
        <p style={{ color: 'rgba(245,240,232,.4)', fontFamily: 'sans-serif', fontSize: '14px' }}>Učitavanje...</p>
      </div>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  )

  return (
    <div style={{ background: '#0a0a0a', minHeight: '100vh', color: '#f5f0e8', fontFamily: 'sans-serif', display: 'flex', flexDirection: 'column' }}>
      <style>{`
        @keyframes shimmer{0%{background-position:-200% center}100%{background-position:200% center}}
        @keyframes spin{to{transform:rotate(360deg)}}
        *{box-sizing:border-box;margin:0;padding:0}
        input,select,textarea{outline:none;font-family:sans-serif;color:#f5f0e8}
        input:focus,select:focus,textarea:focus{border-color:rgba(212,175,55,.6)!important}
        select option{background:#1a1a1a;color:#f5f0e8}
        .nav-item{cursor:pointer;display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:10px;transition:all .2s;font-size:14px;color:rgba(245,240,232,.5);border:0.5px solid transparent}
        .nav-item:hover{background:rgba(212,175,55,.06);color:rgba(245,240,232,.8)}
        .nav-item.active{background:rgba(212,175,55,.12);color:#d4af37;border-color:rgba(212,175,55,.2)}
        .tab-item{cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:3px;padding:6px 2px;flex:1;font-size:9px;color:rgba(245,240,232,.4);transition:color .2s;text-align:center}
        .tab-item.active{color:#d4af37}
        @media(min-width:769px){.mobile-tabs{display:none!important}}
        @media(max-width:768px){
          .sidebar{display:none!important}
          .mobile-tabs{display:flex!important}
          .dash-content{padding:16px!important;padding-bottom:90px!important}
        }
      `}</style>

      <nav style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 24px', borderBottom: '0.5px solid rgba(212,175,55,.2)', background: 'rgba(10,10,10,.97)', position: 'sticky', top: 0, zIndex: 100 }}>
        <Link href="/" style={{ fontSize: '20px', fontWeight: 500, background: 'linear-gradient(90deg,#d4af37,#f5e17a,#d4af37)', backgroundSize: '200% auto', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', animation: 'shimmer 3s linear infinite', textDecoration: 'none' }}>
          SalonPro
        </Link>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          {isPlatformAdminEmail(nalogEmail) && (
            <Link href="/admin" style={{ width: '36px', height: '36px', borderRadius: '50%', border: `0.5px solid ${goldBorder}`, background: '#111', color: muted, display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', fontSize: '16px' }} title="Admin panel">
              ⚙
            </Link>
          )}
          <div ref={notifMenuRef} style={{ position: 'relative' }}>
            <button
              type="button"
              aria-expanded={notifMenuOpen}
              aria-haspopup="true"
              aria-label="Obaveštenja"
              onClick={() => setNotifMenuOpen((o) => !o)}
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                border: `0.5px solid ${goldBorder}`,
                background: notifMenuOpen ? 'rgba(212,175,55,.12)' : '#111',
                color: text,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                position: 'relative',
              }}
              title="Obaveštenja"
            >
              🔔
              {zvonacBroj > 0 && (
                <span
                  style={{
                    position: 'absolute',
                    top: '-4px',
                    right: '-4px',
                    minWidth: '18px',
                    height: '18px',
                    borderRadius: '9px',
                    background: '#d4af37',
                    color: '#0a0a0a',
                    fontSize: '10px',
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '0 4px',
                  }}
                >
                  {zvonacBroj > 99 ? '99+' : zvonacBroj}
                </span>
              )}
            </button>
            {notifMenuOpen && (
              <div
                role="menu"
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 8px)',
                  right: 0,
                  width: 'min(360px, calc(100vw - 32px))',
                  maxHeight: 'min(420px, 70vh)',
                  overflowY: 'auto',
                  background: '#141414',
                  border: `0.5px solid ${goldBorder}`,
                  borderRadius: '14px',
                  boxShadow: '0 16px 48px rgba(0,0,0,.55)',
                  zIndex: 200,
                  padding: '12px 0',
                }}
              >
                <div style={{ padding: '0 14px 10px', borderBottom: '0.5px solid rgba(255,255,255,.08)' }}>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: text }}>Obaveštenja</div>
                  <div style={{ fontSize: '11px', color: muted, marginTop: '4px' }}>
                    Prikazana su samo nepročitana obaveštenja. Označite ih kao pročitana kada ih pregledate.
                  </div>
                </div>
                {salonNotifications.length === 0 ? (
                  <div style={{ padding: '16px 14px', fontSize: '13px', color: muted }}>Nema nepročitanih obaveštenja salona.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {obavestenjaVidljivaUMeniju.map((n, idx) => (
                      <div
                        key={n.id}
                        role="menuitem"
                        style={{
                          padding: '12px 14px',
                          borderBottom:
                            idx < obavestenjaVidljivaUMeniju.length - 1 ? '0.5px solid rgba(255,255,255,.06)' : 'none',
                        }}
                      >
                        <div style={{ fontSize: '13px', color: text, fontWeight: 600 }}>{n.title}</div>
                        <div style={{ fontSize: '12px', color: 'rgba(245,240,232,.72)', lineHeight: 1.5, marginTop: '4px' }}>
                          {skratiNotifTekst(n.body, 200)}
                        </div>
                        <div style={{ fontSize: '11px', color: muted, marginTop: '6px' }}>
                          {new Date(n.created_at).toLocaleString('sr-Latn-RS')}
                        </div>
                        <button
                          type="button"
                          onClick={() => void oznaciSalonNotifikacijuProcitanom(n.id)}
                          style={{
                            ...btnOutline,
                            marginTop: '10px',
                            padding: '6px 12px',
                            fontSize: '12px',
                            color: gold,
                            borderColor: 'rgba(212,175,55,.35)',
                          }}
                        >
                          Pročitano
                        </button>
                      </div>
                    ))}
                    {starijeSalonNotifikacije.length > 0 && !notifStarijeOtvoreno && (
                      <div style={{ padding: '8px 14px 12px' }}>
                        <button
                          type="button"
                          onClick={() => setNotifStarijeOtvoreno(true)}
                          style={{
                            ...btnOutline,
                            width: '100%',
                            padding: '10px 12px',
                            textAlign: 'center',
                            color: gold,
                            fontSize: '12px',
                          }}
                        >
                          Pogledaj više ({starijeSalonNotifikacije.length})
                        </button>
                      </div>
                    )}
                    {notifStarijeOtvoreno && starijeSalonNotifikacije.length > 0 && (
                      <div style={{ padding: '4px 14px 12px' }}>
                        <button
                          type="button"
                          onClick={() => setNotifStarijeOtvoreno(false)}
                          style={{ ...btnOutline, width: '100%', padding: '8px 12px', fontSize: '12px' }}
                        >
                          Sakrij starije
                        </button>
                      </div>
                    )}
                  </div>
                )}
                {neprocitaniTermini > 0 && (
                  <div style={{ padding: '10px 14px 4px', borderTop: '0.5px solid rgba(255,255,255,.08)' }}>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setNotifMenuOpen(false)
                        setAktivan('termini')
                      }}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        padding: '10px 12px',
                        borderRadius: '10px',
                        border: `0.5px solid ${goldBorder}`,
                        background: 'rgba(212,175,55,.08)',
                        color: gold,
                        fontSize: '13px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        fontFamily: 'sans-serif',
                      }}
                    >
                      Otvori termine za potvrdu / izmene
                      <span style={{ opacity: 0.85, fontWeight: 700, marginLeft: 6 }}>({neprocitaniTermini})</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
          {profil.logo && (
            // eslint-disable-next-line @next/next/no-img-element -- mali logo u headeru
            <img src={profil.logo} alt="logo" style={{ width: '28px', height: '28px', borderRadius: '50%', objectFit: 'cover' }} />
          )}
          <span style={{ fontSize: '13px', color: muted }}>{salon?.naziv}</span>
          <div style={{ width: '36px', height: '36px', background: `linear-gradient(135deg,${gold},#b8960c)`, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px', fontWeight: 600, color: '#0a0a0a', cursor: 'pointer', flexShrink: 0 }}>
            {salon?.naziv?.charAt(0)}
          </div>
        </div>
      </nav>

      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        <aside className="sidebar" style={{ width: '220px', borderRight: '0.5px solid rgba(212,175,55,.15)', padding: '20px 12px', display: 'flex', flexDirection: 'column', gap: '4px', position: 'sticky', top: '57px', height: 'calc(100vh - 57px)', overflowY: 'auto', flexShrink: 0 }}>
          {navItems.map(item => (
            <div key={item.id} className={`nav-item${aktivan === item.id ? ' active' : ''}`} onClick={() => setAktivan(item.id)}>
              <span style={{ fontSize: '16px' }}>{item.icon}</span>
              {item.label}
            </div>
          ))}
          <div style={{ flex: 1 }} />
          <div style={{ padding: '10px 14px', borderRadius: '10px', background: 'rgba(212,175,55,.06)', border: '0.5px solid rgba(212,175,55,.15)', marginTop: '12px' }}>
            <div style={{ fontSize: '11px', color: muted, marginBottom: '4px' }}>PLAN</div>
            <div style={{ fontSize: '13px', color: gold, fontWeight: 500 }}>Pro · 29,99 €/mjesec</div>
            <div style={{ fontSize: '11px', color: muted, marginTop: '6px' }}>299 €/god · 1.200 € doživotno</div>
          </div>
          <button onClick={handleOdjava} style={{ background: 'none', border: 'none', color: muted, fontSize: '12px', cursor: 'pointer', padding: '10px', marginTop: '8px', fontFamily: 'sans-serif' }}>
            Odjavi se
          </button>
        </aside>

        <main className="dash-content" style={{ flex: 1, padding: '28px', overflowY: 'auto', paddingBottom: '80px' }}>
          <div style={{ marginBottom: '24px' }}>
            <h1 style={{ fontSize: '22px', fontWeight: 500, color: text, marginBottom: '4px' }}>
              {navItems.find(n => n.id === aktivan)?.icon} {navItems.find(n => n.id === aktivan)?.label}
            </h1>
            <p style={{ fontSize: '13px', color: muted }}>{salon?.naziv} · {formatSalonTipZaPrikaz(salon?.tip)}</p>
          </div>
          {sections[aktivan]?.()}
        </main>
      </div>

      {showRucniTerminModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,.74)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1100,
            padding: '16px',
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget && !rucniTerminSaving) setShowRucniTerminModal(false)
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="rucni-termin-title"
            style={{
              ...cardStyle,
              maxWidth: '500px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '6px' }}>
              <h3 id="rucni-termin-title" style={{ fontSize: '16px', fontWeight: 600, color: text }}>
                📅 Ručni unos termina
              </h3>
              <button
                type="button"
                onClick={() => { if (!rucniTerminSaving) setShowRucniTerminModal(false) }}
                style={{ ...btnOutline, padding: '6px 10px', fontSize: '12px' }}
              >
                ✕
              </button>
            </div>
            <p style={{ fontSize: '12px', color: muted, marginBottom: '16px', lineHeight: 1.5 }}>
              Unesite termin zakazan telefonom ili porukom. Prikazuju se samo slobodni termini koji nisu zauzeti u bazi za izabrano osoblje i uslugu.
            </p>

            {rucniTerminGreska && (
              <div style={{ background: 'rgba(220,50,50,.1)', border: '0.5px solid rgba(220,50,50,.35)', borderRadius: '10px', padding: '10px 12px', fontSize: '12px', color: '#ff6b6b', marginBottom: '14px' }}>
                ⚠️ {rucniTerminGreska}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label style={labelStyle}>BROJ TELEFONA *</label>
                <input
                  style={inputStyle}
                  type="tel"
                  placeholder="+381 60 000 000"
                  value={rucniTermin.telefon}
                  onChange={(e) => setRucniTermin((prev) => ({ ...prev, telefon: e.target.value }))}
                />
              </div>

              <div>
                <label style={labelStyle}>IME I PREZIME *</label>
                <input
                  style={inputStyle}
                  type="text"
                  placeholder="Ana Marković"
                  value={rucniTermin.ime}
                  onChange={(e) => setRucniTermin((prev) => ({ ...prev, ime: e.target.value }))}
                />
              </div>

              <div>
                <label style={labelStyle}>USLUGA *</label>
                {aktivneUsluge.length === 0 ? (
                  <p style={{ fontSize: '12px', color: '#ff8a8a' }}>
                    Prvo dodajte bar jednu uslugu u sekciji Usluge.
                  </p>
                ) : (
                  <select
                    style={inputStyle}
                    value={rucniTermin.usluga_id}
                    onChange={(e) =>
                      setRucniTermin((prev) => ({ ...prev, usluga_id: e.target.value, vrijeme: '' }))
                    }
                  >
                    <option value="">Izaberite uslugu…</option>
                    {aktivneUsluge.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.naziv} ({u.trajanje} min · {Number(u.cijena).toLocaleString()} {(u as { valuta?: string | null }).valuta || 'RSD'})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {aktivniZaposleni.length > 0 && (
                <div>
                  <label style={labelStyle}>
                    OSOBLJE / ZAPOSLENI {aktivniZaposleni.length > 1 ? '*' : ''}
                  </label>
                  <select
                    style={inputStyle}
                    value={rucniTermin.zaposleni_id || (aktivniZaposleni.length === 1 ? aktivniZaposleni[0].id : '')}
                    disabled={aktivniZaposleni.length === 1}
                    onChange={(e) =>
                      setRucniTermin((prev) => ({ ...prev, zaposleni_id: e.target.value, vrijeme: '' }))
                    }
                  >
                    {aktivniZaposleni.length > 1 && <option value="">Izaberite zaposlenog…</option>}
                    {aktivniZaposleni.map((z) => {
                      const badges = formatEmployeeScheduleBadges(z)
                      return (
                        <option key={z.id} value={z.id}>
                          {z.ime}{z.uloga ? ` — ${z.uloga}` : ''}{badges.length > 0 ? ` (${badges.join(' · ')})` : ''}
                        </option>
                      )
                    })}
                  </select>
                </div>
              )}

              <div>
                <label style={labelStyle}>DATUM *</label>
                <input
                  style={inputStyle}
                  type="date"
                  min={todayKey}
                  value={rucniTermin.datum}
                  onChange={(e) =>
                    setRucniTermin((prev) => ({ ...prev, datum: e.target.value, vrijeme: '' }))
                  }
                />
              </div>

              <div>
                <label style={labelStyle}>SLOBODAN TERMIN *</label>
                {!rucniTermin.usluga_id ? (
                  <p style={{ fontSize: '12px', color: muted }}>Izaberite uslugu da biste vidjeli slobodne termine.</p>
                ) : aktivniZaposleni.length > 1 && !rucniTermin.zaposleni_id ? (
                  <p style={{ fontSize: '12px', color: muted }}>Izaberite zaposlenog da biste vidjeli slobodne termine.</p>
                ) : !rucniTermin.datum ? (
                  <p style={{ fontSize: '12px', color: muted }}>Izaberite datum.</p>
                ) : rucniTerminiLoading ? (
                  <p style={{ fontSize: '12px', color: muted }}>Provjera slobodnih termina u bazi…</p>
                ) : rucniDostupniTermini.length === 0 ? (
                  <p style={{ fontSize: '12px', color: '#e07a7a', lineHeight: 1.5 }}>
                    Nema slobodnih termina za ovaj dan (svi termini su zauzeti, van smjene/radnog vremena ili je pauza).
                  </p>
                ) : (
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', maxHeight: '165px', overflowY: 'auto', padding: '2px 0' }}>
                    {rucniDostupniTermini.map((slot) => {
                      const selected = rucniTermin.vrijeme === slot
                      return (
                        <button
                          key={slot}
                          type="button"
                          onClick={() =>
                            setRucniTermin((prev) => ({
                              ...prev,
                              vrijeme: prev.vrijeme === slot ? '' : slot,
                            }))
                          }
                          style={{
                            background: selected ? gold : '#1a1a1a',
                            color: selected ? '#0a0a0a' : text,
                            border: `0.5px solid ${selected ? gold : goldBorder}`,
                            borderRadius: '8px',
                            padding: '8px 12px',
                            fontSize: '13px',
                            fontWeight: selected ? 700 : 400,
                            cursor: 'pointer',
                            fontFamily: 'sans-serif',
                          }}
                        >
                          {slot}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>

              <div>
                <label style={labelStyle}>NAPOMENA (OPCIONO)</label>
                <input
                  style={inputStyle}
                  type="text"
                  placeholder="Npr. zakazano telefonom / porukom..."
                  value={rucniTermin.napomena}
                  onChange={(e) => setRucniTermin((prev) => ({ ...prev, napomena: e.target.value }))}
                />
              </div>

              <div style={{ display: 'flex', gap: '10px', marginTop: '6px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  disabled={rucniTerminSaving || aktivneUsluge.length === 0}
                  onClick={() => void sacuvajRucniTermin()}
                  style={{
                    ...btnGold,
                    flex: 1,
                    opacity: rucniTerminSaving || aktivneUsluge.length === 0 ? 0.6 : 1,
                  }}
                >
                  {rucniTerminSaving ? 'Upisivanje…' : 'Sačuvaj termin'}
                </button>
                <button
                  type="button"
                  disabled={rucniTerminSaving}
                  onClick={() => setShowRucniTerminModal(false)}
                  style={btnOutline}
                >
                  Odustani
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="mobile-tabs" style={{ display: 'none', position: 'fixed', bottom: 0, left: 0, right: 0, background: '#111', borderTop: '0.5px solid rgba(212,175,55,.2)', zIndex: 100, padding: '4px 0' }}>
        {navItems.map(item => (
          <div key={item.id} className={`tab-item${aktivan === item.id ? ' active' : ''}`} onClick={() => setAktivan(item.id)}>
            <span style={{ fontSize: '18px' }}>{item.icon}</span>
            <span>{item.label}</span>
          </div>
        ))}
      </div>
    </div>
  )
}