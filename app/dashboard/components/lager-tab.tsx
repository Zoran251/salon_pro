'use client'

import React from 'react'
import type { DashboardStyles, LagerRow } from '../types'

interface LagerTabProps {
  styles: DashboardStyles
  lager: LagerRow[]
  searchLager: string
  setSearchLager: (v: string) => void
  showNoviLager: boolean
  setShowNoviLager: (v: boolean) => void
  noviLager: { naziv: string; kategorija: string; kolicina: string; minimum: string; jedinica: string }
  setNoviLager: React.Dispatch<
    React.SetStateAction<{ naziv: string; kategorija: string; kolicina: string; minimum: string; jedinica: string }>
  >
  lagerGreska: string
  setLagerGreska: (v: string) => void
  lagerPrijem: { lagerId: string | null; kolicina: string }
  setLagerPrijem: React.Dispatch<React.SetStateAction<{ lagerId: string | null; kolicina: string }>>
  lagerPrijemGreska: string
  setLagerPrijemGreska: (v: string) => void
  lagerPrijemLoading: boolean
  dodajLager: () => Promise<void>
  potvrdiPrijemZalihe: () => Promise<void>
  obrisiLager: (id: string) => Promise<void>
}

export default function LagerTab({
  styles,
  lager,
  searchLager,
  setSearchLager,
  showNoviLager,
  setShowNoviLager,
  noviLager,
  setNoviLager,
  lagerGreska,
  setLagerGreska,
  lagerPrijem,
  setLagerPrijem,
  lagerPrijemGreska,
  setLagerPrijemGreska,
  lagerPrijemLoading,
  dodajLager,
  potvrdiPrijemZalihe,
  obrisiLager,
}: LagerTabProps) {
  const { gold, goldFaint, goldBorder, muted, text, inputStyle, labelStyle, cardStyle, btnGold, btnOutline } = styles

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <input
        type="text"
        placeholder="🔍 Pretraži lager..."
        value={searchLager}
        onChange={(e) => setSearchLager(e.target.value)}
        style={{
          width: '100%',
          background: '#1a1a1a',
          border: '0.5px solid rgba(212,175,55,.2)',
          borderRadius: '10px',
          padding: '10px 14px',
          fontSize: '13px',
          color: text,
          boxSizing: 'border-box',
        }}
      />
      {lager.length === 0 && !showNoviLager && (
        <div style={{ ...cardStyle, textAlign: 'center', padding: '40px' }}>
          <div style={{ fontSize: '32px', marginBottom: '12px' }}>📦</div>
          <p style={{ fontSize: '14px', color: muted }}>Lager je prazan. Dodaj prvi artikal.</p>
        </div>
      )}
      {lager
        .filter((l) => {
          if (!searchLager.trim()) return true
          const t = searchLager.toLowerCase()
          return (l.naziv || '').toLowerCase().includes(t) || (l.kategorija || '').toLowerCase().includes(t)
        })
        .map((l) => (
          <div
            key={l.id}
            style={{
              ...cardStyle,
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              borderColor: l.kolicina <= l.minimum ? 'rgba(220,80,50,.3)' : goldBorder,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                <div
                  style={{
                    width: '42px',
                    height: '42px',
                    background: l.kolicina <= l.minimum ? 'rgba(220,80,50,.1)' : goldFaint,
                    borderRadius: '10px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '18px',
                    flexShrink: 0,
                  }}
                >
                  {l.kolicina <= l.minimum ? '⚠️' : '📦'}
                </div>
                <div>
                  <div style={{ fontSize: '15px', fontWeight: 500, color: text }}>{l.naziv}</div>
                  <div style={{ fontSize: '12px', color: muted }}>
                    {l.kategorija} · Min: {l.minimum} {l.jedinica}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '20px', fontWeight: 500, color: l.kolicina <= l.minimum ? '#ff6b6b' : gold }}>
                    {l.kolicina}
                  </div>
                  <div style={{ fontSize: '11px', color: muted }}>{l.jedinica}</div>
                </div>
                {lagerPrijem.lagerId === l.id ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '10px' }}>
                    <div>
                      <label style={labelStyle}>DODAJ NA ZALIHU ({l.jedinica || 'kom'})</label>
                      <input
                        style={{ ...inputStyle, width: 'min(120px, 100%)' }}
                        type="number"
                        min={1}
                        max={1_000_000}
                        inputMode="numeric"
                        placeholder="npr. 5"
                        disabled={lagerPrijemLoading}
                        value={lagerPrijem.kolicina}
                        onChange={(e) =>
                          setLagerPrijem((p) => (p.lagerId === l.id ? { ...p, kolicina: e.target.value } : p))
                        }
                      />
                    </div>
                    <button type="button" style={btnGold} disabled={lagerPrijemLoading} onClick={() => void potvrdiPrijemZalihe()}>
                      {lagerPrijemLoading ? '…' : 'Dodaj'}
                    </button>
                    <button
                      type="button"
                      style={btnOutline}
                      disabled={lagerPrijemLoading}
                      onClick={() => {
                        setLagerPrijem({ lagerId: null, kolicina: '' })
                        setLagerPrijemGreska('')
                      }}
                    >
                      Odustani
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    style={btnOutline}
                    onClick={() => {
                      setLagerPrijem({ lagerId: l.id, kolicina: '' })
                      setLagerPrijemGreska('')
                      setShowNoviLager(false)
                      setLagerGreska('')
                    }}
                  >
                    Dodaj zalihu
                  </button>
                )}
                <button type="button" style={btnOutline} onClick={() => void obrisiLager(l.id)}>
                  Obriši
                </button>
              </div>
            </div>
            {lagerPrijem.lagerId === l.id && lagerPrijemGreska ? (
              <div
                style={{
                  background: 'rgba(220,50,50,.1)',
                  border: '0.5px solid rgba(220,50,50,.3)',
                  borderRadius: '10px',
                  padding: '10px 12px',
                  fontSize: '12px',
                  color: '#ff6b6b',
                }}
              >
                ⚠️ {lagerPrijemGreska}
              </div>
            ) : null}
          </div>
        ))}
      {showNoviLager ? (
        <div style={cardStyle}>
          <h3 style={{ fontSize: '14px', fontWeight: 500, color: text, marginBottom: '16px' }}>Novi artikal</h3>
          {lagerGreska && (
            <div
              style={{
                background: 'rgba(220,50,50,.1)',
                border: '0.5px solid rgba(220,50,50,.3)',
                borderRadius: '10px',
                padding: '10px 12px',
                marginBottom: '12px',
                fontSize: '12px',
                color: '#ff6b6b',
              }}
            >
              ⚠️ {lagerGreska}
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: '12px', marginBottom: '14px' }}>
            <div>
              <label style={labelStyle}>NAZIV</label>
              <input
                style={inputStyle}
                placeholder="Farba #5"
                value={noviLager.naziv}
                onChange={(e) => setNoviLager({ ...noviLager, naziv: e.target.value })}
              />
            </div>
            <div>
              <label style={labelStyle}>KATEGORIJA</label>
              <input
                style={inputStyle}
                placeholder="Boje"
                value={noviLager.kategorija}
                onChange={(e) => setNoviLager({ ...noviLager, kategorija: e.target.value })}
              />
            </div>
            <div>
              <label style={labelStyle}>KOLIČINA</label>
              <input
                style={inputStyle}
                placeholder="10"
                value={noviLager.kolicina}
                onChange={(e) => setNoviLager({ ...noviLager, kolicina: e.target.value })}
              />
            </div>
            <div>
              <label style={labelStyle}>MINIMUM</label>
              <input
                style={inputStyle}
                placeholder="5"
                value={noviLager.minimum}
                onChange={(e) => setNoviLager({ ...noviLager, minimum: e.target.value })}
              />
            </div>
            <div>
              <label style={labelStyle}>JEDINICA</label>
              <select
                style={inputStyle}
                value={noviLager.jedinica}
                onChange={(e) => setNoviLager({ ...noviLager, jedinica: e.target.value })}
              >
                {['kom', 'L', 'ml', 'kg', 'g', 'pakovanje'].map((j) => (
                  <option key={j} value={j}>
                    {j}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '10px' }}>
            <button type="button" style={btnGold} onClick={() => void dodajLager()}>
              Dodaj artikal
            </button>
            <button
              type="button"
              style={btnOutline}
              onClick={() => {
                setShowNoviLager(false)
                setLagerGreska('')
                setLagerPrijem({ lagerId: null, kolicina: '' })
                setLagerPrijemGreska('')
              }}
            >
              Odustani
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          style={{ ...btnGold, padding: '14px', borderRadius: '12px', fontSize: '14px', width: '100%' }}
          onClick={() => {
            setShowNoviLager(true)
            setLagerGreska('')
            setLagerPrijem({ lagerId: null, kolicina: '' })
            setLagerPrijemGreska('')
          }}
        >
          + Dodaj artikal u lager
        </button>
      )}
    </div>
  )
}
