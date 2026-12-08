'use client'

import React from 'react'
import { getPublicSiteBase } from '@/lib/public-site-url'
import type { DashboardStyles } from '../types'

interface StranicaTabProps {
  styles: DashboardStyles
  resolvedSlug: string
  qrLoading: boolean
  qrError: string
  qrDataUrl: string
  qrSvg: string
  preuzmiQrPng: () => void
  preuzmiQrSvg: () => void
}

export default function StranicaTab({
  styles,
  resolvedSlug,
  qrLoading,
  qrError,
  qrDataUrl,
  qrSvg,
  preuzmiQrPng,
  preuzmiQrSvg,
}: StranicaTabProps) {
  const { gold, goldFaint, goldBorder, muted, text, cardStyle, btnGold, btnOutline } = styles

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={cardStyle}>
        <h3 style={{ fontSize: '15px', fontWeight: 500, color: text, marginBottom: '16px' }}>Tvoja landing page</h3>
        <div style={{ background: goldFaint, border: `0.5px solid ${goldBorder}`, borderRadius: '12px', padding: '16px', marginBottom: '16px' }}>
          <div style={{ fontSize: '11px', color: muted, marginBottom: '6px' }}>TVOJ LINK</div>
          <div style={{ fontSize: '15px', color: gold, fontWeight: 500, wordBreak: 'break-all' }}>
            {getPublicSiteBase() || '…'}/salon/{resolvedSlug}
          </div>
          {!process.env.NEXT_PUBLIC_SITE_URL?.trim() && typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') ? (
            <p style={{ fontSize: 11, color: 'rgba(245,240,232,.35)', marginTop: 8, lineHeight: 1.45 }}>
              Lokalni prikaz: QR i kopirani link koriste localhost. Za produkciju dodaj u Vercel (ili .env.local) varijablu{' '}
              <code style={{ color: gold }}>NEXT_PUBLIC_SITE_URL</code> punim URL-om salona (npr. https://app.vercel.app).
            </p>
          ) : null}
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            style={btnGold}
            disabled={!resolvedSlug}
            onClick={() => navigator.clipboard.writeText(`${getPublicSiteBase()}/salon/${resolvedSlug}`)}
          >
            Kopiraj link
          </button>
          <a
            href={`/salon/${resolvedSlug}`}
            target="_blank"
            rel="noreferrer"
            style={{
              ...btnOutline,
              textDecoration: 'none',
              display: 'inline-block',
              pointerEvents: resolvedSlug ? 'auto' : 'none',
              opacity: resolvedSlug ? 1 : 0.5,
            }}
          >
            Otvori stranicu →
          </a>
        </div>
      </div>
      <div style={cardStyle}>
        <h3 style={{ fontSize: '15px', fontWeight: 500, color: text, marginBottom: '16px' }}>QR kod</h3>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '24px', flexWrap: 'wrap' }}>
          <div
            style={{
              width: 132,
              height: 132,
              flexShrink: 0,
              background: '#fff',
              borderRadius: 12,
              padding: 6,
              border: `0.5px solid ${goldBorder}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {qrLoading ? (
              <span style={{ fontSize: 12, color: muted }}>Generisanje…</span>
            ) : qrError ? (
              <span style={{ fontSize: 11, color: '#ff8a8a', textAlign: 'center', padding: 4 }}>{qrError}</span>
            ) : qrDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- generisan QR kao data URL
              <img src={qrDataUrl} alt={`QR kod za ${resolvedSlug}`} width={120} height={120} style={{ display: 'block' }} />
            ) : (
              <span style={{ fontSize: 12, color: muted }}>Nema sluga</span>
            )}
          </div>
          <div style={{ minWidth: 0, flex: '1 1 200px' }}>
            <p style={{ fontSize: '13px', color: muted, lineHeight: 1.7, marginBottom: '14px' }}>
              Odštampaj QR kod i postavi ga u salon.
              <br />
              Klijenti skeniranjem dolaze na tvoju stranicu (isti link kao gore).
            </p>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button type="button" style={btnGold} disabled={!qrDataUrl || qrLoading} onClick={preuzmiQrPng}>
                Preuzmi PNG
              </button>
              <button type="button" style={btnOutline} disabled={!qrSvg || qrLoading} onClick={preuzmiQrSvg}>
                Preuzmi SVG
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
