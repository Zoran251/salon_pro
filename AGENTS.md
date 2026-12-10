<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Project Overview & Setup

This is a single Next.js 16 App Router app (no monorepo, no Docker). The external backend dependency is a remote **Supabase** project (PostgreSQL + Auth + RLS). Default public Supabase credentials exist in `lib/env-supabase.ts`, so the app starts without `.env.local`, while server-side privileged routes require `SUPABASE_SERVICE_ROLE_SECRET`, Web Push requires `VAPID_*`, and reminders require `CRON_SECRET` (see `.env.example`).

### Quick reference

| Task | Command |
|------|---------|
| Install deps | `npm install` |
| Dev server | `npm run dev` (http://localhost:3000) |
| Lint | `npm run lint` (ESLint) |
| Build | `npm run build` |

### Key routes

- `/` — landing page (pricing, contact/consultation form)
- `/registracija` — salon owner registration
- `/login` — salon owner login
- `/dashboard` — owner dashboard (requires auth; includes manual booking, staff shifts/breaks, services, inventory, analytics, reviews, loyalty, page customization, salon-scoped blacklist)
- `/salon/[slug]` — public salon page & customer portal (booking, available slots, reviews, loyalty, appointments, appeals)
- `/demo` — demo dashboard (no auth required, good for smoke-testing UI)
- `/kupac/prijava` — customer login
- `/kupac/registracija` — customer registration
- `/admin` — platform admin panel (restricted to platform admin email; manages salons, subscriptions, blacklist, appeals, messages)
- `/privacy`, `/terms` — legal pages backed by `legal_pages`
- `/api/cron/termin-reminder` — 24h & 1h appointment reminder cron endpoint

### Gotchas

- **Node.js 20 LTS** is required (`nvm use 20` when using nvm).
- Supabase Auth and database features require a live Supabase project. The `/demo` page works without Supabase and is the best route for UI smoke tests.
- SQL migrations live in `db/migrations/` (currently spanning `2024_01` and `2026-03-01` through `2026-08-28`) and must be applied in date order to a Supabase project for full functionality. Keep server routes backward-compatible when querying recently added columns in case a target database has not yet run the latest migration.
- The codebase uses Serbian/Bosnian language for variable names, UI text, and documentation.
