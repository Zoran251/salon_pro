-- Podsjetnici 24h i 1h prije termina + dozvoljeni tipovi notifikacija u inboxu.

begin;

alter table public.termini
  add column if not exists podsjetnik_poslan boolean not null default false,
  add column if not exists podsjetnik_24h_poslan boolean not null default false,
  add column if not exists podsjetnik_1h_poslan boolean not null default false;

-- Sinhronizuj 1h flag sa starim podsjetnik_poslan ako je već bio postavljen
update public.termini
set podsjetnik_1h_poslan = true
where podsjetnik_poslan = true and podsjetnik_1h_poslan = false;

create index if not exists termini_podsjetnik_idx
  on public.termini (podsjetnik_poslan, datum_vrijeme)
  where status = 'potvrđen' and podsjetnik_poslan = false;

create index if not exists termini_podsjetnik_24h_idx
  on public.termini (podsjetnik_24h_poslan, datum_vrijeme)
  where status = 'potvrđen' and podsjetnik_24h_poslan = false;

create index if not exists termini_podsjetnik_1h_idx
  on public.termini (podsjetnik_1h_poslan, datum_vrijeme)
  where status = 'potvrđen' and podsjetnik_1h_poslan = false;

alter table public.notifications drop constraint if exists notifications_tip_check;
alter table public.notifications add constraint notifications_tip_check
  check (tip in (
    'appointment_created',
    'appointment_confirmed',
    'appointment_cancelled',
    'loyalty_reward_ready',
    'appointment_updated',
    'appointment_reminder',
    'appointment_reminder_24h',
    'appointment_reminder_1h'
  ));

create index if not exists notifications_appointment_tip_idx
  on public.notifications (appointment_id, tip)
  where appointment_id is not null;

commit;
