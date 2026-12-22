/**
 * The order page of a Checkout Session (API `checkout/`, 22 December 2026).
 *
 *   npm run build && node verify-checkout.mjs
 *
 * A stub of the payments API, the built Next server against it. What the API
 * does with the order is proved by scripts/test-checkout-sessions.mjs.
 *
 *   1. a link without `checkout` -> the card page it was, to the word
 *   2. English (Chris's page): the order on the left, the form and card on
 *      the right, the fixed consent with the seller's name, the terms link
 *   3. Norwegian: the same in nb-NO, money and dates as a Norwegian writes them
 *   4. Swedish words, prices including VAT, charged today
 *   5. after the card: complete, processing, failed, expired in the order's language
 *   6. POST /api/checkout-buyer: the customer through untouched; a 400 comes
 *      back with the API's field names and nothing the buyer typed in the log
 */
import { spawn } from "node:child_process";
import http from "node:http";

const PORT_API = 4993;
const PORT_APP = 4994;

for (const port of [PORT_API, PORT_APP]) {
  const taken = await new Promise(resolve => {
    const probe = http.createServer();
    probe.once("error", () => resolve(true));
    probe.once("listening", () => probe.close(() => resolve(false)));
    probe.listen(port, "127.0.0.1");
  });
  if (taken) {
    console.error(`AVBRYTER: port ${port} er i bruk av en tidligere kjøring.`);
    process.exit(2);
  }
}

const base = { amount: 0, currency: "NOK", environment: "test", expired: false, payeeName: "DONE.AI NORWAY AS", kind: "setup", setupStatus: "pending", cardCheck: "zero" };
const ORDER = {
  status: "open",
  title: "DoneAI Business",
  lines: [
    { name: "DoneAI Business", quantity: 1, unit: "seat", unitAmount: 778800, amount: 778800, vatRate: 0.25 },
    { name: "Ekstra postboks", quantity: 2, unitAmount: 12000, amount: 24000, vatRate: 0.25 }
  ],
  pricesIncludeVat: false,
  currency: "NOK",
  interval: "year",
  subtotal: 802800,
  vatAmount: 200700,
  vatByRate: [{ vatRate: 0.25, net: 802800, vat: 200700 }],
  total: 1003500,
  startDate: "2027-01-01",
  chargesToday: false,
  successUrl: "https://crm.example.test/billing/done?session={CHECKOUT_SESSION_ID}",
  cancelUrl: "https://crm.example.test/billing",
  termsUrl: "https://crm.example.test/terms"
};
const LINKS = {
  pl_plain: { ...base, id: "pl_plain", amount: 100, cardCheck: undefined },
  pl_en: { ...base, id: "pl_en", checkout: { ...ORDER, locale: "en-GB", logoUrl: "https://logos.example.test/done.png?X-Amz-Signature=abc" }, buyerForm: { mode: "prefill", submitted: false, prefill: { name: "Tester AS", emailMasked: "f•••@tenant.example" } } },
  pl_nb: { ...base, id: "pl_nb", checkout: { ...ORDER, locale: "nb-NO" }, buyerForm: { mode: "prefill", submitted: false } },
  pl_sv: {
    ...base, id: "pl_sv", currency: "NOK", cardCheck: "cancel", amount: 100,
    checkout: { ...ORDER, locale: "sv-SE", pricesIncludeVat: true, chargesToday: true, termsUrl: undefined, interval: "month",
      lines: [{ name: "Pro", quantity: 1, unitAmount: 34875, amount: 34875, vatRate: 0.25 }],
      subtotal: 27900, vatAmount: 6975, vatByRate: [{ vatRate: 0.25, net: 27900, vat: 6975 }], total: 34875 },
    buyerForm: { mode: "prefill", submitted: false }
  },
  pl_done: { ...base, id: "pl_done", setupStatus: "completed", checkout: { ...ORDER, locale: "en-GB", status: "complete" } },
  pl_proc: { ...base, id: "pl_proc", checkout: { ...ORDER, locale: "nb-NO", status: "processing" } },
  pl_fail: { ...base, id: "pl_fail", checkout: { ...ORDER, locale: "nb-NO", status: "failed" } },
  pl_exp: { ...base, id: "pl_exp", checkout: { ...ORDER, locale: "en-GB", status: "expired" } }
};

