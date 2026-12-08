import { Metadata } from 'next'
import Link from 'next/link'
import React from 'react'

export const metadata: Metadata = {
  title: 'Pravila privatnosti | Salon Pro',
  description:
    'Pravila privatnosti i zaštite podataka platforme Salon Pro za Srbiju, Bosnu i Hercegovinu i EU (GDPR).',
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ marginBottom: '28px' }}>
      <h2
        style={{
          fontSize: '18px',
          fontWeight: 600,
          color: '#d4af37',
          marginBottom: '10px',
          fontFamily: 'Georgia, serif',
        }}
      >
        {title}
      </h2>
      <div style={{ fontSize: '14.5px', lineHeight: 1.75, color: 'rgba(245,240,232,0.85)' }}>{children}</div>
    </section>
  )
}

function SubTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3
      style={{
        fontSize: '15px',
        fontWeight: 600,
        color: '#f5f0e8',
        marginTop: '14px',
        marginBottom: '8px',
      }}
    >
      {children}
    </h3>
  )
}

function BulletList({ items }: { items: React.ReactNode[] }) {
  return (
    <ul style={{ paddingLeft: '20px', margin: '8px 0 12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
      {items.map((item, idx) => (
        <li key={idx}>{item}</li>
      ))}
    </ul>
  )
}

export default function PrivacyPage() {
  const GOLD = '#d4af37'

  return (
    <main style={{ background: '#0a0a0a', minHeight: '100vh', color: '#f5f0e8', fontFamily: 'sans-serif' }}>
      <style>{`
        @keyframes shimmer{0%{background-position:-200% center}100%{background-position:200% center}}
        a:hover{color:#d4af37}
      `}</style>

      <nav
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '18px 48px',
          borderBottom: '0.5px solid rgba(212,175,55,.2)',
          background: 'rgba(10,10,10,.97)',
          position: 'sticky',
          top: 0,
          zIndex: 100,
        }}
      >
        <Link
          href="/"
          style={{
            fontSize: '22px',
            fontWeight: 500,
            background: 'linear-gradient(90deg,#d4af37,#f5e17a,#d4af37)',
            backgroundSize: '200% auto',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            animation: 'shimmer 3s linear infinite',
            textDecoration: 'none',
          }}
        >
          SalonPro
        </Link>
        <Link href="/" style={{ fontSize: '14px', color: 'rgba(245,240,232,.5)', textDecoration: 'none' }}>
          ← Nazad na početnu
        </Link>
      </nav>

      <div style={{ maxWidth: '820px', margin: '0 auto', padding: '60px 24px 100px' }}>
        <h1
          style={{
            fontSize: 'clamp(28px,5vw,44px)',
            fontWeight: 700,
            fontFamily: 'Georgia,serif',
            color: '#f5f0e8',
            marginBottom: '8px',
          }}
        >
          Pravila privatnosti
        </h1>
        <p style={{ color: 'rgba(245,240,232,0.45)', marginBottom: '36px', fontSize: '14px' }}>
          Verzija 3 · Poslednje ažuriranje: 8. decembar 2026.
        </p>

        <div
          style={{
            background: '#111',
            border: '0.5px solid rgba(212,175,55,.15)',
            borderRadius: '20px',
            padding: 'clamp(24px, 5vw, 48px)',
          }}
        >
          <Section title="1. Operator platforme i teritorijalna primena">
            <p>
              Platformu <strong>Salon Pro</strong> („mi“, „platforma“) razvija i održava osnivač platforme kao fizičko
              lice za potrebe salona i njihovih klijenata prvenstveno na tržištu <strong>Republike Srbije</strong> i{' '}
              <strong>Bosne i Hercegovine</strong>, sa tehničkom i pravnom arhitekturom usklađenom sa{' '}
              <strong>Opštom uredbom o zaštiti podataka Evropske unije (GDPR — Uredba (EU) 2016/679)</strong> radi
              podrške poslovanju i širenju na tržište Evropske unije.
            </p>
            <p style={{ marginTop: '10px' }}>
              Obrada ličnih podataka vrši se u skladu sa Zakonom o zaštiti podataka o ličnosti Republike Srbije, Zakonom
              o zaštiti ličnih podataka Bosne i Hercegovine i odredbama GDPR-a. Kontakt za pitanja privatnosti:{' '}
              <a href="mailto:privacy@salonpro.com" style={{ color: GOLD }}>
                privacy@salonpro.com
              </a>
              .
            </p>
          </Section>

          <Section title="2. Obuhvat i uloge u obradi podataka">
            <p>
              Ova Pravila privatnosti odnose se na sve delove platforme Salon Pro: početnu prezentaciju i kontakt formu,
              kontrolnu tablu za vlasnike salona (Dashboard), javne stranice salona za online zakazivanje, korisnički
              portal za kupce, kao i prateća obaveštenja i administrativne alate.
            </p>
            <BulletList
              items={[
                <>
                  <strong>Podaci vlasnika salona i posetilaca platforme</strong>: Salon Pro nastupa kao{' '}
                  <strong>rukovalac (kontrolor)</strong> podataka.
                </>,
                <>
                  <strong>Podaci klijenata pojedinačnog salona</strong> (zakazani termini, beleške, lojalnost u okviru tog
                  salona): vlasnik salona je <strong>rukovalac (kontrolor)</strong>, dok je Salon Pro tehnički{' '}
                  <strong>obrađivač (procesor)</strong> podataka.
                </>,
                <>
                  <strong>Jedinstveni nalog kupca i zaštita od zloupotreba</strong>: Salon Pro upravlja jedinstvenim
                  kupac-nalogom za prijavu kod više salona i mehanizmom zaštite od zloupotreba termina (crna lista).
                  Saloni imaju uvid <strong>isključivo u sopstvene blokirane klijente</strong> — podaci o blokiranim
                  kupcima ne dele se između različitih salona.
                </>,
              ]}
            />
          </Section>

          <Section title="3. Koje podatke prikupljamo">
            <SubTitle>Od vlasnika salona i osoblja</SubTitle>
            <BulletList
              items={[
                <>
                  <strong>Podaci naloga i autentifikacije</strong>: ime/naziv, email adresa, telefon, grad, kategorija
                  salona, lozinka (isključivo u kriptografski heširanom obliku), podaci o sesiji i MFA verifikaciji.
                </>,
                <>
                  <strong>Profil i podešavanja salona</strong>: javni link (slug), adresa, radno vreme po danima, opcija
                  automatske potvrde termina, logo, brend boje, opis i galerija fotografija radova.
                </>,
                <>
                  <strong>Poslovna evidencija</strong>: cenovnik i opis usluga (uključujući valutu i opcione fotografije),
                  spisak zaposlenih (ime, uloga, opciona fotografija), lager i normativi potrošnje materijala po usluzi,
                  evidencija rashoda i analitika prihoda/profita.
                </>,
                <>
                  <strong>Pretplate i preporuke (referal program)</strong>: izabrani paket, status pretplate, jedinstveni
                  referal kod i evidencija preporučenih salona.
                </>,
              ]}
            />

            <SubTitle>Od klijenata salona (kupaca)</SubTitle>
            <BulletList
              items={[
                <>
                  <strong>Profil i zakazivanje</strong>: ime i prezime, broj telefona, opciona email adresa, napomena uz
                  termin, izabrana usluga, izabrani zaposleni, datum i vreme termina, status termina i istorija izmena
                  ili otkazivanja.
                </>,
                <>
                  <strong>Program lojalnosti i recenzije</strong>: broj potvrđenih poseta i napredak ka nagradi (odvojeno
                  za svaki salon), ocene (1–5), komentari i odgovori salona na recenzije.
                </>,
                <>
                  <strong>Zaštita termina (postepena crna lista i žalbe)</strong>: broj telefona, ime (opciono), razlog
                  unosa (nedolazak na termin, vrlo kasno otkazivanje ili ručni unos od strane salona), nivo i rok trajanja
                  blokade (1. prekršaj: 7 dana; 2. prekršaj: 1 mesec; 3. prekršaj: trajna blokada), kao i eventualni
                  tekst žalbe upućene administratoru.
                </>,
              ]}
            />

            <SubTitle>Od posetilaca i kontakt forme</SubTitle>
            <BulletList
              items={[
                <>
                  <strong>Kontakt poruke</strong>: ime, email adresa i tekst poruke poslat putem kontakt forme na
                  početnoj stranici.
                </>,
                <>
                  <strong>Tehnički i bezbednosni podaci</strong>: IP adresa (isključivo za zaštitu od prekomernih
                  zahteva — rate limiting), user agent, revizioni logovi bezbednosnih događaja i pretplate za push
                  obaveštenja (Web Push subscription / FCM token).
                </>,
              ]}
            />
          </Section>

          <Section title="4. Pravna osnova obrade (GDPR član 6)">
            <BulletList
              items={[
                <>
                  <strong>Izvršenje ugovora (član 6.1.b)</strong>: registracija naloga, održavanje javne stranice salona,
                  zakazivanje, izmena i potvrda termina, vođenje evidencije usluga, osoblja, lagera i lojalnosti.
                </>,
                <>
                  <strong>Zakonska obaveza (član 6.1.c)</strong>: ispunjavanje poreskih, računovodstvenih i zakonskih
                  obaveza kada postoje komercijalne transakcije ili zvanični zahtevi nadležnih organa.
                </>,
                <>
                  <strong>Legitimni interes (član 6.1.f)</strong>: bezbednost platforme, sprečavanje lažnih rezervacija i
                  zloupotreba (crna lista, rate limiting, audit log), poslovna analitika za vlasnike salona i unapređenje
                  stabilnosti aplikacije.
                </>,
                <>
                  <strong>Pristanak (član 6.1.a)</strong>: slanje push obaveštenja u pregledaču ili na uređaju (isključivo
                  kada korisnik sam klikne i odobri dozvolu) i objava recenzije ili komunikacija putem kontakt forme.
                </>,
              ]}
            />
          </Section>

          <Section title="5. Kako koristimo podatke i funkcije aplikacije">
            <BulletList
              items={[
                <>Prikaz ponude salona, slobodnih termina u realnom vremenu i omogućavanje zakazivanja.</>,
                <>
                  Slanje potvrda, izmena, otkazivanja i automatskih podsetnika pred termin (oko 1 sat pre termina) putem
                  obaveštenja u aplikaciji, Web Push / FCM poruka i transakcijskih emailova.
                </>,
                <>
                  Automatsko umanjenje stanja lagera pri potvrdi termina (kada je normativ podešen), obračun prihoda,
                  rashoda, profita i učinka po zaposlenima i vernim klijentima.
                </>,
                <>
                  Obračun lojalnosti po pojedinačnom salonu uz jedinstveni nalog kupca, primenu postepenih pravila zaštite
                  od kasnog otkazivanja ili nedolaska (7 dana → 1 mesec → trajno), mogućnost da salon ukloni blokadu
                  svog klijenta i obradu žalbi kupaca od strane administratora na svakom nivou blokade.
                </>,
                <>Generisanje QR koda za javnu stranicu salona (lokalno u pregledaču, bez slanja podataka trećim licima).</>,
              ]}
            />
          </Section>

          <Section title="6. Treće strane (obrađivači) i buduće kartično plaćanje">
            <p>
              Podatke ne prodajemo niti iznajmljujemo. Tehničku obradu poveravamo isključivo sledećim pouzdanim
              partnerima i servisima u skladu sa ugovorima o obradi podataka (DPA):
            </p>
            <BulletList
              items={[
                <>
                  <strong>Supabase (PostgreSQL, Auth, RLS)</strong> — baza podataka, autentifikacija i izolacija podataka
                  po salonu/korisniku (EU regioni / standardne ugovorne klauzule).
                </>,
                <>
                  <strong>Cloud hosting infrastruktura (Vercel)</strong> — izvršavanje aplikacije, server-side API ruta
                  i zakazanih podsetnika (cron poslovi).
                </>,
                <>
                  <strong>Resend</strong> — isporuka transakcijskih emailova i obaveštenja iz kontakt forme.
                </>,
                <>
                  <strong>Web Push (VAPID) i Firebase Cloud Messaging (Google FCM)</strong> — isporuka push obaveštenja u
                  pregledaču i na uređajima za korisnike koji su dali pristanak.
                </>,
                <>
                  <strong>Twilio (WhatsApp)</strong> — opciona hitna obaveštenja administratoru ili salonu prilikom
                  promena ili otkazivanja termina.
                </>,
                <>
                  <strong>Google Maps Embed</strong> — prikaz mape lokacije na javnoj stranici salona kada salon upiše
                  adresu ili grad.
                </>,
                <>
                  <strong>Kartično plaćanje i buduća monetizacija (u pripremi)</strong>: kartično plaćanje u ovom
                  trenutku <strong>nije aktivirano</strong> jer osnivač platforme kao fizičko lice razmatra održiv i
                  zakonit model monetizacije i naplate. Kada online kartično plaćanje bude uvedeno (npr. putem
                  licenciranog PCI-DSS procesora plaćanja kao što je Stripe ili ovlašćenog lokalnog PSP partnera),
                  platne kartice će se obrađivati direktno kod procesora — <strong>Salon Pro nikada neće videti,
                  obrađivati niti čuvati brojeve platnih kartica, CVV kodove niti bankovne podatke</strong>.
                </>,
              ]}
            />
          </Section>

          <Section title="7. Međunarodni prenosi podataka">
            <p>
              Primarna infrastruktura baze podataka nalazi se u okviru Evropskog ekonomskog prostora (EU) ili kod
              dobavljača koji obezbeđuju Standardne ugovorne klauzule (SCC) i adekvatne tehničke mere zaštite u skladu
              sa GDPR-om i lokalnim propisima Srbije i BiH.
            </p>
          </Section>

          <Section title="8. Rokovi čuvanja podataka">
            <BulletList
              items={[
                <>
                  <strong>Podaci naloga salona i kupaca</strong>: čuvaju se dok je nalog aktivan ili dok korisnik odnosno
                  vlasnik salona ne zatraži brisanje.
                </>,
                <>
                  <strong>Finansijska i pretplatnička evidencija</strong>: u slučaju naplatnih transakcija čuva se u
                  skladu sa važećim poreskim i računovodstvenim propisima (do 5 godina).
                </>,
                <>
                  <strong>Revizioni i bezbednosni logovi</strong>: do 12 meseci radi zaštite od zloupotreba i analize
                  incidenata.
                </>,
                <>
                  <strong>Automatske sigurnosne kopije (backup)</strong>: rotiraju se ciklično u okviru infrastructure
                  baze podataka (do 30 dana).
                </>,
              ]}
            />
          </Section>

          <Section title="9. Vaša prava">
            <p>
              U skladu sa važećim propisima u Republici Srbiji, Bosni i Hercegovini i GDPR-om (članovi 15–22), imate pravo
              na pristup podacima, ispravku netačnih podataka, brisanje („pravo na zaborav“), ograničenje obrade,
              prenosivost podataka, ljudsku proveru odluke i prigovor na obradu zasnovanu na legitimnom interesu, kao i
              opoziv datog pristanka za push obaveštenja u bilo kom trenutku.
            </p>
            <p style={{ marginTop: '10px' }}>
              U slučaju blokade naloga (1. nivo – 7 dana, 2. nivo – 1 mesec ili 3. nivo – trajna blokada), kupac na
              svakom nivou ima direktno pravo da u aplikaciji podnese <strong>žalbu administratoru</strong> radi ljudske
              provere i eventualnog brisanja blokade, a i sam salon može u svakom trenutku ukloniti blokadu svog
              klijenta. Zahteve u vezi sa terminima možete uputiti direktno salonu ili nama na{' '}
              <a href="mailto:privacy@salonpro.com" style={{ color: GOLD }}>
                privacy@salonpro.com
              </a>
              , a mi ćemo odgovoriti u roku od najkasnije 30 dana. Takođe imate pravo podnošenja pritužbe nadležnom
              nadzornom organu (Povereniku za informacije od javnog značaja i zaštitu podataka o ličnosti u Srbiji,
              Agenciji za zaštitu ličnih podataka u BiH ili nadležnom telu u EU).
            </p>
          </Section>

          <Section title="10. Bezbednosne mere">
            <BulletList
              items={[
                <>Šifrovani prenos svih podataka putem HTTPS / TLS protokola i bezbednosnih HTTP zaglavlja.</>,
                <>Row Level Security (RLS) politike u bazi tako da svaki salon i kupac pristupa isključivo svojim podacima.</>,
                <>Kriptografsko heširanje lozinki i sigurno čuvanje serverskih ključeva isključivo na serveru.</>,
                <>Ograničavanje broja zahteva (rate limiting) i reviziono beleženje osetljivih izmena.</>,
                <>Enkripcija podataka u mirovanju na nivou baze podataka (AES-256).</>,
              ]}
            />
          </Section>

          <Section title="11. Kolačići, localStorage i Service Worker">
            <BulletList
              items={[
                <>
                  <strong>Neophodni kolačići i sesija</strong>: tokeni za prijavu i sigurnosni oporavak sesije bez kojih
                  prijava i rezervacija ne mogu funkcionisati.
                </>,
                <>
                  <strong>Lokalna memorija pregledača (localStorage)</strong>: pamćenje statusa poslednjeg zahteva za
                  termin na javnoj stranici salona i stanja prijave radi bržeg učitavanja.
                </>,
                <>
                  <strong>Service Worker</strong>: registruje se isključivo za prijem Web Push obaveštenja kada to
                  korisnik zatraži.
                </>,
                <>
                  <strong>Bez oglasnog praćenja</strong>: ne koristimo kolačiće trećih strana za oglašavanje niti alate
                  poput Google Analytics-a.
                </>,
              ]}
            />
          </Section>

          <Section title="12. Maloletna lica">
            <p>
              Platforma nije namenjena samostalnom korišćenju od strane osoba mlađih od 16 godina. Ukoliko salon unosi
              podatke maloletnog lica radi pružanja usluge, vlasnik salona je odgovoran za pribavljanje saglasnosti
              roditelja ili zakonskog staratelja.
            </p>
          </Section>

          <Section title="13. Izmene pravila i kontakt">
            <p>
              Ova Pravila privatnosti mogu biti povremeno ažurirana kako bi pratila nove funkcionalnosti (uključujući
              buduće uvođenje platnog procesora) ili zakonske promene. O značajnim izmenama registrovane korisnike
              obaveštavamo putem emaila ili obaveštenja u aplikaciji, a datum poslednje verzije uvek je istaknut na vrhu
              stranice.
            </p>
            <p style={{ marginTop: '10px' }}>
              Kontakt za privatnost:{' '}
              <a href="mailto:privacy@salonpro.com" style={{ color: GOLD }}>
                privacy@salonpro.com
              </a>{' '}
              ili putem{' '}
              <Link href="/#contact" style={{ color: GOLD }}>
                kontakt forme
              </Link>
              .
            </p>
          </Section>
        </div>

        <div style={{ marginTop: '40px', textAlign: 'center' }}>
          <Link href="/" style={{ color: GOLD, textDecoration: 'none', fontWeight: 600 }}>
            ← Vrati se na početnu stranicu
          </Link>
        </div>
      </div>

      <footer
        style={{
          borderTop: '0.5px solid rgba(212,175,55,.1)',
          padding: '24px',
          textAlign: 'center',
          color: 'rgba(245,240,232,.25)',
          fontSize: '12px',
        }}
      >
        © {new Date().getFullYear()} SalonPro. Sva prava zadržana.
      </footer>
    </main>
  )
}