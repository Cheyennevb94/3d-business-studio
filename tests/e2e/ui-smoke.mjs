// UI-rooktest: registreren, organisatie + demo aanmaken, alle pagina's openen op gsm- en desktopformaat.
import puppeteer from "puppeteer-core";
const BASE = "http://localhost:3000";
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(`[pageerror] ${page.url()} ${e.message}`));
page.on("console", (m) => { if (m.type() === "error" && !/favicon|Download the React DevTools|Failed to load resource.*(404)/.test(m.text())) errors.push(`[console] ${page.url()} ${m.text().slice(0, 300)}`); });
await page.setViewport({ width: 1280, height: 900 });
await page.goto(`${BASE}/login`, { waitUntil: "networkidle2" });
await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent === "Registreren").click());
const mail = `ui-${Date.now()}@test.be`;
await page.type('input[type="email"]', mail);
await page.type('input[type="password"]', "wachtwoord123");
await page.click('button.w-full');
await page.waitForFunction(() => location.pathname === "/onboarding", { timeout: 30000 });
await page.waitForSelector("input");
await page.type("input", "Testatelier");
await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Starten")).click());
await new Promise((r) => setTimeout(r, 6000));
console.log("na onboarding-start:", page.url());
await page.screenshot({ path: "/tmp/ui-onboarding.png" });
const clickText = (t) => page.evaluate((t) => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes(t)); if (b) b.click(); return !!b; }, t);
const fill = async (label, val) => { const h = await page.evaluateHandle((l) => { const lab = [...document.querySelectorAll("label")].find((x) => x.textContent.trim().startsWith(l)); return lab?.querySelector("input") ?? lab?.parentElement?.querySelector("input"); }, label); const el = h.asElement(); if (el) { await el.click({ clickCount: 3 }); await el.type(val); } else console.log("veld niet gevonden", label); };
await fill("Adres (straat en nummer)", "Kerkstraat 1"); await fill("Postcode", "9000"); await fill("Vestigingsplaats", "Gent"); await fill("Btw-nummer", "BE0403170701");
await new Promise((r) => setTimeout(r, 1500));
for (let k = 0; k < 6; k++) { await clickText("Volgende"); await new Promise((r) => setTimeout(r, 500)); }
console.log("klaar-knop:", await clickText("Klaar, naar het dashboard"));
await page.waitForFunction(() => location.pathname === "/", { timeout: 20000 }).catch(() => {});
await new Promise((r) => setTimeout(r, 3000));
console.log("dashboard:", page.url()); await page.screenshot({ path: "/tmp/ui-after-finish.png" });
await page.goto(`${BASE}/instellingen?tab=demo`, { waitUntil: "networkidle2" });
await new Promise((r) => setTimeout(r, 2000));
await clickText("Demo-omgeving aanmaken");
await page.waitForFunction(() => document.body.innerText.includes("Demomodus actief"), { timeout: 60000 }).catch(() => console.log("demo niet actief?"));
await new Promise((r) => setTimeout(r, 3000));
const pages = ["/", "/klanten", "/offertes", "/facturen", "/bestellingen", "/calculator", "/planning", "/producten", "/printers", "/voorraad", "/betalingen", "/uitgaven", "/btw", "/peppol", "/etsy", "/export", "/instellingen"];
const summary = {};
for (const vp of [{ width: 390, height: 844, isMobile: true }, { width: 1280, height: 900 }]) {
  await page.setViewport(vp);
  for (const p of pages) {
    await page.goto(BASE + p, { waitUntil: "networkidle2" });
    await new Promise((r) => setTimeout(r, 1500));
    const info = await page.evaluate(() => ({ text: document.body.innerText.length, overflow: document.documentElement.scrollWidth > window.innerWidth + 2 }));
    summary[`${vp.width} ${p}`] = info;
    if (vp.width === 390 && ["/", "/facturen", "/bestellingen"].includes(p)) await page.screenshot({ path: `/tmp/ui-m${p.replace(/\//g, "_") || "_home"}.png` });
    if (vp.width === 1280 && ["/", "/planning", "/btw"].includes(p)) await page.screenshot({ path: `/tmp/ui-d${p.replace(/\//g, "_") || "_home"}.png` });
  }
}
// detailpagina's
const links = await (async () => { await page.goto(BASE + "/facturen", { waitUntil: "networkidle2" }); await new Promise((r) => setTimeout(r, 1500)); return page.evaluate(() => [...document.querySelectorAll("a")].map((a) => a.getAttribute("href")).filter((h) => /^\/(facturen|offertes|klanten|bestellingen|producten|printers)\/[^/]+$/.test(h ?? "") && !h.endsWith("nieuw"))); })();
for (const base of ["/klanten", "/offertes", "/bestellingen", "/producten", "/printers"]) {
  await page.goto(BASE + base, { waitUntil: "networkidle2" }); await new Promise((r) => setTimeout(r, 1500));
  const l = await page.evaluate((b) => [...document.querySelectorAll("a")].map((a) => a.getAttribute("href")).find((h) => h && h.startsWith(b + "/") && !h.endsWith("nieuw")), base);
  if (l) links.push(l);
}
for (const l of [...new Set(links)].slice(0, 12)) { await page.goto(BASE + l, { waitUntil: "networkidle2" }); await new Promise((r) => setTimeout(r, 2000)); summary[l] = { text: await page.evaluate(() => document.body.innerText.length) }; }
const fl = links.find((l) => l.startsWith("/facturen/")); if (fl) await page.goto(BASE + fl, { waitUntil: "networkidle2" }); await new Promise((r) => setTimeout(r, 2500));
await page.screenshot({ path: "/tmp/ui-d_factuur.png", fullPage: false });
console.log(JSON.stringify(summary));
await browser.close();
console.log(errors.length ? errors.join("\n") : "geen fouten");
