'use client'

import React from 'react'
import Link from 'next/link'
import { isTerminOtkazan, isTerminPotvrdjen } from '@/lib/termin-status'
import { formatDatumVrijemeBelgrad } from '@/lib/termin-belgrade-vreme'
import { formatEmployeeScheduleBadges } from '@/lib/zaposleni-schedule'
import BlacklistAppealCard from '@/components/blacklist-appeal-card'
import type {
  ClientNotification,
  ClientSummary,
  Lojalnost,
  Salon,
  TerminPregled,
  Usluga,
  Zaposleni,
} from '../types'

interface ClientProfileViewProps {
  podaciAnchorRef: React.RefObject<HTMLDivElement | null>
  klijentUlogovan: boolean
  kupacReturnEnc: string
  gold: string
  goldBorder: string
  bgSekundarna: string
  salon: Salon
  lojalnost: Lojalnost | null
  loyaltyStepPercent: number
  loyaltyRewardLabel: string
  clientSummary: ClientSummary | null
  summaryLoading: boolean
  clientMeError: string
  profilUredi: boolean
  setProfilUredi: (v: boolean) => void
  profilEdit: { ime: string; telefon: string; email: string }
  setProfilEdit: (v: { ime: string; telefon: string; email: string }) => void
  profilSnimiLoading: boolean
  profilGreska: string
  profilPoruka: string
  otvoriUredjivanjeProfila: () => void
  snimiProfilKupca: () => Promise<void>
  ucitajClientSummary: (opts?: { silent?: boolean }) => Promise<void>
  pushSubscribed: boolean
  setPushSubscribed: (v: boolean) => void
  obavestenja: ClientNotification[]
  prikazanaObavestenja: ClientNotification[]
  neprocitaneObavestenja: number
  prikaziSvaObavestenja: boolean
  setPrikaziSvaObavestenja: React.Dispatch<React.SetStateAction<boolean>>
  oznaciObavestenjeProcitano: (id: string) => Promise<void>
  terminAkcijaPoruka: string
  terminAkcijaGreska: string
  terminEdit: {
    id: string
    datum: string
    vrijeme: string
    usluga_id: string
    zaposleni_id: string
    napomena: string
  } | null
  setTerminEdit: React.Dispatch<
    React.SetStateAction<{
      id: string
      datum: string
      vrijeme: string
      usluga_id: string
      zaposleni_id: string
      napomena: string
    } | null>
  >
  terminEditLoading: boolean
  terminCancelLoading: string | null
  usluge: Usluga[]
  aktivniZaposleni: Zaposleni[]
  snimiTerminIzmenu: () => Promise<void>
  otvoriTerminZaEdit: (termin: TerminPregled) => void
  otkaziTermin: (terminId: string) => Promise<void>
  otvoriZakazivanjePicker: () => void
  uslugeAnchorRef: React.RefObject<HTMLDivElement | null>
  renderEmployeeAvatar: (z: Pick<Zaposleni, 'ime' | 'foto_url'>, size?: number) => React.ReactNode
}

