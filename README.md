# Salon Pro

SaaS platforma za salone ljepote i frizerske salone (Next.js 16 App Router + Supabase PostgreSQL/Auth/RLS):

- **Dashboard za vlasnika (`/dashboard`)** — pregled, ručni unos termina uz zaštitu od preklapanja, potvrde i nedolasci, usluge, zaposleni sa smjenama i pauzama, lager sa automatskom potrošnjom, analitika prihoda i rashoda, recenzije, lojalnost, brendirana javna stranica sa galerijom i QR kodom, te pregled vlastitih blokiranih klijenata.
- **Javni portal salona (`/salon/[slug]`)** — prezentacija salona, usluge, tim, recenzije, mapa, pametno zakazivanje slobodnih termina (`Europe/Belgrade`), portal kupca (`/kupac/prijava`, `/kupac/registracija`), praćenje statusa termina, lojalnost i podnošenje žalbi na blokadu.
- **Admin panel (`/admin`)** — upravljanje salonima, pretplatama, crnom listom, žalbama kupaca i kontaktnim porukama.
- **Push notifikacije i podsjetnici** — Web Push (VAPID) + legacy FCM fallback za potvrde termina i automatske podsjetnike **24h** i **1h** prije termina.

## Dokumentacija

- **[STANJE_PROJEKTA.md](./STANJE_PROJEKTA.md)** — detaljan pregled implementiranih funkcionalnosti, API ruta, migracija i preostalih unapređenja.
- **[SECURITY.md](./SECURITY.md)** — pregled implementiranih bezbjednosnih zaštita i produkcijska provjera.
- **[AGENTS.md](./AGENTS.md)** — tehničke smjernice i ključne rute za razvoj.

## Zahtjevi

- **Node.js 20 LTS**, **npm**
- **Supabase projekat** — primijenite SQL migracije iz `db/migrations/` redoslijedom po datumu u nazivu fajla.

## Varijable okruženja

Pogledajte kompletan šablon u `.env.example`:

- **Supabase**: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` ili `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, i server-only **`SUPABASE_SERVICE_ROLE_SECRET`** (podržava i `SUPABASE_SERVICE_ROLE_KEY`).
- **Sajt i Mape**: `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, `GOOGLE_MAPS_EMBED_API_KEY`.
- **Web Push & Cron**: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET`.
- **Email (opciono)**: `RESEND_API_KEY`, `EMAIL_FROM`, `SALON_ADMIN_EMAIL`.
- **FCM / Twilio (opciono)**: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `SALON_ADMIN_WHATSAPP_NUMBER`.

## Vercel & Produkcijski checklist

1. U **Vercel → Settings → Environment Variables** dodajte Supabase varijable i **`SUPABASE_SERVICE_ROLE_SECRET`**, kao i `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` i `CRON_SECRET`, pa uradite **Redeploy**.
2. U **Supabase SQL Editoru** pokrenite sve migracije iz `db/migrations/` redoslijedom po datumu (uključujući `2026-08-26`, `2026-08-27` i `2026-08-28`).
3. U **Supabase Authentication → URL Configuration** dodajte produkcijski domen i `http://localhost:3000`.
4. Za podsjetnike **24h i 1h prije termina**, podesite eksterni cron (npr. cron-job.org ili GitHub Actions svakih 10–15 minuta) da poziva `GET /api/cron/termin-reminder` uz zaglavlje `Authorization: Bearer <CRON_SECRET>` (ili `?key=<CRON_SECRET>`). Na Vercel Hobby planu ugrađeni cron je ograničen na jednom dnevno, pa je eksterni cron preporučen za tačne 1h podsjetnike.

## Lokalni razvoj

```bash
npm install
npm run dev
```

- Početna / Landing: `http://localhost:3000`
- Dashboard salona: `/dashboard` (`/login`, `/registracija`)
- Javni portal salona: `/salon/<slug>`
- Portal kupca: `/kupac/prijava`, `/kupac/registracija`
- Admin panel: `/admin`
- Demo dashboard: `/demo`
- Pravne stranice: `/privacy`, `/terms`
