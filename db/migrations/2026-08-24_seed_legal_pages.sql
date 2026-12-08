-- Seed legal_pages with EU/Balkan compliant content
-- Run this in Supabase SQL Editor after the migration

-- USLOVI KORIŠTENJA (Terms of Service)
UPDATE public.legal_pages SET
  title = 'Uslovi korištenja',
  content_html = '
<h2>1. Uvod i prihvaćanje uslova</h2>
<p>Dobrodošli u Salon Pro ("mi", "naš", "aplikacija"). Koristeći našu aplikaciju i usluge, prihvaćate ove Uslove korištenja ("Uslovi"). Molimo vas da ih pažljivo pročitate.</p>

<h2>2. Opis usluge</h2>
<p>Salon Pro je SaaS platforma za upravljanje frizerskim, kozmetičkim i drugim tipovima salona. Omogućuje: online zakazivanje termina putem javne landing stranice, upravljanje uslugama, zaposlenima, lagerom, analitiku, automatske podsjetnike, recenzije, lojalnost i crnu listu klijenata.</p>

<h2>3. Registracija i nalog</h3>
<ul>
  <li>Registracijom salon postaje "vlasnik naloga" i odgovoran je za sve aktivnosti na svom nalogu.</li>
  <li>Vlasnik mora unijeti tačne podatke (naziv, email, telefon, grad, tip salona).</li>
  <li>Lozinke se čuvaju heširane (bcrypt) – mi ih ne vidimo niti čuvamo u čitljivom obliku.</li>
</ul>

<h2>4. Pretplate i plaćanje</h3>
<ul>
  <li>Dostupni planovi: Mjesečni (29,99 €/mj), Godišnji (299 €/god), Doživotna licenca (1.200 € jednokratno).</li>
  <li>Cijene su u EUR, plaćanje obavlja se putem Stripe (kartica) ili putem fakture (dogovorno).</li>
  <li>Promo kod "Osnivac10" daje doživotnu licencu za 500 € (limitirano na 10 licenci).</li>
  <li>Preporuka: za 3 nova salona registrovana putem referal koda, godišnja pretplata snižava se na 254 €.</li>
  <li>Otkazivanje: mjesečni plan se može otkazati u bilo kom trenutku, godišnji i doživotni nisu povratni.</li>
</ul>

<h2>5. Odgovornost vlasnika salona</h3>
<ul>
  <li>Vlasnik je odgovoran za sadržaj svoje landing stranice (usluge, cjene, radno vrijeme, slike).</li>
  <li>Vlasnik mora imati sve potrebne dozvole/licence za rad (sanitarna ispravnost, craft licence itd.).</li>
  <li>Vlasnik upravlja podacima svojih klijenata u skladu sa zakonom.</li>
</ul>

<h2>6. Podaci klijenata i privatnost</h3>
<p>Detaljna obrada osobnih podataka opisana je u <a href="/privacy" style="color:#d4af37">Pravilima privatnosti</a>. Kratko: mi smo <strong>procesori</strong> podataka, vlasnik salona je <strong>kontroler</strong>. Mi ne prodajemo niti dijelišemo podatke klijenata sa trećim stranama osim za tehničke potrebe (hosting, email, push notifikacije).</p>

<h2>7. Intelektualna svojina</h3>
<ul>
  <li>Kod, dizajn, baza podataka i funkcionalnosti Salon Pro su naša intelektualna svojina.</li>
  <li>Vlasnik salona zadržava prava na svoje slike, logo, tekstove i podatke klijenata.</li>
  <li>Prilikom otkazivanja pretplate, vlasnik može izvezti svoje podatke (JSON/CSV).</li>
</ul>

<h2>8. Dostupnost i održavanje</h3>
<ul>
  <li>Ciljamo na 99,9% uptime. Planirano održavanje obavljamo noću (najčešće 02–04h).</li>
  <li>Ne garatujemo neprekidnu dostupnost (force majeure, DDoS, problemi sa dobavljačem oblaka).</li>
</ul>

<h2>9. Odricanje od garancija i ograničenje odgovornosti</h3>
<p>Usluga se pruža "kakva jest" i "kada je dostupna". Ne snosimo odgovornost za: gubitak profitа, gubitak podataka zbog greške korisnika, radnje trećih strana (Stripe, Supabase, Vercel, Firebase), ili bilo kakve indirektne štete. Naša ukupna odgovornost ograničena je na iznos plaćen u zadnjih 12 mjeseci.</p>

