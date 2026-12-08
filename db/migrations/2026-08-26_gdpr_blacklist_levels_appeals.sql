-- GDPR usklađena crna lista:
-- 1) Izolacija po salonu: salon vidi i uklanja isključivo svoje blokirane klijente (nema globalnog deljenja).
-- 2) Postepena blokada u 3 nivoa:
--    - 1. prekršaj: 7 dana
--    - 2. prekršaj: 1 mjesec
--    - 3. prekršaj: trajna blokada (blocked_until IS NULL)
-- 3) Žalbe adminu (crna_lista_zalbe) za svaki nivo radi provjere i eventualnog brisanja.

begin;

-- ---------------------------------------------------------------------------
-- 1. Proširenje tabele kupci_crna_lista
-- ---------------------------------------------------------------------------
alter table public.kupci_crna_lista
  add column if not exists nivo integer not null default 1,
  add column if not exists broj_prekrsaja integer not null default 1,
  add column if not exists blocked_until timestamptz null,
  add column if not exists aktivan boolean not null default true;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'kupci_crna_lista_nivo_check'
  ) then
    alter table public.kupci_crna_lista
      add constraint kupci_crna_lista_nivo_check check (nivo in (1, 2, 3));
  end if;
end $$;

-- Postojećim zapisima iz ranijih migracija dodijeli podrazumijevani rok od 7 dana za nivo 1
update public.kupci_crna_lista
set
  nivo = 1,
  broj_prekrsaja = greatest(coalesce(broj_prekrsaja, 1), 1),
  blocked_until = coalesce(blocked_until, created_at + interval '7 days'),
  aktivan = coalesce(aktivan, true)
where nivo = 1
  and blocked_until is null
  and aktivan = true;

create index if not exists kupci_crna_lista_salon_aktivan_idx
  on public.kupci_crna_lista (salon_id, aktivan, created_at desc);

-- ---------------------------------------------------------------------------
-- 2. GDPR RLS izolacija: salon vidi i uklanja samo svoje blokirane klijente
-- ---------------------------------------------------------------------------
drop policy if exists kupci_crna_lista_salon_read on public.kupci_crna_lista;
create policy kupci_crna_lista_salon_read
on public.kupci_crna_lista
for select
to authenticated
using (salon_id = auth.uid());

drop policy if exists kupci_crna_lista_salon_delete on public.kupci_crna_lista;
create policy kupci_crna_lista_salon_delete
on public.kupci_crna_lista
for delete
to authenticated
using (salon_id = auth.uid());

