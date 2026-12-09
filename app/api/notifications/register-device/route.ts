import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getPublicSupabaseEnv } from '@/lib/env-supabase'
import { getServerSupabaseClient, hasServiceRoleKey } from '@/lib/server-supabase'
import { rateLimitByIp } from '@/lib/rate-limit'
import { getAppRole } from '@/lib/user-role'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(request: Request) {
  const rl = rateLimitByIp(request, 'register-device', { maxRequests: 60, windowMs: 60_000 })
  if (!rl.ok) {
    return NextResponse.json({ error: 'Previše zahtjeva. Pokušajte za minut.' }, { status: 429 })
  }

  const { url, anonKey, ok } = getPublicSupabaseEnv()
  if (!ok) return NextResponse.json({ error: 'Supabase env nedostaje.' }, { status: 500 })

  const authHeader = request.headers.get('authorization')
  const token = authHeader?.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : null
  if (!token) return NextResponse.json({ error: 'Nedostaje token.' }, { status: 401 })

  const anon = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: { user }, error: userErr } = await anon.auth.getUser(token)
  if (userErr || !user) return NextResponse.json({ error: 'Nevažeća sesija.' }, { status: 401 })

  try {
    const body = (await request.json()) as {
      endpoint?: unknown
      auth_key?: unknown
      p256dh_key?: unknown
      salon_id?: unknown
    }
    const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : ''
    const authKey = typeof body.auth_key === 'string' ? body.auth_key.trim() : ''
    const p256dhKey = typeof body.p256dh_key === 'string' ? body.p256dh_key.trim() : ''
    const requestedSalonId = typeof body.salon_id === 'string' ? body.salon_id.trim() : ''

    if (!endpoint) return NextResponse.json({ error: 'Nedostaje endpoint.' }, { status: 400 })
    let parsedEndpoint: URL
    try {
      parsedEndpoint = new URL(endpoint)
    } catch {
      return NextResponse.json({ error: 'Neispravan push endpoint.' }, { status: 400 })
    }
    if (parsedEndpoint.protocol !== 'https:') {
      return NextResponse.json({ error: 'Push endpoint mora koristiti HTTPS.' }, { status: 400 })
    }
    if (!authKey || !p256dhKey) {
      return NextResponse.json({ error: 'Nedostaju Web Push ključevi.' }, { status: 400 })
    }

    const userClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    })
    const db = hasServiceRoleKey() ? getServerSupabaseClient() || userClient : userClient

    // Spriječi da kupac poveže svoj uređaj sa tuđim salon_id-em
    let verifiedSalonId: string | null = null
    if (getAppRole(user) !== 'customer') {
      if (requestedSalonId && UUID_RE.test(requestedSalonId)) {
        const { data: ownSalon } = await db
          .from('saloni')
          .select('id, email')
          .eq('id', requestedSalonId)
          .maybeSingle()

        if (
          ownSalon &&
          (ownSalon.id === user.id ||
            (user.email && ownSalon.email && ownSalon.email.toLowerCase() === user.email.toLowerCase()))
        ) {
          verifiedSalonId = ownSalon.id
        }
      }
      if (!verifiedSalonId) {
        const { data: byId } = await db.from('saloni').select('id').eq('id', user.id).maybeSingle()
        if (byId?.id) {
          verifiedSalonId = byId.id
        } else if (user.email) {
          const { data: byEmail } = await db.from('saloni').select('id').eq('email', user.email).maybeSingle()
          if (byEmail?.id) verifiedSalonId = byEmail.id
        }
      }
    }

    const { data: existing } = await db
      .from('device_tokens')
      .select('id')
      .eq('endpoint', endpoint)
      .maybeSingle()

    if (existing) {
      const { error } = await db
        .from('device_tokens')
        .update({
          auth_key: authKey,
          p256dh_key: p256dhKey,
          user_id: user.id,
          salon_id: verifiedSalonId,
          platform: 'web',
          updated_at: new Date().toISOString(),
        })
        .eq('id', existing.id)

      if (error) return NextResponse.json({ error: error.message }, { status: 400 })
    } else {
      const { error } = await db.from('device_tokens').insert({
        user_id: user.id,
        token: null,
        endpoint,
        auth_key: authKey,
        p256dh_key: p256dhKey,
        platform: 'web',
        salon_id: verifiedSalonId,
      })

      if (error) return NextResponse.json({ error: error.message }, { status: 400 })
    }

    return NextResponse.json({ success: true })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Greška servera.' }, { status: 500 })
  }
}