<h2>10. Promjene Uslova</h3>
<p>Možemo izmijeniti ove Uslove. O svim važnijim promjenama obavijestiti ćemo vas emailom najmanje 30 dana prije stupanja na snagu. Nastavak korištenja nakon promjene znači prihvaćanje novih Uslova.</p>

<h2>11. Primjenjivo pravo i rask</h3>
<ul>
  <li>Ovi Uslovi su podložni zakonima Bosne i Hercegovine / Republike Srbije / Crne Gore (prema sjedištu korisnika).</li>
  <li>Svi sporovi rješavaju se mirno, a ako to ne uspije — nadležnim sudom u sjedištu korisnika.</li>
</ul>

<h2>12. Kontakt</h3>
<p>Za pitanja oko ovih Uslova: <a href="mailto:legal@salonpro.com" style="color:#d4af37">legal@salonpro.com</a> ili putem <a href="/#contact" style="color:#d4af37">kontakt forme</a>.</p>
',
  version = 2,
  updated_at = now()
WHERE slug = 'terms';

-- PRAVILA PRIVATNOSTI (Privacy Policy)
UPDATE public.legal_pages SET
  title = 'Pravila privatnosti',
  content_html = '
<h2>1. Operator platforme i teritorijalna primena</h2>
<p>Platformu <strong>Salon Pro</strong> („mi“, „platforma“) razvija i održava osnivač platforme kao fizičko lice za potrebe salona i njihovih klijenata prvenstveno na tržištu <strong>Republike Srbije</strong> i <strong>Bosne i Hercegovine</strong>, sa tehničkom i pravnom arhitekturom usklađenom sa <strong>Opštom uredbom o zaštiti podataka Evropske unije (GDPR — Uredba (EU) 2016/679)</strong> radi podrške poslovanju i širenju na tržište Evropske unije.</p>
<p>Obrada ličnih podataka vrši se u skladu sa Zakonom o zaštiti podataka o ličnosti Republike Srbije, Zakonom o zaštiti ličnih podataka Bosne i Hercegovine i odredbama GDPR-a. Kontakt za pitanja privatnosti: <a href="mailto:privacy@salonpro.com" style="color:#d4af37">privacy@salonpro.com</a>.</p>

<h2>2. Obuhvat i uloge u obradi podataka</h2>
<p>Ova Pravila privatnosti odnose se na sve delove platforme Salon Pro: početnu prezentaciju i kontakt formu, kontrolnu tablu za vlasnike salona (Dashboard), javne stranice salona za online zakazivanje, korisnički portal za kupce, kao i prateća obaveštenja i administrativne alate.</p>
<ul>
  <li><strong>Podaci vlasnika salona i posetilaca platforme</strong>: Salon Pro nastupa kao <strong>rukovalac (kontrolor)</strong> podataka.</li>
  <li><strong>Podaci klijenata pojedinačnog salona</strong> (zakazani termini, beleške, lojalnost u okviru tog salona): vlasnik salona je <strong>rukovalac (kontrolor)</strong>, dok je Salon Pro tehnički <strong>obrađivač (procesor)</strong> podataka.</li>
  <li><strong>Jedinstveni nalog kupca i zaštita od zloupotreba</strong>: Salon Pro upravlja jedinstvenim kupac-nalogom za prijavu kod više salona i mehanizmom zaštite od zloupotreba termina (crna lista). Saloni imaju uvid <strong>isključivo u sopstvene blokirane klijente</strong> — podaci o blokiranim kupcima ne dele se između različitih salona.</li>
</ul>

<h2>3. Koje podatke prikupljamo</h2>
<h3>Od vlasnika salona i osoblja</h3>
<ul>
  <li><strong>Podaci naloga i autentifikacije</strong>: ime/naziv, email adresa, telefon, grad, kategorija salona, lozinka (isključivo heširana), podaci o sesiji i MFA verifikaciji.</li>
  <li><strong>Profil i podešavanja salona</strong>: javni link (slug), adresa, radno vreme po danima, opcija automatske potvrde termina, logo, brend boje, opis i galerija fotografija radova.</li>
  <li><strong>Poslovna evidencija</strong>: cenovnik i opis usluga (uključujući valutu i opcione fotografije), zaposleni (ime, uloga, opciona fotografija), lager i normativi potrošnje materijala po usluzi, rashodi i analitika prihoda/profita.</li>
  <li><strong>Pretplate i preporuke (referal program)</strong>: izabrani paket, status pretplate, jedinstveni referal kod i evidencija preporučenih salona.</li>
