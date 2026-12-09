'use client'

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import { waitForClientSession } from '@/lib/wait-client-session'
import { getAppRole } from '@/lib/user-role'
import { isTerminOtkazan, isTerminPotvrdjen, storageTerminStatus } from '@/lib/termin-status'
import {
  datumKljucBelgrad,
  formatVremeBelgrad,
  naivniBelgradDatumVremeUUtcIso,
  ujednacenoDatumVremeBelgrad,
} from '@/lib/termin-belgrade-vreme'
import { DEFAULT_BRAND_COLORS, hexToRgba } from '@/lib/hex-color'
import { formatEmployeeScheduleBadges } from '@/lib/zaposleni-schedule'
import {
  employeeInitials,
  type BookingNotification,
  type ClientSummary,
  type Lojalnost,
  type PageView,
  type RecenzijaItem,
  type Salon,
  type SalonSlika,
  type TerminPregled,
  type Usluga,
  type Zaposleni,
} from './types'

const ClientProfileView = dynamic(() => import('./components/client-profile-view'), {
  loading: () => (
    <div style={{ marginTop: 28, background: '#161616', borderRadius: '18px', padding: '24px', color: 'rgba(245,240,232,.55)', fontSize: '13px' }}>
      Učitavanje profila…
    </div>
  ),
})

const BookingPickerModal = dynamic(
  () => import('./components/booking-modals').then((m) => m.BookingPickerModal),
  { ssr: false }
)

const RecenzijaModal = dynamic(
  () => import('./components/booking-modals').then((m) => m.RecenzijaModal),
  { ssr: false }
)

declare global {
  interface Window {
    __GOOGLE_MAPS_EMBED_KEY__?: string
  }
}

function buildLocationQuery(salon: Salon): string {
  return [salon.adresa, salon.grad]
    .map((s) => (typeof s === 'string' ? s.trim() : ''))
    .filter(Boolean)
    .join(', ')
}

function buildMapsEmbedSrc(locationQuery: string): string {
  const key =
    (typeof window !== 'undefined' && window.__GOOGLE_MAPS_EMBED_KEY__) ||
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ||
    ''
  if (key) {
    return `https://www.google.com/maps/embed/v1/place?key=${encodeURIComponent(key)}&q=${encodeURIComponent(locationQuery)}`
  }
  return `https://maps.google.com/maps?q=${encodeURIComponent(locationQuery)}&hl=sr&z=16&output=embed`
}

