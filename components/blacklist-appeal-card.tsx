'use client'

import React, { useState } from 'react'
import { AlertTriangle, CheckCircle2, Clock, Send, ShieldAlert } from 'lucide-react'
import type { AppealSummary, BlacklistStatus } from '@/lib/blacklist'

interface BlacklistAppealCardProps {
  blacklistStatus?: BlacklistStatus | null
  latestAppeal?: AppealSummary | null
  appealToken?: string | null
  authToken?: string | null
  gold?: string
  goldBorder?: string
  onAppealSubmitted?: (appeal: AppealSummary) => void
}

function nivoLabel(nivo?: number | null): string {
  if (nivo === 3) return '3. nivo — Trajna blokada'
  if (nivo === 2) return '2. nivo — Blokada 1 mjesec'
  return '1. nivo — Blokada 7 dana'
}

function razlogLabel(razlog?: string | null): string {
  if (razlog === 'nije_dosao') return 'Nedolazak na zakazani termin'
  if (razlog === 'ponovljeno_kasno_otkazivanje') return 'Ponovljeno kasno otkazivanje termina'
  if (razlog === 'kasno_otkazivanje') return 'Kasno otkazivanje (manje od 30 min pre termina)'
  if (razlog === 'salon_rucno') return 'Ručna blokada od strane salona'
  return razlog || 'Kršenje pravila zakazivanja'
}