</ul>

<h3>Od klijenata salona (kupaca)</h3>
<ul>
  <li><strong>Profil i zakazivanje</strong>: ime i prezime, broj telefona, opciona email adresa, napomena uz termin, izabrana usluga, zaposleni, datum i vreme termina, status termina i istorija izmena/otkazivanja.</li>
  <li><strong>Program lojalnosti i recenzije</strong>: broj potvrđenih poseta i napredak ka nagradi (odvojeno za svaki salon), ocene (1–5), komentari i odgovori salona.</li>
  <li><strong>Zaštita termina (postepena crna lista i žalbe)</strong>: broj telefona, ime (opciono), razlog unosa, nivo i rok trajanja blokade (1. prekršaj: 7 dana; 2. prekršaj: 1 mesec; 3. prekršaj: trajna blokada), kao i eventualni tekst žalbe administratoru.</li>
</ul>

<h3>Od posetilaca i kontakt forme</h3>
<ul>
  <li><strong>Kontakt poruke</strong>: ime, email adresa i tekst poruke poslat putem kontakt forme.</li>
  <li><strong>Tehnički i bezbednosni podaci</strong>: IP adresa (rate limiting zaštita), user agent, revizioni logovi bezbednosnih događaja i pretplate za push obaveštenja (Web Push / FCM token).</li>
</ul>

<h2>4. Pravna osnova obrade (GDPR član 6)</h2>
<ul>
  <li><strong>Izvršenje ugovora (član 6.1.b)</strong> – registracija naloga, održavanje javne stranice salona, zakazivanje, izmena i potvrda termina, evidencija usluga, lagera i lojalnosti.</li>
  <li><strong>Zakonska obaveza (član 6.1.c)</strong> – poreske, računovodstvene i zakonske obaveze.</li>
  <li><strong>Legitimni interes (član 6.1.f)</strong> – bezbednost platforme, sprečavanje lažnih rezervacija i zloupotreba (crna lista, rate limiting, audit log), poslovna analitika za vlasnike salona.</li>
  <li><strong>Pristanak (član 6.1.a)</strong> – push obaveštenja u pregledaču ili na uređaju i objava recenzije.</li>
</ul>

<h2>5. Kako koristimo podatke i funkcije aplikacije</h2>
<ul>
  <li>Prikaz ponude salona, slobodnih termina i omogućavanje online zakazivanja.</li>
  <li>Slanje potvrda, izmena, otkazivanja i automatskih podsetnika pred termin putem aplikacije, Web Push / FCM poruka i emailova.</li>
  <li>Automatsko umanjenje stanja lagera pri potvrdi termina, obračun prihoda, rashoda, profita i učinka po zaposlenima i klijentima.</li>
  <li>Obračun lojalnosti po pojedinačnom salonu, primena postepenih pravila zaštite od kasnog otkazivanja ili nedolaska (7 dana → 1 mesec → trajno), uklanjanje blokade od strane salona i obrada žalbi kupaca od strane administratora.</li>
  <li>Generisanje QR koda za javnu stranicu salona lokalno u pregledaču.</li>
</ul>

<h2>6. Treće strane (obrađivači) i buduće kartično plaćanje</h2>
<p>Podatke ne prodajemo niti iznajmljujemo. Tehničku obradu poveravamo isključivo sledećim partnerima:</p>
<ul>
  <li><strong>Supabase (PostgreSQL, Auth, RLS)</strong> – baza podataka, autentifikacija i izolacija podataka (EU regioni / standardne ugovorne klauzule).</li>
  <li><strong>Cloud hosting infrastruktura (Vercel)</strong> – izvršavanje aplikacije, server-side API ruta i zakazanih podsetnika.</li>
  <li><strong>Resend</strong> – isporuka transakcijskih emailova i obaveštenja iz kontakt forme.</li>
  <li><strong>Web Push (VAPID) i Firebase Cloud Messaging (Google FCM)</strong> – isporuka push obaveštenja uz prethodni pristanak korisnika.</li>
  <li><strong>Twilio (WhatsApp)</strong> – opciona hitna obaveštenja administratoru ili salonu prilikom promena ili otkazivanja termina.</li>
  <li><strong>Google Maps Embed</strong> – prikaz mape lokacije na javnoj stranici salona kada salon upiše adresu ili grad.</li>
  <li><strong>Kartično plaćanje i buduća monetizacija (u pripremi)</strong>: kartično plaćanje trenutno nije aktivirano jer osnivač platforme kao fizičko lice razmatra model monetizacije i naplate. Kada online kartično plaćanje bude uvedeno (npr. putem licenciranog PCI-DSS procesora kao što je Stripe ili ovlašćenog lokalnog PSP partnera), platne kartice će se obrađivati direktno kod procesora — Salon Pro nikada neće videti, obrađivati niti čuvati brojeve platnih kartica, CVV kodove niti bankovne podatke.</li>