function mapsSearchUrl(locationQuery: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(locationQuery)}`
}

function formatSalonHours(salon: Salon): string[] {
  const radniOd = salon.radni_dani_od || salon.radno_od || ''
  const radniDo = salon.radni_dani_do || salon.radno_do || ''
  const subotaOd = salon.subota_od || ''
  const subotaDo = salon.subota_do || ''
  const nedeljaOd = salon.nedelja_od || ''
  const nedeljaDo = salon.nedelja_do || ''
  return [
    radniOd && radniDo ? `Pon-pet ${radniOd} — ${radniDo}` : '',
    subotaOd && subotaDo ? `Subota ${subotaOd} — ${subotaDo}` : '',
    salon.nedelja_zatvoreno
      ? 'Nedelja ne radimo'
      : nedeljaOd && nedeljaDo
        ? `Nedelja ${nedeljaOd} — ${nedeljaDo}`
        : '',
  ].filter(Boolean)
}

function skratiTekst(s: string, n: number): string {
  const t = s.trim()
  if (t.length <= n) return t
  return `${t.slice(0, n - 1)}…`
}

export interface SalonLandingClientProps {
  initialSlug: string
  initialSalon: Salon | null
  initialUsluge: Usluga[]
  initialZaposleni: Zaposleni[]
  initialLojalnost: Lojalnost | null
  initialSlike: SalonSlika[]
  initialRecenzije: RecenzijaItem[]
}

export default function SalonLandingClient({
  initialSlug,
  initialSalon,
  initialUsluge,
  initialZaposleni,
  initialLojalnost,
  initialSlike,
  initialRecenzije,
}: SalonLandingClientProps) {
  const slug = initialSlug
  const salon = initialSalon
  const usluge = initialUsluge
  const zaposleni = initialZaposleni
  const lojalnost = initialLojalnost
  const salonSlike = initialSlike
  const [recenzije, setRecenzije] = useState<RecenzijaItem[]>(initialRecenzije)

  const [showForma, setShowForma] = useState(false)
  const [galerijaIndex, setGalerijaIndex] = useState(0)
  const [showRecenzijaModal, setShowRecenzijaModal] = useState(false)
  const [recOcjena, setRecOcjena] = useState(5)
  const [recKomentar, setRecKomentar] = useState('')
  const [recSalje, setRecSalje] = useState(false)
  const [searchUslugeLanding, setSearchUslugeLanding] = useState('')
  const [odabranaUsluga, setOdabranaUsluga] = useState<Usluga | null>(null)
  const [loading, setLoading] = useState(false)
  const [uspjeh, setUspjeh] = useState(false)
  const [greska, setGreska] = useState('')
  const [statusLoading, setStatusLoading] = useState(false)
  const [bookingNotif, setBookingNotif] = useState<BookingNotification | null>(null)
  const bookingNotifRef = useRef<BookingNotification | null>(null)
  const [clientAuthSuccess, setClientAuthSuccess] = useState('')
  const [klijentUlogovan, setKlijentUlogovan] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [activeView, setActiveView] = useState<PageView>('booking')
  const [clientSummary, setClientSummary] = useState<ClientSummary | null>(null)
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [clientMeError, setClientMeError] = useState('')
  const [forma, setForma] = useState({ ime: '', telefon: '', datum: '', vrijeme: '', zaposleni_id: '', napomena: '' })
  const [pushSubscribed, setPushSubscribed] = useState(false)
  const [pushBannerFeedback, setPushBannerFeedback] = useState<{ ok: boolean; text: string } | null>(null)
  const [zauzetiTermini, setZauzetiTermini] = useState<string[]>([])
  const [dostupniTermini, setDostupniTermini] = useState<string[]>([])
  const [profilUredi, setProfilUredi] = useState(false)
  const [profilEdit, setProfilEdit] = useState({ ime: '', telefon: '', email: '' })
  const [profilSnimiLoading, setProfilSnimiLoading] = useState(false)
  const [profilPoruka, setProfilPoruka] = useState('')
  const [profilGreska, setProfilGreska] = useState('')
  const prevShowFormaRef = useRef(false)

  useEffect(() => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return
    let cancelled = false
    ;(async () => {
      try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'denied') {
          if (!cancelled) setPushSubscribed(false)
          return
        }
        const { registerServiceWorker, subscribeToPush, sendSubscriptionToServer } = await import('@/lib/web-push/client')
        const reg = await registerServiceWorker()
        if (!reg || cancelled) return
        const existing = await reg.pushManager.getSubscription()
        if (!existing || cancelled) return
        setPushSubscribed(true)
        if (klijentUlogovan && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          const sub = await subscribeToPush(reg)
          if (sub && !cancelled) {
            const { data: { session } } = await supabase.auth.getSession()
            if (session?.access_token) {
              await sendSubscriptionToServer(sub, session.access_token)
            }
          }
        }
      } catch {
        // silent
      }
    })()
    return () => {
      cancelled = true
    }
  }, [klijentUlogovan])

  const [notifPanelOpen, setNotifPanelOpen] = useState(false)
  const [prikaziSvaObavestenja, setPrikaziSvaObavestenja] = useState(false)
  const [inAppToast, setInAppToast] = useState<{ title: string; body: string } | null>(null)
  const notifBellRef = useRef<HTMLDivElement | null>(null)
  const knownNotifIdsRef = useRef<Set<string>>(new Set())
  const notifPrimedRef = useRef(false)
  const uslugeAnchorRef = useRef<HTMLDivElement | null>(null)
  const formaZakazivanjeRef = useRef<HTMLDivElement | null>(null)
  const podaciAnchorRef = useRef<HTMLDivElement | null>(null)
  const kupacMenuRef = useRef<HTMLDivElement | null>(null)
  const [kupacMenuOpen, setKupacMenuOpen] = useState(false)
  const [bookingPickerOpen, setBookingPickerOpen] = useState(false)
  const [bookingPickerKategorija, setBookingPickerKategorija] = useState('Ostalo')
  const [terminAkcijaPoruka, setTerminAkcijaPoruka] = useState('')
  const [terminAkcijaGreska, setTerminAkcijaGreska] = useState('')
  const [terminEdit, setTerminEdit] = useState<{
    id: string
    datum: string
    vrijeme: string
    usluga_id: string
    zaposleni_id: string
    napomena: string
  } | null>(null)
  const [terminEditLoading, setTerminEditLoading] = useState(false)
  const [terminCancelLoading, setTerminCancelLoading] = useState<string | null>(null)
  const [isMobileHeader, setIsMobileHeader] = useState(false)

  const uslugeKategorije = useMemo(() => {
    const s = new Set(usluge.map((u) => (u.kategorija?.trim() ? u.kategorija.trim() : 'Ostalo')))
    return [...s].sort((a, b) => a.localeCompare(b, 'sr'))
  }, [usluge])

  const uslugeUFokusu = useMemo(
    () => usluge.filter((u) => (u.kategorija?.trim() ? u.kategorija.trim() : 'Ostalo') === bookingPickerKategorija),
    [usluge, bookingPickerKategorija]
  )
  const aktivniZaposleni = useMemo(() => zaposleni.filter((z) => z.aktivan), [zaposleni])

  useEffect(() => {
    setForma((f) => {
      if (aktivniZaposleni.length === 1) {
        return f.zaposleni_id === aktivniZaposleni[0].id ? f : { ...f, zaposleni_id: aktivniZaposleni[0].id }
      }
      if (f.zaposleni_id && !aktivniZaposleni.some((z) => z.id === f.zaposleni_id)) {
        return { ...f, zaposleni_id: '' }
      }
      return f
    })
  }, [aktivniZaposleni])

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px)')
    const update = () => setIsMobileHeader(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])

  const otvoriZakazivanjePicker = useCallback(() => {
    if (klijentUlogovan && clientSummary?.booking_blocked) {
      setInAppToast({
        title: 'Zakazivanje nije dostupno',
        body: 'Vaš nalog je na crnoj listi.',
      })
      return
    }
    setActiveView('booking')
    setMobileMenuOpen(false)
    setKupacMenuOpen(false)
    setNotifPanelOpen(false)
    setTerminAkcijaPoruka('')
    setTerminAkcijaGreska('')
    if (usluge.length === 0) {
      setShowForma(true)
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          uslugeAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        })
      })
      return
    }
    setBookingPickerKategorija(uslugeKategorije[0] ?? 'Ostalo')
    setBookingPickerOpen(true)
  }, [usluge.length, uslugeKategorije, klijentUlogovan, clientSummary?.booking_blocked])

  // Slideshow auto-advance
  useEffect(() => {
    if (salonSlike.length < 2) return
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        setGalerijaIndex((i) => (i + 1) % salonSlike.length)
      }
    }, 5000)
    return () => clearInterval(timer)
  }, [salonSlike.length])

  // Dohvati slobodne termine sa servera (uvažava radno vrijeme i postojeće rezervacije)
  useEffect(() => {
    if (!forma.datum || !odabranaUsluga || !salon?.id) {
      setDostupniTermini([])
      return
    }

    const controller = new AbortController()
    const params = new URLSearchParams({
      salon_id: salon.id,
      datum: forma.datum,
      usluga_id: odabranaUsluga.id,
    })
    if (forma.zaposleni_id) params.set('zaposleni_id', forma.zaposleni_id)

    fetch(`/api/termini/available?${params}`, { signal: controller.signal })
      .then((r) => r.json())
      .then((data: { available?: string[] }) => {
        const slots = data.available || []
        setDostupniTermini(slots)
        setForma((prev) => (prev.vrijeme && !slots.includes(prev.vrijeme) ? { ...prev, vrijeme: '' } : prev))
      })
      .catch(() => {
        if (!controller.signal.aborted) setDostupniTermini([])
      })

    return () => controller.abort()
  }, [forma.datum, forma.zaposleni_id, odabranaUsluga, salon?.id])

  useEffect(() => {
    if (!salon?.id) return

    let cancelled = false

    const applyUser = (user: { id: string; user_metadata?: Record<string, unknown> } | null) => {
      if (!user) {
        setKlijentUlogovan(false)
        return
      }
      if (user.id === salon.id) {
        setKlijentUlogovan(false)
        return
      }
      const role = getAppRole(user)
      if (role === 'salon_owner') {
        setKlijentUlogovan(false)
        return
      }
      if (role === 'customer') {
        setKlijentUlogovan(true)
        return
      }
      setKlijentUlogovan(user.id !== salon.id)
    }

    const hydrateSession = async () => {
      const session = await waitForClientSession()
      if (cancelled) return
      applyUser(session?.user ?? null)
    }

    void hydrateSession()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) return
      if (event === 'SIGNED_OUT') {
        applyUser(null)
        return
      }
      if (session?.user) {
        applyUser(session.user)
      }
    })
    return () => {
      cancelled = true
      subscription.unsubscribe()
    }
  }, [salon?.id])

  const ucitajClientSummary = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!salon?.id) return
      const silent = Boolean(opts?.silent)
      if (!silent) setSummaryLoading(true)
      setClientMeError('')
      try {
        const { data: sessionData } = await supabase.auth.getSession()
        const token = sessionData.session?.access_token
        if (!token) {
          setClientSummary(null)
          setClientMeError('')
          return
        }

        const params = new URLSearchParams({ auth_token: token, salon_id: salon.id })
        if (prikaziSvaObavestenja) params.set('notifications', 'all')
        const res = await fetch(`/api/clients/me?${params.toString()}`, { cache: 'no-store' })
        const data = (await res.json()) as { error?: string } & Partial<ClientSummary>
        if (!res.ok || data.error) {
          setClientSummary(null)
          setClientMeError(data.error || `Greška servera (${res.status}).`)
          return
        }
        setClientMeError('')
        setClientSummary(data as ClientSummary)
      } finally {
        if (!silent) setSummaryLoading(false)
      }
    },
    [salon?.id, prikaziSvaObavestenja]
  )

  useEffect(() => {
    if (!klijentUlogovan || !salon?.id) return
    void ucitajClientSummary()
  }, [klijentUlogovan, salon?.id, ucitajClientSummary])

  useEffect(() => {
    if (!showForma) {
      prevShowFormaRef.current = false
      return
    }
    if (!klijentUlogovan || !clientSummary?.client) return

    const { ime: cIme, telefon: cTel } = clientSummary.client

    if (!prevShowFormaRef.current) {
      prevShowFormaRef.current = true
      setForma((f) => ({
        ...f,
        ime: cIme,
        telefon: cTel,
      }))
      return
    }

    setForma((f) => ({
      ...f,
      ime: f.ime.trim() ? f.ime : cIme,
      telefon: f.telefon.trim() ? f.telefon : cTel,
    }))
  }, [showForma, klijentUlogovan, clientSummary])

  useEffect(() => {
    if (!klijentUlogovan || !salon?.id) return
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void ucitajClientSummary({ silent: true })
      }
    }, 30000)
    return () => window.clearInterval(id)
  }, [klijentUlogovan, salon?.id, ucitajClientSummary])

  useEffect(() => {
    if (!klijentUlogovan) {
      knownNotifIdsRef.current.clear()
      notifPrimedRef.current = false
    }
  }, [klijentUlogovan])

  useEffect(() => {
    knownNotifIdsRef.current.clear()
    notifPrimedRef.current = false
    setClientSummary(null)
  }, [salon?.id])

  useEffect(() => {
    if (!klijentUlogovan || !clientSummary) return
    const list = clientSummary.notifications ?? []
    if (!notifPrimedRef.current) {
      list.forEach((n) => knownNotifIdsRef.current.add(n.id))
      notifPrimedRef.current = true
      return
    }
    const newlyArrived = list.filter((n) => !knownNotifIdsRef.current.has(n.id))
    newlyArrived.forEach((n) => knownNotifIdsRef.current.add(n.id))
    if (newlyArrived.length === 0) return
    const toastCandidate = newlyArrived
      .filter((n) => !n.read_at)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
    if (toastCandidate) {
      setInAppToast({ title: toastCandidate.title, body: toastCandidate.body })
    }
  }, [klijentUlogovan, clientSummary])

  useEffect(() => {
    if (!notifPanelOpen) return
    const close = (e: MouseEvent) => {
      if (notifBellRef.current && !notifBellRef.current.contains(e.target as Node)) {
        setNotifPanelOpen(false)
      }
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [notifPanelOpen])

  useEffect(() => {
    if (!kupacMenuOpen) return
    const close = (e: MouseEvent) => {
      if (kupacMenuRef.current && !kupacMenuRef.current.contains(e.target as Node)) {
        setKupacMenuOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setKupacMenuOpen(false)
    }
    document.addEventListener('mousedown', close)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [kupacMenuOpen])

  useEffect(() => {
    if (!inAppToast) return
    const t = window.setTimeout(() => setInAppToast(null), 8000)
    return () => window.clearTimeout(t)
  }, [inAppToast])

  useEffect(() => {
    setClientMeError('')
  }, [slug])

  useEffect(() => {
    bookingNotifRef.current = bookingNotif
  }, [bookingNotif])

  useEffect(() => {
    if (!slug || typeof window === 'undefined') return
    const saved = window.localStorage.getItem(`booking:${slug}`)
    if (!saved) return

    try {
      const parsed = JSON.parse(saved) as BookingNotification
      if (parsed?.datum_vrijeme) {
        setBookingNotif(parsed)
        bookingNotifRef.current = parsed
      }
    } catch {
      // Ignore invalid localStorage data.
    }
  }, [slug])

  const sacuvajBookingNotif = useCallback(
    (next: BookingNotification | null) => {
      if (!slug || typeof window === 'undefined') return
      if (!next) {
        window.localStorage.removeItem(`booking:${slug}`)
        return
      }
      window.localStorage.setItem(`booking:${slug}`, JSON.stringify(next))
    },
    [slug]
  )

  const provjeriStatusTermina = useCallback(async () => {
    const n = bookingNotifRef.current
    if (!n) return
    setStatusLoading(true)
    try {
      const params = new URLSearchParams({
        status_check: '1',
        salon_id: n.salon_id,
        ime: n.ime,
        telefon: n.telefon,
        datum_vrijeme: n.datum_vrijeme,
        _: String(Date.now()),
      })
      if (n.termin_id) params.set('termin_id', n.termin_id)
      const res = await fetch(`/api/termini?${params.toString()}`, { cache: 'no-store' })
      const data = (await res.json()) as { error?: string; status?: string | null }
      if (data.error) {
        setGreska(data.error)
        return
      }
      const s = data.status != null ? storageTerminStatus(String(data.status)) : ''
      const prev = storageTerminStatus(n.status)
      if (s.length > 0 && s !== prev) {
        const nextNotif = { ...n, status: s }
        bookingNotifRef.current = nextNotif
        setBookingNotif(nextNotif)
        sacuvajBookingNotif(nextNotif)
        if (klijentUlogovan) void ucitajClientSummary({ silent: true })
      }
    } catch {
      setGreska('Trenutno ne možemo da proverimo status termina. Pokušajte ponovo.')
    } finally {
      setStatusLoading(false)
    }
  }, [sacuvajBookingNotif, klijentUlogovan, ucitajClientSummary])

  useEffect(() => {
    if (!bookingNotif || isTerminPotvrdjen(bookingNotif.status) || isTerminOtkazan(bookingNotif.status)) return

    void provjeriStatusTermina()
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void provjeriStatusTermina()
      }
    }, 5000)

    let summaryPoll: number | undefined
    if (klijentUlogovan) {
      void ucitajClientSummary({ silent: true })
      summaryPoll = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          void ucitajClientSummary({ silent: true })
        }
      }, 6000)
    }

    return () => {
      window.clearInterval(intervalId)
      if (summaryPoll) window.clearInterval(summaryPoll)
    }
  }, [bookingNotif, provjeriStatusTermina, klijentUlogovan, ucitajClientSummary])

  useEffect(() => {
    const pending = bookingNotifRef.current
    if (!pending || isTerminPotvrdjen(pending.status) || isTerminOtkazan(pending.status)) return

    const normDatum = (iso: string) => ujednacenoDatumVremeBelgrad(iso)

    if (clientSummary?.notifications?.length && pending.termin_id) {
      const confirmed = clientSummary.notifications.some(
        (n) =>
          n.tip === 'appointment_confirmed' &&
          n.appointment_id &&
          n.appointment_id === pending.termin_id
      )
      if (confirmed) {
        const nextNotif = { ...pending, status: 'potvrđen' as const }
        bookingNotifRef.current = nextNotif
        setBookingNotif(nextNotif)
        sacuvajBookingNotif(nextNotif)
        return
      }
    }

    if (!clientSummary?.appointments?.length) return

    const normTel = (t: string) => t.replace(/\s/g, '').replace(/^\+/g, '')
    const pendTel = normTel(pending.telefon)

    const row = pending.termin_id
      ? clientSummary.appointments.find((a) => a.id === pending.termin_id)
      : clientSummary.appointments.find((a) => {
          const sameTime = normDatum(a.datum_vrijeme) === normDatum(pending.datum_vrijeme)
          const sameIme = (a.ime_klijenta || '').trim() === pending.ime.trim()
          const aTel = normTel((a.telefon_klijenta || '').trim())
          const samePhone = !aTel || aTel === pendTel
          return sameTime && sameIme && samePhone
        })

    if (!row?.status) return
    const nextStored = storageTerminStatus(row.status)
    if (nextStored === storageTerminStatus(pending.status)) return

    const nextNotif = { ...pending, status: nextStored }
    bookingNotifRef.current = nextNotif
    setBookingNotif(nextNotif)
    sacuvajBookingNotif(nextNotif)
  }, [clientSummary, sacuvajBookingNotif, bookingNotif])

  if (!salon) {
    return (
      <div style={{ background: '#0a0a0a', minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'sans-serif' }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>✂️</div>
          <h1 style={{ color: '#f5f0e8', fontSize: '24px', fontWeight: 500, marginBottom: '8px' }}>Salon nije pronađen</h1>
          <p style={{ color: 'rgba(245,240,232,.4)', fontSize: '14px' }}>Proverite link i pokušajte ponovo.</p>
        </div>
      </div>
    )
  }

  const gold = salon.boja_primarna || DEFAULT_BRAND_COLORS.primarna
  const textBoja = salon.boja_font || DEFAULT_BRAND_COLORS.font
  const bgSekundarna = salon.boja_sekundarna || DEFAULT_BRAND_COLORS.sekundarna
  const goldFaint = hexToRgba(gold, 0.12)
  const prosjecnaOcjena =
    recenzije.length > 0 ? (recenzije.reduce((sum, r) => sum + r.ocjena, 0) / recenzije.length).toFixed(1) : '0.0'
  const goldBorder = hexToRgba(gold, 0.25)
  const kupacReturnEnc = encodeURIComponent(`/salon/${slug}`)
  const salonHours = formatSalonHours(salon)
  const neprocitaneObavestenja = clientSummary?.notifications?.filter((n) => !n.read_at).length ?? 0
  const obavestenja = (clientSummary?.notifications ?? []).slice().sort((a, b) => b.created_at.localeCompare(a.created_at))
  const prikazanaObavestenja = prikaziSvaObavestenja ? obavestenja : obavestenja.slice(0, 3)
  const loyaltyRewardLabel = lojalnost?.aktivan
    ? lojalnost.tip === 'popust'
      ? `${lojalnost.vrijednost}% popusta`
      : lojalnost.tip === 'vaučer'
        ? `vaučer ${lojalnost.vrijednost} RSD`
        : 'besplatna usluga'
    : ''
  const loyaltyStepPercent = lojalnost?.aktivan ? Math.round(100 / Math.max(lojalnost.svaki_koji || 1, 1)) : 0

  const modalBackdropStyle: React.CSSProperties = {
    position: 'fixed',
    inset: 0,
    background: 'rgba(0,0,0,.72)',
    zIndex: 200,
  }
  const modalPanelStyle: React.CSSProperties = {
    width: 'min(420px, 100%)',
    maxHeight: 'calc(100vh - 110px)',
    overflowY: 'auto',
    background: bgSekundarna,
    border: `0.5px solid ${goldBorder}`,
    borderRadius: 18,
    boxShadow: '0 24px 70px rgba(0,0,0,.65)',
    padding: '16px 16px 14px',
  }
  const customerPanelStyle: React.CSSProperties = isMobileHeader
    ? {
        ...modalPanelStyle,
        position: 'fixed',
        left: 16,
        right: 16,
        top: 72,
        width: 'auto',
        zIndex: 220,
      }
    : {
        position: 'absolute',
        right: 0,
        top: 'calc(100% + 8px)',
        width: 'min(300px, calc(100vw - 32px))',
        maxHeight: 420,
        overflowY: 'auto',
        background: bgSekundarna,
        border: `0.5px solid ${goldBorder}`,
        borderRadius: 14,
        boxShadow: '0 20px 50px rgba(0,0,0,.55)',
        zIndex: 65,
        padding: '14px 14px 12px',
      }
  const notificationsPanelStyle: React.CSSProperties = isMobileHeader
    ? {
        ...modalPanelStyle,
        position: 'fixed',
        left: 16,
        right: 16,
        top: 72,
        width: 'auto',
        zIndex: 220,
        padding: '12px 0',
      }
    : {
        position: 'absolute',
        right: 0,
        top: 'calc(100% + 8px)',
        width: 'min(340px, calc(100vw - 32px))',
        maxHeight: 360,
        overflowY: 'auto',
        background: bgSekundarna,
        border: `0.5px solid ${goldBorder}`,
        borderRadius: 14,
        boxShadow: '0 20px 50px rgba(0,0,0,.55)',
        zIndex: 60,
        padding: '12px 0',
      }
  const modalCloseStyle: React.CSSProperties = {
    background: 'transparent',
    color: 'rgba(245,240,232,.7)',
    border: `0.5px solid ${goldBorder}`,
    borderRadius: 10,
    padding: '8px 12px',
    fontSize: 12,
    cursor: 'pointer',
    display: 'block',
    marginLeft: 'auto',
    marginBottom: 12,
  }

  const renderEmployeeAvatar = (z: Pick<Zaposleni, 'ime' | 'foto_url'>, size = 42) =>
    z.foto_url ? (
      // eslint-disable-next-line @next/next/no-img-element -- spoljni URL avatara
      <img
        src={z.foto_url}
        alt={z.ime}
        style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', border: `1px solid ${goldBorder}`, flexShrink: 0 }}
      />
    ) : (
      <span
        style={{
          width: size,
          height: size,
          borderRadius: '50%',
          flexShrink: 0,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'rgba(212,175,55,.12)',
          border: `1px solid ${goldBorder}`,
          color: gold,
          fontSize: Math.max(11, Math.round(size * 0.32)),
          fontWeight: 700,
          letterSpacing: -1,
        }}
      >
        {employeeInitials(z.ime)}
      </span>
    )

  const locationQuery = buildLocationQuery(salon)
  const mapsUrl = locationQuery ? buildMapsEmbedSrc(locationQuery) : ''
  const openInMapsUrl = locationQuery ? mapsSearchUrl(locationQuery) : ''
  const statusLabel = isTerminPotvrdjen(bookingNotif?.status)
    ? 'Termin je potvrđen'
    : isTerminOtkazan(bookingNotif?.status)
      ? 'Termin je otkazan'
      : 'Termin čeka potvrdu'

  const handleZakazivanje = async () => {
    if (klijentUlogovan && clientSummary?.booking_blocked) {
      setGreska('Zakazivanje nije dostupno: vaš nalog je na crnoj listi zbog kasnih otkazivanja.')
      return
    }
    if (!forma.ime || !forma.telefon || !forma.datum || !forma.vrijeme) {
      setGreska('Molimo popunite sva obavezna polja.')
      return
    }
    if (usluge.length > 0 && !odabranaUsluga) {
      setGreska('Izaberite kategoriju i uslugu pre slanja zahteva.')
      return
    }
    if (aktivniZaposleni.length > 1 && !forma.zaposleni_id) {
      setGreska('Izaberite zaposlenog kod kog želite termin.')
      return
    }
    setLoading(true)
    setGreska('')
    try {
      const datumVrijeme =
        naivniBelgradDatumVremeUUtcIso(`${forma.datum}T${forma.vrijeme}:00`) ?? `${forma.datum}T${forma.vrijeme}:00`
      const emailZaTermin =
        klijentUlogovan && clientSummary?.client?.email ? String(clientSummary.client.email).trim() : undefined

      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (klijentUlogovan) {
        const { data: sessionData } = await supabase.auth.getSession()
        const token = sessionData.session?.access_token
        if (token) headers.Authorization = `Bearer ${token}`
      }

      const res = await fetch('/api/termini', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          salon_id: salon.id,
          usluga_id: odabranaUsluga?.id || null,
          zaposleni_id: forma.zaposleni_id || null,
          ime_klijenta: forma.ime,
          telefon_klijenta: forma.telefon,
          datum_vrijeme: datumVrijeme,
          napomena: forma.napomena,
          ...(emailZaTermin ? { email: emailZaTermin } : {}),
        }),
      })
      type PostOdg = { error?: string; success?: boolean; termin_id?: string | null; alternative_times?: string[] }
      const data = (await res.json()) as PostOdg
      if (data.error) {
        setGreska(data.error)
        if (data.alternative_times && data.alternative_times.length > 0) {
          setZauzetiTermini(data.alternative_times)
        }
        setLoading(false)
        return
      }
      const nextNotif: BookingNotification = {
        salon_id: salon.id,
        ime: forma.ime,
        telefon: forma.telefon,
        datum_vrijeme: datumVrijeme,
        status: 'ceka',
        ...(typeof data.termin_id === 'string' && data.termin_id ? { termin_id: data.termin_id } : {}),
      }
      bookingNotifRef.current = nextNotif
      setBookingNotif(nextNotif)
      sacuvajBookingNotif(nextNotif)
      window.setTimeout(() => void provjeriStatusTermina(), 700)
      window.setTimeout(() => void provjeriStatusTermina(), 4000)
      setUspjeh(true)
      setShowForma(false)
      setForma({
        ime: '',
        telefon: '',
        datum: '',
        vrijeme: '',
        zaposleni_id: aktivniZaposleni.length === 1 ? aktivniZaposleni[0].id : '',
        napomena: '',
      })
      if (klijentUlogovan) void ucitajClientSummary()
    } catch {
      setGreska('Došlo je do greške. Pokušajte ponovo.')
    }
    setLoading(false)
  }

  const handleClientLogout = async () => {
    await supabase.auth.signOut()
    setKlijentUlogovan(false)
    setClientSummary(null)
    setProfilUredi(false)
    setKupacMenuOpen(false)
    setClientAuthSuccess('Odjavljeni ste.')
  }

  const otvoriUredjivanjeProfila = () => {
    if (!clientSummary?.client) return
    setProfilEdit({
      ime: clientSummary.client.ime,
      telefon: clientSummary.client.telefon,
      email: clientSummary.client.email || '',
    })
    setProfilUredi(true)
    setProfilGreska('')
    setProfilPoruka('')
  }

  const snimiProfilKupca = async () => {
    if (!salon?.id) return
    setProfilSnimiLoading(true)
    setProfilGreska('')
    setProfilPoruka('')
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token
      if (!token) throw new Error('Nema sesije.')
      const params = new URLSearchParams({ auth_token: token, salon_id: salon.id })
      const res = await fetch(`/api/clients/me?${params.toString()}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ime: profilEdit.ime.trim(),
          telefon: profilEdit.telefon.trim(),
          email: profilEdit.email.trim() || null,
        }),
      })
      const data = (await res.json()) as { error?: string }
      if (!res.ok) throw new Error(data.error || 'Snimanje nije uspelo.')
      setProfilUredi(false)
      setProfilPoruka('Podaci su sačuvani.')
      await ucitajClientSummary()
    } catch (e) {
      setProfilGreska(e instanceof Error ? e.message : 'Greška.')
    } finally {
      setProfilSnimiLoading(false)
    }
  }

  const oznaciObavestenjeProcitano = async (notificationId: string) => {
    if (!salon?.id) return
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token
      if (!token) return
      const params = new URLSearchParams({ auth_token: token, salon_id: salon.id })
      const res = await fetch(`/api/clients/me?${params.toString()}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mark_notification_read: notificationId }),
      })
      if (res.ok) await ucitajClientSummary()
    } catch {
      // Ignoriši — korisnik može ponovo osvežiti
    }
  }

  const otvoriTerminZaEdit = (termin: TerminPregled) => {
    setTerminAkcijaPoruka('')
    setTerminAkcijaGreska('')
    const dIso = naivniBelgradDatumVremeUUtcIso(termin.datum_vrijeme) ?? termin.datum_vrijeme
    setTerminEdit({
      id: termin.id,
      datum: datumKljucBelgrad(dIso),
      vrijeme: formatVremeBelgrad(dIso),
      usluga_id: termin.usluga_id || '',
      zaposleni_id: termin.zaposleni_id || '',
      napomena: termin.napomena || '',
    })
  }

  const snimiTerminIzmenu = async () => {
    if (!salon?.id || !terminEdit) return
    setTerminEditLoading(true)
    setTerminAkcijaGreska('')
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token
      if (!token) throw new Error('Nema sesije.')
      const params = new URLSearchParams({ auth_token: token, salon_id: salon.id })
      const res = await fetch(`/api/clients/appointments/${terminEdit.id}?${params.toString()}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          datum_vrijeme:
            naivniBelgradDatumVremeUUtcIso(`${terminEdit.datum}T${terminEdit.vrijeme}:00`) ??
            `${terminEdit.datum}T${terminEdit.vrijeme}:00`,
          usluga_id: terminEdit.usluga_id || null,
          zaposleni_id: terminEdit.zaposleni_id || null,
          napomena: terminEdit.napomena || null,
        }),
      })
      const data = (await res.json()) as { error?: string }
      if (!res.ok) throw new Error(data.error || 'Snimanje nije uspelo.')
      setTerminEdit(null)
      setTerminAkcijaPoruka('Termin je ažuriran.')
      await ucitajClientSummary()
    } catch (e) {
      setTerminAkcijaGreska(e instanceof Error ? e.message : 'Greška.')
    } finally {
      setTerminEditLoading(false)
    }
  }

  const otkaziTermin = async (terminId: string) => {
    if (!salon?.id) return
    if (!window.confirm('Da li zaista želite da otkažete ovaj termin?')) return
    setTerminCancelLoading(terminId)
    setTerminAkcijaGreska('')
    setTerminAkcijaPoruka('')
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token
      if (!token) throw new Error('Nema sesije.')
      const params = new URLSearchParams({ auth_token: token, salon_id: salon.id })
      const res = await fetch(`/api/clients/appointments/${terminId}?${params.toString()}`, {
        method: 'DELETE',
      })
      const data = (await res.json()) as { error?: string; message?: string }
      if (!res.ok) throw new Error(data.error || 'Otkazivanje nije uspelo.')
      setTerminEdit(null)
      setTerminAkcijaPoruka(data.message || 'Termin je otkazan.')
      await ucitajClientSummary()
    } catch (e) {
      setTerminAkcijaGreska(e instanceof Error ? e.message : 'Greška.')
    } finally {
      setTerminCancelLoading(null)
    }
  }

  const scrollDoFormeZaTermin = () => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        formaZakazivanjeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
    })
  }

  const izaberiUsluguIzPickera = (u: Usluga) => {
    setOdabranaUsluga(u)
    setBookingPickerOpen(false)
    setShowForma(true)
    scrollDoFormeZaTermin()
  }

  const scrollToPodaci = () => {
    setActiveView('profile')
    setMobileMenuOpen(false)
    setNotifPanelOpen(false)
    setKupacMenuOpen(false)
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        podaciAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
    })
  }

  const renderMainColumn = () => (
    <>
      {activeView === 'booking' && klijentUlogovan && clientSummary?.booking_blocked && (
        <button
          type="button"
          onClick={() => scrollToPodaci()}
          style={{
            marginTop: '24px',
            width: '100%',
            textAlign: 'left',
            background: 'rgba(200,60,60,.14)',
            border: '0.5px solid rgba(220,100,100,.4)',
            borderRadius: '14px',
            padding: '14px 16px',
            cursor: 'pointer',
            color: '#f5f0e8',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div>
            <div style={{ fontSize: '13px', fontWeight: 600, color: '#ff8a8a' }}>
              Zakazivanje je privremeno ili trajno blokirano ({clientSummary.blacklist_status?.nivo === 3 ? 'Trajna blokada' : clientSummary.blacklist_status?.nivo === 2 ? '1 mjesec' : '7 dana'})
            </div>
            <div style={{ fontSize: '12px', color: 'rgba(245,240,232,.7)', marginTop: '2px' }}>
              Otvorite „Tvoji podaci“ da vidite detalje ili podnesete žalbu administratoru →
            </div>
          </div>
        </button>
      )}
      {activeView === 'booking' && klijentUlogovan && neprocitaneObavestenja > 0 && (
        <button
          type="button"
          onClick={() => scrollToPodaci()}
          style={{
            marginTop: '28px',
            width: '100%',
            textAlign: 'left',
            padding: '14px 16px',
            borderRadius: '14px',
            border: `0.5px solid ${goldBorder}`,
            background: 'rgba(212,175,55,.1)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <span style={{ fontSize: '14px', color: '#f5f0e8' }}>
            <strong style={{ color: gold }}>{neprocitaneObavestenja}</strong> nova obaveštenja o terminima
          </span>
          <span style={{ fontSize: '12px', color: gold }}>Pogledaj →</span>
        </button>
      )}

      {activeView === 'profile' && (
        <ClientProfileView
          podaciAnchorRef={podaciAnchorRef}
          klijentUlogovan={klijentUlogovan}
          kupacReturnEnc={kupacReturnEnc}
          gold={gold}
          goldBorder={goldBorder}
          bgSekundarna={bgSekundarna}
          salon={salon}
          lojalnost={lojalnost}
          loyaltyStepPercent={loyaltyStepPercent}
          loyaltyRewardLabel={loyaltyRewardLabel}
          clientSummary={clientSummary}
          summaryLoading={summaryLoading}
          clientMeError={clientMeError}
          profilUredi={profilUredi}
          setProfilUredi={setProfilUredi}
          profilEdit={profilEdit}
          setProfilEdit={setProfilEdit}
          profilSnimiLoading={profilSnimiLoading}
          profilGreska={profilGreska}
          profilPoruka={profilPoruka}
          otvoriUredjivanjeProfila={otvoriUredjivanjeProfila}
          snimiProfilKupca={snimiProfilKupca}
          ucitajClientSummary={ucitajClientSummary}
          pushSubscribed={pushSubscribed}
          setPushSubscribed={setPushSubscribed}
          obavestenja={obavestenja}
          prikazanaObavestenja={prikazanaObavestenja}
          neprocitaneObavestenja={neprocitaneObavestenja}
          prikaziSvaObavestenja={prikaziSvaObavestenja}
          setPrikaziSvaObavestenja={setPrikaziSvaObavestenja}
          oznaciObavestenjeProcitano={oznaciObavestenjeProcitano}
          terminAkcijaPoruka={terminAkcijaPoruka}
          terminAkcijaGreska={terminAkcijaGreska}
          terminEdit={terminEdit}
          setTerminEdit={setTerminEdit}
          terminEditLoading={terminEditLoading}
          terminCancelLoading={terminCancelLoading}
          usluge={usluge}
          aktivniZaposleni={aktivniZaposleni}
          snimiTerminIzmenu={snimiTerminIzmenu}
          otvoriTerminZaEdit={otvoriTerminZaEdit}
          otkaziTermin={otkaziTermin}
          otvoriZakazivanjePicker={otvoriZakazivanjePicker}
          uslugeAnchorRef={uslugeAnchorRef}
          renderEmployeeAvatar={renderEmployeeAvatar}
        />
      )}

      {activeView === 'booking' && bookingNotif && (
        <div
          style={{
            marginTop: '24px',
            background: isTerminPotvrdjen(bookingNotif.status)
              ? 'rgba(50,200,100,.1)'
              : isTerminOtkazan(bookingNotif.status)
                ? 'rgba(200,80,80,.1)'
                : goldFaint,
            border: `0.5px solid ${
              isTerminPotvrdjen(bookingNotif.status)
                ? 'rgba(50,200,100,.35)'
                : isTerminOtkazan(bookingNotif.status)
                  ? 'rgba(220,100,100,.35)'
                  : goldBorder
            }`,
            borderRadius: '14px',
            padding: '14px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '20px' }}>🔔</span>
            <div>
              <div
                style={{
                  fontSize: '14px',
                  fontWeight: 600,
                  color: isTerminPotvrdjen(bookingNotif.status)
                    ? '#4caf81'
                    : isTerminOtkazan(bookingNotif.status)
                      ? '#e07a7a'
                      : gold,
                }}
              >
                {statusLabel}
              </div>
              <div style={{ fontSize: '12px', color: 'rgba(245,240,232,.45)' }}>Za broj {bookingNotif.telefon}</div>
            </div>
          </div>
          {!isTerminOtkazan(bookingNotif.status) && !isTerminPotvrdjen(bookingNotif.status) ? (
            <button
              type="button"
              onClick={() => void provjeriStatusTermina()}
              disabled={statusLoading}
              style={{
                background: 'transparent',
                color: 'rgba(245,240,232,.75)',
                border: '0.5px solid rgba(245,240,232,.2)',
                padding: '10px 14px',
                borderRadius: '10px',
                fontSize: '12px',
                cursor: 'pointer',
              }}
            >
              {statusLoading ? 'Provera...' : 'Proveri status'}
            </button>
          ) : null}
        </div>
      )}

      {activeView === 'booking' && uspjeh && (
        <div style={{ background: 'rgba(50,200,100,.1)', border: '0.5px solid rgba(50,200,100,.3)', borderRadius: '16px', padding: '20px', margin: '32px 0', textAlign: 'center', animation: 'fadeUp .4s ease' }}>
          <div style={{ fontSize: '32px', marginBottom: '8px' }}>🎉</div>
          <div style={{ fontSize: '16px', fontWeight: 500, color: '#4caf81', marginBottom: '4px' }}>Termin je zakazan!</div>
          <div style={{ fontSize: '13px', color: 'rgba(245,240,232,.5)' }}>Salon će vas kontaktirati za potvrdu.</div>
          {!pushSubscribed && klijentUlogovan && (
            <div style={{ marginTop: '14px' }}>
              <button
                type="button"
                onClick={async () => {
                  setPushBannerFeedback(null)
                  try {
                    const { enablePushNotifications } = await import('@/lib/web-push/client')
                    const { data: { session } } = await supabase.auth.getSession()
                    const token = session?.access_token
                    if (!token) {
                      setPushBannerFeedback({ ok: false, text: 'Sesija je istekla. Prijavite se ponovo.' })
                      return
                    }
                    const res = await enablePushNotifications(token)
                    if (res.ok) {
                      setPushSubscribed(true)
                      setPushBannerFeedback({ ok: true, text: 'Push obavještenja su uključena (potvrda + podsjetnik 24h i 1h).' })
                    } else {
                      setPushBannerFeedback({ ok: false, text: res.error || 'Aktivacija obavještenja nije uspjela.' })
                    }
                  } catch (e) {
                    console.error('[push] greška:', e)
                    setPushBannerFeedback({ ok: false, text: 'Greška pri aktivaciji obavještenja.' })
                  }
                }}
                style={{
                  background: 'transparent',
                  color: '#4caf81',
                  border: '0.5px solid rgba(50,200,100,.3)',
                  padding: '10px 18px',
                  borderRadius: '10px',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                🔔 Primaj obavještenja o statusu termina
              </button>
              {pushBannerFeedback && (
                <div style={{ marginTop: '8px', fontSize: '12px', color: pushBannerFeedback.ok ? '#7ddf9a' : '#ff8a8a' }}>
                  {pushBannerFeedback.text}
                </div>
              )}
            </div>
          )}
          {pushSubscribed && pushBannerFeedback && (
            <div style={{ marginTop: '10px', fontSize: '12px', color: '#7ddf9a' }}>
              {pushBannerFeedback.text}
            </div>
          )}
        </div>
      )}

      {activeView === 'booking' && usluge.length > 0 && (
        <div ref={uslugeAnchorRef} style={{ marginTop: '48px' }}>
          <h2 style={{ fontSize: '22px', fontWeight: 500, color: '#f5f0e8', marginBottom: '8px' }}>Naše usluge</h2>
          <p style={{ fontSize: '13px', color: 'rgba(245,240,232,.4)', marginBottom: '24px' }}>
            Za termin kliknite na željenu karticu.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '16px' }}>
            <input
              type="text"
              placeholder="🔍 Pretraži usluge..."
              value={searchUslugeLanding}
              onChange={(e) => setSearchUslugeLanding(e.target.value)}
              style={{ width: '100%', maxWidth: '400px', background: 'rgba(255,255,255,.06)', border: '0.5px solid rgba(255,255,255,.1)', borderRadius: '10px', padding: '10px 14px', fontSize: '14px', color: '#f5f0e8', textAlign: 'center', boxSizing: 'border-box', outline: 'none' }}
            />
          </div>
          <div className="usluge-grid">
            {usluge
              .filter((u) => {
                if (!searchUslugeLanding.trim()) return true
                return (u.naziv || '').toLowerCase().includes(searchUslugeLanding.toLowerCase())
              })
              .map((u) => {
                const ini = (u.naziv || '?').trim().charAt(0).toUpperCase() || '•'
                return (
                  <div
                    key={u.id}
                    role="button"
                    tabIndex={0}
                    className={`usluga-card${odabranaUsluga?.id === u.id ? ' usluga-active' : ''}`}
                    onClick={() => {
                      setOdabranaUsluga(odabranaUsluga?.id === u.id ? null : u)
                      setShowForma(true)
                      scrollDoFormeZaTermin()
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setOdabranaUsluga(odabranaUsluga?.id === u.id ? null : u)
                        setShowForma(true)
                        scrollDoFormeZaTermin()
                      }
                    }}
                    aria-pressed={odabranaUsluga?.id === u.id}
                    aria-label={`${u.naziv}, ${Number(u.cijena).toLocaleString('sr-Latn-RS')} ${u.valuta || 'RSD'}, ${u.trajanje} minuta`}
                  >
                    <div className="usluga-card-media">
                      {u.slika_url ? (
                        // eslint-disable-next-line @next/next/no-img-element -- javna strana; data URL ili CDN
                        <img src={u.slika_url} alt="" loading="lazy" decoding="async" />
                      ) : (
                        <div className="usluga-card-ph" aria-hidden>
                          {ini}
                        </div>
                      )}
                    </div>
                    <div className="usluga-card-body">
                      <div className="usluga-card-row">
                        <div className="usluga-card-naziv">{u.naziv}</div>
                        <div className="usluga-card-cijena">
                          {Number(u.cijena).toLocaleString('sr-Latn-RS')} {u.valuta || 'RSD'}
                        </div>
                      </div>
                      <div className="usluga-card-meta">
                        {u.kategorija?.trim() || 'Ostalo'} · {u.trajanje} min
                      </div>
                      {u.opis ? <div className="usluga-card-opis">{u.opis}</div> : null}
                    </div>
                  </div>
                )
              })}
          </div>
        </div>
      )}

      {activeView === 'booking' && showForma && (
        <div
          ref={formaZakazivanjeRef}
          id="salon-zakazivanje-forma"
          style={{
            marginTop: '32px',
            background: '#161616',
            border: `0.5px solid ${goldBorder}`,
            borderRadius: '20px',
            padding: '28px',
            animation: 'fadeUp .4s ease',
            scrollMarginTop: 88,
          }}
        >
          <h3 style={{ fontSize: '18px', fontWeight: 500, color: '#f5f0e8', marginBottom: '6px' }}>
            Zakaži termin {odabranaUsluga ? `— ${odabranaUsluga.naziv}` : ''}
          </h3>
          <p style={{ fontSize: '13px', color: 'rgba(245,240,232,.4)', marginBottom: '24px' }}>
            {klijentUlogovan && clientSummary?.client
              ? 'Ime i telefon su preuzeti iz vašeg profila za ovaj salon.'
              : 'Prijavite se kao kupac da biste zakazali termin.'}
          </p>
          <div className="forma-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', marginBottom: '14px' }}>
            {usluge.length > 0 && (
              <div style={{ gridColumn: '1/-1' }}>
                <label style={{ fontSize: '11px', color: 'rgba(245,240,232,.4)', display: 'block', marginBottom: '5px', letterSpacing: '.3px' }}>
                  USLUGA *
                </label>
                <select
                  value={odabranaUsluga?.id || ''}
                  onChange={(e) => {
                    const nextUsluga = usluge.find((u) => u.id === e.target.value) || null
                    setOdabranaUsluga(nextUsluga)
                  }}
                  style={{
                    width: '100%',
                    background: '#1a1a1a',
                    border: '0.5px solid rgba(212,175,55,.2)',
                    borderRadius: '10px',
                    padding: '12px 14px',
                    fontSize: '14px',
                    color: '#f5f0e8',
                  }}
                >
                  <option value="">Izaberite uslugu...</option>
                  {usluge.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.naziv} — {Number(u.cijena).toLocaleString('sr-Latn-RS')} {u.valuta || 'RSD'} ({u.trajanje} min)
                    </option>
                  ))}
                </select>
              </div>
            )}
            {[
              { label: 'IME I PREZIME *', key: 'ime', placeholder: 'Ana Marković', type: 'text' },
              { label: 'TELEFON *', key: 'telefon', placeholder: '+381 60 000 000', type: 'tel' },
              { label: 'DATUM *', key: 'datum', placeholder: '', type: 'date' },
            ].map((f) => (
              <div key={f.key}>
                <label style={{ fontSize: '11px', color: 'rgba(245,240,232,.4)', display: 'block', marginBottom: '5px', letterSpacing: '.3px' }}>{f.label}</label>
                <input
                  type={f.type}
                  style={{ width: '100%', background: '#1a1a1a', border: '0.5px solid rgba(212,175,55,.2)', borderRadius: '10px', padding: '12px 14px', fontSize: '14px' }}
                  placeholder={f.placeholder}
                  value={(forma as Record<string, string>)[f.key]}
                  onChange={(e) => setForma({ ...forma, [f.key]: e.target.value })}
                  min={f.type === 'date' ? new Date().toISOString().split('T')[0] : undefined}
                />
              </div>
            ))}
            <div style={{ gridColumn: '1/-1' }}>
              <label style={{ fontSize: '11px', color: 'rgba(245,240,232,.4)', display: 'block', marginBottom: '5px', letterSpacing: '.3px' }}>VREME *</label>
              {dostupniTermini.length > 0 ? (
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {dostupniTermini.map((v) => {
                    const selected = forma.vrijeme === v
                    return (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setForma({ ...forma, vrijeme: selected ? '' : v })}
                        style={{
                          background: selected ? gold : '#1a1a1a',
                          border: selected ? `0.5px solid ${gold}` : '0.5px solid rgba(212,175,55,.2)',
                          borderRadius: '8px',
                          padding: '10px 14px',
                          color: selected ? '#0a0a0a' : '#f5f0e8',
                          fontSize: '13px',
                          cursor: 'pointer',
                          fontFamily: 'sans-serif',
                          fontWeight: selected ? 600 : 400,
                        }}
                      >
                        {v}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <div style={{ fontSize: '12px', color: 'rgba(245,240,232,.3)', padding: '12px 14px' }}>
                  {forma.datum && odabranaUsluga ? 'Nema slobodnih termina za ovaj dan.' : 'Izaberite datum i uslugu.'}
                </div>
              )}
            </div>
            {aktivniZaposleni.length > 0 && (
              <div style={{ gridColumn: '1/-1' }}>
                <label style={{ fontSize: '11px', color: 'rgba(245,240,232,.4)', display: 'block', marginBottom: '5px', letterSpacing: '.3px' }}>
                  ZAPOSLENI {aktivniZaposleni.length > 1 ? '*' : ''}
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: '10px' }}>
                  {aktivniZaposleni.map((z) => {
                    const selected = forma.zaposleni_id === z.id
                    const scheduleBadges = formatEmployeeScheduleBadges(z)
                    return (
                      <button
                        key={z.id}
                        type="button"
                        onClick={() => setForma({ ...forma, zaposleni_id: z.id })}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          textAlign: 'left',
                          background: selected ? 'rgba(212,175,55,.12)' : '#1a1a1a',
                          border: `0.5px solid ${selected ? gold : 'rgba(212,175,55,.2)'}`,
                          borderRadius: '12px',
                          padding: '12px',
                          cursor: 'pointer',
                          color: '#f5f0e8',
                        }}
                      >
                        {renderEmployeeAvatar(z, 42)}
                        <span>
                          <span style={{ display: 'block', fontSize: '13px', fontWeight: 600 }}>{z.ime}</span>
                          <span style={{ display: 'block', fontSize: '11px', color: 'rgba(245,240,232,.45)', marginTop: 2 }}>
                            {z.uloga || 'Zaposleni'}
                          </span>
                          {scheduleBadges.length > 0 && (
                            <span style={{ display: 'block', fontSize: '10px', color: 'rgba(212,175,55,.85)', marginTop: 3, lineHeight: 1.35 }}>
                              {scheduleBadges.join(' · ')}
                            </span>
                          )}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
            <div style={{ gridColumn: '1/-1' }}>
              <label style={{ fontSize: '11px', color: 'rgba(245,240,232,.4)', display: 'block', marginBottom: '5px', letterSpacing: '.3px' }}>NAPOMENA</label>
              <textarea
                style={{ width: '100%', background: '#1a1a1a', border: '0.5px solid rgba(212,175,55,.2)', borderRadius: '10px', padding: '12px 14px', fontSize: '14px', resize: 'none', height: '80px' }}
                placeholder="Posebni zahtevi..."
                value={forma.napomena}
                onChange={(e) => setForma({ ...forma, napomena: e.target.value })}
              />
            </div>
          </div>

          {greska && (
            <div style={{ background: 'rgba(220,50,50,.1)', border: '0.5px solid rgba(220,50,50,.3)', borderRadius: '10px', padding: '12px 16px', marginBottom: '14px', fontSize: '13px', color: '#ff6b6b' }}>
              ⚠️ {greska}
            </div>
          )}
          {zauzetiTermini.length > 0 && (
            <div style={{ marginBottom: '14px' }}>
              <div style={{ fontSize: '12px', color: 'rgba(245,240,232,.5)', marginBottom: '8px' }}>
                Predlažemo sljedeće slobodne termine:
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {zauzetiTermini.map((vrijeme) => (
                  <button
                    key={vrijeme}
                    type="button"
                    onClick={() => {
                      setForma({ ...forma, vrijeme })
                      setGreska('')
                      setZauzetiTermini([])
                    }}
                    style={{
                      background: goldFaint,
                      border: `0.5px solid ${goldBorder}`,
                      borderRadius: '8px',
                      padding: '8px 14px',
                      color: gold,
                      fontSize: '13px',
                      cursor: 'pointer',
                      fontFamily: 'sans-serif',
                    }}
                  >
                    {vrijeme}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              style={{
                background: `linear-gradient(135deg,${gold},#b8960c)`,
                color: '#0a0a0a',
                border: 'none',
                padding: '14px 28px',
                borderRadius: '12px',
                fontWeight: 600,
                fontSize: '14px',
                cursor: 'pointer',
                fontFamily: 'sans-serif',
                opacity: loading ? 0.6 : 1,
              }}
              disabled={loading}
              onClick={handleZakazivanje}
            >
              {loading ? (
                <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span
                    style={{
                      width: '14px',
                      height: '14px',
                      border: '2px solid rgba(10,10,10,.3)',
                      borderTop: '2px solid #0a0a0a',
                      borderRadius: '50%',
                      display: 'inline-block',
                      animation: 'spin .8s linear infinite',
                    }}
                  />
                  Zakazivanje...
                </span>
              ) : (
                'Zakaži termin →'
              )}
            </button>
            <button
              type="button"
              style={{
                background: 'transparent',
                color: 'rgba(245,240,232,.5)',
                border: '0.5px solid rgba(245,240,232,.15)',
                padding: '14px 20px',
                borderRadius: '12px',
                fontSize: '14px',
                cursor: 'pointer',
                fontFamily: 'sans-serif',
              }}
              onClick={() => {
                setShowForma(false)
                setGreska('')
              }}
            >
              Odustani
            </button>
          </div>
        </div>
      )}

      {activeView === 'booking' && !showForma && !uspjeh && (
        <div style={{ marginTop: '32px', textAlign: 'center' }}>
          <button
            type="button"
            disabled={Boolean(klijentUlogovan && clientSummary?.booking_blocked)}
            style={{
              background:
                klijentUlogovan && clientSummary?.booking_blocked
                  ? 'rgba(245,240,232,.12)'
                  : `linear-gradient(135deg,${gold},#b8960c)`,
              color: klijentUlogovan && clientSummary?.booking_blocked ? 'rgba(245,240,232,.35)' : '#0a0a0a',
              border: 'none',
              padding: '16px 36px',
              borderRadius: '28px',
              fontWeight: 600,
              fontSize: '16px',
              cursor: klijentUlogovan && clientSummary?.booking_blocked ? 'not-allowed' : 'pointer',
              fontFamily: 'sans-serif',
            }}
            onClick={() => otvoriZakazivanjePicker()}
          >
            Zakaži termin →
          </button>
        </div>
      )}

      {activeView === 'booking' && lojalnost?.aktivan && (
        <div style={{ marginTop: '48px', background: 'linear-gradient(135deg,#1a1500,#0f0e00)', border: '0.5px solid rgba(212,175,55,.35)', borderRadius: '20px', padding: '28px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '16px' }}>
            <div style={{ width: '48px', height: '48px', background: goldFaint, borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '24px' }}>🎁</div>
            <div>
              <h3 style={{ fontSize: '18px', fontWeight: 500, color: '#f5f0e8', marginBottom: '4px' }}>Program lojalnosti</h3>
              <p style={{ fontSize: '13px', color: 'rgba(245,240,232,.45)', lineHeight: 1.5 }}>
                Nagrađujemo verne klijente u ovom salonu. Jedan nalog možete koristiti svuda; pečati i nagrade ovde ne prelaze na druge salone.
              </p>
            </div>
          </div>
          <div style={{ background: goldFaint, borderRadius: '12px', padding: '16px' }}>
            <div style={{ fontSize: '16px', color: gold, fontWeight: 500 }}>
              🏆 Svaki {lojalnost.svaki_koji}. dolazak →{' '}
              {lojalnost.tip === 'popust'
                ? `${lojalnost.vrijednost}% popusta`
                : lojalnost.tip === 'vaučer'
                  ? `vaučer ${lojalnost.vrijednost} RSD`
                  : 'besplatna usluga'}
            </div>
            <div style={{ fontSize: '12px', color: 'rgba(245,240,232,.58)', marginTop: '8px', lineHeight: 1.55 }}>
              Svaki potvrđeni dolazak dodaje oko {loyaltyStepPercent}% napretka. Na prvom dolasku kupac vidi {loyaltyStepPercent}% lojalnosti.
            </div>
          </div>
        </div>
      )}

      {activeView === 'booking' && mapsUrl && locationQuery && (
        <div style={{ marginTop: '48px' }}>
          <h2 style={{ fontSize: '22px', fontWeight: 500, color: '#f5f0e8', marginBottom: '8px' }}>Gde se nalazimo</h2>
          <p style={{ fontSize: '13px', color: 'rgba(245,240,232,.4)', marginBottom: '20px' }}>
            📍 {locationQuery}
          </p>
          <div style={{ borderRadius: '16px', overflow: 'hidden', border: '0.5px solid rgba(212,175,55,.2)', height: '300px' }}>
            <iframe
              title="Lokacija salona na mapi"
              width="100%"
              height="300"
              style={{ border: 0, display: 'block' }}
              loading="lazy"
              allowFullScreen
              referrerPolicy="no-referrer-when-downgrade"
              src={mapsUrl}
            />
          </div>
          <a href={openInMapsUrl} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', marginTop: '12px', fontSize: '13px', color: gold }}>
            Otvori u Google Maps →
          </a>
        </div>
      )}
    </>
  )

  return (
    <main style={{ background: '#0a0a0a', minHeight: '100vh', color: textBoja, fontFamily: 'sans-serif' }}>
      <style>{`
        @keyframes fadeUp{from{opacity:0;transform:translateY(20px)}to{opacity:1;transform:translateY(0)}}
        @keyframes salonToastIn{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:translateY(0)}}
        @keyframes spin{to{transform:rotate(360deg)}}
        *{box-sizing:border-box;margin:0;padding:0}
        input,textarea{outline:none;font-family:sans-serif;color:#f5f0e8}
        input:focus,textarea:focus{border-color:rgba(212,175,55,.6)!important}
        .usluge-grid{display:grid;width:100%;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr))}
        @media(min-width:720px){
          .usluge-grid{gap:14px;grid-template-columns:repeat(3,minmax(0,1fr))}
        }
        .usluga-card{cursor:pointer;background:#161616;border:0.5px solid rgba(212,175,55,.15);border-radius:14px;padding:0;overflow:hidden;display:flex;flex-direction:column;max-width:100%;transition:border-color .25s ease,box-shadow .25s ease,transform .25s ease}
        .usluga-card:hover{border-color:rgba(212,175,55,.38);box-shadow:0 8px 28px rgba(0,0,0,.35);transform:translateY(-2px)}
        .usluga-card:focus-visible{outline:2px solid #d4af37;outline-offset:3px}
        .usluga-active{border-color:#d4af37!important;background:rgba(212,175,55,.06)!important;box-shadow:0 0 0 1px rgba(212,175,55,.25)}
        .usluga-card-media{position:relative;width:100%;aspect-ratio:1/1;background:linear-gradient(155deg,rgba(212,175,55,.12),rgba(20,18,14,.98))}
        .usluga-card-media img{width:100%;height:100%;object-fit:cover;display:block}
        .usluga-card-ph{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:clamp(18px,11vw,30px);font-weight:700;color:rgba(212,175,55,.28);letter-spacing:.04em}
        .usluga-card-body{padding:10px 11px 12px;display:flex;flex-direction:column;gap:4px;min-height:0}
        .usluga-card-row{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}
        .usluga-card-naziv{font-size:clamp(12px,3.2vw,14px);font-weight:600;color:#f5f0e8;line-height:1.25;min-width:0;flex:1;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
        .usluga-card-cijena{font-size:clamp(11px,2.8vw,12px);font-weight:700;color:${gold};flex-shrink:0;line-height:1.2;text-align:right}
        .usluga-card-meta{font-size:10px;color:rgba(245,240,232,.4);line-height:1.35}
        .usluga-card-opis{font-size:10px;color:rgba(245,240,232,.32);margin-top:2px;line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
        @media (prefers-reduced-motion:reduce){
          .usluga-card{transition:none}
          .usluga-card:hover{transform:none;box-shadow:none}
        }
        .salon-sticky-nav{
          position:sticky;top:0;z-index:50;
          background:rgba(8,8,8,.88);
          backdrop-filter:saturate(140%) blur(14px);
          -webkit-backdrop-filter:saturate(140%) blur(14px);
          border-bottom:0.5px solid rgba(212,175,55,.22);
          box-shadow:0 12px 40px rgba(0,0,0,.35);
        }
        .salon-nav-inner{
          max-width:900px;margin:0 auto;
          padding:12px 48px;
          display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;
        }
        .salon-nav-brand{display:flex;align-items:center;gap:10px;min-width:0;flex:1}
        .salon-nav-brand-mark{
          width:36px;height:36px;border-radius:12px;flex-shrink:0;
          display:flex;align-items:center;justify-content:center;
          font-size:15px;font-weight:700;color:#0a0a0a;
          border:0.5px solid rgba(212,175,55,.35);
        }
        .salon-nav-brand-text{font-size:14px;font-weight:600;color:#f5f0e8;letter-spacing:.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .salon-nav-pills{display:none;align-items:center;gap:8px;flex-wrap:wrap}
        .salon-nav-burger-only{display:inline-flex;align-items:center;justify-content:center}
        .salon-nav-actions{display:flex;align-items:center;gap:8px;flex-shrink:0}
        @media(min-width:769px){
          .salon-nav-pills{display:flex}
          .salon-nav-burger-only{display:none!important}
          .salon-mobile-sheet{display:none!important}
        }
        @media(max-width:768px){
          .salon-nav-inner{padding:10px 20px}
          .salon-mobile-sheet{padding:0 20px 12px!important}
          .hero-section{padding:36px 20px 44px!important}
          .hero-title{font-size:28px!important}
          .content-pad{padding:0 20px 40px!important}
          .forma-grid{grid-template-columns:1fr!important}
        }
      `}</style>

      <header className="salon-sticky-nav">
        <div className="salon-nav-inner">
          <div className="salon-nav-brand">
            {salon.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element -- logo salona sa CDN-a
              <img
                src={salon.logo_url}
                alt=""
                width={36}
                height={36}
                style={{ borderRadius: 12, objectFit: 'cover', border: '0.5px solid rgba(212,175,55,.35)' }}
              />
            ) : (
              <div className="salon-nav-brand-mark" style={{ background: `linear-gradient(135deg,${gold},#b8960c)` }}>
                {salon.naziv.charAt(0)}
              </div>
            )}
            <span className="salon-nav-brand-text">{salon.naziv}</span>
          </div>

          <div className="salon-nav-pills">
            <button
              type="button"
              onClick={() => otvoriZakazivanjePicker()}
              style={{
                background: activeView === 'booking' ? 'rgba(212,175,55,.12)' : 'transparent',
                color: activeView === 'booking' ? gold : 'rgba(245,240,232,.65)',
                border: `0.5px solid ${goldBorder}`,
                borderRadius: 10,
                padding: '8px 14px',
                fontSize: 12,
                fontWeight: 500,
                cursor: 'pointer',
                transition: 'background .2s,color .2s',
              }}
            >
              Zakazivanje
            </button>
            <button
              type="button"
              onClick={scrollToPodaci}
              style={{
                position: 'relative',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                background: activeView === 'profile' ? 'rgba(212,175,55,.12)' : 'transparent',
                color: activeView === 'profile' ? gold : 'rgba(245,240,232,.65)',
                border: `0.5px solid ${goldBorder}`,
                borderRadius: 10,
                padding: '8px 14px',
                fontSize: 12,
                fontWeight: 500,
                cursor: 'pointer',
                transition: 'background .2s,color .2s',
              }}
            >
              Tvoj profil
              {neprocitaneObavestenja > 0 ? (
                <span
                  style={{
                    minWidth: 18,
                    height: 18,
                    padding: '0 5px',
                    borderRadius: 9,
                    background: '#c45c5c',
                    color: '#fff',
                    fontSize: 10,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {neprocitaneObavestenja > 9 ? '9+' : neprocitaneObavestenja}
                </span>
              ) : null}
            </button>
          </div>

          <div className="salon-nav-actions">
            <div ref={kupacMenuRef} style={{ position: 'relative' }}>
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={kupacMenuOpen}
                aria-label="Kupac — nalog, prijava ili registracija"
                onClick={() => {
                  setNotifPanelOpen(false)
                  setKupacMenuOpen((o) => !o)
                }}
                style={{
                  background: kupacMenuOpen
                    ? `linear-gradient(160deg, rgba(212,175,55,.22), rgba(212,175,55,.06))`
                    : `linear-gradient(160deg, rgba(212,175,55,.14), rgba(212,175,55,.04))`,
                  border: `1px solid ${gold}`,
                  borderRadius: 10,
                  padding: '8px 10px',
                  lineHeight: 0,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: kupacMenuOpen ? `0 0 0 1px rgba(212,175,55,.25)` : 'none',
                }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <path
                    d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"
                    stroke={gold}
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle cx="12" cy="7" r="4" stroke={gold} strokeWidth="1.75" />
                </svg>
              </button>
              {kupacMenuOpen && (
                <>
                  {isMobileHeader && <div style={modalBackdropStyle} onClick={() => setKupacMenuOpen(false)} />}
                  <div role="menu" style={customerPanelStyle}>
                    {isMobileHeader && (
                      <button type="button" onClick={() => setKupacMenuOpen(false)} style={modalCloseStyle}>
                        Zatvori
                      </button>
                    )}
                    <div style={{ fontSize: 11, color: 'rgba(245,240,232,.45)', marginBottom: 10, letterSpacing: '0.04em' }}>KUPAC</div>
                    {!klijentUlogovan ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        <p style={{ fontSize: 12, color: 'rgba(245,240,232,.65)', lineHeight: 1.5 }}>
                          Za zakazivanje termina potrebno je da se prijavite ili registrujete kao kupac.
                        </p>
                        <Link
                          href={`/kupac/registracija?next=${kupacReturnEnc}`}
                          onClick={() => setKupacMenuOpen(false)}
                          style={{
                            textAlign: 'center',
                            background: `linear-gradient(135deg,${gold},#b8960c)`,
                            color: '#0a0a0a',
                            padding: '11px 14px',
                            borderRadius: 10,
                            fontWeight: 600,
                            fontSize: 13,
                            textDecoration: 'none',
                          }}
                        >
                          Registracija kupca
                        </Link>
                        <Link
                          href={`/kupac/prijava?next=${kupacReturnEnc}`}
                          onClick={() => setKupacMenuOpen(false)}
                          style={{
                            textAlign: 'center',
                            background: 'transparent',
                            color: gold,
                            border: `0.5px solid ${goldBorder}`,
                            padding: '11px 14px',
                            borderRadius: 10,
                            fontWeight: 600,
                            fontSize: 13,
                            textDecoration: 'none',
                          }}
                        >
                          Prijava kupca
                        </Link>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        <p style={{ fontSize: 12, color: 'rgba(245,240,232,.65)', lineHeight: 1.5 }}>Prijavljeni ste kao kupac ovog salona.</p>
                        <button
                          type="button"
                          onClick={() => void handleClientLogout()}
                          style={{
                            background: 'transparent',
                            color: 'rgba(245,240,232,.75)',
                            border: '0.5px solid rgba(245,240,232,.2)',
                            padding: '10px 12px',
                            borderRadius: 10,
                            fontSize: 12,
                            cursor: 'pointer',
                          }}
                        >
                          Odjavi se
                        </button>
                      </div>
                    )}
                    {clientAuthSuccess ? (
                      <div style={{ marginTop: 12, background: 'rgba(50,200,100,.1)', border: '0.5px solid rgba(50,200,100,.3)', borderRadius: 10, padding: '8px 10px', fontSize: 11, color: '#4caf81' }}>
                        ✓ {clientAuthSuccess}
                      </div>
                    ) : null}
                  </div>
                </>
              )}
            </div>
            {klijentUlogovan && (
              <div ref={notifBellRef} style={{ position: 'relative' }}>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={notifPanelOpen}
                  aria-label="Obaveštenja u aplikaciji"
                  onClick={() => {
                    setKupacMenuOpen(false)
                    setNotifPanelOpen((o) => !o)
                  }}
                  style={{
                    position: 'relative',
                    background: notifPanelOpen ? 'rgba(212,175,55,.12)' : '#141414',
                    color: '#f5f0e8',
                    border: `0.5px solid ${goldBorder}`,
                    borderRadius: 10,
                    padding: '8px 11px',
                    fontSize: 15,
                    lineHeight: 1,
                    cursor: 'pointer',
                  }}
                >
                  🔔
                  {neprocitaneObavestenja > 0 ? (
                    <span
                      style={{
                        position: 'absolute',
                        top: -4,
                        right: -4,
                        minWidth: 16,
                        height: 16,
                        padding: '0 4px',
                        borderRadius: 8,
                        background: '#c45c5c',
                        color: '#fff',
                        fontSize: 9,
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        border: '2px solid #0a0a0a',
                      }}
                    >
                      {neprocitaneObavestenja > 9 ? '9+' : neprocitaneObavestenja}
                    </span>
                  ) : null}
                </button>
                {notifPanelOpen && (
                  <>
                    {isMobileHeader && <div style={modalBackdropStyle} onClick={() => setNotifPanelOpen(false)} />}
                    <div role="dialog" aria-label="Obaveštenja" style={notificationsPanelStyle}>
                      {isMobileHeader && (
                        <button type="button" onClick={() => setNotifPanelOpen(false)} style={{ ...modalCloseStyle, margin: '0 14px 10px auto' }}>
                          Zatvori
                        </button>
                      )}
                      <div style={{ padding: '0 14px 10px', borderBottom: `0.5px solid ${goldBorder}` }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: '#f5f0e8' }}>Obaveštenja</div>
                        <div style={{ fontSize: 11, color: 'rgba(245,240,232,.45)', marginTop: 4 }}>
                          Sve unutar aplikacije — osvežava se automatski.
                        </div>
                      </div>
                      {(clientSummary?.notifications?.length ?? 0) === 0 ? (
                        <p style={{ padding: '14px 16px', fontSize: 12, color: 'rgba(245,240,232,.45)' }}>
                          Još nema obaveštenja o terminima.
                        </p>
                      ) : (
                        <ul style={{ listStyle: 'none', margin: 0, padding: '8px 0' }}>
                          {(clientSummary?.notifications ?? [])
                            .slice()
                            .sort((a, b) => b.created_at.localeCompare(a.created_at))
                            .slice(0, 6)
                            .map((n) => (
                              <li key={n.id} style={{ padding: '10px 14px', borderBottom: '0.5px solid rgba(245,240,232,.06)' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                                  <div style={{ minWidth: 0 }}>
                                    <div style={{ fontSize: 13, fontWeight: 600, color: n.read_at ? 'rgba(245,240,232,.55)' : '#f5f0e8' }}>
                                      {n.title}
                                    </div>
                                    <div style={{ fontSize: 11, color: 'rgba(245,240,232,.42)', marginTop: 4, lineHeight: 1.45 }}>
                                      {skratiTekst(n.body, 120)}
                                    </div>
                                  </div>
                                  {!n.read_at ? (
                                    <button
                                      type="button"
                                      onClick={() => void oznaciObavestenjeProcitano(n.id)}
                                      style={{
                                        flexShrink: 0,
                                        fontSize: 10,
                                        fontWeight: 600,
                                        color: gold,
                                        background: 'transparent',
                                        border: `0.5px solid ${goldBorder}`,
                                        borderRadius: 8,
                                        padding: '4px 8px',
                                        cursor: 'pointer',
                                      }}
                                    >
                                      OK
                                    </button>
                                  ) : null}
                                </div>
                              </li>
                            ))}
                        </ul>
                      )}
                      <div style={{ padding: '8px 14px 4px' }}>
                        <button
                          type="button"
                          onClick={() => {
                            setNotifPanelOpen(false)
                            scrollToPodaci()
                          }}
                          style={{
                            width: '100%',
                            textAlign: 'center',
                            background: 'rgba(212,175,55,.1)',
                            color: gold,
                            border: `0.5px solid ${goldBorder}`,
                            borderRadius: 10,
                            padding: '10px 12px',
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Sva obaveštenja i profil →
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
            {klijentUlogovan && (
              <button
                type="button"
                onClick={() => void ucitajClientSummary()}
                style={{
                  background: 'transparent',
                  color: 'rgba(245,240,232,.75)',
                  border: '0.5px solid rgba(245,240,232,.18)',
                  borderRadius: 10,
                  padding: '8px 12px',
                  fontSize: 12,
                  cursor: 'pointer',
                }}
              >
                {summaryLoading ? '…' : 'Osveži'}
              </button>
            )}
            <button
              type="button"
              className="salon-nav-burger-only"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-label="Meni"
              style={{
                background: '#141414',
                color: '#f5f0e8',
                border: `0.5px solid ${goldBorder}`,
                borderRadius: 10,
                padding: '10px 12px',
                fontSize: 16,
                lineHeight: 1,
                cursor: 'pointer',
              }}
            >
              ☰
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div
            style={{
              maxWidth: 900,
              margin: '0 auto',
              padding: '0 48px 12px',
              display: 'flex',
              gap: 8,
              flexWrap: 'wrap',
              borderTop: '0.5px solid rgba(212,175,55,.12)',
              paddingTop: 12,
            }}
            className="salon-mobile-sheet"
          >
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false)
                otvoriZakazivanjePicker()
              }}
              style={{
                background: 'transparent',
                color: 'rgba(245,240,232,.85)',
                border: `0.5px solid ${goldBorder}`,
                borderRadius: 10,
                padding: '10px 14px',
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              Zakazivanje
            </button>
            <button
              type="button"
              onClick={() => scrollToPodaci()}
              style={{
                position: 'relative',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                background: 'transparent',
                color: 'rgba(245,240,232,.85)',
                border: `0.5px solid ${goldBorder}`,
                borderRadius: 10,
                padding: '10px 14px',
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              Tvoj profil
              {neprocitaneObavestenja > 0 ? (
                <span
                  style={{
                    minWidth: 18,
                    height: 18,
                    padding: '0 5px',
                    borderRadius: 9,
                    background: '#c45c5c',
                    color: '#fff',
                    fontSize: 10,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {neprocitaneObavestenja > 9 ? '9+' : neprocitaneObavestenja}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false)
                otvoriZakazivanjePicker()
              }}
              style={{
                background: 'rgba(212,175,55,.1)',
                color: gold,
                border: `0.5px solid ${goldBorder}`,
                borderRadius: 10,
                padding: '10px 14px',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Novi termin
            </button>
          </div>
        )}
      </header>

      <div className="hero-section" style={{ background: 'linear-gradient(180deg,#0f0d08 0%,#111 32%,#1a1500 100%)', borderBottom: '0.5px solid rgba(212,175,55,.18)', padding: '52px 48px 56px', textAlign: 'center', animation: 'fadeUp .6s ease' }}>
        {salon.logo_url ? (
          // eslint-disable-next-line @next/next/no-img-element -- logo salona u hero sekciji
          <img src={salon.logo_url} alt={salon.naziv} style={{ width: '80px', height: '80px', borderRadius: '20px', objectFit: 'cover', margin: '0 auto 20px', display: 'block', border: '0.5px solid rgba(212,175,55,.3)' }} />
        ) : (
          <div style={{ width: '80px', height: '80px', borderRadius: '20px', background: `linear-gradient(135deg,${gold},#b8960c)`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '32px', fontWeight: 600, color: '#0a0a0a', margin: '0 auto 20px' }}>
            {salon.naziv.charAt(0)}
          </div>
        )}
        {salon.tip && (
          <div style={{ fontSize: '11px', color: gold, letterSpacing: '2px', marginBottom: '14px', fontWeight: 600 }}>
            {salon.tip
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
              .join(' · ')
              .toUpperCase()}
          </div>
        )}
        <h1 className="hero-title" style={{ fontSize: '42px', fontWeight: 600, color: '#f5f0e8', marginBottom: '12px', letterSpacing: '-0.02em', lineHeight: 1.15 }}>{salon.naziv}</h1>
        <div style={{ width: 56, height: 3, borderRadius: 2, margin: '0 auto 20px', background: `linear-gradient(90deg,transparent,${gold},transparent)` }} aria-hidden />
        {salon.opis && <p style={{ fontSize: '16px', color: 'rgba(245,240,232,.58)', lineHeight: 1.75, maxWidth: '560px', margin: '0 auto 28px' }}>{salon.opis}</p>}
        <div style={{ display: 'flex', gap: '16px', justifyContent: 'center', flexWrap: 'wrap', fontSize: '13px', color: 'rgba(245,240,232,.45)' }}>
          {salon.grad && <span>📍 {salon.adresa ? `${salon.adresa}, ` : ''}{salon.grad}</span>}
          {salon.telefon && <span>📞 {salon.telefon}</span>}
          {salonHours.map((hours) => (
            <span key={hours}>🕐 {hours}</span>
          ))}
        </div>
      </div>

      <div className="content-pad" style={{ maxWidth: '900px', margin: '0 auto', padding: '0 48px 60px' }}>
        {recenzije.length > 0 && (
          <div style={{ marginTop: '32px', marginBottom: '32px' }}>
            <h3 style={{ fontSize: '18px', fontWeight: 500, color: '#f5f0e8', marginBottom: '16px' }}>
              ⭐ Recenzije <span style={{ fontSize: '14px', color: 'rgba(245,240,232,.35)', fontWeight: 400 }}>({prosjecnaOcjena} · {recenzije.length})</span>
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {recenzije.slice(0, 5).map((r) => (
                <div key={r.id} style={{ background: 'rgba(255,255,255,.03)', border: '0.5px solid rgba(255,255,255,.06)', borderRadius: '12px', padding: '14px 16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ fontSize: '15px', color: gold, letterSpacing: '2px' }}>
                      {Array.from({ length: 5 }, (_, i) => (i < r.ocjena ? '★' : '☆')).join('')}
                    </div>
                    <div style={{ fontSize: '11px', color: 'rgba(245,240,232,.3)' }}>
                      {r.salon_clients?.ime || 'Kupac'} · {new Date(r.created_at).toLocaleDateString('sr')}
                    </div>
                  </div>
                  {r.komentar && <div style={{ fontSize: '13px', color: 'rgba(245,240,232,.7)', marginTop: '8px', lineHeight: 1.5 }}>{r.komentar}</div>}
                  {r.odgovor && (
                    <div style={{ marginTop: '8px', padding: '8px 12px', background: 'rgba(212,175,55,.05)', borderRadius: '8px', border: '0.5px solid rgba(212,175,55,.1)' }}>
                      <div style={{ fontSize: '11px', color: gold, marginBottom: '2px' }}>Odgovor salona:</div>
                      <div style={{ fontSize: '12px', color: 'rgba(245,240,232,.5)', fontStyle: 'italic' }}>{r.odgovor}</div>
                    </div>
                  )}
                </div>
              ))}
            </div>
            {klijentUlogovan && (
              <button
                type="button"
                onClick={() => setShowRecenzijaModal(true)}
                style={{ marginTop: '16px', background: 'transparent', color: gold, border: `0.5px solid ${gold}`, padding: '10px 20px', borderRadius: '10px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
              >
                ✏️ Ostavi recenziju
              </button>
            )}
          </div>
        )}

        {recenzije.length === 0 && klijentUlogovan && (
          <div style={{ marginTop: '32px', marginBottom: '32px', textAlign: 'center' }}>
            <p style={{ fontSize: '13px', color: 'rgba(245,240,232,.4)', marginBottom: '12px' }}>Budite prvi koji će ostaviti recenziju!</p>
            <button
              type="button"
              onClick={() => setShowRecenzijaModal(true)}
              style={{ background: 'transparent', color: gold, border: `0.5px solid ${gold}`, padding: '10px 20px', borderRadius: '10px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
            >
              ✏️ Ostavi recenziju
            </button>
          </div>
        )}

        {salonSlike.length > 0 && (
          <div style={{ marginTop: '32px', marginBottom: '32px' }}>
            <h3 style={{ fontSize: '18px', fontWeight: 500, color: '#f5f0e8', marginBottom: '20px' }}>🏆 Istaknuti radovi</h3>
            <div style={{ maxWidth: '600px', margin: '0 auto' }}>
              <div style={{ width: '100%', height: '350px', borderRadius: '14px', overflow: 'hidden', background: '#0a0a0a', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
                {salonSlike.map((s, i) => (
                  // eslint-disable-next-line @next/next/no-img-element -- galerija salona
                  <img
                    key={s.id}
                    src={s.url}
                    alt={s.opis || 'Slika salona'}
                    loading={i === 0 ? 'eager' : 'lazy'}
                    decoding="async"
                    style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', display: 'block', position: 'absolute', transition: 'opacity .6s ease', opacity: i === galerijaIndex ? 1 : 0 }}
                  />
                ))}
              </div>
              {salonSlike[galerijaIndex]?.opis && (
                <div style={{ textAlign: 'center', fontSize: '13px', color: 'rgba(245,240,232,.55)', marginTop: '12px' }}>
                  {salonSlike[galerijaIndex].opis}
                </div>
              )}
              {salonSlike.length > 1 && (
                <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', marginTop: '14px' }}>
                  {salonSlike.map((_, i) => (
                    <button
                      key={i}
                      type="button"
                      aria-label={`Slika ${i + 1}`}
                      onClick={() => setGalerijaIndex(i)}
                      style={{ width: '8px', height: '8px', borderRadius: '50%', border: 'none', padding: 0, cursor: 'pointer', background: i === galerijaIndex ? gold : 'rgba(255,255,255,.15)', transition: 'background .3s' }}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {renderMainColumn()}

        <div style={{ marginTop: '48px', paddingTop: '24px', borderTop: '0.5px solid rgba(212,175,55,.1)', textAlign: 'center' }}>
          <p style={{ fontSize: '12px', color: 'rgba(245,240,232,.2)' }}>
            Powered by <span style={{ color: 'rgba(212,175,55,.5)' }}>SalonPro</span>
          </p>
        </div>
      </div>

      {bookingPickerOpen && (
        <BookingPickerModal
          gold={gold}
          goldBorder={goldBorder}
          bookingPickerKategorija={bookingPickerKategorija}
          setBookingPickerKategorija={setBookingPickerKategorija}
          uslugeKategorije={uslugeKategorije}
          uslugeUFokusu={uslugeUFokusu}
          izaberiUsluguIzPickera={izaberiUsluguIzPickera}
          onClose={() => setBookingPickerOpen(false)}
        />
      )}

      {inAppToast && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'fixed',
            zIndex: 100,
            left: 16,
            right: 16,
            bottom: `max(20px, env(safe-area-inset-bottom, 0px))`,
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              pointerEvents: 'auto',
              maxWidth: 440,
              width: '100%',
              animation: 'salonToastIn .35s ease-out',
              background: 'linear-gradient(145deg, #1a1814 0%, #141210 100%)',
              border: `0.5px solid ${goldBorder}`,
              borderRadius: 16,
              padding: '14px 16px',
              boxShadow: '0 16px 48px rgba(0,0,0,.55)',
              display: 'flex',
              gap: 12,
              alignItems: 'flex-start',
            }}
          >
            <span style={{ fontSize: 20, lineHeight: 1 }} aria-hidden>
              🔔
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: '#f5f0e8', marginBottom: 4 }}>{inAppToast.title}</div>
              <div style={{ fontSize: 12, color: 'rgba(245,240,232,.55)', lineHeight: 1.5 }}>{skratiTekst(inAppToast.body, 200)}</div>
              <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => {
                    setInAppToast(null)
                    scrollToPodaci()
                  }}
                  style={{
                    background: `linear-gradient(135deg,${gold},#b8960c)`,
                    color: '#0a0a0a',
                    border: 'none',
                    borderRadius: 10,
                    padding: '8px 14px',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Otvori profil
                </button>
                <button
                  type="button"
                  onClick={() => setInAppToast(null)}
                  style={{
                    background: 'transparent',
                    color: 'rgba(245,240,232,.65)',
                    border: '0.5px solid rgba(245,240,232,.2)',
                    borderRadius: 10,
                    padding: '8px 14px',
                    fontSize: 12,
                    cursor: 'pointer',
                  }}
                >
                  Zatvori
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showRecenzijaModal && (
        <RecenzijaModal
          salonId={salon.id}
          gold={gold}
          recOcjena={recOcjena}
          setRecOcjena={setRecOcjena}
          recKomentar={recKomentar}
          setRecKomentar={setRecKomentar}
          recSalje={recSalje}
          setRecSalje={setRecSalje}
          setRecenzije={setRecenzije}
          setInAppToast={setInAppToast}
          onClose={() => setShowRecenzijaModal(false)}
        />
      )}
    </main>
  )
}
