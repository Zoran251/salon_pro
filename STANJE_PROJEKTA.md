# Stanje projekta — Salon Pro

Ovaj dokument opisuje **stvarno, trenutno stanje** aplikacije **Salon Pro** (Next.js 16 App Router + Supabase PostgreSQL/Auth/RLS).

---

## 1. Šta je implementirano

### 1.1 Javne, pravne i demo stranice

| Ruta | Opis |
|------|------|
| `/` | Marketing landing stranica (`app/page.tsx`, `app/landing/*`) sa cjenovnikom, kontakt/konsultacija formom (`POST /api/contact`) i linkovima ka pravnim stranicama. |
| `/demo` | Interaktivni demo dashboard (radi bez autentifikacije i bez live baze). |
| `/salon/[slug]` | Javna stranica pojedinačnog salona: profil i brending salona (boje, logo), galerija slika, usluge grupisane po kategorijama, tim zaposlenih sa smjenama i pauzama, mapa, recenzije, zakazivanje termina (sa provjerom dostupnih slotova u realnom vremenu), kartica statusa termina i portal ulogovanog kupca (`ClientProfileView`). |
| `/privacy` i `/terms` | Politika privatnosti i Uslovi korištenja (čita iz tabele `legal_pages` preko `/api/legal/[slug]` uz ugrađeni fallback). |

### 1.2 Salon (vlasnik) — `/login`, `/registracija`, `/dashboard`

- **Autentifikacija**: `/login`, `/registracija` (`POST /api/salon/register-initial`), `/api/auth/password`, `/api/auth/session`, `/api/auth/signout`, `/api/auth/mfa` (TOTP podrška), čekanje sesije u `AuthSessionRecovery` + cookie/token helperi.
- **Dashboard (`/dashboard`)** sadrži 10 sekcija:
  1. **Pregled**: brza statistika, potvrda/otkazivanje termina na čekanju, označavanje nedolaska (`POST /api/appointments/[id]/no-show`), te **+ Ručni unos termina** (`POST /api/salon/termini`) za telefonske/walk-in rezervacije uz provjeru radnog vremena, smjene/pauze zaposlenog i preklapanja termina.
  2. **Analitika** (`AnalitikaTab`): prihodi, rashodi (`rashodi` tabela), neto bilans, najtraženije usluge i statistika po periodu.
  3. **Nalog**: podaci salona, radno vrijeme (radni dani, subota, nedelja/neradni dan), `auto_confirm` podešavanje, pregled i upravljanje **isključivo vlastitim** blokiranim klijentima (GDPR izolacija — salon nema uvid u blokade iz drugih salona i može ukloniti blokadu svog klijenta).
  4. **Usluge**: CRUD nad `usluge` (naziv, cijena, trajanje, kategorija, opis, slika, opcionalna potrošnja artikala iz lagera).
  5. **Zaposleni**: CRUD nad `zaposleni` (ime, uloga, foto URL, aktivnost, **smjena od/do** i **pauza od/do** — termini van smjene ili tokom pauze se odbijaju na serveru i u bazi).
  6. **Lager** (`LagerTab`): evidencija materijala/proizvoda, prijem zaliha i automatsko skidanje količine pri potvrdi termina (`2026-05-07_service_lager_consumption.sql`).
  7. **Termini**: kompletna lista termina sa filterima, ručnim unosom, potvrdom, otkazivanjem i označavanjem nedolaska.
  8. **Recenzije** (`RecenzijeTab`): pregled ocjena i komentara klijenata i slanje odgovora salona (`PATCH /api/recenzije/[id]`).
  9. **Moja stranica** (`StranicaTab`): QR kod, javni link `/salon/[slug]`, prilagođavanje boja (`boja_primarna`, `boja_sekundarna`, `boja_akcent`, `boja_font`) i upravljanje galerijom slika (`salon_slike`).
  10. **Lojalnost** (`LojalnostTab`): podešavanje programa lojalnosti u tabeli `lojalnost` (prag posjeta, tip i vrijednost nagrade).

### 1.3 Kupac — `/kupac/prijava`, `/kupac/registracija`, portal na `/salon/[slug]`

- **Nalozi kupaca**: `/kupac/registracija`, `/kupac/prijava`, tabela `kupac_nalozi`, prihvatanje uslova (`terms_accepted_at`).
- **Veza sa salonom**: `salon_clients` je izolovan po `(salon_id, auth_user_id)` i `(salon_id, telefon)`. Jedan nalog kupca može posjećivati više salona (`POST /api/clients/link`, `ensureSalonClientForCustomer`, RPC `link_salon_client` i `ensure_salon_client_for_booking`).
- **Zakazivanje i slobodni termini**:
  - `GET /api/termini/available` vraća samo slobodne termine u zoni `Europe/Belgrade`, uvažavajući radno vrijeme salona, smjenu i pauzu izabranog zaposlenog i postojeća zauzeća u bazi.
  - `POST /api/termini` zahtijeva prijavljenog kupca, provjerava aktivnu blokadu na crnoj listi, smjenu/pauzu zaposlenog i preklapanje termina, kreira termin preko RPC-a `create_authenticated_booking` (sa fallback-om za stariju šemu) i podržava `auto_confirm`.