</ul>

<h2>7. Međunarodni prenosi podataka</h2>
<p>Primarna infrastruktura baze podataka nalazi se u okviru EU ili kod dobavljača koji obezbeđuju Standardne ugovorne klauzule (SCC) i adekvatne tehničke mere zaštite u skladu sa GDPR-om i propisima Srbije i BiH.</p>

<h2>8. Rokovi čuvanja podataka</h2>
<ul>
  <li>Podaci naloga salona i kupaca: dok je nalog aktivan ili dok se ne zatraži brisanje.</li>
  <li>Finansijska i pretplatnička evidencija: u skladu sa poreskim i računovodstvenim propisima (do 5 godina kod naplatnih transakcija).</li>
  <li>Revizioni i bezbednosni logovi: do 12 meseci.</li>
  <li>Automatske sigurnosne kopije (backup): do 30 dana.</li>
</ul>

<h2>9. Vaša prava</h2>
<p>U skladu sa propisima u Republici Srbiji, Bosni i Hercegovini i GDPR-om (članovi 15–22), imate pravo na pristup, ispravku, brisanje, ograničenje obrade, prenosivost, ljudsku proveru, prigovor i opoziv pristanka, kao i pritužbu nadležnom organu (Poverenik u Srbiji, AZLP u BiH ili nadležno telo u EU). Za svaki nivo blokade kupac može direktno u aplikaciji podneti žalbu administratoru radi provjere i eventualnog brisanja blokade, a salon može ukloniti blokadu svog klijenta. Odgovaramo u roku od najkasnije 30 dana.</p>

<h2>10. Bezbednosne mere</h2>
<ul>
  <li>HTTPS / TLS šifrovan prenos podataka i bezbednosna HTTP zaglavlja.</li>
  <li>Row Level Security (RLS) u bazi – svaki salon i kupac pristupa isključivo svojim podacima.</li>
  <li>Kriptografsko heširanje lozinki, serverski ključevi isključivo na serveru, rate limiting i audit logovi.</li>
  <li>Enkripcija podataka u mirovanju na nivou baze podataka (AES-256).</li>
</ul>

<h2>11. Kolačići, localStorage i Service Worker</h2>
<ul>
  <li><strong>Neophodni kolačići i sesija</strong>: tokeni za prijavu i oporavak sesije.</li>
  <li><strong>Lokalna memorija (localStorage)</strong>: status poslednjeg zahteva za termin na javnoj stranici salona i stanje prijave.</li>
  <li><strong>Service Worker</strong>: isključivo za Web Push obaveštenja uz saglasnost korisnika.</li>
  <li><strong>Bez oglasnog praćenja</strong>: ne koristimo kolačiće trećih strana za oglašavanje niti Google Analytics.</li>
</ul>

<h2>12. Maloletna lica</h2>
<p>Platforma nije namenjena samostalnom korišćenju od strane osoba mlađih od 16 godina. Ako salon unese podatke maloletnog lica radi pružanja usluge, vlasnik salona je odgovoran za saglasnost roditelja ili staratelja.</p>

<h2>13. Izmene pravila i kontakt</h2>
<p>O značajnim izmenama obaveštavamo registrovane korisnike putem emaila ili aplikacije. Za sve zahteve vezane za privatnost kontaktirajte <a href="mailto:privacy@salonpro.com" style="color:#d4af37">privacy@salonpro.com</a> ili putem <a href="/#contact" style="color:#d4af37">kontakt forme</a>.</p>
',
  version = 3,
  updated_at = now()
WHERE slug = 'privacy';