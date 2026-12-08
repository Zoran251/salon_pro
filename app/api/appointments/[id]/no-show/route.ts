import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getPublicSupabaseEnv } from '@/lib/env-supabase'
import { getServerSupabaseClient } from '@/lib/server-supabase'

type RouteCtx = { params: Promise<{ id: string }> }

function getAuthHeaderToken(request: Request): string | null {
  const authHeader = request.headers.get('authorization')
  if (!authHeader?.toLowerCase().startsWith('bearer ')) return null
  const token = authHeader.slice(7).trim()
  return token || null
}

export async function POST(request: Request, context: RouteCtx) {
  try {
    const terminId = (await context.params).id
    if (!terminId) {
      return NextResponse.json({ error: 'Nedostaje id termina.' }, { status: 400 })
    }

    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (!uuidRe.test(terminId)) {
      return NextResponse.json({ error: 'Nevažeći format ID-a.' }, { status: 400 })
    }

    const authToken = getAuthHeaderToken(request)
    if (!authToken) {
      return NextResponse.json({ error: 'Autentifikacija je obavezna.' }, { status: 401 })
    }

    const { url, anonKey, ok: envOk } = getPublicSupabaseEnv()
    if (!envOk) {
      return NextResponse.json({ error: 'Server nije konfigurisan.' }, { status: 500 })
    }

    const anonClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: userData, error: userError } = await anonClient.auth.getUser(authToken)
    if (userError || !userData.user) {
      return NextResponse.json({ error: 'Nevažeća sesija.' }, { status: 401 })
    }

    const supabase = getServerSupabaseClient()
    if (!supabase) {
      return NextResponse.json({ error: 'Server nije konfigurisan.' }, { status: 500 })
    }

    // Provjeri da termin pripada salonu ulogovanog vlasnika
    const { data: terminRow, error: terminErr } = await supabase
      .from('termini')
      .select('id, salon_id, client_id, ime_klijenta, telefon_klijenta')
      .eq('id', terminId)
      .maybeSingle()

    if (terminErr) {
      return NextResponse.json({ error: terminErr.message }, { status: 500 })
    }
    if (!terminRow || terminRow.salon_id !== userData.user.id) {
      return NextResponse.json({ error: 'Termin nije pronađen ili ne pripada vašem salonu.' }, { status: 404 })
    }

    const { data, error } = await supabase.rpc('mark_appointment_no_show', {
      p_termin_id: terminId,
    })

    if (error) {
      const missingFn =
        /mark_appointment_no_show|function .* does not exist|Could not find the function/i.test(error.message)
      if (!missingFn) {
        return NextResponse.json({ error: error.message }, { status: 500 })
      }

      // Fallback ako nova migracija još nije primijenjena u bazi
      await supabase.from('termini').update({ status: 'nije_dosao' }).eq('id', terminId).eq('salon_id', userData.user.id)

      let authUserId: string | null = null
      let ime = terminRow.ime_klijenta as string | null
      let telefon = (terminRow.telefon_klijenta as string | null) || ''

      if (terminRow.client_id) {
        const { data: sc } = await supabase
          .from('salon_clients')
          .select('auth_user_id, ime, telefon')
          .eq('id', terminRow.client_id)
          .maybeSingle()
        if (sc) {
          authUserId = sc.auth_user_id ?? null
          ime = sc.ime ?? ime
          telefon = sc.telefon ?? telefon
        }
      }

      if (telefon) {
        const { computeNextStrikeDates, normalizePhone } = await import('@/lib/blacklist')
        const normTel = normalizePhone(telefon)
        const { data: existingRows } = await supabase
          .from('kupci_crna_lista')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200)

        const existing = (existingRows || []).find(
          (r: Record<string, unknown>) =>
            (authUserId && r.auth_user_id === authUserId) ||
            (normTel && normalizePhone(String(r.telefon || '')) === normTel),
        ) as Record<string, unknown> | undefined

        const prevCount = existing ? Number(existing.broj_prekrsaja ?? 1) : 0
        const strike = computeNextStrikeDates(prevCount)

        if (existing) {
          await supabase
            .from('kupci_crna_lista')
            .update({
              auth_user_id: existing.auth_user_id ?? authUserId,
              telefon,
              ime,
              razlog: 'nije_dosao',
              minuta_pre_otkazivanja: 0,
              salon_id: userData.user.id,
              termin_id: terminId,
              nivo: strike.nivo,
              broj_prekrsaja: strike.broj_prekrsaja,
              blocked_until: strike.blocked_until,
              aktivan: true,
              created_at: new Date().toISOString(),
            })
            .eq('id', String(existing.id))
        } else {
          await supabase.from('kupci_crna_lista').insert({
            auth_user_id: authUserId,
            telefon,
            ime,
            razlog: 'nije_dosao',
            minuta_pre_otkazivanja: 0,
            salon_id: userData.user.id,
            termin_id: terminId,
            nivo: strike.nivo,
            broj_prekrsaja: strike.broj_prekrsaja,
            blocked_until: strike.blocked_until,
            aktivan: true,
          })
        }

        const levelMsg =
          strike.nivo === 1
            ? 'Kupac je označen kao da se nije pojavio i dobio je blokadu 1. nivoa (7 dana).'
            : strike.nivo === 2
              ? 'Kupac je označen kao da se nije pojavio i dobio je blokadu 2. nivoa (1 mjesec).'
              : 'Kupac je označen kao da se nije pojavio i dobio je blokadu 3. nivoa (trajna blokada).'

        return NextResponse.json({
          success: true,
          nivo: strike.nivo,
          blocked_until: strike.blocked_until,
          message: levelMsg,
        })
      }

      return NextResponse.json({
        success: true,
        message: 'Termin je označen kao nedolazak.',
      })
    }

    const payload = data as {
      ok?: boolean
      error?: string
      message?: string
      nivo?: number
      broj_prekrsaja?: number
      blocked_until?: string | null
    } | null
    if (payload?.ok === false) {
      return NextResponse.json({ error: payload.error || 'Akcija nije uspela.' }, { status: 400 })
    }

    return NextResponse.json({
      success: true,
      nivo: payload?.nivo,
      broj_prekrsaja: payload?.broj_prekrsaja,
      blocked_until: payload?.blocked_until,
      message: payload?.message || 'Kupac je označen kao da se nije pojavio i dodat je na crnu listu.',
    })
  } catch (error) {
    console.error('[no-show] unexpected error:', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'Greška servera.' }, { status: 500 })
  }
}