- **Upravljanje terminima i recenzije**:
  - `GET /api/clients/me` vraća profil kupca u tom salonu, statistiku, termine, lojalnost, nepročitana/sva obavještenja i eventualni status blokade + najnoviju žalbu.
  - `PATCH` / `DELETE` na `/api/clients/appointments/[id]` omogućava izmjenu i otkazivanje termina uz poštovanje pravila otkazivanja (kasno otkazivanje < 6h prije termina bilježi prekršaj).
  - `POST /api/recenzije` omogućava povezanom kupcu da ostavi ocjenu (1–5) i komentar.
- **Lojalnost**: tabela `loyalty_accounts` po `(salon_id, client_id)` uz automatsko brojanje posjeta pri potvrdi termina (`2026-05-01_loyalty_on_visit_confirmed.sql`).

### 1.4 Crna lista (GDPR), nivoi blokade i žalbe — `/admin` + `/api/clients/blacklist-appeal`

- **Progresivna blokada kupca** (kod nedolaska `no-show` ili kasnog otkazivanja):
  - **1. prekršaj**: blokada **7 dana**.
  - **2. prekršaj**: blokada **1 mjesec**.
  - **3. prekršaj**: **trajna blokada**.
- **GDPR privatnost**: saloni ne vide globalnu crnu listu drugih salona; svaki salon u svom dashboardu vidi samo klijente koji su kod njega zabilježeni (`salon_id`) i može ukloniti blokadu svom klijentu.
- **Žalbe kupaca**: kupac na svakom nivou može poslati žalbu administratoru platforme putem `BlacklistAppealCard` (`POST /api/clients/blacklist-appeal`, uz prijavu ili potpisani `appeal_token`).
- **Admin panel (`/admin`)**: dostupan administratoru platforme (`isPlatformAdminEmail` u `lib/platform-admin.ts`), sa tabovima:
  - `Saloni`, `Usluge`, `Lager`, `Termini`, `Zaposleni`, `Rashodi`, `Lojalnost`, `Crna lista` (`kupci_crna_lista`), `Prigovori / Žalbe` (`zalbe`), `Pretplate` (`pretplate`), `Poruke` (`poruke`).
  - Admin može pregledati žalbe, odobriti uklanjanje blokade ili odbiti žalbu (`PATCH /api/admin/zalbe`).

### 1.5 Push notifikacije, Email i Podsjetnici (24h i 1h)

- **In-app obavještenja**: tabele `notifications` (za kupca) i `salon_notifications` (za salon), plus DB triggeri (`2026-04-21`, `2026-04-23`, `2026-05-10`, `2026-05-23`, `2026-06-27`).
- **Web Push (VAPID) + legacy FCM fallback**:
  - Service Worker `public/sw.js` + klijent `lib/web-push/client.ts` + server `lib/web-push/server.ts` + `lib/notifications/push-dispatch.ts`.
  - Registracija/odjava uređaja u tabeli `device_tokens` preko `POST /api/notifications/register-device` i `POST /api/notifications/unregister-device`; javni ključ preko `GET /api/vapid-public-key`.
  - **Potvrda termina**: šalje Web Push kupcu pri ručnoj potvrdi (`POST /api/salon/notify-customer-termin-potvrden`), pri automatskoj potvrdi (`auto_confirm` u `POST /api/termini`) i pri ručnom unosu termina u dashboardu (`POST /api/salon/termini`) ako kupac ima registrovan nalog/uređaj.
  - **Podsjetnici 24h i 1h prije termina**: `GET /api/cron/termin-reminder` pronalazi potvrđene termine u prozorima `[+22h, +26h]` i `[+20m, +95m]`, šalje Web Push (uz FCM fallback) i in-app obavještenje kupcu (a za 1h i vlasniku salona), uz dvostruku deduplikaciju (preko kolona na `termini` ako postoje i preko `notifications` / `salon_notifications`). Za produkciju je potrebno podesiti `CRON_SECRET`, `SUPABASE_SERVICE_ROLE_SECRET`, `VAPID_*` ključeve i periodični eksterni cron poziv na `/api/cron/termin-reminder`.
- **Email notifikacije**: preko Resend HTTP API-ja (`lib/email/salon-admin-notify.ts`, zahtijeva `RESEND_API_KEY`). Greška ili izostanak emaila ne blokira slanje Web Push notifikacije.
- **WhatsApp / Twilio**: `lib/whatsapp/twilio-config.ts` je trenutno opcioni stub bez instaliranog `twilio` paketa (spreman za kasniju integraciju).

---

## 2. Pregled API ruta (`app/api/`)

