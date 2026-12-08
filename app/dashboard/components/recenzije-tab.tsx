'use client'

import React from 'react'
import type { DashboardStyles, RecenzijaRow } from '../types'

interface RecenzijeTabProps {
  styles: DashboardStyles
  recenzije: RecenzijaRow[]
  setRecenzije: React.Dispatch<React.SetStateAction<RecenzijaRow[]>>
  recenzijeLoading: boolean
  recenzijaOdgovorId: string | null
  setRecenzijaOdgovorId: (id: string | null) => void
  recenzijaOdgovorText: string
  setRecenzijaOdgovorText: (v: string) => void
}

export default function RecenzijeTab({
  styles,
  recenzije,
  setRecenzije,
  recenzijeLoading,
  recenzijaOdgovorId,
  setRecenzijaOdgovorId,
  recenzijaOdgovorText,
  setRecenzijaOdgovorText,
}: RecenzijeTabProps) {
  const { gold, muted, text, cardStyle, btnGold, btnOutline } = styles

  const sendOdgovor = async (recenzijaId: string) => {
    if (!recenzijaOdgovorText.trim()) return
    try {
      const res = await fetch(`/api/recenzije/${recenzijaId}/odgovor`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ odgovor: recenzijaOdgovorText.trim() }),
      })
      if (!res.ok) throw new Error('Greška pri slanju odgovora')
      setRecenzije((prev) =>
        prev.map((r) =>
          r.id === recenzijaId
            ? { ...r, odgovor: recenzijaOdgovorText.trim(), odgovor_created_at: new Date().toISOString() }
            : r
        )
      )
      setRecenzijaOdgovorId(null)
      setRecenzijaOdgovorText('')
    } catch (err) {
      console.error(err)
    }
  }

  const deleteRecenzija = async (id: string) => {
    try {
      const res = await fetch(`/api/recenzije/${id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error('Greška pri brisanju')
      setRecenzije((prev) => prev.filter((r) => r.id !== id))
    } catch (err) {
      console.error(err)
    }
  }

  const zvjezdice = (ocjena: number) => '★'.repeat(ocjena) + '☆'.repeat(5 - ocjena)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={cardStyle}>
        <h3 style={{ fontSize: '15px', fontWeight: 500, color: text, marginBottom: '8px' }}>⭐ Recenzije</h3>
        <p style={{ fontSize: '12px', color: muted, lineHeight: 1.55 }}>
          Ovdje vidiš, odgovaraš i brišeš recenzije koje su ostavili kupci.
        </p>
      </div>
      {recenzijeLoading ? (
        <p style={{ fontSize: '13px', color: muted }}>Učitavanje...</p>
      ) : recenzije.length === 0 ? (
        <div style={{ ...cardStyle, textAlign: 'center', padding: '40px' }}>
          <div style={{ fontSize: '32px', marginBottom: '12px' }}>⭐</div>
          <p style={{ fontSize: '14px', color: muted }}>Još nema recenzija.</p>
        </div>
      ) : (
        recenzije.map((r) => (
          <div key={r.id} style={cardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 500, color: gold }}>{zvjezdice(r.ocjena)}</div>
                <div style={{ fontSize: '13px', color: text, marginTop: '4px' }}>{r.salon_clients?.ime || 'Nepoznati kupac'}</div>
                <div style={{ fontSize: '11px', color: muted, marginTop: '2px' }}>{new Date(r.created_at).toLocaleDateString('sr')}</div>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" style={btnOutline} onClick={() => void deleteRecenzija(r.id)}>
                  Obriši
                </button>
              </div>
            </div>
            {r.komentar && (
              <div style={{ fontSize: '13px', color: 'rgba(245,240,232,.8)', marginTop: '10px', lineHeight: 1.5 }}>{r.komentar}</div>
            )}
            {r.odgovor && (
              <div style={{ marginTop: '10px', padding: '10px 12px', background: 'rgba(212,175,55,.06)', borderRadius: '8px', border: '0.5px solid rgba(212,175,55,.15)' }}>
                <div style={{ fontSize: '11px', color: gold, marginBottom: '4px', fontWeight: 500 }}>Tvoj odgovor:</div>
                <div style={{ fontSize: '12px', color: 'rgba(245,240,232,.7)', fontStyle: 'italic' }}>{r.odgovor}</div>
              </div>
            )}
            {recenzijaOdgovorId === r.id ? (
              <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <textarea
                  placeholder="Napiši odgovor..."
                  value={recenzijaOdgovorText}
                  onChange={(e) => setRecenzijaOdgovorText(e.target.value)}
                  rows={3}
                  style={{ width: '100%', background: '#1a1a1a', border: '0.5px solid rgba(212,175,55,.2)', borderRadius: '8px', padding: '10px 12px', fontSize: '13px', color: text, resize: 'vertical' }}
                />
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="button" style={btnGold} onClick={() => void sendOdgovor(r.id)}>
                    Pošalji
                  </button>
                  <button
                    type="button"
                    style={btnOutline}
                    onClick={() => {
                      setRecenzijaOdgovorId(null)
                      setRecenzijaOdgovorText('')
                    }}
                  >
                    Odustani
                  </button>
                </div>
              </div>
            ) : !r.odgovor && (
              <button type="button" style={{ ...btnOutline, marginTop: '10px', fontSize: '12px' }} onClick={() => setRecenzijaOdgovorId(r.id)}>
                Odgovori
              </button>
            )}
          </div>
        ))
      )}
    </div>
  )
}