function istekLabel(nivo?: number | null, blockedUntil?: string | null): string {
  if (nivo === 3 || !blockedUntil) return 'Trajna blokada (do odluke administratora)'
  try {
    return new Date(blockedUntil).toLocaleString('sr-RS', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return blockedUntil
  }
}

export default function BlacklistAppealCard({
  blacklistStatus,
  latestAppeal,
  appealToken,
  authToken,
  gold = '#d4af37',
  goldBorder = 'rgba(212,175,55,.25)',
  onAppealSubmitted,
}: BlacklistAppealCardProps) {
  const [localAppeal, setLocalAppeal] = useState<AppealSummary | null>(latestAppeal ?? null)
  const [otvoreno, setOtvoreno] = useState(false)
  const [razlogZalbe, setRazlogZalbe] = useState('')
  const [slanje, setSlanje] = useState(false)
  const [greska, setGreska] = useState('')
  const [uspjeh, setUspjeh] = useState('')

  const activeAppeal = localAppeal ?? latestAppeal ?? null
  const nivo = blacklistStatus?.nivo ?? 1

  const posaljiZalbu = async () => {
    setGreska('')
    setUspjeh('')
    const tekst = razlogZalbe.trim()
    if (tekst.length < 10) {
      setGreska('Molimo opišite razlog žalbe u najmanje 10 karaktera.')
      return
    }

    setSlanje(true)
    try {
      let token = authToken || null
      if (!token && !appealToken) {
        const { supabase } = await import('@/lib/supabase')
        const { data } = await supabase.auth.getSession()
        token = data.session?.access_token ?? null
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (token) {
        headers.Authorization = `Bearer ${token}`
      }

      const res = await fetch('/api/clients/blacklist-appeal', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          razlog_zalbe: tekst,
          ...(appealToken && !token ? { appeal_token: appealToken } : {}),
        }),
      })
      const json = (await res.json()) as {
        error?: string
        message?: string
        appeal?: AppealSummary
      }
      if (!res.ok) {
        setGreska(json.error || 'Slanje žalbe nije uspjelo.')
        return
      }
      if (json.appeal) {
        setLocalAppeal(json.appeal)
        onAppealSubmitted?.(json.appeal)
      }
      setUspjeh(json.message || 'Žalba je poslata administratoru na provjeru.')
      setRazlogZalbe('')
      setOtvoreno(false)
    } catch {
      setGreska('Mrežna greška pri slanju žalbe.')
    } finally {
      setSlanje(false)
    }
  }

  return (
    <div
      style={{
        marginTop: '14px',
        marginBottom: '14px',
        padding: '16px',
        borderRadius: '14px',
        background: 'rgba(200,60,60,.08)',
        border: '0.5px solid rgba(220,100,100,.35)',
        color: '#f5f0e8',
        textAlign: 'left',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', color: '#ff8a8a', fontWeight: 600, fontSize: '14px' }}>
        <ShieldAlert size={17} />
        <span>{nivoLabel(nivo)}</span>
      </div>

      <div style={{ fontSize: '12.5px', color: 'rgba(245,240,232,.78)', lineHeight: 1.55, marginBottom: '10px' }}>
        <div>
          <strong>Razlog:</strong> {razlogLabel(blacklistStatus?.razlog)}
        </div>
        <div>
          <strong>Trajanje / istek:</strong> {istekLabel(nivo, blacklistStatus?.blocked_until)}
        </div>
        {typeof blacklistStatus?.broj_prekrsaja === 'number' ? (
          <div style={{ fontSize: '11.5px', color: 'rgba(245,240,232,.55)', marginTop: '2px' }}>
            Evidentiranih prekršaja: {blacklistStatus.broj_prekrsaja} (1. prekršaj 7 dana · 2. prekršaj 1 mjesec · 3. trajna blokada)
          </div>
        ) : null}
      </div>

      {uspjeh ? (
        <div
          style={{
            marginBottom: '10px',
            padding: '10px 12px',
            borderRadius: '10px',
            background: 'rgba(50,200,100,.12)',
            border: '0.5px solid rgba(50,200,100,.3)',
            color: '#7ddf9a',
            fontSize: '12px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <CheckCircle2 size={15} />
          <span>{uspjeh}</span>
        </div>
      ) : null}

      {activeAppeal ? (
        <div
          style={{
            padding: '12px',
            borderRadius: '10px',
            background: '#141414',
            border: `0.5px solid ${goldBorder}`,
            marginBottom: activeAppeal.status === 'odbijena' ? '10px' : '0',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: activeAppeal.status === 'odobrena' ? '#4caf81' : activeAppeal.status === 'odbijena' ? '#ff8a8a' : gold }}>
            {activeAppeal.status === 'na_cekanju' ? <Clock size={14} /> : activeAppeal.status === 'odobrena' ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
            <span>
              {activeAppeal.status === 'na_cekanju'
                ? 'Žalba je na čekanju kod administratora'
                : activeAppeal.status === 'odobrena'
                  ? 'Žalba je odobrena'
                  : 'Prethodna žalba je odbijena'}
            </span>
          </div>
          <div style={{ fontSize: '12px', color: 'rgba(245,240,232,.65)', lineHeight: 1.45 }}>
            „{activeAppeal.razlog_zalbe}“
          </div>
          {activeAppeal.admin_napomena ? (
            <div style={{ fontSize: '11.5px', color: 'rgba(245,240,232,.5)', marginTop: '6px' }}>
              <strong>Napomena admina:</strong> {activeAppeal.admin_napomena}
            </div>
          ) : null}
        </div>
      ) : null}

      {(!activeAppeal || activeAppeal.status === 'odbijena') && !otvoreno ? (
        <button
          type="button"
          onClick={() => setOtvoreno(true)}
          style={{
            marginTop: '4px',
            background: 'transparent',
            color: gold,
            border: `0.5px solid ${goldBorder}`,
            padding: '9px 14px',
            borderRadius: '10px',
            fontSize: '12.5px',
            fontWeight: 600,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <Send size={13} />
          <span>Podnesi žalbu adminu za provjeru</span>
        </button>
      ) : null}

      {otvoreno && (!activeAppeal || activeAppeal.status === 'odbijena') ? (
        <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <label style={{ fontSize: '11px', color: 'rgba(245,240,232,.55)' }}>
            OBRAZLOŽENJE ŽALBE ADMINISTRATORU (provjera i eventualno brisanje blokade)
          </label>
          <textarea
            value={razlogZalbe}
            onChange={(e) => setRazlogZalbe(e.target.value)}
            rows={3}
            placeholder="Ukratko objasnite okolnosti (npr. hitna situacija, tehnička greška ili pogrešna procjena)..."
            style={{
              width: '100%',
              background: '#141414',
              border: `0.5px solid ${goldBorder}`,
              borderRadius: '10px',
              padding: '10px 12px',
              color: '#f5f0e8',
              fontSize: '13px',
              resize: 'vertical',
              fontFamily: 'sans-serif',
            }}
          />
          {greska ? <div style={{ fontSize: '12px', color: '#ff8a8a' }}>{greska}</div> : null}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              disabled={slanje}
              onClick={() => void posaljiZalbu()}
              style={{
                background: `linear-gradient(135deg,${gold},#b8960c)`,
                color: '#0a0a0a',
                border: 'none',
                padding: '9px 16px',
                borderRadius: '10px',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: slanje ? 'wait' : 'pointer',
                opacity: slanje ? 0.65 : 1,
              }}
            >
              {slanje ? 'Slanje…' : 'Pošalji žalbu'}
            </button>
            <button
              type="button"
              disabled={slanje}
              onClick={() => {
                setOtvoreno(false)
                setGreska('')
              }}
              style={{
                background: 'transparent',
                color: 'rgba(245,240,232,.6)',
                border: '0.5px solid rgba(245,240,232,.2)',
                padding: '9px 14px',
                borderRadius: '10px',
                fontSize: '12.5px',
                cursor: 'pointer',
              }}
            >
              Odustani
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
