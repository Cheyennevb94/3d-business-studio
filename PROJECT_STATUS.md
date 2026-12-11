# PROJECT_STATUS – 3D Business Studio

Laatst bijgewerkt: 2026-12-11 (live)

## Infrastructuur
| Onderdeel | Status |
|---|---|
| GitHub | `Cheyennevb94/3d-business-studio`, branch `main` (let op: repo staat op **public**; er staan geen geheimen in) |
| Vercel | live op https://3d-business-studio.vercel.app – project `3d-business-studio` (team cheyennevb94s-projects), regio fra1, gekoppeld aan GitHub |
| Firebase | project `d-business-studio`, web-app "3D Business Studio" aangemaakt |
| Firebase-plan | Spark (gratis). Blaze is **niet** actief → Storage (PDF-archief, bonnetjes, logo's, STL/3MF/G-code) werkt pas na Blaze |
| Vercel env | `NEXT_PUBLIC_APP_URL=https://3d-business-studio.vercel.app`, publieke Firebase-config, `APP_ENCRYPTION_KEY`, `SETUP_KEY` ingesteld |
| Ontbreekt | `FIREBASE_SERVICE_ACCOUNT` (servicesleutel, door eigenaar zelf in Vercel te zetten) |

Na het toevoegen van de servicesleutel: redeploy en eenmalig `POST /api/setup` (header `x-setup-key`) met `{"domains":[...]}`.
Dat maakt de Firestore-database (europe-west1) aan, de opslag-bucket (vereist Blaze), publiceert de beveiligingsregels, zet CORS en activeert e-mail/wachtwoord + e-maillink en de Vercel-domeinen bij Authentication.

## Voltooid en getest (lokaal, Firebase-emulators)
- Volledige overstap Supabase → Firebase (Auth, Firestore, Storage, beveiligingsregels per bedrijf en rol).
- Servertransacties: nummering, factuur definitief maken (onwijzigbaar), betalingen, printjobs met voorraadafboeking, terugkerende facturen, publieke offerte-goedkeuring, webhooks.
- Tests: 41 unit-tests (btw, UBL, Etsy-csv, bonnen), 30/30 e2e-controles tegen de emulators (nummering, onwijzigbaarheid, betalingen, creditnota, chronologie, voorraad, cross-org toegang geweigerd), UI-smoke op 390 px en 1280 px (17 pagina's + 6 detailpagina's zonder console-fouten of horizontale overflow), UI-flow offerte → factuur → definitief (PDF/UBL-archief) → betaling → "Betaald".
- `next build`, `tsc` en eslint zonder fouten.

## Open
- Live-test na servicesleutel (en Blaze voor bestanden).
- Externe koppelingen die gegevens van de eigenaar vereisen: Peppol-accesspoint (provider kiezen), Etsy-developer-app (keystring + shared secret), Mollie-API-sleutel.
- Printerintegratie: Bambu Lab en Snapmaker hebben geen officiële publieke cloud-API; niet gebouwd (geen nep-functionaliteit).
- Vercel Hobby is enkel voor niet-commercieel gebruik; voor zakelijk gebruik is Pro nodig ($20/maand) – beslissing eigenaar.
