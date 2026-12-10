# 3D Business Studio

Bedrijfs- en facturatie-app voor een Belgisch 3D-printbedrijf. Next.js 16 + TypeScript, Firebase (Auth, Firestore, Storage), gehost op Vercel, installeerbaar als PWA.

Gebruikershandleiding: zie `HANDLEIDING.md`.

## Architectuur

- **Client**: Firestore via `src/lib/db/query.ts`, een kleine query-bouwer (`db().from("invoices").select().eq(...)`). Elke rij hoort bij een bedrijf (`org_id`); queries worden automatisch op het actieve bedrijf gefilterd. Realtime sync via `onSnapshot` (`watch`).
- **Schema**: `src/lib/db/schema.ts` is gegenereerd uit de SQL-definities in `schema/migrations` (kolommen, standaardwaarden, types):
  `python3 scripts/gen_schema.py schema/migrations > src/lib/db/schema.ts`
- **Server**: API-routes met de Admin SDK (`src/lib/db/server.ts`). Gevoelige stappen (nummering, factuur definitief maken, betalingen, printjob afronden, terugkerende facturen, publieke offertes, webhooks) lopen als transacties in `src/lib/db/ops.ts`, aangeroepen via `POST /api/rpc/[name]`.
- **Beveiliging**: `firebase/firestore.rules` en `firebase/storage.rules` (toegang per bedrijf en rol, definitieve facturen onwijzigbaar, betalingen en integraties alleen via de server). Tokens van Etsy/Mollie/Peppol worden versleuteld met `APP_ENCRYPTION_KEY`.

## Lokaal ontwikkelen

```bash
npm install
npm i -g firebase-tools
firebase emulators:start --project demo-3dbs     # auth 9099, firestore 8080, storage 9199
cp .env.example .env.local                         # zet NEXT_PUBLIC_FIREBASE_EMULATOR=1 en PROJECT_ID=demo-3dbs
npm run dev
```

Tests:

```bash
npx vitest run                                                     # btw, UBL, Etsy-csv, bonnen
set -a; . ./.env.local; set +a; npx tsx --tsconfig tsconfig.json tests/e2e/firebase-flow.ts   # regels + servertaken tegen de emulators
node tests/e2e/ui-smoke.mjs && node tests/e2e/ui-flow.mjs          # UI (puppeteer, dev-server op :3000)
```

## Online zetten

1. Firebase-project op het Blaze-plan (nodig voor Storage), met een budgetwaarschuwing. Auth (e-mail/wachtwoord + e-maillink), Firestore en Storage in `europe-west1`.
2. Vercel-project met alle variabelen uit `.env.example`.
3. Eenmalig de regels, CORS en login-instellingen publiceren:
   ```bash
   curl -X POST https://<domein>/api/setup -H "x-setup-key: $SETUP_KEY" \
     -H "content-type: application/json" -d '{"domains":["<domein>"]}'
   ```
