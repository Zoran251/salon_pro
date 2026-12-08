-- Smjena (radno vrijeme) i pauza za zaposlene + zabrana zakazivanja van smjene ili tokom pauze.

begin;

alter table public.zaposleni
  add column if not exists smjena_od text,
  add column if not exists smjena_do text,
  add column if not exists pauza_od text,
  add column if not exists pauza_do text;

create or replace function public._zaposleni_radni_prozor_za_termin(
  p_zaposleni_id uuid,
  p_start timestamptz,
  p_dur_min int
)
returns text
language plpgsql
stable
as $$
declare
  v record;
  v_s_od text;
  v_s_do text;
  v_p_od text;
  v_p_do text;
  v_s_od_min int;
  v_s_do_min int;
  v_p_od_min int;
  v_p_do_min int;
  v_start_min int;
  v_end_min int;
  v_dur int := greatest(p_dur_min, 1);
begin
  if p_zaposleni_id is null then
    return 'OK';
  end if;

  select
    z.smjena_od,
    z.smjena_do,
    z.pauza_od,
    z.pauza_do
  into v
  from public.zaposleni z
  where z.id = p_zaposleni_id;

  if not found then
    return 'OK';
  end if;

  v_start_min :=
    extract(hour from (p_start at time zone 'Europe/Belgrade'))::int * 60
    + extract(minute from (p_start at time zone 'Europe/Belgrade'))::int;
  v_end_min := v_start_min + v_dur;

  v_s_od := nullif(btrim(coalesce(v.smjena_od, '')), '');
  v_s_do := nullif(btrim(coalesce(v.smjena_do, '')), '');
  if v_s_od is not null and v_s_do is not null then
    v_s_od_min := public._vreme_tekst_u_minute_od_ponoci(v_s_od);
    v_s_do_min := public._vreme_tekst_u_minute_od_ponoci(v_s_do);
    if v_s_do_min <= v_s_od_min or v_start_min < v_s_od_min or v_end_min > v_s_do_min then
      return 'VAN_SMJENE';
    end if;
  end if;

  v_p_od := nullif(btrim(coalesce(v.pauza_od, '')), '');
  v_p_do := nullif(btrim(coalesce(v.pauza_do, '')), '');
  if v_p_od is not null and v_p_do is not null then
    v_p_od_min := public._vreme_tekst_u_minute_od_ponoci(v_p_od);
    v_p_do_min := public._vreme_tekst_u_minute_od_ponoci(v_p_do);
    if v_p_do_min > v_p_od_min and v_start_min < v_p_do_min and v_end_min > v_p_od_min then
      return 'PAUZA';
    end if;
  end if;

  return 'OK';
end;
$$;

create or replace function public.trg_termini_poslovna_pravila()
returns trigger
language plpgsql
as $$
declare
  v_dur int;
  v_pre boolean;
  v_zap_status text;
begin
  if new.status in ('otkazan', 'nije_dosao') then
    return new;
  end if;

  v_dur := public.usluga_trajanje_minuta(new.usluga_id, new.salon_id);

  if not public._salon_radni_prozor_za_termin(new.salon_id, new.datum_vrijeme, v_dur) then
    raise exception 'RADNO_VREME: Termin nije unutar radnog vremena ili je salon zatvoren tog dana.';
  end if;

  v_zap_status := public._zaposleni_radni_prozor_za_termin(new.zaposleni_id, new.datum_vrijeme, v_dur);
  if v_zap_status = 'VAN_SMJENE' then
    raise exception 'RADNO_VREME_ZAPOSLENI: Izabrani zaposleni ne radi u tom terminu (van smjene).';
  end if;
  if v_zap_status = 'PAUZA' then
    raise exception 'PAUZA_ZAPOSLENI: Izabrani zaposleni je na pauzi u izabranom terminu.';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(concat_ws(':', new.salon_id::text, coalesce(new.zaposleni_id::text, 'nil')), 0)
  );

  select public._termin_preklapanje_postoji(
    new.salon_id,
    new.zaposleni_id,
    new.datum_vrijeme,
    v_dur,
    new.id
  )
  into v_pre;

  if v_pre then
    raise exception 'SLOT_ZAUZET: Zauzet termin za istog zaposlenog u izabranom intervalu.';
  end if;

  return new;
end;
$$;

commit;
