'use client'
import React, { useState, useEffect, useCallback, useRef } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { waitForClientSession } from '@/lib/wait-client-session'
import { isPlatformAdminEmail } from '@/lib/platform-admin'

type AdminTab = 'saloni' | 'usluge' | 'lager' | 'termini' | 'zaposleni' | 'rashodi' | 'lojalnost' | 'kupci_crna_lista' | 'zalbe' | 'pretplate' | 'poruke'

interface AdminDataRow {
  id: string
  [key: string]: unknown
}

const TAB_LABELS: Record<AdminTab, string> = {
  saloni: 'Saloni',
  usluge: 'Usluge',
  lager: 'Lager',
  termini: 'Termini',
  zaposleni: 'Zaposleni',
  rashodi: 'Rashodi',
  lojalnost: 'Lojalnost',
  kupci_crna_lista: 'Crna lista',
  zalbe: 'Prigovori / Žalbe',
  pretplate: 'Pretplate',
  poruke: 'Poruke',
}

async function fetchToken(): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.access_token) throw new Error('Sesija je istekla.')
  return session.access_token
}

async function apiGet(token: string, table: string) {
  const res = await fetch(`/api/admin/data?table=${table}`, { headers: { Authorization: `Bearer ${token}` } })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error || 'Greška')
  return json.data as AdminDataRow[]
}

