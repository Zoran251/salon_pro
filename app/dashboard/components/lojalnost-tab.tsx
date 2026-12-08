'use client'

import React from 'react'
import type { CrnaListaRow, DashboardStyles, LojalnostForm } from '../types'

interface LojalnostTabProps {
  styles: DashboardStyles
  sauvano: string
  lojalnost: LojalnostForm
  setLojalnost: React.Dispatch<React.SetStateAction<LojalnostForm>>
  sacuvajLojalnost: () => Promise<void>
  crnaLista: CrnaListaRow[]
  crnaRučnoTelefon: string
  setCrnaRučnoTelefon: (v: string) => void
  crnaRučnoIme: string
  setCrnaRučnoIme: (v: string) => void
  crnaRučnoLoading: boolean
  crnaRučnoGreska: string
  setCrnaRučnoGreska: (v: string) => void
  dodajNaCrnuListu: () => Promise<void>
  ukloniSaCrneListe: (id: string) => Promise<void>
  crnaUkloniLoadingId: string | null
}

function nivoBadge(nivo?: number, blockedUntil?: string | null): { label: string; color: string } {
  if (nivo === 3) return { label: '3. nivo · Trajna blokada', color: '#ff6b6b' }
  if (nivo === 2) {
    const dt = blockedUntil ? ` (do ${new Date(blockedUntil).toLocaleDateString('sr-RS')})` : ''
    return { label: `2. nivo · 1 mjesec${dt}`, color: '#f0a850' }
  }
  const dt = blockedUntil ? ` (do ${new Date(blockedUntil).toLocaleDateString('sr-RS')})` : ''
  return { label: `1. nivo · 7 dana${dt}`, color: '#d4af37' }
}

