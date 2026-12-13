# PROJECT_STATUS – 3D Business Studio

Laatst bijgewerkt: 2026-12-11 (live)

## Infrastructuur
| Onderdeel | Status |
|---|---|
| GitHub | `Cheyennevb94/3d-business-studio`, branch `main` (let op: repo staat op **public**; er staan geen geheimen in) |
| Vercel | live op https://3d-business-studio.vercel.app – project `3d-business-studio` (team cheyennevb94s-projects), regio fra1, gekoppeld aan GitHub |
| Firebase | project `d-business-studio`, web-app "3D Business Studio" aangemaakt |
| Firebase-plan | Spark (gratis). Eigenaar keurde Blaze + €5-budget goed, maar er is nog geen factureringsaccount (kaart) → Storage-bucket bestaat nog niet |
| Vercel env | `NEXT_PUBLIC_APP_URL=https://3d-business-studio.vercel.app`, publieke Firebase-config, `APP_ENCRYPTION_KEY`, `SETUP_KEY` ingesteld |
| Firestore | `(default)` in europe-west1, verwijderbeveiliging aan, regels gepubliceerd (scripts/publish-rules.py via Cloud Shell; de Admin-SA mag geen regels publiceren) |
| Auth | e-mail/wachtwoord + e-maillink aan, domein 3d-business-studio.vercel.app toegelaten |
| Servicesleutel | `FIREBASE_SERVICE_ACCOUNT` (sensitive, production) gezet via Cloud Shell; oude gelekte sleutel bbe43235… uitgeschakeld |

Na het toevoegen van de servicesleutel: redeploy en eenmalig `POST /api/setup` (header `x-setup-key`) met `{"domains":[...]}`.
Dat maakt de Firestore-database (europe-west1) aan, de opslag-bucket (vereist Blaze), publiceert de beveiligingsregels, zet CORS en activeert e-mail/wachtwoord + e-maillink en de Vercel-domeinen bij Authentication.

## Voltooid en getest (lokaal, Firebase-emulators)
- Volledige overstap Supabase → Firebase (Auth, Firestore, Storage, beveiligingsregels per bedrijf en rol).
- Servertransacties: nummering, factuur definitief maken (onwijzigbaar), betalingen, printjobs met voorraadafboeking, terugkerende facturen, publieke offerte-goedkeuring, webhooks.
- Tests: 41 unit-tests (btw, UBL, Etsy-csv, bonnen), 30/30 e2e-controles tegen de emulators (nummering, onwijzigbaarheid, betalingen, creditnota, chronologie, voorraad, cross-org toegang geweigerd), UI-smoke op 390 px en 1280 px (17 pagina's + 6 detailpagina's zonder console-fouten of horizontale overflow), UI-flow offerte → factuur → definitief (PDF/UBL-archief) → betaling → "Betaald".
- `next build`, `tsc` en eslint zonder fouten.

## Live getest (2026-12-11, Chrome, fictief testaccount + demo-omgeving)
- Registreren, bedrijf aanmaken (5 printers automatisch), wizard, dashboard: OK.
- Demo-omgeving aanmaken, offerte → factuur → definitief (DEMO-2026-0003, btw 21% correct) → betaling → "Betaald": OK.
- Prijscalculator (100 g PLA, 5 min arbeid, 40% marge → € 8,51 excl./€ 10,30 incl.): OK.
- Archiefkopie PDF/UBL: faalt zolang Storage niet bestaat; knop "Nu archiveren" toegevoegd om later te herstellen.
- VIES gaf MS_MAX_CONCURRENT_REQ (Belgische dienst overbelast) → herhaalpoging en duidelijke melding toegevoegd.

## Open
- Blaze/factureringsaccount door eigenaar (kaart) → daarna `POST /api/setup` opnieuw + `python3 scripts/publish-rules.py --storage` in Cloud Shell.
- Vercel-project is niet automatisch gekoppeld aan GitHub: deploy via Vercel MCP of koppel in Vercel → Settings → Git.
- Externe koppelingen die gegevens van de eigenaar vereisen: Peppol-accesspoint (provider kiezen), Etsy-developer-app (keystring + shared secret), Mollie-API-sleutel.
- Printerintegratie: Bambu Lab en Snapmaker hebben geen officiële publieke cloud-API; niet gebouwd (geen nep-functionaliteit).
- Vercel Hobby is enkel voor niet-commercieel gebruik; voor zakelijk gebruik is Pro nodig ($20/maand) – beslissing eigenaar.

## Update 11-12-2026 (namiddag)
- Logo-upload werkt nu zonder Firebase Storage: het logo wordt in de browser verkleind (max. 512 px) en in de bedrijfsgegevens bewaard. Het verschijnt in de app en op PDF's.
- Het label van het bedrijfsnummer volgt het land (BE ondernemingsnummer, NL KvK-nummer, DE Handelsregisternummer, FR SIREN/SIRET, enz.), in formulieren en op PDF's. Bij een klant staat het nummer nu ook op de PDF.
- Duidelijke melding als bestandsopslag nog niet actief is.

## Update 13-12-2026 – volledig gratis (Spark-plan)
- Beslissing: geen Blaze en geen Firebase Storage. Alle bestanden gaan in Firestore:
  - Archiefkopie van facturen (PDF + UBL): één document per bestand in `archived_files` (met sha256). Ze kunnen niet verwijderd of overschreven worden.
  - Andere bestanden (STL/3MF, bonnetjes, inkomende e-facturen): in stukken van 700 kB in `archived_files/{id}/chunks`, max. 20 MB per bestand. Pad: `fs:<id>/<naam>`.
  - Logo en productfoto's: verkleind als data-URL in het record.
- Alles verloopt via `/api/rpc` (Admin SDK). Clients hebben geen rechtstreekse toegang tot `archived_files`, want de regels weigeren standaard.
- Storage kan later weer aan met `NEXT_PUBLIC_FIREBASE_STORAGE_ENABLED=1`.
- Facturen maken kan ook zonder eigen btw-nummer.
- Getest tegen de emulator: archief bij definitief maken, en een STL van 1,6 MB opladen en downloaden, byte-identiek.