drop policy if exists customer_cancel_warnings_salon_read on public.customer_cancel_warnings;
create policy customer_cancel_warnings_salon_read
on public.customer_cancel_warnings
for select
to authenticated
using (salon_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 3. Provjera aktivne blokade (uzima u obzir aktivan = true i blocked_until)
-- ---------------------------------------------------------------------------
create or replace function public.je_telefon_blokiran(p_telefon text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.kupci_crna_lista k
    where public.normalizuj_telefon(k.telefon) = public.normalizuj_telefon(p_telefon)
      and public.normalizuj_telefon(p_telefon) is not null
      and k.aktivan = true
      and (k.blocked_until is null or k.blocked_until > now())
  );
$$;

create or replace function public.je_auth_blokiran(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.kupci_crna_lista k
    where k.auth_user_id = p_uid
      and k.aktivan = true
      and (k.blocked_until is null or k.blocked_until > now())
  )
  or exists (
    select 1
    from public.kupci_crna_lista k
    join public.kupac_nalozi kn on kn.auth_user_id = p_uid
    where public.normalizuj_telefon(k.telefon) = public.normalizuj_telefon(kn.telefon)
      and public.normalizuj_telefon(kn.telefon) is not null
      and k.aktivan = true
      and (k.blocked_until is null or k.blocked_until > now())
  );
$$;

grant execute on function public.je_telefon_blokiran(text) to anon, authenticated;
grant execute on function public.je_auth_blokiran(uuid) to anon, authenticated;

-- Detaljan status blokade za ulogovanog kupca (ili za server-side provjeru)
create or replace function public.get_customer_blacklist_status(
  p_uid uuid default null,
  p_telefon text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row record;
  v_norm text;
  v_nalog_tel text;
begin
  v_norm := public.normalizuj_telefon(p_telefon);

  if p_uid is not null then
    select public.normalizuj_telefon(kn.telefon)
    into v_nalog_tel
    from public.kupac_nalozi kn
    where kn.auth_user_id = p_uid
    limit 1;
  end if;

  select k.id, k.nivo, k.broj_prekrsaja, k.blocked_until, k.razlog, k.salon_id, k.telefon, k.ime, k.created_at
  into v_row
  from public.kupci_crna_lista k
  where k.aktivan = true
    and (k.blocked_until is null or k.blocked_until > now())
    and (
      (p_uid is not null and k.auth_user_id = p_uid)
      or (v_nalog_tel is not null and public.normalizuj_telefon(k.telefon) = v_nalog_tel)
      or (v_norm is not null and public.normalizuj_telefon(k.telefon) = v_norm)
    )
  order by k.nivo desc, k.created_at desc
  limit 1;

  if v_row.id is null then
    return jsonb_build_object('blocked', false);
  end if;

  return jsonb_build_object(
    'blocked', true,
    'blacklist_id', v_row.id,
    'nivo', v_row.nivo,
    'broj_prekrsaja', v_row.broj_prekrsaja,
    'blocked_until', v_row.blocked_until,
    'razlog', v_row.razlog,
    'salon_id', v_row.salon_id,
    'telefon', v_row.telefon,
    'ime', v_row.ime
  );
end;
$$;

revoke all on function public.get_customer_blacklist_status(uuid, text) from public, anon, authenticated;
grant execute on function public.get_customer_blacklist_status(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Pomoćna funkcija za upis/eskalaciju prekršaja (1 -> 7d, 2 -> 1m, 3 -> trajno)
-- ---------------------------------------------------------------------------
create or replace function public._evidentiraj_crna_lista_prekrsaj(
  p_auth_user_id uuid,
  p_telefon text,
  p_ime text,
  p_razlog text,
  p_minuta numeric,
  p_salon_id uuid,
  p_termin_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_norm text := public.normalizuj_telefon(p_telefon);
  v_existing record;
  v_next_count integer;
  v_nivo integer;
  v_blocked_until timestamptz;
  v_id uuid;
begin
  -- Pronađi postojeći zapis po auth_user_id ili normalizovanom telefonu
  select *
  into v_existing
  from public.kupci_crna_lista k
  where (p_auth_user_id is not null and k.auth_user_id = p_auth_user_id)
     or (v_norm is not null and public.normalizuj_telefon(k.telefon) = v_norm)
  order by (case when k.auth_user_id = p_auth_user_id then 0 else 1 end), k.created_at desc
  limit 1;

  if v_existing.id is null then
    v_next_count := 1;
    v_nivo := 1;
    v_blocked_until := now() + interval '7 days';

    insert into public.kupci_crna_lista (
      auth_user_id,
      telefon,
      ime,
      razlog,
      minuta_pre_otkazivanja,
      salon_id,
      termin_id,
      nivo,
      broj_prekrsaja,
      blocked_until,
      aktivan
    )
    values (
      p_auth_user_id,
      coalesce(nullif(trim(p_telefon), ''), 'nepoznat'),
      nullif(trim(p_ime), ''),
      p_razlog,
      p_minuta,
      p_salon_id,
      p_termin_id,
      v_nivo,
      v_next_count,
      v_blocked_until,
      true
    )
    returning id into v_id;
  else
    -- Ako je za isti termin već evidentiran prekršaj, ne dupliraj nivo
    if p_termin_id is not null and v_existing.termin_id is not distinct from p_termin_id and v_existing.aktivan = true then
      return jsonb_build_object(
        'blacklist_id', v_existing.id,
        'nivo', v_existing.nivo,
        'broj_prekrsaja', v_existing.broj_prekrsaja,
        'blocked_until', v_existing.blocked_until
      );
    end if;

    v_next_count := greatest(coalesce(v_existing.broj_prekrsaja, 0), 0) + 1;
    if v_next_count = 1 then
      v_nivo := 1;
      v_blocked_until := now() + interval '7 days';
    elsif v_next_count = 2 then
      v_nivo := 2;
      v_blocked_until := now() + interval '1 month';
    else
      v_nivo := 3;
      v_blocked_until := null;
    end if;

    -- Ako postoji drugi konflikt po auth_user_id, ažuriraj taj red da izbjegnemo unique povredu
    update public.kupci_crna_lista k
    set
      auth_user_id = coalesce(k.auth_user_id, p_auth_user_id),
      telefon = coalesce(nullif(trim(p_telefon), ''), k.telefon),
      ime = coalesce(nullif(trim(p_ime), ''), k.ime),
      razlog = p_razlog,
      minuta_pre_otkazivanja = p_minuta,
      salon_id = p_salon_id,
      termin_id = p_termin_id,
      nivo = v_nivo,
      broj_prekrsaja = v_next_count,
      blocked_until = v_blocked_until,
      aktivan = true,
      created_at = now()
    where k.id = v_existing.id
    returning k.id into v_id;
  end if;

  return jsonb_build_object(
    'blacklist_id', v_id,
    'nivo', v_nivo,
    'broj_prekrsaja', v_next_count,
    'blocked_until', v_blocked_until
  );
end;
$$;

revoke all on function public._evidentiraj_crna_lista_prekrsaj(uuid, text, text, text, numeric, uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Ažurirane RPC funkcije za ručnu blokadu, uklanjanje blokade, no-show i otkazivanje
-- ---------------------------------------------------------------------------
create or replace function public.salon_dodaj_kupca_u_crnu_listu(
  p_telefon text,
  p_ime text default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_salon uuid := auth.uid();
  v_norm text;
  v_auth uuid;
  v_ime text;
  v_phone_saved text;
  v_strike jsonb;
begin
  if v_salon is null then
    return json_build_object('ok', false, 'error', 'Niste prijavljeni.');
  end if;

  if not exists (select 1 from public.saloni s where s.id = v_salon) then
    return json_build_object('ok', false, 'error', 'Samo salon može dodati zapis na crnu listu.');
  end if;

  v_norm := public.normalizuj_telefon(p_telefon);
  if v_norm is null or v_norm = '' then
    return json_build_object('ok', false, 'error', 'Unesite ispravan broj telefona.');
  end if;

  if not exists (
    select 1
    from public.salon_clients sc
    where sc.salon_id = v_salon
      and public.normalizuj_telefon(sc.telefon) = v_norm
  ) then
    return json_build_object(
      'ok', false,
      'error',
      'Možete dodati samo broj koji je već kod vas kao klijent (npr. iz zakazivanja).'
    );
  end if;

  select sc.auth_user_id, sc.telefon into v_auth, v_phone_saved
  from public.salon_clients sc
  where sc.salon_id = v_salon
    and public.normalizuj_telefon(sc.telefon) = v_norm
  limit 1;

  v_ime := coalesce(
    nullif(trim(p_ime), ''),
    (select sc2.ime from public.salon_clients sc2
     where sc2.salon_id = v_salon and public.normalizuj_telefon(sc2.telefon) = v_norm
     limit 1)
  );

  v_strike := public._evidentiraj_crna_lista_prekrsaj(
    v_auth,
    coalesce(v_phone_saved, p_telefon),
    v_ime,
    'salon_rucno',
    null,
    v_salon,
    null
  );

  return json_build_object(
    'ok', true,
    'nivo', (v_strike->>'nivo')::integer,
    'broj_prekrsaja', (v_strike->>'broj_prekrsaja')::integer,
    'blocked_until', v_strike->'blocked_until'
  );
end;
$$;

revoke all on function public.salon_dodaj_kupca_u_crnu_listu(text, text) from public;
grant execute on function public.salon_dodaj_kupca_u_crnu_listu(text, text) to authenticated;

-- Salon uklanja blokadu sa svog klijenta
create or replace function public.salon_ukloni_kupca_sa_crne_liste(p_id uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_salon uuid := auth.uid();
  v_row record;
begin
  if v_salon is null then
    return json_build_object('ok', false, 'error', 'Niste prijavljeni.');
  end if;

  select *
  into v_row
  from public.kupci_crna_lista k
  where k.id = p_id
    and k.salon_id = v_salon
  limit 1;

  if v_row.id is null then
    return json_build_object('ok', false, 'error', 'Zapis nije pronađen ili ne pripada vašem salonu.');
  end if;

  if coalesce(v_row.broj_prekrsaja, 1) <= 1 then
    delete from public.kupci_crna_lista where id = p_id and salon_id = v_salon;
  else
    update public.kupci_crna_lista
    set
      aktivan = false,
      blocked_until = null,
      broj_prekrsaja = greatest(0, coalesce(broj_prekrsaja, 1) - 1)
    where id = p_id
      and salon_id = v_salon;
  end if;

  return json_build_object('ok', true);
end;
$$;

revoke all on function public.salon_ukloni_kupca_sa_crne_liste(uuid) from public;
grant execute on function public.salon_ukloni_kupca_sa_crne_liste(uuid) to authenticated;

-- Otkazivanje termina od strane kupca (sa postepenom blokadom)
create or replace function public.cancel_customer_appointment(
  p_termin_id uuid,
  p_salon_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_termin record;
  v_minutes_before numeric;
  v_previous_warnings integer := 0;
  v_tier text := 'early_ok';
  v_strike jsonb := null;
  v_nivo integer := 1;
begin
  if v_uid is null then
    raise exception 'Sesija kupca nije važeća. Prijavite se ponovo.';
  end if;

  select
    t.id,
    t.salon_id,
    t.client_id,
    t.datum_vrijeme,
    t.status,
    sc.ime,
    sc.telefon
  into v_termin
  from public.termini t
  join public.salon_clients sc
    on sc.id = t.client_id
  where t.id = p_termin_id
    and t.salon_id = p_salon_id
    and sc.salon_id = p_salon_id
    and sc.auth_user_id = v_uid
  limit 1;

  if v_termin.id is null then
    raise exception 'Termin nije pronađen ili ne pripada vašem nalogu.';
  end if;

  if v_termin.status = 'otkazan' then
    return jsonb_build_object(
      'success', true,
      'tier', 'already_cancelled',
      'message', 'Termin je već otkazan.'
    );
  end if;

  if v_termin.status = 'nije_dosao' then
    return jsonb_build_object(
      'success', false,
      'tier', 'blacklist',
      'message', 'Termin je označen kao nedolazak i nalog je blokiran.'
    );
  end if;

  v_minutes_before := extract(epoch from (v_termin.datum_vrijeme - now())) / 60.0;

  select count(*)
  into v_previous_warnings
  from public.customer_cancel_warnings w
  where w.auth_user_id = v_uid;

  if v_minutes_before <= 30 then
    v_tier := 'blacklist';
  elsif v_minutes_before < 180 then
    if v_previous_warnings > 0 then
      v_tier := 'blacklist_repeat';
    else
      v_tier := 'late_warning';
    end if;
  else
    v_tier := 'early_ok';
  end if;

  update public.termini
  set status = 'otkazan'
  where id = v_termin.id;

  insert into public.salon_notifications (
    salon_id,
    tip,
    title,
    body,
    appointment_id
  )
  values (
    p_salon_id,
    'appointment_cancelled_by_customer',
    'Kupac je otkazao termin',
    format(
      '%s je otkazao/la termin zakazan za %s.',
      coalesce(v_termin.ime, 'Kupac'),
      to_char(v_termin.datum_vrijeme at time zone 'Europe/Belgrade', 'DD.MM.YYYY. HH24:MI')
    ),
    p_termin_id
  );

  if v_tier = 'late_warning' then
    insert into public.customer_cancel_warnings (
      auth_user_id,
      salon_id,
      termin_id,
      minutes_before
    )
    values (
      v_uid,
      p_salon_id,
      p_termin_id,
      round(v_minutes_before * 10) / 10
    );
  end if;

  if v_tier in ('blacklist', 'blacklist_repeat') then
    v_strike := public._evidentiraj_crna_lista_prekrsaj(
      v_uid,
      v_termin.telefon,
      v_termin.ime,
      case
        when v_tier = 'blacklist_repeat' then 'ponovljeno_kasno_otkazivanje'
        else 'kasno_otkazivanje'
      end,
      round(v_minutes_before * 10) / 10,
      p_salon_id,
      p_termin_id
    );
    v_nivo := coalesce((v_strike->>'nivo')::integer, 1);
  end if;

  return jsonb_build_object(
    'success', true,
    'tier', v_tier,
    'datum_vrijeme', v_termin.datum_vrijeme,
    'nivo', case when v_strike is not null then v_nivo else null end,
    'blocked_until', case when v_strike is not null then v_strike->'blocked_until' else null end,
    'blacklist_id', case when v_strike is not null then v_strike->'blacklist_id' else null end,
    'message',
    case
      when v_tier = 'early_ok' then
        'Termin je otkazan bez posledica. Hvala što ste javili najmanje 3 sata pre termina.'
      when v_tier = 'late_warning' then
        'Termin je otkazan. Ovo je upozorenje: otkazivanje manje od 3 sata pre termina otežava rad salona. Ako to ponovite, nalog može biti blokiran.'
      when v_nivo = 1 then
        'Termin je otkazan kasno. Zbog 1. prekršaja nalog je blokiran na 7 dana. Možete podnijeti žalbu administratoru.'
      when v_nivo = 2 then
        'Termin je otkazan kasno. Zbog 2. prekršaja nalog je blokiran na 1 mjesec. Možete podnijeti žalbu administratoru.'
      else
        'Termin je otkazan kasno. Zbog 3. prekršaja nalog je trajno blokiran. Možete podnijeti žalbu administratoru.'
    end
  );
end;
$$;

grant execute on function public.cancel_customer_appointment(uuid, uuid) to authenticated;

-- No-show (salon_mark_appointment_no_show za klijentski auth i mark_appointment_no_show za server route)
create or replace function public.mark_appointment_no_show(
  p_termin_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_termin record;
  v_strike jsonb;
  v_nivo integer;
begin
  select
    t.id,
    t.salon_id,
    t.client_id,
    t.status,
    sc.auth_user_id,
    coalesce(sc.telefon, t.telefon_klijenta) as telefon,
    coalesce(sc.ime, t.ime_klijenta) as ime
  into v_termin
  from public.termini t
  left join public.salon_clients sc
    on sc.id = t.client_id
  where t.id = p_termin_id
  limit 1;

  if v_termin.id is null then
    return jsonb_build_object('ok', false, 'error', 'Termin nije pronađen.');
  end if;

  if auth.uid() is not null and v_termin.salon_id <> auth.uid() then
    return jsonb_build_object('ok', false, 'error', 'Nemate pravo pristupa ovom terminu.');
  end if;

  update public.termini
  set status = 'nije_dosao'
  where id = p_termin_id;

  v_strike := public._evidentiraj_crna_lista_prekrsaj(
    v_termin.auth_user_id,
    v_termin.telefon,
    v_termin.ime,
    'nije_dosao',
    0,
    v_termin.salon_id,
    p_termin_id
  );
  v_nivo := coalesce((v_strike->>'nivo')::integer, 1);

  return jsonb_build_object(
    'ok', true,
    'nivo', v_nivo,
    'broj_prekrsaja', (v_strike->>'broj_prekrsaja')::integer,
    'blocked_until', v_strike->'blocked_until',
    'message',
    case
      when v_nivo = 1 then 'Termin je označen kao nedolazak. Kupcu je izrečena blokada 1. nivoa (7 dana).'
      when v_nivo = 2 then 'Termin je označen kao nedolazak. Kupcu je izrečena blokada 2. nivoa (1 mjesec).'
      else 'Termin je označen kao nedolazak. Kupcu je izrečena blokada 3. nivoa (trajna blokada).'
    end
  );
end;
$$;

revoke all on function public.mark_appointment_no_show(uuid) from public;
grant execute on function public.mark_appointment_no_show(uuid) to authenticated, service_role;

create or replace function public.salon_mark_appointment_no_show(
  p_termin_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_salon uuid := auth.uid();
begin
  if v_salon is null or not exists (select 1 from public.saloni s where s.id = v_salon) then
    raise exception 'Samo salon može označiti nedolazak.';
  end if;
  return public.mark_appointment_no_show(p_termin_id);
end;
$$;

grant execute on function public.salon_mark_appointment_no_show(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Tabela žalbi administratoru (crna_lista_zalbe)
-- ---------------------------------------------------------------------------
create table if not exists public.crna_lista_zalbe (
  id uuid primary key default gen_random_uuid(),
  blacklist_id uuid null references public.kupci_crna_lista(id) on delete set null,
  auth_user_id uuid null references auth.users(id) on delete set null,
  telefon text not null,
  ime text null,
  email text null,
  salon_id uuid null references public.saloni(id) on delete set null,
  nivo integer not null default 1 check (nivo in (1, 2, 3)),
  razlog_blokade text null,
  razlog_zalbe text not null,
  status text not null default 'na_cekanju' check (status in ('na_cekanju', 'odobrena', 'odbijena')),
  admin_napomena text null,
  reviewed_at timestamptz null,
  created_at timestamptz not null default now()
);

create index if not exists crna_lista_zalbe_status_idx
  on public.crna_lista_zalbe (status, created_at desc);

create index if not exists crna_lista_zalbe_auth_idx
  on public.crna_lista_zalbe (auth_user_id, created_at desc);

alter table public.crna_lista_zalbe enable row level security;

drop policy if exists crna_lista_zalbe_own_read on public.crna_lista_zalbe;
create policy crna_lista_zalbe_own_read
on public.crna_lista_zalbe
for select
to authenticated
using (auth_user_id = auth.uid());

drop policy if exists crna_lista_zalbe_own_insert on public.crna_lista_zalbe;
create policy crna_lista_zalbe_own_insert
on public.crna_lista_zalbe
for insert
to authenticated
with check (auth_user_id = auth.uid());

commit;
