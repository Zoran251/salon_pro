import { NextResponse } from 'next/server'
import { verifyPlatformAdmin } from '@/lib/admin-api-auth'
import { getServerSupabaseClient, hasServiceRoleKey } from '@/lib/server-supabase'
import { normalizePhone } from '@/lib/blacklist'

export async function GET(request: Request) {
  const auth = await verifyPlatformAdmin(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
  if (!hasServiceRoleKey()) {
    return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_SECRET nije postavljen.' }, { status: 503 })
  }

  const admin = getServerSupabaseClient()
  if (!admin) return NextResponse.json({ error: 'Supabase env nedostaje.' }, { status: 500 })

  const { data: zalbe, error } = await admin
    .from('crna_lista_zalbe')
    .select('*')
    .order('created_at', { ascending: false })

  if (error) {
    const missingTable = /crna_lista_zalbe|relation .* does not exist|schema cache/i.test(error.message)
    return NextResponse.json(
      {
        error: missingTable
          ? 'Tabela crna_lista_zalbe ne postoji u bazi. Pokrenite migraciju db/migrations/2026-08-26_gdpr_blacklist_levels_appeals.sql.'
          : error.message,
      },
      { status: missingTable ? 503 : 400 },
    )
  }

  const salonIds = Array.from(
    new Set((zalbe || []).map((z) => z.salon_id).filter((id): id is string => Boolean(id))),
  )
  let salonMap: Record<string, string> = {}
  if (salonIds.length > 0) {
    const { data: saloni } = await admin.from('saloni').select('id, naziv').in('id', salonIds)
    salonMap = Object.fromEntries((saloni || []).map((s) => [s.id, s.naziv]))
  }

  const enriched = (zalbe || []).map((z) => ({
    ...z,
    salon_naziv: z.salon_id ? salonMap[z.salon_id] || null : null,
  }))
  const pendingCount = enriched.filter((z) => z.status === 'na_cekanju').length

  return NextResponse.json({ data: enriched, pending_count: pendingCount })
}

export async function PATCH(request: Request) {
  const auth = await verifyPlatformAdmin(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
  if (!hasServiceRoleKey()) {
    return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_SECRET nije postavljen.' }, { status: 503 })
  }

  const admin = getServerSupabaseClient()
  if (!admin) return NextResponse.json({ error: 'Supabase env nedostaje.' }, { status: 500 })

  try {
    const body = (await request.json()) as {
      id?: string
      action?: 'odobri' | 'odbij'
      admin_napomena?: string
    }

    if (!body.id || (body.action !== 'odobri' && body.action !== 'odbij')) {
      return NextResponse.json({ error: 'Nedostaje id ili nevažeća akcija (odobri/odbij).' }, { status: 400 })
    }

    const { data: zalba, error: fetchErr } = await admin
      .from('crna_lista_zalbe')
      .select('*')
      .eq('id', body.id)
      .maybeSingle()

    if (fetchErr) return NextResponse.json({ error: fetchErr.message }, { status: 400 })
    if (!zalba) return NextResponse.json({ error: 'Žalba nije pronađena.' }, { status: 404 })

    const nowIso = new Date().toISOString()
    const napomena = typeof body.admin_napomena === 'string' ? body.admin_napomena.trim() || null : null

    if (body.action === 'odobri') {
      // 1. Obriši zapis iz kupci_crna_lista po blacklist_id, auth_user_id ili telefonu
      if (zalba.blacklist_id) {
        await admin.from('kupci_crna_lista').delete().eq('id', zalba.blacklist_id)
      }
      if (zalba.auth_user_id) {
        await admin.from('kupci_crna_lista').delete().eq('auth_user_id', zalba.auth_user_id)
        await admin.from('customer_cancel_warnings').delete().eq('auth_user_id', zalba.auth_user_id)
      }
      const normTel = normalizePhone(zalba.telefon)
      if (normTel) {
        const { data: allBl } = await admin.from('kupci_crna_lista').select('id, telefon')
        const matchingIds = (allBl || [])
          .filter((r) => normalizePhone(r.telefon) === normTel)
          .map((r) => r.id)
        if (matchingIds.length > 0) {
          await admin.from('kupci_crna_lista').delete().in('id', matchingIds)
        }
      }

      // 2. Označi žalbu kao odobrenu
      const { data: updated, error: updErr } = await admin
        .from('crna_lista_zalbe')
        .update({
          status: 'odobrena',
          admin_napomena: napomena,
          reviewed_at: nowIso,
        })
        .eq('id', body.id)
        .select('*')
        .single()

      if (updErr) return NextResponse.json({ error: updErr.message }, { status: 400 })
      return NextResponse.json({
        success: true,
        data: updated,
        message: 'Žalba je odobrena i blokada je obrisana sa crne liste.',
      })
    }

    // action === 'odbij'
    const { data: updated, error: updErr } = await admin
      .from('crna_lista_zalbe')
      .update({
        status: 'odbijena',
        admin_napomena: napomena,
        reviewed_at: nowIso,
      })
      .eq('id', body.id)
      .select('*')
      .single()

    if (updErr) return NextResponse.json({ error: updErr.message }, { status: 400 })
    return NextResponse.json({
      success: true,
      data: updated,
      message: 'Žalba je odbijena.',
    })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Greška servera.' }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  const auth = await verifyPlatformAdmin(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
  if (!hasServiceRoleKey()) {
    return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_SECRET nije postavljen.' }, { status: 503 })
  }

  const admin = getServerSupabaseClient()
  if (!admin) return NextResponse.json({ error: 'Supabase env nedostaje.' }, { status: 500 })

  const { searchParams } = new URL(request.url)
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'Nedostaje id.' }, { status: 400 })

  const { error } = await admin.from('crna_lista_zalbe').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 400 })
  return NextResponse.json({ success: true })
}
