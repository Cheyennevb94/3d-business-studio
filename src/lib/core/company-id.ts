/**
 * Officiële benaming van het bedrijfsregistratienummer per land (EU + VK + CH).
 * Wordt gebruikt in formulieren en op documenten, zodat een Nederlandse klant een KvK-nummer krijgt,
 * een Duitse een Handelsregisternummer, enz.
 */
export interface CompanyIdInfo { label: string; short: string; placeholder: string; lookup?: (n: string) => string }

const digits = (n: string) => n.replace(/\D/g, "");

export const COMPANY_IDS: Record<string, CompanyIdInfo> = {
  BE: { label: "Ondernemingsnummer (KBO)", short: "Ondernemingsnr.", placeholder: "0123.456.789", lookup: (n) => `https://kbopub.economie.fgov.be/kbopub/zoeknummerform.html?nummer=${digits(n)}` },
  NL: { label: "KvK-nummer", short: "KvK", placeholder: "12345678", lookup: (n) => `https://www.kvk.nl/zoeken/?source=all&q=${digits(n)}` },
  LU: { label: "RCS-nummer", short: "RCS", placeholder: "B123456" },
  FR: { label: "SIREN / SIRET", short: "SIRET", placeholder: "123 456 789 00012", lookup: (n) => `https://annuaire-entreprises.data.gouv.fr/rechercher?terme=${digits(n)}` },
  DE: { label: "Handelsregisternummer", short: "HRB", placeholder: "HRB 12345 (Amtsgericht …)" },
  AT: { label: "Firmenbuchnummer", short: "FN", placeholder: "FN 123456a" },
  CH: { label: "UID-nummer", short: "UID", placeholder: "CHE-123.456.789" },
  IT: { label: "Numero REA / Codice fiscale", short: "REA", placeholder: "MI-1234567" },
  ES: { label: "NIF / CIF", short: "NIF", placeholder: "B12345678" },
  PT: { label: "NIPC", short: "NIPC", placeholder: "500123456" },
  IE: { label: "CRO-nummer", short: "CRO", placeholder: "123456" },
  GB: { label: "Company number (Companies House)", short: "Company no.", placeholder: "01234567", lookup: (n) => `https://find-and-update.company-information.service.gov.uk/company/${n.replace(/\s/g, "")}` },
  DK: { label: "CVR-nummer", short: "CVR", placeholder: "12345678" },
  SE: { label: "Organisationsnummer", short: "Org.nr", placeholder: "556123-4567" },
  FI: { label: "Y-tunnus", short: "Y-tunnus", placeholder: "1234567-8" },
  NO: { label: "Organisasjonsnummer", short: "Org.nr", placeholder: "123 456 789" },
  PL: { label: "KRS / REGON", short: "KRS", placeholder: "0000123456" },
  CZ: { label: "IČO", short: "IČO", placeholder: "12345678" },
  SK: { label: "IČO", short: "IČO", placeholder: "12345678" },
  HU: { label: "Cégjegyzékszám", short: "Cg.", placeholder: "01-09-123456" },
  RO: { label: "Nr. Registrul Comerțului", short: "Reg. Com.", placeholder: "J40/1234/2020" },
  BG: { label: "EIK", short: "EIK", placeholder: "123456789" },
  HR: { label: "OIB / MBS", short: "OIB", placeholder: "12345678901" },
  SI: { label: "Matična številka", short: "MŠ", placeholder: "1234567000" },
  EE: { label: "Registrikood", short: "Reg.kood", placeholder: "12345678" },
  LV: { label: "Reģistrācijas numurs", short: "Reģ. nr.", placeholder: "40001234567" },
  LT: { label: "Įmonės kodas", short: "Įm. kodas", placeholder: "123456789" },
  GR: { label: "Αριθμός ΓΕΜΗ (GEMI)", short: "GEMI", placeholder: "123456789000" },
  CY: { label: "Registration number (HE)", short: "HE", placeholder: "HE123456" },
  MT: { label: "Company registration number", short: "C", placeholder: "C12345" },
};

const FALLBACK: CompanyIdInfo = { label: "Bedrijfsregistratienummer", short: "Reg.nr.", placeholder: "" };

export function companyId(country?: string | null): CompanyIdInfo {
  return COMPANY_IDS[(country || "").toUpperCase()] ?? FALLBACK;
}