export default function LojalnostTab({
  styles,
  sauvano,
  lojalnost,
  setLojalnost,
  sacuvajLojalnost,
  crnaLista,
  crnaRučnoTelefon,
  setCrnaRučnoTelefon,
  crnaRučnoIme,
  setCrnaRučnoIme,
  crnaRučnoLoading,
  crnaRučnoGreska,
  setCrnaRučnoGreska,
  dodajNaCrnuListu,
  ukloniSaCrneListe,
  crnaUkloniLoadingId,
}: LojalnostTabProps) {
  const { gold, goldFaint, goldBorder, muted, text, inputStyle, labelStyle, cardStyle, btnGold } = styles

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {sauvano === 'lojalnost' && (
        <div style={{ background: 'rgba(50,200,100,.1)', border: '0.5px solid rgba(50,200,100,.3)', borderRadius: '12px', padding: '12px 16px', fontSize: '13px', color: '#4caf81' }}>
          ✓ Program lojalnosti je sačuvan!
        </div>
      )}
      <div style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '12px' }}>
          <h3 style={{ fontSize: '15px', fontWeight: 500, color: text }}>Program lojalnosti</h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '13px', color: muted }}>{lojalnost?.aktivan ? 'Aktivan' : 'Neaktivan'}</span>
            <div
              style={{
                width: '44px',
                height: '24px',
                borderRadius: '12px',
                background: lojalnost?.aktivan ? `linear-gradient(135deg,${gold},#b8960c)` : 'rgba(255,255,255,.1)',
                cursor: 'pointer',
                position: 'relative',
                transition: 'all .3s',
              }}
              onClick={() => setLojalnost({ ...lojalnost, aktivan: !lojalnost?.aktivan })}
            >
              <div style={{ position: 'absolute', top: '3px', left: lojalnost?.aktivan ? '23px' : '3px', width: '18px', height: '18px', borderRadius: '50%', background: 'white', transition: 'left .3s' }} />
            </div>
          </div>
        </div>
        <p style={{ fontSize: '12px', color: muted, lineHeight: 1.55, marginBottom: '18px' }}>
          Kupac jednim nalogom može ići kod više salona; kod vas se lojalnost računa samo za termine ovde — u drugom salonu ima poseban brojač.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: '14px', marginBottom: '20px' }}>
          <div>
            <label style={labelStyle}>TIP NAGRADE</label>
            <select style={inputStyle} value={lojalnost?.tip} onChange={(e) => setLojalnost({ ...lojalnost, tip: e.target.value })}>
              <option value="popust">Popust (%)</option>
              <option value="vaučer">Vaučer (RSD)</option>
              <option value="besplatna">Besplatna usluga</option>
            </select>
          </div>
          <div>
            <label style={labelStyle}>{lojalnost?.tip === 'popust' ? 'POPUST (%)' : lojalnost?.tip === 'vaučer' ? 'VRIJEDNOST (RSD)' : 'NAZIV USLUGE'}</label>
            <input
              style={inputStyle}
              value={lojalnost?.vrijednost}
              onChange={(e) => setLojalnost({ ...lojalnost, vrijednost: parseInt(e.target.value, 10) || 0 })}
              placeholder={lojalnost?.tip === 'popust' ? '20' : '500'}
            />
          </div>
          <div>
            <label style={labelStyle}>SVAKI KOJI DOLAZAK</label>
            <input
              style={inputStyle}
              type="number"
              min="2"
              max="20"
              value={lojalnost?.svaki_koji}
              onChange={(e) => setLojalnost({ ...lojalnost, svaki_koji: parseInt(e.target.value, 10) || 5 })}
            />
          </div>
        </div>
        <div style={{ background: goldFaint, border: `0.5px solid ${goldBorder}`, borderRadius: '12px', padding: '16px', marginBottom: '20px' }}>
          <div style={{ fontSize: '11px', color: muted, marginBottom: '6px' }}>PREGLED PROGRAMA</div>
          <div style={{ fontSize: '15px', color: gold, fontWeight: 500 }}>
            Svaki {lojalnost?.svaki_koji}. dolazak →{' '}
            {lojalnost?.tip === 'popust'
              ? `${lojalnost?.vrijednost}% popusta`
              : lojalnost?.tip === 'vaučer'
                ? `vaučer ${lojalnost?.vrijednost} RSD`
                : 'besplatna usluga'}
          </div>
        </div>
        <button type="button" style={{ ...btnGold, padding: '14px', borderRadius: '12px', fontSize: '14px', width: '100%' }} onClick={() => void sacuvajLojalnost()}>
          Sačuvaj program lojalnosti ✓
        </button>
      </div>
      <div
        style={{
          ...cardStyle,
          border: '0.5px solid rgba(200,80,80,.35)',
          background: crnaLista.length > 0 ? 'rgba(200,40,40,.06)' : 'rgba(255,255,255,.02)',
        }}
      >
        <h3 style={{ fontSize: '15px', fontWeight: 500, color: crnaLista.length > 0 ? '#e8a0a0' : text, marginBottom: '10px' }}>
          Blokirani klijenti vašeg salona
        </h3>
        <p style={{ fontSize: '12px', color: muted, marginBottom: '14px', lineHeight: 1.55 }}>
          Radi zaštite privatnosti (GDPR), vidite isključivo klijente koji su blokirani u vašem salonu — podaci drugih salona nisu vidljivi. Blokada se primjenjuje postepeno: <strong>1. prekršaj 7 dana</strong>, <strong>2. prekršaj 1 mjesec</strong>, <strong>3. prekršaj trajna blokada</strong>. Blokadu svog klijenta možete ukloniti u bilo kom trenutku, a kupac za svaki nivo može podnijeti žalbu administratoru.
        </p>
        <div style={{ marginBottom: '18px', paddingBottom: '18px', borderBottom: '0.5px solid rgba(255,255,255,.08)' }}>
          <div style={{ fontSize: '12px', fontWeight: 500, color: text, marginBottom: '10px' }}>Dodaj svog klijenta ručno</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: '12px', marginBottom: '12px' }}>
            <div>
              <label style={labelStyle}>TELEFON</label>
              <input
                style={inputStyle}
                placeholder="npr. 064 123 4567"
                value={crnaRučnoTelefon}
                onChange={(e) => {
                  setCrnaRučnoTelefon(e.target.value)
                  setCrnaRučnoGreska('')
                }}
              />
            </div>
            <div>
              <label style={labelStyle}>IME (opciono)</label>
              <input
                style={inputStyle}
                placeholder="Marko Marković"
                value={crnaRučnoIme}
                onChange={(e) => {
                  setCrnaRučnoIme(e.target.value)
                  setCrnaRučnoGreska('')
                }}
              />
            </div>
          </div>
          {crnaRučnoGreska ? (
            <p style={{ fontSize: '12px', color: '#ff8a8a', marginBottom: '10px' }}>{crnaRučnoGreska}</p>
          ) : null}
          <button
            type="button"
            style={{ ...btnGold, padding: '12px 18px', fontSize: '13px' }}
            disabled={crnaRučnoLoading}
            onClick={() => void dodajNaCrnuListu()}
          >
            {crnaRučnoLoading ? 'Dodavanje…' : 'Blokiraj klijenta'}
          </button>
        </div>
        {crnaLista.length === 0 ? (
          <p style={{ fontSize: '13px', color: 'rgba(245,240,232,.35)', fontStyle: 'italic' }}>Trenutno nema aktivno blokiranih klijenata u vašem salonu.</p>
        ) : (
          crnaLista.map((r, idx) => {
            const badge = nivoBadge(r.nivo, r.blocked_until)
            const removing = crnaUkloniLoadingId === r.id
            return (
              <div
                key={r.id}
                style={{
                  padding: '12px 0',
                  borderBottom: idx < crnaLista.length - 1 ? '0.5px solid rgba(255,255,255,.06)' : 'none',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '12px',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ flex: '1 1 220px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '14px', fontWeight: 500, color: text }}>{r.ime || '—'}</span>
                    <span
                      style={{
                        fontSize: '10.5px',
                        fontWeight: 600,
                        color: badge.color,
                        border: `0.5px solid ${badge.color}`,
                        padding: '2px 8px',
                        borderRadius: '6px',
                      }}
                    >
                      {badge.label}
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: muted, marginTop: '2px' }}>{r.telefon}</div>
                  <div style={{ fontSize: '11px', color: 'rgba(245,240,232,.38)', marginTop: '4px' }}>
                    {r.razlog === 'salon_rucno'
                      ? 'Ručna blokada salona'
                      : r.razlog === 'nije_dosao'
                        ? 'Nedolazak na termin'
                        : r.razlog === 'kasno_otkazivanje' || r.razlog === 'ponovljeno_kasno_otkazivanje'
                          ? 'Kasno otkazivanje'
                          : r.razlog}
                    {' · '}
                    {new Date(r.created_at).toLocaleString('sr')}
                    {typeof r.minuta_pre_otkazivanja === 'number' ? ` · ~${r.minuta_pre_otkazivanja} min pre termina` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={removing}
                  onClick={() => void ukloniSaCrneListe(r.id)}
                  style={{
                    background: 'transparent',
                    color: '#7ddf9a',
                    border: '0.5px solid rgba(125,223,154,.35)',
                    padding: '8px 14px',
                    borderRadius: '8px',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: removing ? 'wait' : 'pointer',
                    opacity: removing ? 0.6 : 1,
                  }}
                >
                  {removing ? 'Uklanjanje…' : 'Ukloni blokadu'}
                </button>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
