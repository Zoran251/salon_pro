# SalonPro Security Guide

Vodič za bezbjednosno ojačavanje aplikacije i pregled zaštita implementiranih u trenutnom kodu.

## Implementirane zaštite

| Zaštita | Status | Detalji u kodu |
|---------|--------|----------------|
| Security Headers (HSTS, nosniff, Referrer-Policy, Permissions-Policy) | ✅ | `next.config.ts` |
| Content-Security-Policy (nonce-based) | ✅ | `proxy.ts` — Report-Only u dev, enforced u produkciji |
| Rate limiting (IP-based) | ✅ | `lib/rate-limit.ts` — auth, registracija, ručni unos termina, potvrde, žalbe, registracija uređaja, cron |
| Auth i provjera uloge na API rutama | ✅ | Bearer JWT token (`anon.auth.getUser`) ili httpOnly cookie + provjera `app_role` (`salon_owner` / `customer`) |
| Zaštita admin ruta | ✅ | `lib/admin-api-auth.ts` + `lib/platform-admin.ts` (`isPlatformAdminEmail`) na `/api/admin/*` |
| Zaštita cron rute | ✅ | `app/api/cron/termin-reminder/route.ts` — `CRON_SECRET` provjera u stalnom vremenu (`crypto.timingSafeEqual`), obavezno u produkciji |
| Zaštita registracije push uređaja | ✅ | `app/api/notifications/register-device/route.ts` — validacija `https:` endpointa i provjera vlasništva salona prije upisa `salon_id` |
| Potpisani tokeni za žalbe | ✅ | `lib/blacklist.ts` — HMAC-SHA256 potpisani `appeal_token` za blokirane kupce |
| GDPR izolacija crne liste | ✅ | Saloni vide samo vlastite blokade (`salon_id`), dok globalni pregled žalbi ima samo `/admin` |
| Poslovna pravila termina na serveru i u bazi | ✅ | Provjera radnog vremena, smjena/pauza zaposlenih i `pg_advisory_xact_lock` protiv preklapanja |
| UUID validacija i sanitizovani error odgovori | ✅ | Regex validacija ID-eva; klijentu idu jasne poruke bez curenja internih detalja |
| RLS (Row Level Security) | ✅ | Aktivno na tabelama u Supabase-u (`saloni`, `termini`, `salon_clients`, `notifications`, `device_tokens`, itd.) |
| httpOnly cookie za sesiju | ✅ | `lib/auth-cookies.ts` + `/api/auth/password` |
| Audit log | ✅ | `db/migrations/2026-05-12_audit_log.sql` — automatski trigeri |
| 2FA / MFA (TOTP) | ✅ | `/api/auth/mfa` — `enroll`, `challenge`, `verify`, `unenroll`, `list` |

## Pre produkcije — obavezno

### 1. Supabase konfiguracija
- [ ] Postavi produkcijske Supabase URL/ključeve u okruženje (u `lib/env-supabase.ts` postoje fallback vrijednosti radi lokalnog pokretanja; na produkciji uvijek koristi env varijable svog projekta).
- [ ] Provjeri da su sve RLS politike aktivne (`alter table ... enable row level security`).
- [ ] Primijeni sve migracije iz `db/migrations/` redoslijedom po datumu (zaključno sa `2026-08-28`).
- [ ] U Supabase Dashboard → Authentication → URL Configuration dodaj produkcijski domen.
- [ ] Postavi **`SUPABASE_SERVICE_ROLE_SECRET`** isključivo kao server-only varijablu (nikad sa `NEXT_PUBLIC_`).

### 2. Environment varijable (Vercel)
- [ ] `NEXT_PUBLIC_SUPABASE_URL` — Supabase URL
- [ ] `NEXT_PUBLIC_SUPABASE_ANON_KEY` (ili `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`) — javni Supabase ključ
- [ ] `SUPABASE_SERVICE_ROLE_SECRET` — server-only service role ključ
- [ ] `NEXT_PUBLIC_SITE_URL` — produkcijski domen (za QR kodove i javne linkove)
- [ ] `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` — Web Push ključevi (`VAPID_PRIVATE_KEY` je strogo server-only)
- [ ] `CRON_SECRET` — tajni token za `/api/cron/termin-reminder`
- [ ] `RESEND_API_KEY`, `EMAIL_FROM`, `SALON_ADMIN_EMAIL` — ako koristiš slanje emailova

### 3. CSP i autentifikacija
- [ ] Prati eventualna CSP upozorenja u browser dev tools (Report-Only u razvoju, enforced u produkciji preko `proxy.ts`).
- [ ] Provjeri u Supabase Dashboard → Authentication → Multi-Factor Authentication da je TOTP uključen ako koristiš `/api/auth/mfa`.

## Provjere pri testiranju

### Autentifikacija i sesija
- [ ] Rate limit na `/api/auth/password` blokira brute-force pokušaje (10/min po IP adresi).
- [ ] Neautentifikovani zahtjevi na `/api/notifications/register-device`, `/api/salon/termini`, `/api/salon/notify-customer-termin-potvrden` i `/api/admin/*` vraćaju `401`/`403`.
- [ ] `/api/cron/termin-reminder` bez ispravnog `CRON_SECRET` vraća `401` (ili `503` ako secret nedostaje u produkciji).
- [ ] `POST /api/auth/signout` čisti httpOnly cookies.

### Autorizacija i podaci
- [ ] IDOR zaštita: salon ne može pristupiti niti mijenjati termine, usluge, slike ili blokade drugog salona; kupac ne može registrovati `device_tokens.salon_id` na tuđi salon.
- [ ] Privilege escalation: self-assign `salon_owner` uloge je blokiran; pristup `/admin` je ograničen na `PLATFORM_ADMIN_EMAIL`.
- [ ] Injection i XSS: svi upiti idu parametrizovano preko Supabase PostgREST-a / RPC-a; CSP sa nonce-om blokira neovlaštene inline skripte; `frame-ancestors 'none'` štiti od clickjackinga.
- [ ] HTTPS / HSTS: `next.config.ts` postavlja `Strict-Transport-Security`, `X-Content-Type-Options: nosniff` i strogu `Permissions-Policy`.
