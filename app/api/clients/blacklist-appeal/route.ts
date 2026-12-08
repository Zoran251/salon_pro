import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getPublicSupabaseEnv } from '@/lib/env-supabase'
import { getServerSupabaseClient, hasServiceRoleKey } from '@/lib/server-supabase'
import { rateLimitByIp } from '@/lib/rate-limit'
import { sendSalonAdminEmail } from '@/lib/email/salon-admin-notify'
import {
  fetchLatestAppeal,
  formatBlacklistLevelLabel,
  formatBlacklistReasonLabel,
  normalizeBlacklistLevel,
  resolveActiveBlacklistStatus,
  verifyAppealToken,
} from '@/lib/blacklist'

function getBearerToken(request: Request): string | null {
  const authHeader = request.headers.get('authorization')
  if (!authHeader?.toLowerCase().startsWith('bearer ')) return null
  const token = authHeader.slice(7).trim()
  return token || null
}

function isMissingAppealTable(msg: string): boolean {
  return /crna_lista_zalbe|relation .* does not exist|schema cache/i.test(msg)
}

export async function GET(request: Request) {
  try {
    const { url, anonKey, ok } = getPublicSupabaseEnv()
    if (!ok) return NextResponse.json({ error: 'Server nije konfigurisan.' }, { status: 500 })
    if (!hasServiceRoleKey()) {
      return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_SECRET nije postavljen.' }, { status: 503 })
    }

    const token = getBearerToken(request)
    if (!token) {
      return NextResponse.json({ error: 'Autentifikacija je obavezna.' }, { status: 401 })
    }

    const anonClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data: userData, error: userErr } = await anonClient.auth.getUser(token)
    if (userErr || !userData.user) {
      return NextResponse.json({ error: 'Nevažeća sesija.' }, { status: 401 })
    }

    const srv = getServerSupabaseClient()
    if (!srv) return NextResponse.json({ error: 'Server nije konfigurisan.' }, { status: 500 })

    const blStatus = await resolveActiveBlacklistStatus(srv, { authUserId: userData.user.id })
    const latestAppeal = await fetchLatestAppeal(srv, {
      blacklistId: blStatus.blacklist_id,
      authUserId: userData.user.id,
      telefon: blStatus.telefon,
    })

    return NextResponse.json({
      blacklist_status: blStatus,
      latest_appeal: latestAppeal,
    })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Greška servera.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const rl = rateLimitByIp(request, 'blacklist-appeal', { maxRequests: 10, windowMs: 60_000 })
    if (!rl.ok) {
      return NextResponse.json({ error: 'Previše zahtjeva. Pokušajte ponovo za minut.' }, { status: 429 })
    }

    if (!hasServiceRoleKey()) {
      return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_SECRET nije postavljen na serveru.' }, { status: 503 })
    }
    const srv = getServerSupabaseClient()
    if (!srv) return NextResponse.json({ error: 'Server nije konfigurisan.' }, { status: 500 })

    const body = (await request.json()) as {
      razlog_zalbe?: string
      appeal_token?: string
    }

    const razlogZalbe = typeof body.razlog_zalbe === 'string' ? body.razlog_zalbe.trim() : ''
    if (razlogZalbe.length < 10) {
      return NextResponse.json(
        { error: 'Molimo opišite razlog žalbe u najmanje 10 karaktera.' },
        { status: 400 },
      )
    }
    if (razlogZalbe.length > 2000) {
      return NextResponse.json(
        { error: 'Tekst žalbe može imati najviše 2000 karaktera.' },
        { status: 400 },
      )
    }

    let authUserId: string | null = null
    let userEmail: string | null = null
    let tokenTelefon: string | null = null

    const bearer = getBearerToken(request)
    if (bearer) {
      const { url, anonKey, ok } = getPublicSupabaseEnv()
      if (!ok) return NextResponse.json({ error: 'Server nije konfigurisan.' }, { status: 500 })
      const anonClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } })
      const { data: userData, error: userErr } = await anonClient.auth.getUser(bearer)
      if (userErr || !userData.user) {
        return NextResponse.json({ error: 'Sesija je istekla. Prijavite se ponovo.' }, { status: 401 })
      }
      authUserId = userData.user.id
      userEmail = userData.user.email || null
    } else if (body.appeal_token) {
      const verified = verifyAppealToken(body.appeal_token)
      if (!verified) {
        return NextResponse.json(
          { error: 'Token za žalbu je istekao ili nije važeći. Pokušajte prijavu ponovo.' },
          { status: 401 },
        )
      }
      authUserId = verified.uid ?? null
      userEmail = verified.email ?? null
      tokenTelefon = verified.telefon
    } else {
      return NextResponse.json(
        { error: 'Za podnošenje žalbe potrebna je prijava ili validan token blokade.' },
        { status: 401 },
      )
    }

    const blStatus = await resolveActiveBlacklistStatus(srv, {
      authUserId,
      telefon: tokenTelefon,
    })

    if (!blStatus.blocked) {
      return NextResponse.json(
        { error: 'Vaš nalog trenutno nema aktivnu blokadu.' },
        { status: 400 },
      )
    }

    const telefon = blStatus.telefon || tokenTelefon || ''
    if (!telefon) {
      return NextResponse.json(
        { error: 'Nedostaje broj telefona povezan sa blokadom.' },
        { status: 400 },
      )
    }

    // Provjeri postoji li već žalba na čekanju
    let pendingQuery = srv
      .from('crna_lista_zalbe')
      .select('id, status')
      .eq('status', 'na_cekanju')
      .limit(1)

    if (blStatus.blacklist_id) {
      pendingQuery = pendingQuery.eq('blacklist_id', blStatus.blacklist_id)
    } else if (authUserId) {
      pendingQuery = pendingQuery.eq('auth_user_id', authUserId)
    } else {
      pendingQuery = pendingQuery.eq('telefon', telefon)
    }

    const { data: existingPending, error: pendingErr } = await pendingQuery
    if (pendingErr) {
      if (isMissingAppealTable(pendingErr.message)) {
        return NextResponse.json(
          { error: 'Baza nije ažurirana: pokreni migraciju db/migrations/2026-08-26_gdpr_blacklist_levels_appeals.sql.' },
          { status: 503 },
        )
      }
      return NextResponse.json({ error: pendingErr.message }, { status: 500 })
    }

    if (existingPending && existingPending.length > 0) {
      return NextResponse.json(
        { error: 'Već imate aktivnu žalbu na čekanju. Administrator će je uskoro pregledati.' },
        { status: 409 },
      )
    }

    const nivo = normalizeBlacklistLevel(blStatus.nivo)
    const { data: inserted, error: insErr } = await srv
      .from('crna_lista_zalbe')
      .insert({
        blacklist_id: blStatus.blacklist_id ?? null,
        auth_user_id: authUserId,
        telefon,
        ime: blStatus.ime ?? null,
        email: userEmail,
        salon_id: blStatus.salon_id ?? null,
        nivo,
        razlog_blokade: blStatus.razlog ?? null,
        razlog_zalbe: razlogZalbe,
        status: 'na_cekanju',
      })
      .select('id, status, nivo, razlog_zalbe, admin_napomena, created_at, reviewed_at')
      .single()

    if (insErr) {
      if (isMissingAppealTable(insErr.message)) {
        return NextResponse.json(
          { error: 'Baza nije ažurirana: pokreni migraciju db/migrations/2026-08-26_gdpr_blacklist_levels_appeals.sql.' },
          { status: 503 },
        )
      }
      return NextResponse.json({ error: insErr.message }, { status: 500 })
    }

    // Pošalji email obavještenje adminu (best-effort)
    try {
      const emailBody = [
        'Nova žalba kupca na blokadu (crna lista):',
        '',
        `Kupac: ${blStatus.ime || 'Nepoznato'}`,
        `Telefon: ${telefon}`,
        ...(userEmail ? [`Email: ${userEmail}`] : []),
        `Nivo blokade: ${formatBlacklistLevelLabel(nivo)}`,
        `Razlog blokade: ${formatBlacklistReasonLabel(blStatus.razlog)}`,
        '',
        'Tekst žalbe:',
        razlogZalbe,
        '',
        'Pregledajte žalbu u Admin panelu (/admin → Žalbe).',
      ].join('\n')

      void sendSalonAdminEmail({
        subject: `SalonPro: nova žalba kupca (${formatBlacklistLevelLabel(nivo)})`,
        text: emailBody,
      }).catch((err) => {
        console.error('[blacklist-appeal] Admin email failed:', err)
      })
    } catch {
      // ignore email errors
    }

    return NextResponse.json({
      success: true,
      appeal: inserted,
      message: 'Žalba je uspješno poslata administratoru na provjeru.',
    })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Greška servera.' }, { status: 500 })
  }
}