export default function ClientProfileView({
  podaciAnchorRef,
  klijentUlogovan,
  kupacReturnEnc,
  gold,
  goldBorder,
  bgSekundarna,
  salon,
  lojalnost,
  loyaltyStepPercent,
  loyaltyRewardLabel,
  clientSummary,
  summaryLoading,
  clientMeError,
  profilUredi,
  setProfilUredi,
  profilEdit,
  setProfilEdit,
  profilSnimiLoading,
  profilGreska,
  profilPoruka,
  otvoriUredjivanjeProfila,
  snimiProfilKupca,
  ucitajClientSummary,
  pushSubscribed,
  setPushSubscribed,
  obavestenja,
  prikazanaObavestenja,
  neprocitaneObavestenja,
  prikaziSvaObavestenja,
  setPrikaziSvaObavestenja,
  oznaciObavestenjeProcitano,
  terminAkcijaPoruka,
  terminAkcijaGreska,
  terminEdit,
  setTerminEdit,
  terminEditLoading,
  terminCancelLoading,
  usluge,
  aktivniZaposleni,
  snimiTerminIzmenu,
  otvoriTerminZaEdit,
  otkaziTermin,
  otvoriZakazivanjePicker,
  uslugeAnchorRef,
  renderEmployeeAvatar,
}: ClientProfileViewProps) {
  const [nowMs, setNowMs] = React.useState(() => Date.now())
  const [pushToggleLoading, setPushToggleLoading] = React.useState(false)
  const [pushFeedback, setPushFeedback] = React.useState<{ ok: boolean; text: string } | null>(null)

  React.useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000)
    return () => window.clearInterval(id)
  }, [])

  return (
    <div ref={podaciAnchorRef} id="salon-tvoji-podaci" style={{ marginTop: 28, scrollMarginTop: 88 }}>
      {!klijentUlogovan && (
        <div
          style={{
            marginBottom: 20,
            background: '#161616',
            border: `0.5px solid ${goldBorder}`,
            borderRadius: '18px',
            padding: '22px',
          }}
        >
          <h3 style={{ fontSize: '17px', fontWeight: 600, color: '#f5f0e8', marginBottom: '10px' }}>Tvoji podaci</h3>
          <p style={{ fontSize: '13px', color: 'rgba(245,240,232,.55)', lineHeight: 1.6, marginBottom: '16px' }}>
            Prijavite se ili registrujte kao kupac (zlatna ikonica profila u meniju) da biste videli podatke,
            obaveštenja o terminima i lojalnost za ovaj salon. Isti nalog možete koristiti i kod drugih salona; program
            lojalnosti i broj dolazaka uvek su vezani samo za salon u kom zakazujete.
          </p>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <Link
              href={`/kupac/registracija?next=${kupacReturnEnc}`}
              style={{
                flex: '1 1 140px',
                textAlign: 'center',
                background: `linear-gradient(135deg,${gold},#b8960c)`,
                color: '#0a0a0a',
                padding: '12px 16px',
                borderRadius: '10px',
                fontWeight: 600,
                fontSize: '13px',
                textDecoration: 'none',
              }}
            >
              Registracija
            </Link>
            <Link
              href={`/kupac/prijava?next=${kupacReturnEnc}`}
              style={{
                flex: '1 1 140px',
                textAlign: 'center',
                background: 'transparent',
                color: gold,
                border: `0.5px solid ${goldBorder}`,
                padding: '12px 16px',
                borderRadius: '10px',
                fontWeight: 600,
                fontSize: '13px',
                textDecoration: 'none',
              }}
            >
              Prijava
            </Link>
          </div>
        </div>
      )}

      {klijentUlogovan && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ background: '#161616', border: `0.5px solid ${goldBorder}`, borderRadius: '18px', padding: '22px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '17px', fontWeight: 600, color: '#f5f0e8' }}>Tvoji podaci</h3>
              {!profilUredi ? (
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    onClick={otvoriUredjivanjeProfila}
                    disabled={!clientSummary}
                    style={{
                      background: 'transparent',
                      color: gold,
                      border: `0.5px solid ${goldBorder}`,
                      padding: '8px 14px',
                      borderRadius: '10px',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: clientSummary ? 'pointer' : 'not-allowed',
                      opacity: clientSummary ? 1 : 0.5,
                    }}
                  >
                    Izmeni podatke
                  </button>
                  {clientMeError && !summaryLoading ? (
                    <button
                      type="button"
                      onClick={() => void ucitajClientSummary()}
                      style={{
                        background: 'rgba(212,175,55,.12)',
                        color: gold,
                        border: `0.5px solid ${goldBorder}`,
                        padding: '8px 14px',
                        borderRadius: '10px',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Ponovo učitaj profil
                    </button>
                  ) : null}
                </div>
              ) : (
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => void snimiProfilKupca()}
                    disabled={profilSnimiLoading}
                    style={{
                      background: `linear-gradient(135deg,${gold},#b8960c)`,
                      color: '#0a0a0a',
                      border: 'none',
                      padding: '8px 16px',
                      borderRadius: '10px',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: profilSnimiLoading ? 'wait' : 'pointer',
                      opacity: profilSnimiLoading ? 0.7 : 1,
                    }}
                  >
                    {profilSnimiLoading ? 'Čuvanje…' : 'Sačuvaj'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setProfilUredi(false)}
                    disabled={profilSnimiLoading}
                    style={{
                      background: 'transparent',
                      color: 'rgba(245,240,232,.65)',
                      border: '0.5px solid rgba(245,240,232,.2)',
                      padding: '8px 14px',
                      borderRadius: '10px',
                      fontSize: '12px',
                      cursor: 'pointer',
                    }}
                  >
                    Otkaži
                  </button>
                </div>
              )}
            </div>
            {clientSummary ? (
              profilUredi ? (
                <div style={{ display: 'grid', gap: '14px' }}>
                  <div>
                    <label style={{ fontSize: '11px', color: 'rgba(245,240,232,.45)', display: 'block', marginBottom: '6px' }}>IME I PREZIME</label>
                    <input
                      value={profilEdit.ime}
                      onChange={(e) => setProfilEdit({ ...profilEdit, ime: e.target.value })}
                      style={{ width: '100%', background: '#1a1a1a', border: '0.5px solid rgba(212,175,55,.25)', borderRadius: '12px', padding: '12px 14px', fontSize: '14px' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '11px', color: 'rgba(245,240,232,.45)', display: 'block', marginBottom: '6px' }}>TELEFON</label>
                    <input
                      value={profilEdit.telefon}
                      onChange={(e) => setProfilEdit({ ...profilEdit, telefon: e.target.value })}
                      style={{ width: '100%', background: '#1a1a1a', border: '0.5px solid rgba(212,175,55,.25)', borderRadius: '12px', padding: '12px 14px', fontSize: '14px' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '11px', color: 'rgba(245,240,232,.45)', display: 'block', marginBottom: '6px' }}>EMAIL</label>
                    <input
                      type="email"
                      value={profilEdit.email}
                      onChange={(e) => setProfilEdit({ ...profilEdit, email: e.target.value })}
                      style={{ width: '100%', background: '#1a1a1a', border: '0.5px solid rgba(212,175,55,.25)', borderRadius: '12px', padding: '12px 14px', fontSize: '14px' }}
                    />
                  </div>
                </div>
              ) : (
                <div style={{ display: 'grid', gap: '12px' }}>
                  {[
                    { label: 'Ime', v: clientSummary.client.ime },
                    { label: 'Telefon', v: clientSummary.client.telefon },
                    { label: 'Email', v: clientSummary.client.email || '—' },
                  ].map((row) => (
                    <div
                      key={row.label}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '12px 14px',
                        background: '#141414',
                        borderRadius: '12px',
                        border: '0.5px solid rgba(255,255,255,.06)',
                      }}
                    >
                      <span style={{ fontSize: '12px', color: 'rgba(245,240,232,.45)' }}>{row.label}</span>
                      <span style={{ fontSize: '14px', color: '#f5f0e8', fontWeight: 500, textAlign: 'right', maxWidth: '62%', wordBreak: 'break-word' }}>{row.v}</span>
                    </div>
                  ))}
                </div>
              )
            ) : clientMeError ? (
              <div style={{ fontSize: '13px', color: 'rgba(245,240,232,.75)', lineHeight: 1.55 }}>
                <p style={{ marginBottom: '12px', color: '#ff8a8a' }}>{clientMeError}</p>
                {(clientMeError.includes('povezan') ||
                  clientMeError.includes('nije') ||
                  clientMeError.includes('telefona') ||
                  clientMeError.includes('profil')) && (
                  <p style={{ marginBottom: '12px', color: 'rgba(245,240,232,.55)' }}>
                    Ako ste se tek prijavili, proverite da li su ime i telefon sačuvani u profilu kupca (meni profila), pa pokušajte ponovo.
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => void ucitajClientSummary()}
                  style={{
                    background: `linear-gradient(135deg,${gold},#b8960c)`,
                    color: '#0a0a0a',
                    border: 'none',
                    padding: '10px 16px',
                    borderRadius: '10px',
                    fontWeight: 600,
                    fontSize: '13px',
                    cursor: 'pointer',
                  }}
                >
                  Pokušaj ponovo
                </button>
              </div>
            ) : (
              <p style={{ fontSize: '13px', color: 'rgba(245,240,232,.55)' }}>Učitavanje profila…</p>
            )}
            {profilGreska && (
              <div style={{ marginTop: '12px', padding: '10px 12px', borderRadius: '10px', background: 'rgba(220,50,50,.1)', border: '0.5px solid rgba(220,50,50,.3)', color: '#ff8a8a', fontSize: '12px' }}>
                {profilGreska}
              </div>
            )}
            {profilPoruka && !profilUredi && (
              <div style={{ marginTop: '12px', padding: '10px 12px', borderRadius: '10px', background: 'rgba(50,200,100,.1)', border: '0.5px solid rgba(50,200,100,.25)', color: '#7ddf9a', fontSize: '12px' }}>
                {profilPoruka}
              </div>
            )}
          </div>

          <div style={{ background: '#161616', border: `0.5px solid ${goldBorder}`, borderRadius: '18px', padding: '22px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
              <div>
                <h3 style={{ fontSize: '15px', fontWeight: 500, color: '#f5f0e8', marginBottom: '4px' }}>Push obavještenja</h3>
                <p style={{ fontSize: '12px', color: 'rgba(245,240,232,.5)', lineHeight: 1.5 }}>
                  Primajte obavještenja direktno u pregledniku (potvrda termina, podsjetnik 24h i 1h prije termina)
                </p>
              </div>
              <button
                type="button"
                disabled={pushToggleLoading}
                onClick={async () => {
                  setPushFeedback(null)
                  setPushToggleLoading(true)
                  try {
                    const { registerServiceWorker, enablePushNotifications, unsubscribeFromPush } = await import('@/lib/web-push/client')
                    const { supabase } = await import('@/lib/supabase')
                    const session = await supabase.auth.getSession()
                    const token = session.data.session?.access_token
                    if (!token) {
                      setPushFeedback({ ok: false, text: 'Prijavite se ponovo da biste promijenili push obavještenja.' })
                      return
                    }
                    if (pushSubscribed) {
                      const reg = await registerServiceWorker()
                      if (reg) await unsubscribeFromPush(reg, token)
                      setPushSubscribed(false)
                      setPushFeedback({ ok: true, text: 'Push obavještenja su isključena na ovom uređaju.' })
                    } else {
                      const res = await enablePushNotifications(token)
                      if (res.ok) {
                        setPushSubscribed(true)
                        setPushFeedback({ ok: true, text: 'Push obavještenja su aktivna za potvrde i podsjetnike (24h i 1h).' })
                      } else {
                        setPushFeedback({ ok: false, text: res.error || 'Aktivacija push obavještenja nije uspjela.' })
                      }
                    }
                  } catch (e) {
                    console.error('[push] greška:', e)
                    setPushFeedback({ ok: false, text: 'Došlo je do greške pri podešavanju obavještenja.' })
                  } finally {
                    setPushToggleLoading(false)
                  }
                }}
                style={{
                  flexShrink: 0,
                  background: pushSubscribed ? 'rgba(50,200,100,.15)' : 'transparent',
                  color: pushSubscribed ? '#4caf81' : gold,
                  border: pushSubscribed ? '0.5px solid rgba(50,200,100,.3)' : `0.5px solid ${goldBorder}`,
                  padding: '10px 18px',
                  borderRadius: '10px',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: pushToggleLoading ? 'wait' : 'pointer',
                  opacity: pushToggleLoading ? 0.7 : 1,
                }}
              >
                {pushToggleLoading ? 'Sačekajte…' : pushSubscribed ? '✓ Omogućena' : 'Omogući'}
              </button>
            </div>
            {pushFeedback && (
              <div
                style={{
                  marginTop: '12px',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: pushFeedback.ok ? 'rgba(50,200,100,.1)' : 'rgba(220,50,50,.1)',
                  border: pushFeedback.ok ? '0.5px solid rgba(50,200,100,.25)' : '0.5px solid rgba(220,50,50,.3)',
                  color: pushFeedback.ok ? '#7ddf9a' : '#ff8a8a',
                  fontSize: '12px',
                }}
              >
                {pushFeedback.text}
              </div>
            )}
          </div>

          {clientSummary && obavestenja.length > 0 && (
            <div style={{ background: '#161616', border: `0.5px solid ${goldBorder}`, borderRadius: '18px', padding: '22px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
                <h3 style={{ fontSize: '17px', fontWeight: 600, color: '#f5f0e8' }}>🔔 Obaveštenja</h3>
                {neprocitaneObavestenja > 0 ? (
                  <span style={{ fontSize: '11px', color: gold, border: `0.5px solid ${goldBorder}`, padding: '4px 10px', borderRadius: '20px' }}>
                    {neprocitaneObavestenja} nepročitanih
                  </span>
                ) : null}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {prikazanaObavestenja.map((n) => (
                  <div
                    key={n.id}
                    style={{
                      padding: '14px',
                      borderRadius: '14px',
                      background: n.read_at ? '#121212' : 'rgba(212,175,55,.08)',
                      border: `0.5px solid ${n.read_at ? 'rgba(255,255,255,.06)' : goldBorder}`,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap' }}>
                      <div style={{ flex: '1 1 200px' }}>
                        <div style={{ fontSize: '14px', fontWeight: 600, color: '#f5f0e8', marginBottom: '4px' }}>{n.title}</div>
                        <div style={{ fontSize: '13px', color: 'rgba(245,240,232,.65)', lineHeight: 1.5 }}>{n.body}</div>
                        <div style={{ fontSize: '11px', color: 'rgba(245,240,232,.35)', marginTop: '8px' }}>
                          {new Date(n.created_at).toLocaleString('sr')}
                        </div>
                      </div>
                      {!n.read_at ? (
                        <button
                          type="button"
                          onClick={() => void oznaciObavestenjeProcitano(n.id)}
                          style={{
                            flexShrink: 0,
                            background: 'transparent',
                            color: gold,
                            border: `0.5px solid ${goldBorder}`,
                            padding: '6px 10px',
                            borderRadius: '8px',
                            fontSize: '11px',
                            cursor: 'pointer',
                          }}
                        >
                          Označi kao pročitano
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
              {obavestenja.length > 3 ? (
                <button
                  type="button"
                  onClick={() => setPrikaziSvaObavestenja((v) => !v)}
                  style={{
                    width: '100%',
                    marginTop: '12px',
                    background: 'transparent',
                    color: gold,
                    border: `0.5px solid ${goldBorder}`,
                    padding: '10px 12px',
                    borderRadius: '10px',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {prikaziSvaObavestenja ? 'Prikaži samo najnovija obaveštenja' : `Prikaži ceo istorijat (${obavestenja.length})`}
                </button>
              ) : null}
            </div>
          )}

          <div style={{ background: '#161616', border: `0.5px solid ${goldBorder}`, borderRadius: '18px', padding: '22px' }}>
            <h3 style={{ fontSize: '17px', fontWeight: 600, marginBottom: '14px', color: '#f5f0e8' }}>Pregled</h3>
            {clientSummary ? (
              <>
                {clientSummary.booking_blocked ? (
                  <BlacklistAppealCard
                    blacklistStatus={
                      clientSummary.blacklist_status ?? {
                        blocked: true,
                        nivo: 1,
                        razlog: 'Kršenje pravila otkazivanja ili nedolazak',
                      }
                    }
                    latestAppeal={clientSummary.latest_appeal ?? null}
                    gold={gold}
                    goldBorder={goldBorder}
                    onAppealSubmitted={() => {
                      void ucitajClientSummary({ silent: true })
                    }}
                  />
                ) : null}
                {terminAkcijaPoruka ? (
                  <div
                    style={{
                      marginBottom: '12px',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      background: 'rgba(50,200,100,.08)',
                      border: '0.5px solid rgba(50,200,100,.25)',
                      fontSize: '12px',
                      color: '#9de0b4',
                    }}
                  >
                    {terminAkcijaPoruka}
                  </div>
                ) : null}
                {terminAkcijaGreska ? (
                  <div
                    style={{
                      marginBottom: '12px',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      background: 'rgba(220,50,50,.1)',
                      border: '0.5px solid rgba(220,50,50,.3)',
                      fontSize: '12px',
                      color: '#ff6b6b',
                    }}
                  >
                    {terminAkcijaGreska}
                  </div>
                ) : null}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: '10px', marginBottom: '14px' }}>
                  <div style={{ background: '#1a1a1a', border: `0.5px solid ${goldBorder}`, borderRadius: '12px', padding: '12px' }}>
                    <div style={{ fontSize: '11px', color: 'rgba(245,240,232,.45)' }}>Ukupno termina</div>
                    <div style={{ fontSize: '22px', color: gold }}>{clientSummary.stats.ukupnoTermina}</div>
                  </div>
                  <div style={{ background: '#1a1a1a', border: `0.5px solid ${goldBorder}`, borderRadius: '12px', padding: '12px' }}>
                    <div style={{ fontSize: '11px', color: 'rgba(245,240,232,.45)' }}>Potvrđeni</div>
                    <div style={{ fontSize: '22px', color: '#4caf81' }}>{clientSummary.stats.potvrdjeni}</div>
                  </div>
                  <div style={{ background: '#1a1a1a', border: `0.5px solid ${goldBorder}`, borderRadius: '12px', padding: '12px' }}>
                    <div style={{ fontSize: '11px', color: 'rgba(245,240,232,.45)' }}>Lojalnost (ovaj salon)</div>
                    <div style={{ fontSize: '22px', color: gold }}>{clientSummary.loyalty.progress_percent}%</div>
                  </div>
                </div>
                <div style={{ marginBottom: '14px', fontSize: '13px', color: 'rgba(245,240,232,.7)', lineHeight: 1.55 }}>
                  Posete: {clientSummary.loyalty.visits_count} · Nagrada: {clientSummary.loyalty.reward_ready ? 'spremna' : 'nije spremna'}
                  {lojalnost?.aktivan ? (
                    <span>
                      {' '}· Svaki dolazak dodaje oko {loyaltyStepPercent}% do nagrade ({loyaltyRewardLabel} na svaki {lojalnost.svaki_koji}. dolazak).
                    </span>
                  ) : null}
                </div>
                {lojalnost?.aktivan ? (
                  <div style={{ height: 8, background: 'rgba(255,255,255,.08)', borderRadius: 8, overflow: 'hidden', marginBottom: '14px' }}>
                    <div style={{ width: `${clientSummary.loyalty.progress_percent}%`, height: '100%', background: `linear-gradient(90deg,${gold},#f5e17a)` }} />
                  </div>
                ) : null}
                <p style={{ marginBottom: '14px', fontSize: '11px', color: 'rgba(245,240,232,.38)', lineHeight: 1.5 }}>
                  Napredak važi samo za {salon?.naziv ?? 'ovaj salon'}. Kod drugog salona imate poseban brojač, iako je nalog isti.
                </p>
                <div style={{ marginBottom: '10px', fontSize: '13px', fontWeight: 500, color: 'rgba(245,240,232,.85)' }}>Moji termini</div>
                {terminEdit ? (
                  <div
                    style={{
                      marginBottom: '14px',
                      padding: '14px',
                      borderRadius: '12px',
                      border: `0.5px solid ${goldBorder}`,
                      background: bgSekundarna,
                    }}
                  >
                    <div style={{ fontSize: '13px', fontWeight: 600, color: '#f5f0e8', marginBottom: '10px' }}>Izmena termina</div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '10px' }}>
                      <div>
                        <label style={{ fontSize: '10px', color: 'rgba(245,240,232,.45)', display: 'block', marginBottom: '4px' }}>DATUM</label>
                        <input
                          type="date"
                          value={terminEdit.datum}
                          min={new Date().toISOString().split('T')[0]}
                          onChange={(e) => setTerminEdit({ ...terminEdit, datum: e.target.value })}
                          style={{
                            width: '100%',
                            padding: '8px 10px',
                            borderRadius: '8px',
                            border: `0.5px solid ${goldBorder}`,
                            background: '#1a1a1a',
                            color: '#f5f0e8',
                            fontSize: '13px',
                          }}
                        />
                      </div>
                      <div>
                        <label style={{ fontSize: '10px', color: 'rgba(245,240,232,.45)', display: 'block', marginBottom: '4px' }}>VREME</label>
                        <input
                          type="time"
                          value={terminEdit.vrijeme}
                          onChange={(e) => setTerminEdit({ ...terminEdit, vrijeme: e.target.value })}
                          style={{
                            width: '100%',
                            padding: '8px 10px',
                            borderRadius: '8px',
                            border: `0.5px solid ${goldBorder}`,
                            background: '#1a1a1a',
                            color: '#f5f0e8',
                            fontSize: '13px',
                          }}
                        />
                      </div>
                    </div>
                    <div style={{ marginBottom: '10px' }}>
                      <label style={{ fontSize: '10px', color: 'rgba(245,240,232,.45)', display: 'block', marginBottom: '4px' }}>USLUGA</label>
                      <select
                        value={terminEdit.usluga_id}
                        onChange={(e) => setTerminEdit({ ...terminEdit, usluga_id: e.target.value })}
                        style={{
                          width: '100%',
                          padding: '8px 10px',
                          borderRadius: '8px',
                          border: `0.5px solid ${goldBorder}`,
                          background: '#1a1a1a',
                          color: '#f5f0e8',
                          fontSize: '13px',
                        }}
                      >
                        <option value="">—</option>
                        {usluge.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.naziv}
                          </option>
                        ))}
                      </select>
                    </div>
                    {aktivniZaposleni.length > 0 ? (
                      <div style={{ marginBottom: '10px' }}>
                        <label style={{ fontSize: '10px', color: 'rgba(245,240,232,.45)', display: 'block', marginBottom: '4px' }}>ZAPOSLENI</label>
                        <select
                          value={terminEdit.zaposleni_id}
                          onChange={(e) => setTerminEdit({ ...terminEdit, zaposleni_id: e.target.value })}
                          style={{
                            width: '100%',
                            padding: '8px 10px',
                            borderRadius: '8px',
                            border: `0.5px solid ${goldBorder}`,
                            background: '#1a1a1a',
                            color: '#f5f0e8',
                            fontSize: '13px',
                          }}
                        >
                          <option value="">Bez izbora</option>
                          {aktivniZaposleni.map((z) => {
                            const sched = formatEmployeeScheduleBadges(z)
                            return (
                              <option key={z.id} value={z.id}>
                                {z.ime}{z.uloga ? ` - ${z.uloga}` : ''}{sched.length > 0 ? ` (${sched.join(', ')})` : ''}
                              </option>
                            )
                          })}
                        </select>
                        {(() => {
                          const selectedEmp = aktivniZaposleni.find((z) => z.id === terminEdit.zaposleni_id)
                          const badges = selectedEmp ? formatEmployeeScheduleBadges(selectedEmp) : []
                          if (badges.length === 0) return null
                          return (
                            <div style={{ fontSize: '11px', color: 'rgba(212,175,55,.85)', marginTop: '5px' }}>
                              {badges.join(' · ')}
                            </div>
                          )
                        })()}
                      </div>
                    ) : null}
                    <div style={{ marginBottom: '12px' }}>
                      <label style={{ fontSize: '10px', color: 'rgba(245,240,232,.45)', display: 'block', marginBottom: '4px' }}>NAPOMENA</label>
                      <textarea
                        value={terminEdit.napomena}
                        onChange={(e) => setTerminEdit({ ...terminEdit, napomena: e.target.value })}
                        rows={2}
                        style={{
                          width: '100%',
                          padding: '8px 10px',
                          borderRadius: '8px',
                          border: `0.5px solid ${goldBorder}`,
                          background: '#1a1a1a',
                          color: '#f5f0e8',
                          fontSize: '13px',
                          resize: 'none',
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        disabled={terminEditLoading}
                        onClick={() => void snimiTerminIzmenu()}
                        style={{
                          background: `linear-gradient(135deg,${gold},#b8960c)`,
                          color: '#0a0a0a',
                          border: 'none',
                          padding: '8px 14px',
                          borderRadius: '8px',
                          fontWeight: 600,
                          fontSize: '12px',
                          cursor: 'pointer',
                          opacity: terminEditLoading ? 0.6 : 1,
                        }}
                      >
                        {terminEditLoading ? 'Čuvanje…' : 'Sačuvaj'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setTerminEdit(null)}
                        style={{
                          background: 'transparent',
                          color: 'rgba(245,240,232,.65)',
                          border: '0.5px solid rgba(245,240,232,.2)',
                          padding: '8px 14px',
                          borderRadius: '8px',
                          fontSize: '12px',
                          cursor: 'pointer',
                        }}
                      >
                        Odustani
                      </button>
                    </div>
                  </div>
                ) : null}
                {clientSummary.appointments.length === 0 ? (
                  <p style={{ fontSize: '12px', color: 'rgba(245,240,232,.45)' }}>Još nema zakazanih termina.</p>
                ) : (
                  clientSummary.appointments.map((termin) => {
                    const uBuducnosti = new Date(termin.datum_vrijeme).getTime() > nowMs
                    const mozeUpravljati =
                      uBuducnosti && !isTerminOtkazan(termin.status) && !clientSummary.booking_blocked
                    const statusBoja =
                      isTerminPotvrdjen(termin.status)
                        ? '#4caf81'
                        : isTerminOtkazan(termin.status)
                          ? '#e07a7a'
                          : gold
                    return (
                      <div
                        key={termin.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          gap: '10px',
                          padding: '10px 0',
                          borderBottom: '0.5px solid rgba(255,255,255,.06)',
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ flex: '1 1 160px' }}>
                          <div style={{ fontSize: '12px', color: 'rgba(245,240,232,.85)' }}>
                            {formatDatumVrijemeBelgrad(termin.datum_vrijeme)}
                          </div>
                          <div style={{ fontSize: '11px', color: 'rgba(245,240,232,.45)', marginTop: '2px' }}>
                            {termin.usluge?.naziv || 'Usluga'}
                          </div>
                          {(termin.zaposleni?.ime || termin.zaposleni_id) ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'rgba(245,240,232,.38)', marginTop: '4px' }}>
                              {renderEmployeeAvatar(
                                {
                                  ime: termin.zaposleni?.ime || aktivniZaposleni.find((z) => z.id === termin.zaposleni_id)?.ime || 'Zaposleni',
                                  foto_url: termin.zaposleni?.foto_url || aktivniZaposleni.find((z) => z.id === termin.zaposleni_id)?.foto_url || null,
                                },
                                22,
                              )}
                              <span>Kod: {termin.zaposleni?.ime || aktivniZaposleni.find((z) => z.id === termin.zaposleni_id)?.ime || 'zaposleni'}</span>
                            </div>
                          ) : null}
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px' }}>
                          <span style={{ fontSize: '11px', color: statusBoja }}>{termin.status}</span>
                          {mozeUpravljati ? (
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                              <button
                                type="button"
                                onClick={() => otvoriTerminZaEdit(termin)}
                                style={{
                                  background: 'transparent',
                                  color: gold,
                                  border: `0.5px solid ${goldBorder}`,
                                  padding: '4px 10px',
                                  borderRadius: '8px',
                                  fontSize: '11px',
                                  cursor: 'pointer',
                                }}
                              >
                                Izmeni
                              </button>
                              <button
                                type="button"
                                disabled={terminCancelLoading === termin.id}
                                onClick={() => void otkaziTermin(termin.id)}
                                style={{
                                  background: 'transparent',
                                  color: '#e07a7a',
                                  border: '0.5px solid rgba(220,100,100,.35)',
                                  padding: '4px 10px',
                                  borderRadius: '8px',
                                  fontSize: '11px',
                                  cursor: 'pointer',
                                  opacity: terminCancelLoading === termin.id ? 0.5 : 1,
                                }}
                              >
                                {terminCancelLoading === termin.id ? '…' : 'Otkaži'}
                              </button>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    )
                  })
                )}
                <button
                  type="button"
                  disabled={Boolean(clientSummary.booking_blocked)}
                  onClick={() => {
                    otvoriZakazivanjePicker()
                    window.requestAnimationFrame(() => {
                      window.requestAnimationFrame(() => {
                        uslugeAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                      })
                    })
                  }}
                  style={{
                    marginTop: '16px',
                    width: '100%',
                    background: clientSummary.booking_blocked
                      ? 'rgba(245,240,232,.12)'
                      : `linear-gradient(135deg,${gold},#b8960c)`,
                    color: clientSummary.booking_blocked ? 'rgba(245,240,232,.35)' : '#0a0a0a',
                    border: 'none',
                    padding: '12px 16px',
                    borderRadius: '12px',
                    fontWeight: 600,
                    fontSize: '14px',
                    cursor: clientSummary.booking_blocked ? 'not-allowed' : 'pointer',
                  }}
                >
                  Zakaži novi termin
                </button>
              </>
            ) : (
              <p style={{ fontSize: '13px', color: 'rgba(245,240,232,.55)' }}>Učitavanje…</p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
