import { NextResponse } from 'next/server'
import { verifyPlatformAdmin } from '@/lib/admin-api-auth'
import { getServerSupabaseClient, hasServiceRoleKey } from '@/lib/server-supabase'

const ALLOWED_TABLES = ['saloni', 'usluge', 'lager', 'termini', 'zaposleni', 'rashodi', 'lojalnost', 'kupci_crna_lista', 'kupac_nalozi', 'salon_notifications', 'contact_messages'] as const

function sanitizeCrnaListaPayload(raw: Record<string, unknown>) {
  const out: Record<string, unknown> = { ...raw }
  delete out.salon_naziv

  const nullableCols = ['auth_user_id', 'salon_id', 'termin_id', 'blocked_until', 'ime', 'minuta_pre_otkazivanja']
  for (const col of nullableCols) {
    if (out[col] === '') {
      out[col] = null
    }
  }

  if (out.nivo !== undefined && out.nivo !== '') {
    const n = Number(out.nivo)
    out.nivo = Number.isFinite(n) ? Math.min(3, Math.max(1, Math.trunc(n))) : 1
  }
  if (out.broj_prekrsaja !== undefined && out.broj_prekrsaja !== '') {
    const b = Number(out.broj_prekrsaja)
    out.broj_prekrsaja = Number.isFinite(b) ? Math.max(1, Math.trunc(b)) : 1
  }
  if (out.minuta_pre_otkazivanja !== undefined && out.minuta_pre_otkazivanja !== null) {
    const m = Number(out.minuta_pre_otkazivanja)
    out.minuta_pre_otkazivanja = Number.isFinite(m) ? m : null
  }
  if (out.aktivan !== undefined) {
    out.aktivan = out.aktivan === true || out.aktivan === 'true'
  }
  return out
}

export async function GET(request: Request) {
  const auth = await verifyPlatformAdmin(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
  if (!hasServiceRoleKey()) return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_SECRET nije postavljen.' }, { status: 503 })

  const admin = getServerSupabaseClient()
  if (!admin) return NextResponse.json({ error: 'Supabase env nedostaje.' }, { status: 500 })

  const { searchParams } = new URL(request.url)
  const table = searchParams.get('table')
  const id = searchParams.get('id')

  if (!table || !ALLOWED_TABLES.includes(table as typeof ALLOWED_TABLES[number])) {
    return NextResponse.json({ error: 'Nedozvoljena tabela.' }, { status: 400 })
  }

  if (id) {
    const { data, error } = await admin.from(table).select('*').eq('id', id).maybeSingle()
    if (error) return NextResponse.json({ error: error.message }, { status: 400 })
    return NextResponse.json({ data })
  }

  const { data, error } = await admin.from(table).select('*').order('created_at', { ascending: false })
  if (error) return NextResponse.json({ error: error.message }, { status: 400 })

  if (table === 'kupci_crna_lista' && Array.isArray(data) && data.length > 0) {
    const salonIds = Array.from(
      new Set(
        data
          .map((r) => (r as Record<string, unknown>).salon_id)
          .filter((sid): sid is string => typeof sid === 'string' && sid.length > 0),
      ),
    )
    let salonMap: Record<string, string> = {}
    if (salonIds.length > 0) {
      const { data: saloni } = await admin.from('saloni').select('id, naziv').in('id', salonIds)
      salonMap = Object.fromEntries((saloni || []).map((s) => [s.id, s.naziv]))
    }
    const enriched = data.map((r) => {
      const row = r as Record<string, unknown>
      const sid = typeof row.salon_id === 'string' ? row.salon_id : null
      return {
        ...row,
        salon_naziv: sid ? salonMap[sid] || null : null,
      }
    })
    return NextResponse.json({ data: enriched })
  }

  return NextResponse.json({ data: data || [] })
}

export async function POST(request: Request) {
  const auth = await verifyPlatformAdmin(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
  if (!hasServiceRoleKey()) return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_SECRET nije postavljen.' }, { status: 503 })

  const admin = getServerSupabaseClient()
  if (!admin) return NextResponse.json({ error: 'Supabase env nedostaje.' }, { status: 500 })

  try {
    const body = await request.json()
    const table = body._table as string
    if (!table || !ALLOWED_TABLES.includes(table as typeof ALLOWED_TABLES[number])) {
      return NextResponse.json({ error: 'Nedozvoljena tabela.' }, { status: 400 })
    }

    let insertData = { ...body }
    delete insertData._table
    delete insertData.id
    if (table === 'kupci_crna_lista') {
      insertData = sanitizeCrnaListaPayload(insertData)
    }

    const { data, error } = await admin.from(table).insert(insertData).select().single()
    if (error) return NextResponse.json({ error: error.message }, { status: 400 })
    return NextResponse.json({ data })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Greška servera.' }, { status: 500 })
  }
}

export async function PATCH(request: Request) {
  const auth = await verifyPlatformAdmin(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
  if (!hasServiceRoleKey()) return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_SECRET nije postavljen.' }, { status: 503 })

  const admin = getServerSupabaseClient()
  if (!admin) return NextResponse.json({ error: 'Supabase env nedostaje.' }, { status: 500 })

  try {
    const body = await request.json()
    const table = body._table as string
    const id = body.id as string
    if (!table || !ALLOWED_TABLES.includes(table as typeof ALLOWED_TABLES[number])) {
      return NextResponse.json({ error: 'Nedozvoljena tabela.' }, { status: 400 })
    }
    if (!id) return NextResponse.json({ error: 'Nedostaje id.' }, { status: 400 })

    let updateData = { ...body }
    delete updateData._table
    if (table === 'kupci_crna_lista') {
      updateData = sanitizeCrnaListaPayload(updateData)
    }

    const { data, error } = await admin.from(table).update(updateData).eq('id', id).select().single()
    if (error) return NextResponse.json({ error: error.message }, { status: 400 })
    return NextResponse.json({ data })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Greška servera.' }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  const auth = await verifyPlatformAdmin(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
  if (!hasServiceRoleKey()) return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_SECRET nije postavljen.' }, { status: 503 })

  const admin = getServerSupabaseClient()
  if (!admin) return NextResponse.json({ error: 'Supabase env nedostaje.' }, { status: 500 })

  const { searchParams } = new URL(request.url)
  const table = searchParams.get('table')
  const id = searchParams.get('id')

  if (!table || !ALLOWED_TABLES.includes(table as typeof ALLOWED_TABLES[number])) {
    return NextResponse.json({ error: 'Nedozvoljena tabela.' }, { status: 400 })
  }
  if (!id) return NextResponse.json({ error: 'Nedostaje id.' }, { status: 400 })

  const { error } = await admin.from(table).delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 400 })
  return NextResponse.json({ success: true })
}