| Oblast | Rute |
|--------|------|
| **Autentifikacija** | `POST /api/auth/password`, `GET/POST /api/auth/session`, `POST /api/auth/signout`, `POST /api/auth/mfa`, `GET /api/supabase-config` |
| **Termini** | `GET/POST /api/termini`, `GET /api/termini/available`, `POST /api/salon/termini`, `POST /api/appointments/[id]/no-show` |
| **Salon & Sadržaj** | `POST /api/salon/register-initial`, `POST /api/salon/notify-customer-termin-potvrden`, `GET/POST /api/salon-slike`, `DELETE/PATCH /api/salon-slike/[id]`, `GET/POST /api/recenzije`, `PATCH/DELETE /api/recenzije/[id]` |
| **Portal kupca** | `GET/PATCH /api/clients/me`, `POST /api/clients/link`, `PATCH/DELETE /api/clients/appointments/[id]`, `GET/POST /api/clients/blacklist-appeal` |
| **Push & Cron** | `GET /api/vapid-public-key`, `POST /api/notifications/register-device`, `POST /api/notifications/unregister-device`, `GET /api/cron/termin-reminder` |
| **Admin** | `GET/POST/DELETE /api/admin/data`, `GET/PATCH /api/admin/saloni`, `GET/POST/PATCH /api/admin/pretplate`, `GET/PATCH /api/admin/zalbe` |
| **Javne & Pravne** | `POST /api/contact`, `GET /api/legal/[slug]` |

---

## 3. Migracije baze (`db/migrations/`)

Migracije su poređane hronološki po datumu u nazivu fajla (kombinovani pregled najvažnijih grupa):

- **2024_01** — inicijalne dopune za notifikacije i istoriju izmjena termina.
- **2026-03-01** — osnovne tabele salona (`saloni`, `usluge`, `lager`, `termini`, `lojalnost`).
- **2026-04-14 do 2026-04-30** — portal kupca (`salon_clients`, `kupac_nalozi`, `loyalty_accounts`, `notifications`), `link_salon_client`, crna lista, `ensure_salon_client_for_booking`, ručna crna lista salona i `get_public_termin_status`.
- **2026-05-01 do 2026-05-23** — automatsko brojanje lojalnosti, autorizovano zakazivanje, potrošnja lagera, pravila otkazivanja/upozorenja, obavještenja salonu pri otkazivanju, `rashodi` za analitiku, `audit_log`, radno vrijeme salona + zaposleni (`zaposleni`), preklapanje termina, referral kod, slike usluga i upozorenje od 6h pri potvrdi termina.
- **2026-06-20 do 2026-06-28** — brend boje salona, `device_tokens` i Web Push pretplate (`endpoint`, `auth_key`, `p256dh_key`, unique constraint na `endpoint`).
- **2026-07-01 do 2026-07-10** — `auto_confirm` termina, `recenzije`, `salon_slike`, `usluge.valuta`, tabele pretplata/cjenovnika i inicijalni `podsjetnik_poslan` indeks.
- **2026-08-24 do 2026-08-28** — kontakt poruke i pravne stranice (`contact_messages`, `legal_pages`), prihvatanje uslova (`terms_accepted_at`), GDPR izolacija crne liste + nivoi blokade + `crna_lista_zalbe`, smjene i pauze zaposlenih (`smjena_od/do`, `pauza_od/do`), te `podsjetnik_24h_poslan` / `podsjetnik_1h_poslan` i prošireni tipovi u `notifications`.

> Napomena: Ako neke novije migracije još nisu pokrenute u ciljnom Supabase projektu, API rute koriste ugrađene fallback mehanizme (npr. deduplikaciju podsjetnika preko `notifications` i zaobilazne upite za `usluge` bez kolone `valuta`), ali za punu funkcionalnost preporučeno je pokrenuti sve migracije iz `db/migrations/` redoslijedom po datumu.

---

## 4. Varijable okruženja i otvorene stavke

### Potrebne i opcione varijable (`.env.example`)
- **Supabase**: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (ili `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`), te server-only **`SUPABASE_SERVICE_ROLE_SECRET`** (fallback: `SUPABASE_SERVICE_ROLE_KEY`).
- **Sajt i Mape**: `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, `GOOGLE_MAPS_EMBED_API_KEY`.
- **Web Push & Cron**: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET`.
- **Email / FCM / Twilio (opciono)**: `RESEND_API_KEY`, `EMAIL_FROM`, `SALON_ADMIN_EMAIL`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `SALON_ADMIN_WHATSAPP_NUMBER`.

### Preostala tehnička unapređenja
1. **Automatski testovi i CI** — uvođenje integracionih/E2E testova za zakazivanje, preklapanje termina, crnu listu i push/cron tokove.
2. **Real-time osvježavanje za kupca** — prelazak sa periodičnog polinga statusa termina na Supabase Realtime pretplatu.
3. **Twilio WhatsApp/SMS integracija** — zamjena stuba u `lib/whatsapp/twilio-config.ts` punim Twilio SDK-om po potrebi.
4. **Čišćenje postojećih ESLint upozorenja/grešaka** u starijim komponentama (`salon-landing-client.tsx`, `dashboard/page.tsx`) radi `0 errors` na `npm run lint`.

---

## 5. Reference

- Osnovno uputstvo za pokretanje: `README.md`
- Bezbjednosni vodič: `SECURITY.md`
- Pravila za AI agente i razvoj: `AGENTS.md`
- Istorijski nacrt portala kupca: `CLIENT_PORTAL_PLAN.md`