const buyerBodies = [];
const api = http.createServer((req, res) => {
  let raw = "";
  req.on("data", c => { raw += c; });
  req.on("end", () => {
    const url = req.url || "";
    const send = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (req.method === "POST" && url === "/payments/session") {
      return send(201, { sessionId: "CS_stub", sessionData: "stub", environment: "test", clientKey: "test_stub" });
    }
    const buyer = url.match(/^\/pay\/([^/]+)\/buyer$/);
    if (req.method === "POST" && buyer) {
      const body = JSON.parse(raw || "{}");
      buyerBodies.push({ id: buyer[1], body });
      if (body.customer?.email === "ikke-en-adresse") return send(400, { error: "customer could not be used: customer.email is not an e-mail address", fields: ["customer.email is not an e-mail address"] });
      if (buyer[1] === "pl_done") return send(409, { error: "The checkout session is no longer open" });
      return send(200, { saved: true });
    }
    const id = url.split("/").pop();
    const link = url.startsWith("/pay/") ? LINKS[id] : null;
    return send(link ? 200 : 404, link ?? { error: "Not found" });
  });
});
await new Promise(r => api.listen(PORT_API, "127.0.0.1", r));

const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(PORT_APP)], {
  env: { ...process.env, PLOREA_API_BASE: `http://127.0.0.1:${PORT_API}`, ADYEN_CLIENT_KEY_TEST: "test_stub_client_key" },
  stdio: ["ignore", "pipe", "pipe"]
});
let log = "";
app.stdout.on("data", d => { log += d; });
app.stderr.on("data", d => { log += d; });