async function apiSave(token: string, table: string, data: Record<string, unknown>, id?: string) {
  const method = id ? 'PATCH' : 'POST'
  const res = await fetch('/api/admin/data', {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(id ? { ...data, _table: table, id } : { ...data, _table: table }),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error || 'Čuvanje nije uspjelo.')
  return json.data as AdminDataRow
}

async function apiDelete(token: string, table: string, id: string) {
  const res = await fetch(`/api/admin/data?table=${table}&id=${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error || 'Brisanje nije uspjelo.')
  return json
}

export default function AdminPage() {
  const router = useRouter()
  const [ucitavanje, setUcitavanje] = useState(true)
  const [autorizovan, setAutorizovan] = useState(false)
  const [aktivnaTabela, setAktivnaTabela] = useState<AdminTab>('saloni')
  const [podaci, setPodaci] = useState<AdminDataRow[]>([])
  const [forma, setForma] = useState<Record<string, string>>({})
  const [greska, setGreska] = useState('')
  const [uspjeh, setUspjeh] = useState('')
  const [cuvanje, setCuvanje] = useState(false)
  const [jeNovi, setJeNovi] = useState(false)
  const [pendingZalbeCount, setPendingZalbeCount] = useState<number>(0)
  const [loadedAtMs, setLoadedAtMs] = useState<number>(0)
  const [selektovanSalon, setSelektovanSalon] = useState<{ id: string; naziv: string } | null>(null)
  const selektovanSalonRef = useRef<{ id: string; naziv: string } | null>(null)

  const gold = '#d4af37'
  const goldBorder = 'rgba(212,175,55,.25)'
  const muted = 'rgba(245,240,232,.45)'
  const text = '#f5f0e8'

  const cardStyle: React.CSSProperties = { background: '#111', border: `0.5px solid ${goldBorder}`, borderRadius: '16px', padding: '20px' }
  const inputStyle: React.CSSProperties = { width: '100%', background: '#1a1a1a', border: `0.5px solid ${goldBorder}`, borderRadius: '10px', padding: '12px 14px', fontSize: '14px', color: text }
  const labelStyle: React.CSSProperties = { fontSize: '11px', color: muted, display: 'block', marginBottom: '5px', letterSpacing: '.3px' }

  const osvjeziBrojZalbi = useCallback(async (token: string) => {
    try {
      const res = await fetch('/api/admin/zalbe', { headers: { Authorization: `Bearer ${token}` } })
      if (!res.ok) return
      const json = (await res.json()) as { pending_count?: number; data?: Array<{ status?: string }> }
      if (typeof json.pending_count === 'number') {
        setPendingZalbeCount(json.pending_count)
      } else if (Array.isArray(json.data)) {
        setPendingZalbeCount(json.data.filter((z) => z.status === 'na_cekanju').length)
      }
    } catch {
      // ignoriši ako migracija još nije pokrenuta
    }
  }, [])

  const ucitajPodatke = useCallback(async (token: string, tabela: string) => {
    if (tabela === 'pretplate') {
      const res = await fetch('/api/admin/pretplate', { headers: { Authorization: `Bearer ${token}` } })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Greška')
      setPodaci(json.data)
      setGreska('')
      setUspjeh('')
      setForma({})
      setSelektovanSalon(null)
      selektovanSalonRef.current = null
      return
    }
    if (tabela === 'zalbe') {
      const res = await fetch('/api/admin/zalbe', { headers: { Authorization: `Bearer ${token}` } })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Greška')
      const rows = (json.data || []) as AdminDataRow[]
      setPodaci(rows)
      setPendingZalbeCount(
        typeof json.pending_count === 'number'
          ? json.pending_count
          : rows.filter((r) => r.status === 'na_cekanju').length,
      )
      setGreska('')
      setUspjeh('')
      setForma({})
      return
    }
    const data = await apiGet(token, tabela)
    setPodaci(data)
    setLoadedAtMs(Date.now())
    setGreska('')
    setUspjeh('')
    if (tabela === 'saloni') {
      setForma({})
      setSelektovanSalon(null)
      selektovanSalonRef.current = null
    } else if (selektovanSalonRef.current && tabela !== 'kupci_crna_lista') {
      setForma({ salon_id: selektovanSalonRef.current.id })
    } else {
      setForma({})
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const init = async () => {
      try {
        const session = await waitForClientSession()
        if (cancelled) return
        if (!session?.user) { router.replace('/login'); return }
        if (!isPlatformAdminEmail(session.user.email)) { router.replace('/dashboard'); return }
        setAutorizovan(true)
        const tabParam =
          typeof window !== 'undefined'
            ? (new URLSearchParams(window.location.search).get('tab') as AdminTab | null)
            : null
        const initialTab: AdminTab =
          tabParam && Object.prototype.hasOwnProperty.call(TAB_LABELS, tabParam) ? tabParam : 'saloni'
        if (initialTab !== 'saloni') setAktivnaTabela(initialTab)
        await Promise.all([
          ucitajPodatke(session.access_token, initialTab),
          osvjeziBrojZalbi(session.access_token),
        ])
      } catch (e) {
        if (!cancelled) setGreska(e instanceof Error ? e.message : 'Greška.')
      } finally { if (!cancelled) setUcitavanje(false) }
    }
    void init()
    return () => { cancelled = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router])

  const promijeniTabelu = async (tab: AdminTab) => {
    setAktivnaTabela(tab)
    setJeNovi(false)
    setGreska('')
    setUspjeh('')
    try {
      const token = await fetchToken()
      await ucitajPodatke(token, tab)
    } catch (e) { setGreska(e instanceof Error ? e.message : 'Greška.') }
  }

  const izaberiRed = (row: AdminDataRow) => {
    const flat: Record<string, string> = {}
    for (const [k, v] of Object.entries(row as Record<string, unknown>)) {
      if (k === 'plan' && v && typeof v === 'object') {
        const plan = v as Record<string, unknown>
        flat['plan_tip'] = String(plan.tip || '')
        flat['plan_naziv'] = String(plan.naziv || '')
        flat['cijena_eur'] = String(plan.cijena_eur || '')
        flat['plan_period'] = String(plan.period || '')
      } else if (k === 'salon' && v && typeof v === 'object') {
        const salon = v as Record<string, unknown>
        flat['salon_naziv'] = String(salon.naziv || '')
        flat['salon_email'] = String(salon.email || '')
        flat['salon_telefon'] = String(salon.telefon || '')
        flat['salon_grad'] = String(salon.grad || '')
        flat['salon_slug'] = String(salon.slug || '')
      } else {
        flat[k] = v === null || v === undefined ? '' : String(v)
      }
    }
    setForma(flat)
    setJeNovi(false)
    setGreska('')
    setUspjeh('')
    if (aktivnaTabela === 'saloni') {
      const s = { id: String(row.id), naziv: String((row as Record<string, unknown>).naziv || row.id) }
      setSelektovanSalon(s)
      selektovanSalonRef.current = s
    }
  }

  const noviRed = () => {
    if (aktivnaTabela !== 'saloni' && selektovanSalonRef.current) {
      setForma({ salon_id: selektovanSalonRef.current.id })
    } else {
      setForma({})
    }
    setJeNovi(true)
    setGreska('')
    setUspjeh('')
  }

  const sacuvaj = async () => {
    setCuvanje(true)
    setGreska('')
    setUspjeh('')
    try {
      const token = await fetchToken()
      const id = forma.id || ''
      const data = { ...forma }
      if ((aktivnaTabela === 'lojalnost' || aktivnaTabela === 'saloni' || aktivnaTabela === 'kupci_crna_lista') && data.aktivan !== undefined) {
        data.aktivan = String(data.aktivan) === 'true' ? 'true' : 'false'
      }
      const saved = await apiSave(token, aktivnaTabela, data, id || undefined)
      setUspjeh('Podaci sačuvani.')
      setTimeout(() => setUspjeh(''), 3000)
      await ucitajPodatke(token, aktivnaTabela)
      if (saved?.id) izaberiRed(saved)
    } catch (e) { setGreska(e instanceof Error ? e.message : 'Greška.') }
    finally { setCuvanje(false) }
  }

  const obrisi = async (id: string) => {
    if (!confirm('Sigurno obrišite ovaj red?')) return
    try {
      const token = await fetchToken()
      if (aktivnaTabela === 'zalbe') {
        const res = await fetch(`/api/admin/zalbe?id=${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        })
        const json = await res.json()
        if (!res.ok) throw new Error(json.error || 'Brisanje nije uspjelo.')
      } else {
        await apiDelete(token, aktivnaTabela, id)
      }
      setUspjeh('Red obrisan.')
      setForma({})
      setTimeout(() => setUspjeh(''), 3000)
      await ucitajPodatke(token, aktivnaTabela)
    } catch (e) { setGreska(e instanceof Error ? e.message : 'Greška.') }
  }

  const obradiZalbu = async (action: 'odobri' | 'odbij') => {
    if (!forma.id) return
    if (action === 'odobri' && !confirm('Odobriti žalbu i trajno obrisati blokadu kupca sa crne liste?')) return
    setCuvanje(true)
    setGreska('')
    setUspjeh('')
    try {
      const token = await fetchToken()
      const res = await fetch('/api/admin/zalbe', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          id: forma.id,
          action,
          admin_napomena: forma.admin_napomena || '',
        }),
      })
      const json = (await res.json()) as { error?: string; message?: string; data?: AdminDataRow }
      if (!res.ok) throw new Error(json.error || 'Obrada žalbe nije uspjela.')
      setUspjeh(json.message || 'Žalba je obrađena.')
      setTimeout(() => setUspjeh(''), 4000)
      await ucitajPodatke(token, 'zalbe')
      await osvjeziBrojZalbi(token)
      if (json.data) izaberiRed(json.data)
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Greška.')
    } finally {
      setCuvanje(false)
    }
  }

  const odjava = async () => {
    await supabase.auth.signOut()
    router.push('/login')
  }

  const getFields = (): string[] => {
    if (podaci.length === 0 && Object.keys(forma).length === 0) {
      const defaults: Record<AdminTab, string[]> = {
        saloni: ['id', 'naziv', 'slug', 'email', 'telefon', 'grad', 'tip', 'aktivan', 'opis', 'adresa', 'radno_od', 'radno_do', 'logo_url', 'boja_primarna', 'boja_sekundarna', 'boja_akcent', 'boja_font'],
        usluge: ['id', 'salon_id', 'naziv', 'cijena', 'trajanje', 'opis', 'kategorija', 'aktivan', 'slika_url'],
        lager: ['id', 'salon_id', 'naziv', 'kategorija', 'kolicina', 'minimum', 'jedinica'],
        termini: ['id', 'salon_id', 'client_id', 'zaposleni_id', 'usluga_id', 'ime_klijenta', 'telefon_klijenta', 'datum_vrijeme', 'napomena', 'status'],
        zaposleni: ['id', 'salon_id', 'ime', 'uloga', 'smjena_od', 'smjena_do', 'pauza_od', 'pauza_do', 'foto_url', 'aktivan'],
        rashodi: ['id', 'salon_id', 'naziv', 'iznos', 'kategorija', 'datum', 'napomena'],
        lojalnost: ['id', 'salon_id', 'aktivan', 'tip', 'svaki_koji', 'vrijednost'],
        kupci_crna_lista: ['id', 'salon_id', 'auth_user_id', 'ime', 'telefon', 'razlog', 'nivo', 'broj_prekrsaja', 'blocked_until', 'aktivan'],
        zalbe: ['id', 'ime', 'telefon', 'email', 'nivo', 'razlog_blokade', 'razlog_zalbe', 'status', 'admin_napomena'],
        pretplate: ['salon_naziv', 'plan_tip', 'status', 'starts_at', 'expires_at', 'cijena_eur'],
        poruke: ['id', 'name', 'email', 'subject', 'type', 'status', 'created_at'],
      }
      return defaults[aktivnaTabela] || []
    }
    const keys = new Set<string>()
    if (podaci.length > 0) Object.keys(podaci[0]).forEach(k => keys.add(k))
    Object.keys(forma).forEach(k => keys.add(k))
    return Array.from(keys)
  }

  if (ucitavanje) {
    return <div style={{ background: '#0a0a0a', minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: muted, fontFamily: 'sans-serif' }}>Učitavanje admin panela…</div>
  }

  if (!autorizovan) return null

  const fields = getFields()
  const tabNav: AdminTab[] = ['saloni', 'usluge', 'lager', 'termini', 'zaposleni', 'rashodi', 'lojalnost', 'kupci_crna_lista', 'zalbe', 'pretplate', 'poruke']
  const ignoreFields = new Set(['created_at', 'updated_at', '_table'])

  return (
    <div style={{ background: '#0a0a0a', minHeight: '100vh', color: text, fontFamily: 'sans-serif' }}>
      <nav style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 24px', borderBottom: `0.5px solid ${goldBorder}`, background: 'rgba(10,10,10,.97)', position: 'sticky', top: 0, zIndex: 100 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <Link href="/" style={{ fontSize: '20px', fontWeight: 500, color: gold, textDecoration: 'none' }}>SalonPro</Link>
          <span style={{ fontSize: '13px', color: muted }}>Admin panel</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Link href="/dashboard" style={{ background: 'transparent', border: `0.5px solid ${goldBorder}`, color: muted, padding: '8px 14px', borderRadius: '10px', cursor: 'pointer', fontSize: '13px', textDecoration: 'none' }}>Dashboard</Link>
          <button onClick={odjava} style={{ background: 'transparent', border: `0.5px solid ${goldBorder}`, color: muted, padding: '8px 14px', borderRadius: '10px', cursor: 'pointer', fontSize: '13px' }}>Odjava</button>
        </div>
      </nav>

      <div style={{ maxWidth: '1400px', margin: '0 auto', padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {tabNav.map(t => (
            <button key={t} onClick={() => void promijeniTabelu(t)}
              style={{
                padding: '10px 18px', borderRadius: '10px', border: `0.5px solid ${aktivnaTabela === t ? gold : goldBorder}`,
                background: aktivnaTabela === t ? 'rgba(212,175,55,.12)' : '#111', color: aktivnaTabela === t ? gold : muted,
                cursor: 'pointer', fontSize: '13px', fontWeight: aktivnaTabela === t ? 600 : 400, fontFamily: 'sans-serif',
                display: 'inline-flex', alignItems: 'center', gap: '8px',
              }}
            >
              <span>{TAB_LABELS[t]}</span>
              {t === 'zalbe' && pendingZalbeCount > 0 && (
                <span style={{
                  background: '#d4af37', color: '#0a0a0a', borderRadius: '999px',
                  padding: '1px 7px', fontSize: '11px', fontWeight: 700,
                }}>
                  {pendingZalbeCount}
                </span>
              )}
            </button>
          ))}
        </div>

        {greska && <div style={{ background: 'rgba(220,50,50,.1)', border: '0.5px solid rgba(220,50,50,.3)', borderRadius: '12px', padding: '12px 16px', fontSize: '13px', color: '#ff6b6b' }}>{greska}</div>}
        {uspjeh && <div style={{ background: 'rgba(50,200,100,.1)', border: '0.5px solid rgba(50,200,100,.3)', borderRadius: '12px', padding: '12px 16px', fontSize: '13px', color: '#4caf81' }}>{uspjeh}</div>}
        {aktivnaTabela !== 'saloni' && selektovanSalon && (
          <div style={{ background: 'rgba(212,175,55,.06)', border: `0.5px solid ${goldBorder}`, borderRadius: '12px', padding: '10px 16px', fontSize: '13px', color: gold }}>
            Salon: <strong>{selektovanSalon.naziv}</strong> ({selektovanSalon.id.slice(0, 8)}…)
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 1fr) minmax(400px, 1.5fr)', gap: '20px' }}>
          <div style={cardStyle}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
              <h2 style={{ fontSize: '16px', fontWeight: 500 }}>{TAB_LABELS[aktivnaTabela]} ({podaci.length})</h2>
              {aktivnaTabela !== 'pretplate' && aktivnaTabela !== 'zalbe' && <button onClick={noviRed} style={{ background: 'transparent', border: `0.5px solid ${goldBorder}`, color: gold, padding: '6px 12px', borderRadius: '8px', cursor: 'pointer', fontSize: '12px', fontFamily: 'sans-serif' }}>+ Novi</button>}
            </div>
            <div style={{ maxHeight: 'calc(100vh - 280px)', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {podaci.map(row => {
                const plan = row.plan ? (row.plan as Record<string, unknown>) : null
                const salon = row.salon ? (row.salon as Record<string, unknown>) : null
                const naslov = aktivnaTabela === 'pretplate'
                  ? (salon?.naziv as string || '?')
                  : aktivnaTabela === 'kupci_crna_lista'
                    ? `${String(row.ime || 'Kupac')} (${String(row.telefon || '?')})`
                    : aktivnaTabela === 'zalbe'
                      ? `${String(row.ime || row.telefon || 'Kupac')} — ${row.status === 'odobrena' ? 'Odobrena' : row.status === 'odbijena' ? 'Odbijena' : 'Na čekanju'}`
                      : [row.naziv, row.ime, row.email, String(row.id).slice(0, 8)].filter(Boolean)[0] as string || String(row.id).slice(0, 8)
                const blIstekla =
                  aktivnaTabela === 'kupci_crna_lista' &&
                  (row.aktivan === false ||
                    (typeof row.blocked_until === 'string' &&
                      loadedAtMs > 0 &&
                      new Date(row.blocked_until).getTime() <= loadedAtMs))
                return (
                  <button key={String(row.id)} type="button" onClick={() => izaberiRed(row)}
                    style={{
                      textAlign: 'left', padding: '10px 12px', borderRadius: '8px',
                      border: `0.5px solid ${forma.id === String(row.id) ? gold : goldBorder}`,
                      background: forma.id === String(row.id) ? 'rgba(212,175,55,.1)' : '#1a1a1a',
                      color: text, cursor: 'pointer', fontSize: '13px', fontFamily: 'sans-serif',
                    }}
                  >
                    <div style={{ fontWeight: 500 }}>{String(naslov)}</div>
                    <div style={{ fontSize: '10px', color: muted, marginTop: '2px' }}>
                      {aktivnaTabela === 'pretplate'
                        ? `${plan?.naziv as string || '?'} · ${row.status as string || '?'}`
                        : aktivnaTabela === 'kupci_crna_lista'
                          ? `${Number(row.nivo) === 3 ? '3. nivo · Trajna' : Number(row.nivo) === 2 ? '2. nivo · 1 mjesec' : '1. nivo · 7 dana'} · ${String(row.salon_naziv || 'Salon')} · ${blIstekla ? 'Neaktivna' : 'Aktivna'}`
                          : aktivnaTabela === 'zalbe'
                            ? `${Number(row.nivo) === 3 ? '3. nivo' : Number(row.nivo) === 2 ? '2. nivo' : '1. nivo'} · ${String(row.telefon || '')}${row.salon_naziv ? ` · ${String(row.salon_naziv)}` : ''}`
                            : String(row.id).slice(0, 8) + '…'
                      }
                    </div>
                  </button>
                )
              })}
              {podaci.length === 0 && <p style={{ fontSize: '13px', color: muted, padding: '12px 0' }}>Nema podataka.</p>}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {Object.keys(forma).length === 0 && !jeNovi && !podaci.some(r => r.id === forma.id) ? (
              <div style={{ ...cardStyle, textAlign: 'center', padding: '48px 24px' }}>
                <div style={{ fontSize: '32px', marginBottom: '12px' }}>📋</div>
                <p style={{ color: muted, fontSize: '14px' }}>Izaberite red za uređivanje ili kreirajte novi.</p>
              </div>
            ) : (
              <>
                <div style={cardStyle}>
                  <h3 style={{ fontSize: '15px', fontWeight: 500, marginBottom: '16px' }}>
                    {aktivnaTabela === 'zalbe'
                      ? `Žalba kupca: ${forma.ime || forma.telefon || forma.id}`
                      : forma.id
                        ? `Detalji: ${forma.salon_naziv || forma.naziv || forma.ime || forma.id}`
                        : 'Novi unos'}
                  </h3>
                  {aktivnaTabela === 'zalbe' && forma.id ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: '14px' }}>
                        <div>
                          <label style={labelStyle}>KUPAC</label>
                          <input style={{ ...inputStyle, opacity: 0.7 }} value={forma.ime || '—'} readOnly />
                        </div>
                        <div>
                          <label style={labelStyle}>TELEFON</label>
                          <input style={{ ...inputStyle, opacity: 0.7 }} value={forma.telefon || '—'} readOnly />
                        </div>
                        <div>
                          <label style={labelStyle}>EMAIL</label>
                          <input style={{ ...inputStyle, opacity: 0.7 }} value={forma.email || '—'} readOnly />
                        </div>
                        <div>
                          <label style={labelStyle}>SALON</label>
                          <input style={{ ...inputStyle, opacity: 0.7 }} value={forma.salon_naziv || forma.salon_id || '—'} readOnly />
                        </div>
                        <div>
                          <label style={labelStyle}>NIVO BLOKADE</label>
                          <input
                            style={{ ...inputStyle, opacity: 0.85 }}
                            value={forma.nivo === '3' ? '3. nivo (Trajna blokada)' : forma.nivo === '2' ? '2. nivo (1 mjesec)' : '1. nivo (7 dana)'}
                            readOnly
                          />
                        </div>
                        <div>
                          <label style={labelStyle}>STATUS ŽALBE</label>
                          <span style={{
                            display: 'inline-block', padding: '6px 12px', borderRadius: '8px', fontSize: '13px', fontWeight: 600,
                            background: forma.status === 'odobrena' ? 'rgba(50,200,100,.15)' : forma.status === 'odbijena' ? 'rgba(220,50,50,.15)' : 'rgba(212,175,55,.12)',
                            border: `0.5px solid ${forma.status === 'odobrena' ? 'rgba(50,200,100,.3)' : forma.status === 'odbijena' ? 'rgba(220,50,50,.3)' : goldBorder}`,
                            color: forma.status === 'odobrena' ? '#4caf81' : forma.status === 'odbijena' ? '#ff6b6b' : gold,
                          }}>{forma.status || 'na_cekanju'}</span>
                        </div>
                      </div>
                      <div>
                        <label style={labelStyle}>RAZLOG BLOKADE</label>
                        <input style={{ ...inputStyle, opacity: 0.75 }} value={forma.razlog_blokade || '—'} readOnly />
                      </div>
                      <div>
                        <label style={labelStyle}>TEKST ŽALBE KUPCA</label>
                        <textarea style={{ ...inputStyle, height: '96px', resize: 'none', opacity: 0.9 }} value={forma.razlog_zalbe || ''} readOnly />
                      </div>
                      <div>
                        <label style={labelStyle}>ADMIN NAPOMENA (opciono — prikazuje se kupcu ako se žalba odbije)</label>
                        <textarea
                          style={{ ...inputStyle, height: '72px', resize: 'none' }}
                          value={forma.admin_napomena || ''}
                          onChange={e => setForma({ ...forma, admin_napomena: e.target.value })}
                          placeholder="Unesite obrazloženje odluke..."
                        />
                      </div>
                      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '4px' }}>
                        <button
                          type="button"
                          disabled={cuvanje}
                          onClick={() => void obradiZalbu('odobri')}
                          style={{
                            flex: 1, padding: '13px 16px', borderRadius: '12px', border: 'none',
                            background: 'linear-gradient(135deg,#4caf81,#2e8b57)', color: '#0a0a0a',
                            fontSize: '13px', fontWeight: 700, cursor: cuvanje ? 'wait' : 'pointer', fontFamily: 'sans-serif',
                          }}
                        >
                          Odobri žalbu i obriši blokadu ✓
                        </button>
                        <button
                          type="button"
                          disabled={cuvanje}
                          onClick={() => void obradiZalbu('odbij')}
                          style={{
                            padding: '13px 18px', borderRadius: '12px', border: '0.5px solid rgba(212,175,55,.4)',
                            background: 'rgba(212,175,55,.1)', color: gold,
                            fontSize: '13px', fontWeight: 600, cursor: cuvanje ? 'wait' : 'pointer', fontFamily: 'sans-serif',
                          }}
                        >
                          Odbij žalbu
                        </button>
                        <button
                          type="button"
                          onClick={() => void obrisi(forma.id)}
                          style={{
                            padding: '13px 18px', borderRadius: '12px', border: '0.5px solid rgba(220,80,50,.4)',
                            background: 'rgba(220,80,50,.1)', color: '#e07a7a',
                            fontSize: '13px', fontWeight: 600, cursor: 'pointer', fontFamily: 'sans-serif',
                          }}
                        >
                          Obriši
                        </button>
                      </div>
                    </div>
                  ) : aktivnaTabela === 'pretplate' && forma.id ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: '14px' }}>
                        <div>
                          <label style={labelStyle}>SALON</label>
                          <input style={{ ...inputStyle, opacity: 0.6 }} value={forma.salon_naziv || '?'} readOnly />
                        </div>
                        <div>
                          <label style={labelStyle}>EMAIL</label>
                          <input style={{ ...inputStyle, opacity: 0.6 }} value={forma.salon_email || '?'} readOnly />
                        </div>
                        <div>
                          <label style={labelStyle}>TELEFON</label>
                          <input style={{ ...inputStyle, opacity: 0.6 }} value={forma.salon_telefon || '?'} readOnly />
                        </div>
                        <div>
                          <label style={labelStyle}>GRAD</label>
                          <input style={{ ...inputStyle, opacity: 0.6 }} value={forma.salon_grad || '?'} readOnly />
                        </div>
                        <div>
                          <label style={labelStyle}>PLAN</label>
                          <input style={{ ...inputStyle, opacity: 0.6 }} value={`${forma.plan_naziv} (${forma.cijena_eur}€)`} readOnly />
                        </div>
                        <div>
                          <label style={labelStyle}>STATUS</label>
                          <span style={{
                            display: 'inline-block', padding: '4px 12px', borderRadius: '8px', fontSize: '13px', fontWeight: 600,
                            background: forma.status === 'aktivna' ? 'rgba(50,200,100,.15)' : forma.status === 'istekla' ? 'rgba(220,50,50,.15)' : 'rgba(200,200,50,.1)',
                            border: `0.5px solid ${forma.status === 'aktivna' ? 'rgba(50,200,100,.3)' : forma.status === 'istekla' ? 'rgba(220,50,50,.3)' : 'rgba(200,200,50,.3)'}`,
                            color: forma.status === 'aktivna' ? '#4caf81' : forma.status === 'istekla' ? '#ff6b6b' : '#d4af37',
                          }}>{forma.status || '?'}</span>
                        </div>
                        <div>
                          <label style={labelStyle}>POČETAK</label>
                          <input style={{ ...inputStyle, opacity: 0.6 }} value={forma.starts_at ? new Date(forma.starts_at).toLocaleString('sr') : '?'} readOnly />
                        </div>
                        <div>
                          <label style={labelStyle}>ISTIČE</label>
                          <input style={{ ...inputStyle, opacity: 0.6 }} value={forma.expires_at ? new Date(forma.expires_at).toLocaleString('sr') : (forma.plan_period === 'lifetime' ? 'Doživotno' : 'Nije postavljeno')} readOnly />
                        </div>
                        <div>
                          <label style={labelStyle}>SALON STRANICA</label>
                          {forma.salon_slug ? (
                            <Link href={`/salon/${forma.salon_slug}`} target="_blank" style={{ color: gold, fontSize: '13px' }}>
                              /salon/{forma.salon_slug}
                            </Link>
                          ) : <input style={{ ...inputStyle, opacity: 0.6 }} value="—" readOnly />}
                        </div>
                      </div>
                    </div>
                  ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: '14px' }}>
                    {fields.filter(f => !ignoreFields.has(f)).map(f => {
                      const isColor = f.startsWith('boja_')
                      const isBool = f === 'aktivan'
                      const isId = f === 'id' || f === 'salon_naziv'
                      const isTime = f.includes('radno_') || f.includes('_od') || f.includes('_do')
                      const isLarge = f === 'opis' || f === 'napomena'

                      if (isId) {
                        return (
                          <div key={f}>
                            <label style={labelStyle}>{f.toUpperCase()}</label>
                            <input style={{ ...inputStyle, opacity: 0.6 }} value={forma[f] || ''} readOnly />
                          </div>
                        )
                      }

                      if (isColor) {
                        return (
                          <div key={f}>
                            <label style={labelStyle}>{f.toUpperCase()}</label>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <input type="color" value={forma[f] || '#d4af37'}
                                onChange={e => setForma({ ...forma, [f]: e.target.value })}
                                style={{ width: '40px', height: '40px', padding: 0, border: `0.5px solid ${goldBorder}`, borderRadius: '8px', cursor: 'pointer', background: 'transparent' }} />
                              <input style={{ ...inputStyle, flex: 1 }} value={forma[f] || ''}
                                onChange={e => setForma({ ...forma, [f]: e.target.value })} />
                            </div>
                          </div>
                        )
                      }

                      if (isBool) {
                        return (
                          <div key={f}>
                            <label style={labelStyle}>{f.toUpperCase()}</label>
                            <select style={inputStyle} value={String(forma[f]) === 'true' ? 'true' : 'false'}
                              onChange={e => setForma({ ...forma, [f]: e.target.value })}
                            >
                              <option value="true">Da</option>
                              <option value="false">Ne</option>
                            </select>
                          </div>
                        )
                      }

                      if (isTime) {
                        return (
                          <div key={f}>
                            <label style={labelStyle}>{f.toUpperCase()}</label>
                            <input style={inputStyle} type="time" value={forma[f] || ''}
                              onChange={e => setForma({ ...forma, [f]: e.target.value })} />
                          </div>
                        )
                      }

                      if (isLarge) {
                        return (
                          <div key={f} style={{ gridColumn: '1/-1' }}>
                            <label style={labelStyle}>{f.toUpperCase()}</label>
                            <textarea style={{ ...inputStyle, height: '80px', resize: 'none' }}
                              value={forma[f] || ''} onChange={e => setForma({ ...forma, [f]: e.target.value })} />
                          </div>
                        )
                      }

                      const isSlika = f === 'logo_url' || f === 'foto_url' || f === 'slika_url'
                      const isNumeric = f === 'cijena' || f === 'iznos' || f === 'kolicina' || f === 'minimum' || f === 'svaki_koji' || f === 'vrijednost' || f === 'trajanje'

                      if (isSlika) {
                        return (
                          <div key={f} style={{ gridColumn: '1/-1' }}>
                            <label style={labelStyle}>{f.toUpperCase()}</label>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                              {(forma[f]?.startsWith('data:image/') || forma[f]?.startsWith('http')) && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={forma[f]} alt="preview" style={{ width: '64px', height: '64px', borderRadius: '10px', objectFit: 'cover', border: `0.5px solid ${goldBorder}` }} />
                              )}
                              <label style={{ background: 'transparent', color: muted, border: `0.5px solid ${goldBorder}`, padding: '10px 16px', borderRadius: '10px', fontSize: '12px', cursor: 'pointer', display: 'inline-block', textAlign: 'center', fontFamily: 'sans-serif' }}>
                                Izaberi fajl
                                <input type="file" accept="image/*" style={{ display: 'none' }}
                                  onChange={e => {
                                    const file = e.target.files?.[0]
                                    if (!file) return
                                    if (file.size > 5 * 1024 * 1024) { alert('Maksimalna veličina je 5MB.'); return }
                                    const reader = new FileReader()
                                    reader.onload = ev => setForma({ ...forma, [f]: ev.target?.result as string })
                                    reader.readAsDataURL(file)
                                    e.target.value = ''
                                  }} />
                              </label>
                              {forma[f] && (
                                <button style={{ background: 'transparent', color: muted, border: `0.5px solid ${goldBorder}`, padding: '10px 12px', borderRadius: '10px', fontSize: '12px', cursor: 'pointer', fontFamily: 'sans-serif' }} onClick={() => setForma({ ...forma, [f]: '' })}>Ukloni</button>
                              )}
                            </div>
                          </div>
                        )
                      }

                      return (
                        <div key={f}>
                          <label style={labelStyle}>{f.toUpperCase()}</label>
                          <input style={inputStyle} type={isNumeric ? 'number' : 'text'}
                            value={forma[f] || ''}
                            onChange={e => setForma({ ...forma, [f]: e.target.value })} />
                        </div>
                      )
                    })}
                  </div>
                  )}
                  {aktivnaTabela === 'saloni' && forma.slug && (
                    <div style={{ marginTop: '12px', fontSize: '12px', color: muted }}>
                      Stranica: <Link href={`/salon/${forma.slug}`} target="_blank" style={{ color: gold }}>/salon/{forma.slug}</Link>
                    </div>
                  )}
                  {aktivnaTabela === 'saloni' && forma.boja_sekundarna && (
                    <div style={{ marginTop: '14px', display: 'flex', gap: '8px', flexWrap: 'wrap', padding: '14px', borderRadius: '12px', background: forma.boja_sekundarna || '#121212', border: `0.5px solid ${goldBorder}` }}>
                      <span style={{ padding: '8px 14px', borderRadius: '8px', background: forma.boja_primarna || '#d4af37', color: '#0a0a0a', fontSize: '12px', fontWeight: 600 }}>Primarna</span>
                      <span style={{ padding: '8px 14px', borderRadius: '8px', background: forma.boja_akcent || '#f5e17a', color: '#0a0a0a', fontSize: '12px', fontWeight: 600 }}>Akcent</span>
                      <span style={{ padding: '8px 14px', borderRadius: '8px', color: forma.boja_font || '#f5f0e8', fontSize: '13px' }}>Primjer teksta</span>
                    </div>
                  )}
                  {aktivnaTabela === 'kupci_crna_lista' && forma.id && (
                    <div style={{ marginTop: '14px', padding: '12px 14px', borderRadius: '10px', background: 'rgba(212,175,55,.06)', border: `0.5px solid ${goldBorder}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                      <div style={{ fontSize: '12px', color: muted }}>
                        Nivo: <strong style={{ color: text }}>{forma.nivo === '3' ? '3. nivo (Trajna blokada)' : forma.nivo === '2' ? '2. nivo (1 mjesec)' : '1. nivo (7 dana)'}</strong>
                        {forma.blocked_until ? ` · Ističe: ${new Date(forma.blocked_until).toLocaleString('sr')}` : ''}
                      </div>
                      <button
                        type="button"
                        onClick={() => void promijeniTabelu('zalbe')}
                        style={{ background: 'transparent', border: `0.5px solid ${goldBorder}`, color: gold, padding: '6px 12px', borderRadius: '8px', cursor: 'pointer', fontSize: '12px', fontFamily: 'sans-serif' }}
                      >
                        Otvori prigovore / žalbe{pendingZalbeCount > 0 ? ` (${pendingZalbeCount})` : ''}
                      </button>
                    </div>
                  )}
                </div>

                {aktivnaTabela !== 'pretplate' && aktivnaTabela !== 'zalbe' && (
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <button onClick={sacuvaj} disabled={cuvanje}
                    style={{
                      flex: 1, padding: '14px', borderRadius: '12px', border: 'none',
                      background: `linear-gradient(135deg,${gold},#b8960c)`, color: '#0a0a0a',
                      fontSize: '14px', fontWeight: 600, cursor: cuvanje ? 'wait' : 'pointer', opacity: cuvanje ? 0.7 : 1, fontFamily: 'sans-serif',
                    }}
                  >{cuvanje ? 'Čuvanje…' : 'Sačuvaj ✓'}</button>
                  {forma.id && (
                    <button onClick={() => obrisi(forma.id)}
                      style={{
                        padding: '14px 24px', borderRadius: '12px', border: '0.5px solid rgba(220,80,50,.4)',
                        background: 'rgba(220,80,50,.1)', color: '#e07a7a', fontSize: '14px', fontWeight: 600,
                        cursor: 'pointer', fontFamily: 'sans-serif',
                      }}
                    >{aktivnaTabela === 'kupci_crna_lista' ? 'Ukloni blokadu (Obriši)' : 'Obriši'}</button>
                  )}
                </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <style>{`
        @media(max-width:900px){
          div[style*="grid-template-columns: minmax(300px"]{grid-template-columns:1fr!important}
        }
        select option{background:#1a1a1a;color:#f5f0e8}
      `}</style>
    </div>
  )
}
