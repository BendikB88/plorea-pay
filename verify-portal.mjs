/**
 * The customer portal, phase 1 (API `portal/`, 11 December 2026).
 *
 *   npm run build && node verify-portal.mjs
 *
 * A stub of the payments API, the built Next server against it, the page and
 * the card-change proxy. No deploy, no real tenant. What the API does with a
 * session, a card change and the receipts is proved on the API side by
 * scripts/test-portal-customer-ref.mjs.
 *
 *   1. a live link         -> seller, cards with the one in use, subscriptions
 *                             with amount and card, receipts to /kvittering
 *   2. a dead link         -> 404 with one message for every reason
 *   3. a malformed token   -> 404 without asking the API
 *   4. the API failing     -> not a 404: the link may well be alive
 *   5. card change         -> our card page only, back here with ?kort=nytt
 *   6. the token never in the server log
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

const tok = c => `prtl_${c.repeat(43)}`;
const LIVE = tok("a");
const DEAD = tok("b");
const BROKEN = tok("c");   // the API answers 500
const NOCHANGE = tok("d"); // card change answers 409
const ODDURL = tok("e");   // card change answers with a URL that is not our card page
const RCPT = "rcpt_AbCdEfGhIjKlMnOpQrStUv";

const portal = {
  expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  returnUrl: "https://app.example.test/medlem",
  seller: { name: "Fjordglott Trevare AS", orgNr: null },
  customer: { customerId: null, name: null, email: null },
  subscriptions: [
    { subscriptionId: "sub_1", title: "Medlemskap Gull", status: "active", amount: 49900, currency: "NOK", interval: "month", nextChargeAt: "2027-01-01T06:00:00Z", card: { brand: "visa", last4: "4242" } },
    { subscriptionId: "sub_2", title: "PT-pakke", status: "past_due", amount: 120000, currency: "NOK", interval: "month", nextChargeAt: null, card: { brand: "visa", last4: "4242" } },
    { subscriptionId: "sub_3", title: "Sommerkort", status: "cancelled", amount: 9900, currency: "NOK", interval: "month", card: null }
  ],
  documents: [
    { documentType: "receipt", documentNumber: "1002", date: "2026-12-01", amount: 49900, currency: "NOK", url: `https://pay.donepay.ai/kvittering/${RCPT}` }
  ],
  sources: {},
  cards: [
    { paymentMethodId: "pm_new", brand: "visa", last4: "4242", expiryMonth: "03", expiryYear: "2031", isDefault: false, inUse: true },
    { paymentMethodId: "pm_old", brand: "mc", last4: "5454", expiryMonth: "01", expiryYear: "2027", isDefault: false, inUse: false }
  ]
};

const apiCalls = [];
const cardSetupBodies = [];
const api = http.createServer((req, res) => {
  let raw = "";
  req.on("data", c => { raw += c; });
  req.on("end", () => {
    const url = req.url || "";
    apiCalls.push(`${req.method} ${url}`);
    const send = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    const m = url.match(/^\/portal\/([^/]+)(\/card-setup)?$/);
    if (!m) return send(404, { error: "Not found" });
    const token = decodeURIComponent(m[1]);
    if (m[2]) {
      cardSetupBodies.push(JSON.parse(raw || "{}"));
      if (token === NOCHANGE) return send(409, { error: "Card change is not available here yet" });
      if (token === ODDURL) return send(201, { paymentMethodId: "pm_x", url: "https://angriper.example/pl_abc" });
      if (token === LIVE) return send(201, { paymentMethodId: "pm_x", url: "https://pay.donepay.ai/pl_abc123", expiresAt: null });
      return send(404, { error: "Not found" });
    }
    if (token === BROKEN) return send(500, { error: "boom" });
    if ([LIVE, NOCHANGE, ODDURL].includes(token)) return send(200, portal);
    return send(404, { error: "Not found" });
  });
});
await new Promise(r => api.listen(PORT_API, "127.0.0.1", r));

const app = spawn(process.platform === "win32" ? "npx.cmd" : "npx", ["next", "start", "-p", String(PORT_APP)], {
  env: { ...process.env, PLOREA_API_BASE: `http://127.0.0.1:${PORT_API}` },
  stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32"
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
  return { status: res.status, html: (await res.text()).replace(/<!-- -->/g, "") };
};
const post = async path => {
  const res = await fetch(`http://127.0.0.1:${PORT_APP}${path}`, { method: "POST" });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

let pass = 0, fail = 0;
const check = (name, ok) => { if (ok) { pass++; console.log(`  ok    ${name}`); } else { fail++; console.log(`  FEIL  ${name}`); } };

try {
  console.log("1. en levende lenke");
  const live = await get(`/portal/${LIVE}`);
  check("200 med selgerens navn", live.status === 200 && live.html.includes("Fjordglott Trevare AS"));
  check("kortene, og bare det som brukes er «I bruk»", live.html.includes("Visa •••• 4242") && live.html.includes("Mastercard •••• 5454") && (live.html.match(/I bruk/g) ?? []).length === 1);
  check("abonnementene med beløp, intervall og kort", live.html.includes("Medlemskap Gull") && /499,00\s*kr/.test(live.html) && live.html.includes("per måned"));
  check("en feilet betaling sies med ord", live.html.includes("Betalingen feilet"));
  check("et avsluttet abonnement står ikke blant de levende", live.html.includes("Avsluttede abonnementer: Sommerkort"));
  check("kvitteringen lenker til kvitteringssiden", live.html.includes(`https://pay.donepay.ai/kvittering/${RCPT}`));
  check("tilbakelenken til tenantens app", live.html.includes('href="https://app.example.test/medlem"'));
  check("Bytt kort", live.html.includes("Bytt kort"));
  check("noindex", /<meta name="robots" content="noindex, ?nofollow"/.test(live.html));
  check("ingen melding om nytt kort uten ?kort=nytt", !live.html.includes("Det nye kortet er registrert"));
  const back = await get(`/portal/${LIVE}?kort=nytt`);
  check("tilbake fra kortsiden: «på vei», ikke «byttet»", back.html.includes("Det nye kortet er registrert") && back.html.includes("flyttes over så snart"));

  console.log("\n2. en død lenke");
  const dead = await get(`/portal/${DEAD}`);
  check("404 med én melding", dead.status === 404 && dead.html.includes("Lenken virker ikke lenger"));

  console.log("\n3. en feilformet lenke");
  const before = apiCalls.length;
  const bad = await get("/portal/sub_1-chg_1");
  check("404 uten å spørre API-et", bad.status === 404 && apiCalls.length === before);

  console.log("\n4. API-et feiler");
  const broken = await get(`/portal/${BROKEN}`);
  check("ikke 404: lenken kan godt leve", broken.status === 200 && broken.html.includes("Kunne ikke hente kundesiden akkurat nå"));

  console.log("\n5. kortbytte");
  const c1 = await post(`/api/portal/${LIVE}/card-change`);
  check("201 med lenke til vår kortside", c1.status === 201 && c1.body.url === "https://pay.donepay.ai/pl_abc123");
  check("returnUrl er portalen med ?kort=nytt", /\/portal\/prtl_a{43}\?kort=nytt$/.test(cardSetupBodies.at(-1)?.returnUrl ?? ""));
  const c2 = await post(`/api/portal/${NOCHANGE}/card-change`);
  check("409 videre, på norsk", c2.status === 409 && c2.body.error === "Kortbytte er ikke tilgjengelig her ennå");
  const c3 = await post(`/api/portal/${ODDURL}/card-change`);
  check("en lenke som ikke er vår kortside slippes ikke ut", c3.status === 502 && !JSON.stringify(c3.body).includes("angriper"));
  const c4 = await post(`/api/portal/${DEAD}/card-change`);
  check("død lenke: 404", c4.status === 404);
  const before5 = apiCalls.length;
  const c5 = await post("/api/portal/ikke-et-token/card-change");
  check("feilformet: 404 uten kall", c5.status === 404 && apiCalls.length === before5);

  console.log("\n6. loggen");
  check("ingen portaltoken i serverloggen", ![LIVE, DEAD, BROKEN, NOCHANGE, ODDURL].some(t => log.includes(t)));
} finally {
  app.kill();
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(app.pid), "/T", "/F"], { shell: true });
  api.close();
}

console.log(`\n${pass}/${pass + fail} OK`);
if (fail) console.log(log.slice(-2000));
process.exit(fail ? 1 : 0);