for (let i = 0; i < 60; i++) {
  try { await fetch(`http://127.0.0.1:${PORT_APP}/`, { signal: AbortSignal.timeout(500) }); break; }
  catch { await new Promise(r => setTimeout(r, 500)); }
}
const get = async path => {
  const res = await fetch(`http://127.0.0.1:${PORT_APP}${path}`, { cache: "no-store" });
  const html = (await res.text()).replace(/<!-- -->/g, "");
  // The rendered page, without the RSC payload that repeats the API's data.
  const shown = html.split("<script")[0] + html.split("</script>").slice(1).map(s => s.split("<script")[0]).join("");
  return { status: res.status, html, shown };
};
const post = async (path, body) => {
  const res = await fetch(`http://127.0.0.1:${PORT_APP}${path}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

let pass = 0, fail = 0;
const check = (name, ok) => { if (ok) { pass++; console.log(`  ok    ${name}`); } else { fail++; console.log(`  FEIL  ${name}`); } };
const has = (page, ...parts) => parts.every(p => page.shown.includes(p));

try {
  console.log("1. en lenke uten checkout");
  const plain = await get("/pl_plain");
  check("kortsiden som før, ingen bestillingsside", plain.status === 200 && plain.html.includes("Laster kortregistrering") && !plain.html.includes("co-shell"));

  console.log("\n2. engelsk (Chris' side)");
  const en = await get("/pl_en");
  check("200 og bestillingssiden", en.status === 200 && en.html.includes("co-shell"));
  check("venstre: selger, «Subscribe to», totalen per år", has(en, "DONE.AI NORWAY AS", "Subscribe to DoneAI Business", "NOK 10,035.00", "per year"));
  check("linjene med antall, enhet og enhetspris", has(en, "1 seat × NOK 7,788.00", "NOK 7,788.00", "2 × NOK 120.00", "NOK 240.00"));
  check("mva. og totalen fra startdatoen", has(en, "VAT (25%)", "NOK 2,007.00", "Total from 1 January 2027", "Nothing is charged before 1 January 2027."));
  check("tilbakepil til cancelUrl", en.shown.includes('href="https://crm.example.test/billing"'));
  check("høyre: fakturainformasjon, e-post, firma, org.nr., adresse", has(en, "Billing information", "Billing email", "Receipts are sent here.", "Company name", "Org no.", "Street address", "Postcode", "City", "Norway"));
  check("prefill: firmanavnet i feltet, e-posten maskert, aldri i klartekst", en.shown.includes('value="Tester AS"') && en.shown.includes("f•••@tenant.example"));
  check("kortet på samme side, 0 kr-sjekken forklart", has(en, "Payment method", "Your card is checked without charging anything.") && en.shown.includes('id="co-card"'));
  check("«Subscribe» og samtykket med selgerens navn", has(en, ">Subscribe<", "By subscribing, you let DONE.AI NORWAY AS charge your card for this and future payments. You can cancel at any time."));
  check("«Read the terms» til termsUrl", has(en, "Read the terms") && en.shown.includes('href="https://crm.example.test/terms"'));
  check("«Powered by Done Pay»", has(en, "Powered by", "Done Pay"));
  check("med logo: logoen med selgerens navn som alt-tekst, ingen bokstav", /<img[^>]*class="co-logo"[^>]*>/.test(en.shown)
    && en.shown.includes('alt="DONE.AI NORWAY AS"') && en.shown.includes("logos.example.test/done.png") && !en.shown.includes("pay-avatar") && !en.shown.includes("co-merchant-name"));

  console.log("\n3. norsk");
  const nb = await get("/pl_nb");
  check("«Abonner på», kroner og «per år»", has(nb, "Abonner på DoneAI Business", "10 035,00 kr", "per år"));
  check("«Mva. (25 %)», «Totalt fra 1. januar 2027», «Ingenting trekkes før»", has(nb, "Mva. (25 %)", "2 007,00 kr", "Totalt fra 1. januar 2027", "Ingenting trekkes før 1. januar 2027."));
  check("skjemaet på norsk", has(nb, "Fakturainformasjon", "Faktura-e-post", "Kvitteringer sendes hit.", "Firmanavn", "Org.nr.", "Slå opp", "Gateadresse", "Norge"));
  check("«Abonner» og samtykket på norsk", has(nb, ">Abonner<", "Ved å abonnere lar du DONE.AI NORWAY AS trekke kortet ditt for denne og fremtidige betalinger. Du kan si opp når som helst."));
  check("ingen vilkårslenke uten termsUrl? (her finnes den)", has(nb, "Les vilkårene"));
  check("uten logo: navnet som tekst, ingen bokstav, intet bilde", nb.shown.includes('class="co-merchant-name">DONE.AI NORWAY AS<')
    && !nb.shown.includes("pay-avatar") && !nb.shown.includes("co-logo"));

  console.log("\n4. svensk, inkl. mva., trekkes i dag");
  const sv = await get("/pl_sv");
  check("svenske ord og «per månad»", has(sv, "Prenumerera på DoneAI Business", "per månad", "Faktureringsuppgifter", ">Prenumerera<"));
  check("inkl. mva.: «Varav moms», «Totalt i dag», trekkes i dag", has(sv, "Varav moms (25", "Totalt i dag", "Den första betalningen dras i dag."));
  check("1 kr-sjekken med avbrudd forklart", has(sv, "Kortet kontrolleras med", "Det är bara en kontroll, inte en betalning."));
  check("ingen vilkårslenke uten termsUrl", !sv.shown.includes("Läs villkoren"));

  console.log("\n5. etter kortet");
  check("complete: «Your subscription is ready»", has(await get("/pl_done"), "Your subscription is ready"));
  check("processing: «Abonnementet opprettes»", has(await get("/pl_proc"), "Abonnementet opprettes"));
  check("failed: kortet lagret, ingenting trukket", has(await get("/pl_fail"), "Abonnementet ble ikke opprettet", "ingenting er trukket"));
  check("expired: «This order has expired»", has(await get("/pl_exp"), "This order has expired"));

  console.log("\n6. kjøperen lagres");
  const customer = { name: "Kjøper AS", email: "kjoper.verify@example.test", orgNr: "923609016", address: { line1: "Storgata 1", postalCode: "0155", city: "Oslo", country: "NO" } };
  const ok = await post("/api/checkout-buyer/pl_en", { customer, extra: "dropped" });
  check("200, og customer videre urørt (og ikke mer)", ok.status === 200 && JSON.stringify(buyerBodies.at(-1)?.body) === JSON.stringify({ customer }));
  const bad = await post("/api/checkout-buyer/pl_en", { customer: { name: "X", email: "ikke-en-adresse" } });
  check("400 med API-ets feltnavn", bad.status === 400 && bad.body.fields?.[0] === "customer.email is not an e-mail address");
  const closed = await post("/api/checkout-buyer/pl_done", { customer });
  check("409 når bestillingen ikke er åpen", closed.status === 409);
  check("verdiene står ikke i serverloggen", !log.includes("ikke-en-adresse") && !log.includes("kjoper.verify@example.test"));
} finally {
  await new Promise(r => { app.once("exit", r); app.kill(); setTimeout(r, 5000); });
  api.close();
}

console.log(`\n${pass}/${pass + fail} OK`);
if (fail) console.log(log.slice(-2000));
process.exit(fail ? 1 : 0);
