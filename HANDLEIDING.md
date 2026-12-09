# 3D Business Studio – korte handleiding

## 1. Eerste keer
1. Ga naar de app-URL en kies **Registreren**. Bevestig je e-mailadres via de mail.
2. De **installatiewizard** vraagt je bedrijfsgegevens, btw-regeling (normaal of vrijstellingsregeling kleine ondernemingen), IBAN, huisstijl en je printers. De 5 printers (2× Bambu Lab X2D, A1, H3C, Snapmaker U1) staan al klaar; vul aankoopprijs en vermogen aan voor een juiste kostprijs per uur.
3. Wil je eerst rondkijken? Zet linksonder **Demomodus** aan: alles met fictieve gegevens, volledig gescheiden van je echte administratie.
4. Op gsm of tablet: open de URL in de browser en kies **Toevoegen aan beginscherm**. De app synchroniseert automatisch tussen je toestellen.

## 2. Dagelijks werk
- **+ knop** (rechtsonder): snel een klant, offerte, bestelling, factuur of berekening maken. **Ctrl K** zoekt overal.
- **Calculator**: sleep een 3MF/G-code van Bambu Studio, OrcaSlicer of Snapmaker in het vak; printtijd en gram worden overgenomen als ze in het bestand staan (STL bevat die niet, dan vul je ze zelf in). Kies marge of opslag, of geef je gewenste winst in. Met één klik maak je er een product of offerte van.
- **Offertes**: verstuur de link; de klant keurt digitaal goed. Daarna één klik naar bestelling, voorschotfactuur of factuur.
- **Facturen**: alles bewaart automatisch. **Definitief maken** geeft het volgende nummer, en dan kan de factuur niet meer gewijzigd worden (wettelijk). Fouten corrigeer je met een **creditnota**. Bij buitenlandse of speciale btw-gevallen vraagt de app je om de btw-behandeling te bevestigen.
- **Bestellingen**: Kanban-bord en kalender. Plan printopdrachten in **Planning**; bij **Klaar** wordt het filament van de rol afgetrokken en tellen de printuren voor onderhoud.
- **Uitgaven**: neem een foto van een bonnetje, klik **Tekst herkennen** en controleer de voorgestelde gegevens voor je opslaat. E-facturen (UBL/XML) kan je rechtstreeks importeren.
- **Betalingen**: registreer betalingen op de factuur (overschrijving met EPC-QR en gestructureerde mededeling, contant, Bancontact, ...). Met Mollie krijg je betaallinks die automatisch als betaald gemarkeerd worden.

## 3. Btw en boekhouding
- **Btw-overzicht** per maand/kwartaal met een indicatieve roostertoewijzing voor je aangifte en een aparte OSS-tabel.
- **Export**: Excel, CSV, PDF-facturen, UBL-bestanden en bonnetjes per periode voor je boekhouder.
- Dit is een hulpmiddel: laat aangiftes altijd nakijken door je boekhouder. Facturen 10 jaar bewaren (de app bewaart PDF en UBL bij definitief maken).

## 4. Koppelingen (Instellingen → Integraties)
| Koppeling | Wat je nodig hebt | Kost |
|---|---|---|
| Peppol (verplicht voor B2B sinds 2026) | Account bij een erkend Peppol Access Point + API-sleutel | Afhankelijk van provider, soms gratis voor kleine volumes |
| Etsy | Gratis Etsy-ontwikkelaarsapp (keystring + shared secret) | Gratis |
| Mollie | Mollie-account + API-sleutel | Per transactie |
| Zonder koppeling | Etsy-CSV importeren, UBL downloaden en zelf uploaden | Gratis |

Bambu Lab en Snapmaker hebben geen officiële API; printerstatus beheer je via de planning.

## 5. Veiligheid en back-up
- Elke organisatie ziet enkel haar eigen gegevens (beveiliging op databaseniveau). Rollen: eigenaar, beheerder, medewerker, boekhouder (alleen lezen).
- API-sleutels worden versleuteld bewaard en enkel op de server gebruikt.
- **Instellingen → Privacy & back-up**: download een volledige back-up, bekijk het auditlog of anonimiseer een klant (GDPR).
- Automatiseringen staan in **Instellingen → Automatiseringen** en kan je elk afzetten. De app verstuurt nooit iets naar klanten zonder jouw klik.
