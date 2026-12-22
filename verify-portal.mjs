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
 *
 * Phase 2 (cancel at the end of the period, undo, company details):
 *   7. with the tenant's switches: «Si opp» only where the API says
 *      cancelable, «Avsluttes …» and «Angre» on one cancelled here, an ended
 *      one (spelled `canceled`, as the API writes it) not among the running,
 *      the details card with the e-mail masked; without them, none of it
 *   8. the proxies: cancel, resume and customer pass on the API's answer,
 *      the wrong verb or a strange id is 404 without a call, a 500 is a 502
 *      that says nothing of ours, and the registry checks the nine digits
 *
 * The payment history (API portal/history.js, 22 December 2026):
 *   9. without `payments` in the answer the page is as before; with it, every
 *      charge with its status in Norwegian, the reason as our own sentence and
 *      never a word the API did not send as a known kind, the receipt link,
 *      a partial refund, the 100 cap, a source that failed, and on the
 *      subscription what it owes and that the card must be replaced
 *  10. with it on, invoices, credit notes and payment requests beside the
 *      receipts, and the seller's colour; without it, receipts only and no colour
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
    // 0.0.0.0, where next start listens: on Windows a probe on 127.0.0.1
    // succeeds beside a server on 0.0.0.0, and the run then talks to the
    // server a previous run left behind.
    probe.listen(port, "0.0.0.0");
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
const P2 = tok("f");       // the January parts switched on
const P3 = tok("g");       // the payment history switched on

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
    { documentType: "receipt", documentNumber: "1002", date: "2026-12-01", amount: 49900, currency: "NOK", url: `https://pay.donepay.ai/kvittering/${RCPT}` },
    // Never sent without the history, but if it were the old page must not show it.
    { documentType: "invoice", documentNumber: "F-77", status: "overdue", date: "2026-11-20", amount: 125000, currency: "NOK", url: "https://pay.donepay.ai/faktura/inv_should_not_show" }
  ],
  sources: {},
  cards: [
    { paymentMethodId: "pm_new", brand: "visa", last4: "4242", expiryMonth: "03", expiryYear: "2031", isDefault: false, inUse: true },
    { paymentMethodId: "pm_old", brand: "mc", last4: "5454", expiryMonth: "01", expiryYear: "2027", isDefault: false, inUse: false }
  ]
};

const portal2 = {
  ...portal,
  cancelEnabled: true,
  customerEditable: true,
  subscriptions: [
    { subscriptionId: "sub_run", title: "Medlemskap Gull", status: "active", amount: 49900, currency: "NOK", interval: "month", nextChargeAt: "2027-01-01T06:00:00Z", card: { brand: "visa", last4: "4242" }, cancelable: true, resumable: false,
      customer: { name: "Fjordglott Trevare AS", orgNr: "923609016", address: { line1: "Storgata 1", postalCode: "0155", city: "Oslo" }, emailMasked: "k•••@example.test" } },
    { subscriptionId: "sub_owe", title: "PT-pakke", status: "past_due", amount: 120000, currency: "NOK", interval: "month", nextChargeAt: null, card: null, cancelable: false, resumable: false, customer: null },
    { subscriptionId: "sub_end", title: "Yoga", status: "canceled", amount: 29900, currency: "NOK", interval: "month", nextChargeAt: null, card: null,
      accessEndsAt: new Date(Date.now() + 10 * 86400_000).toISOString(), cancelledInPortal: true, cancelable: false, resumable: true },
    { subscriptionId: "sub_gone", title: "Vinterkort", status: "canceled", amount: 9900, currency: "NOK", interval: "month", accessEndsAt: "2026-01-01T00:00:00Z", cancelable: false, resumable: false }
  ]
};
const portal3 = {
  ...portal,
  subscriptions: [
    { subscriptionId: "sub_c", title: "Medlemskap Gull", status: "active", amount: 49900, currency: "NOK", interval: "month", nextChargeAt: "2027-01-01T06:00:00Z", card: { brand: "visa", last4: "4242" },
      outstanding: { count: 2, amount: 99800, currency: "NOK", oldestPeriodStart: "2026-10-01T00:00:00Z" }, paidUntil: "2026-10-01T00:00:00Z", cardNeedsReplacing: true }
  ],
  payments: [
    { id: "c1", subscriptionId: "sub_c", title: "Medlemskap Gull", date: "2026-12-01T06:00:00Z", amount: 49900, currency: "NOK", status: "paid", receiptUrl: `https://pay.donepay.ai/kvittering/${RCPT}` },
    { id: "c2", subscriptionId: "sub_c", title: "Medlemskap Gull", date: "2026-11-02T06:00:00Z", amount: 49900, currency: "NOK", status: "failed", failure: "insufficient_funds", attempt: 2, receiptUrl: null },
    { id: "c3", subscriptionId: "sub_c", title: "Medlemskap Gull", date: "2026-11-01T06:00:00Z", amount: 49900, currency: "NOK", status: "not_attempted", failure: "card_unusable", receiptUrl: null },
    { id: "c4", subscriptionId: "sub_c", title: "Kredittpakke", date: "2026-10-15T06:00:00Z", amount: 25000, currency: "NOK", status: "partially_refunded", refundedAmount: 10000, receiptUrl: null },
    { id: "c5", subscriptionId: "sub_c", title: "Medlemskap Gull", date: "2026-10-01T06:00:00Z", amount: 49900, currency: "NOK", status: "failed", failure: "Could not find an acquirer account", receiptUrl: null },
    { id: "c6", subscriptionId: "sub_c", title: "Medlemskap Gull", date: "2026-09-01T06:00:00Z", amount: 49900, currency: "NOK", status: "pending", receiptUrl: null }
  ],
  paymentsSource: { queried: true, failed: true, truncated: true },
  brandColor: "#123abc",
  seller: { name: "Fjordglott Trevare AS", orgNr: null, logoUrl: "https://logos.example.test/fjordglott.png?X-Amz-Signature=abc" },
  documents: [
    { documentType: "receipt", documentNumber: "1002", date: "2026-12-01", amount: 49900, currency: "NOK", url: `https://pay.donepay.ai/kvittering/${RCPT}` },
    { documentType: "invoice", documentNumber: "F-10", status: "overdue", date: "2026-11-20", amount: 125000, currency: "NOK", url: "https://pay.donepay.ai/faktura/inv_tok_10" },
    { documentType: "credit_note", documentNumber: "K-3", status: "sent", date: "2026-11-21", amount: -25000, currency: "NOK", url: "https://pay.donepay.ai/faktura/inv_tok_k3" },
    { documentType: "payment_request", documentNumber: "B-9", status: "open", date: "2026-11-25", amount: 75000, currency: "NOK", url: "https://pay.donepay.ai/krav/krav_tok_9" }
  ]
};
const forwarded = [];
const apiCalls = [];
const cardSetupBodies = [];
const api = http.createServer((req, res) => {
  let raw = "";
  req.on("data", c => { raw += c; });
  req.on("end", () => {
    const url = req.url || "";
    apiCalls.push(`${req.method} ${url}`);
    const send = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    const sm = url.match(/^\/portal\/([^/]+)\/subscriptions\/([^/]+)\/(cancel|resume|customer)$/);
    if (sm) {
      forwarded.push({ method: req.method, id: decodeURIComponent(sm[2]), action: sm[3], body: raw });
      if (decodeURIComponent(sm[1]) !== P2) return send(404, { error: "Not found" });
      if (sm[2] === "sub_owe") return send(409, { error: "A payment on this subscription is outstanding." });
      if (sm[2] === "sub_boom") return send(500, { error: "DynamoDB said ValidationException on table plorea-subscriptions" });
      if (sm[3] === "cancel") return send(200, { subscriptionId: sm[2], status: "canceled", accessEndsAt: "2027-01-01T06:00:00Z", cancelledInPortal: true });
      if (sm[3] === "resume") return send(200, { subscriptionId: sm[2], status: "active", nextChargeAt: "2027-01-01T06:00:00Z" });
      return send(400, { error: "The details are not valid", fields: ["customer.name is required"] });
    }
    const rm = url.match(/^\/portal\/([^/]+)\/registry\/(\d+)$/);
    if (rm) {
      forwarded.push({ method: req.method, action: "registry", orgNr: rm[2] });
      return send(200, { status: "found", orgNr: rm[2], name: "FJORDGLOTT TREVARE AS", address: null, careOf: true });
    }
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
    if (token === P2) return send(200, portal2);
    if (token === P3) return send(200, portal3);
    return send(404, { error: "Not found" });
  });
});
await new Promise(r => api.listen(PORT_API, "127.0.0.1", r));

// Next started straight from node, without npx or a shell, so the process
// we hold is the server: through npx.cmd, kill and taskkill /T both missed it
// on Windows and every run left one listening on PORT_APP.
const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(PORT_APP)], {
  env: { ...process.env, PLOREA_API_BASE: `http://127.0.0.1:${PORT_API}` },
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
  return { status: res.status, html: (await res.text()).replace(/<!-- -->/g, "") };
};
const post = async (path, method = "POST", body = undefined) => {
  const res = await fetch(`http://127.0.0.1:${PORT_APP}${path}`, { method, ...(body ? { body, headers: { "content-type": "application/json" } } : {}) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

let pass = 0, fail = 0;
const check = (name, ok) => { if (ok) { pass++; console.log(`  ok    ${name}`); } else { fail++; console.log(`  FEIL  ${name}`); } };

try {
  console.log("1. en levende lenke");
  const live = await get(`/portal/${LIVE}`);
  check("200 med selgerens navn", live.status === 200 && live.html.includes("Fjordglott Trevare AS"));
  check("kortene, og det som brukes er «Standard» når ingen er merket", live.html.includes("Visa •••• 4242") && live.html.includes("Mastercard •••• 5454")
    && (live.html.match(/>Standard</g) ?? []).length === 1 && /4242[\s\S]{0,400}>Standard<[\s\S]{0,800}5454[\s\S]{0,400}Gjør til standard/.test(live.html));
  check("abonnementene med beløp, intervall og kort", live.html.includes("Medlemskap Gull") && /499,00\s*kr/.test(live.html) && live.html.includes("per mnd"));
  check("en feilet betaling sies med ord", live.html.includes("Betalingen feilet"));
  check("et avsluttet abonnement står ikke blant de levende, men sammenfoldet nederst", live.html.includes("Avsluttede abonnementer (1)")
    && live.html.split("Avsluttede abonnementer (1)")[1].includes("Sommerkort") && !live.html.split("Avsluttede abonnementer (1)")[0].includes("Sommerkort"));
  check("kvitteringen lenker til kvitteringssiden", live.html.includes(`https://pay.donepay.ai/kvittering/${RCPT}`));
  check("tilbakelenken til tenantens app", live.html.includes('href="https://app.example.test/medlem"'));
  check("Legg til betalingsmetode, nytt kort fra neste trekk", live.html.includes("Legg til betalingsmetode") && live.html.includes("Det nye kortet brukes fra neste trekk."));
  check("noindex", /<meta name="robots" content="noindex, ?nofollow"/.test(live.html));
  check("ingen melding om nytt kort uten ?kort=nytt", !live.html.includes("Det nye kortet er registrert"));
  const back = await get(`/portal/${LIVE}?kort=nytt`);
  check("tilbake fra kortsiden: «på vei», ikke «byttet»", back.html.includes("Det nye kortet er registrert") && back.html.includes("brukes fra neste trekk, så snart"));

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

  console.log("\n7. si opp og firmaopplysninger");
  const p2 = await get(`/portal/${P2}`);
  check("uten bryterne: ingen Si opp, ingen Oppdater (som p2 med bryterne har)", !live.html.includes("Si opp") && !live.html.includes("Oppdater") && p2.html.includes("Oppdater") && p2.html.includes("Si opp"));
  check("Si opp én gang: bare det aktive, ikke det med utestående betaling", (p2.html.match(/>Si opp</g) ?? []).length === 1);
  check("sagt opp her: «Avsluttes» og «Angre oppsigelsen»", p2.html.includes("Avsluttes ") && p2.html.includes("Angre oppsigelsen"));
  check("et avsluttet abonnement skrevet canceled står blant de avsluttede", p2.html.includes("Avsluttede abonnementer (1)") && p2.html.split("Avsluttede abonnementer (1)")[1].includes("Vinterkort") && !p2.html.split("Avsluttede abonnementer (1)")[0].includes("Vinterkort"));
  check("fakturainformasjon: navn, org.nr. og maskert e-post", p2.html.includes("Fakturainformasjon") && p2.html.includes(">923609016<") && p2.html.includes("k•••@example.test"));
  check("bekreftelsestrinnet står ikke på siden før noen trykker", !p2.html.includes("Ja, si opp"));

  console.log("\n8. mellomleddene");
  const k1 = await post(`/api/portal/${P2}/subscriptions/sub_run/cancel`);
  check("si opp: API-ets svar videre", k1.status === 200 && k1.body.accessEndsAt === "2027-01-01T06:00:00Z" && forwarded.at(-1)?.method === "POST");
  const k2 = await post(`/api/portal/${P2}/subscriptions/sub_owe/cancel`);
  check("409 videre", k2.status === 409);
  const k3 = await post(`/api/portal/${P2}/subscriptions/sub_end/resume`);
  check("angre: API-ets svar videre", k3.status === 200 && k3.body.status === "active");
  const k4 = await post(`/api/portal/${P2}/subscriptions/sub_run/customer`, "PATCH", JSON.stringify({ customer: { name: "" } }));
  check("firmaopplysninger: kroppen og 400 med feltene videre", k4.status === 400 && k4.body.fields?.[0] === "customer.name is required"
    && forwarded.at(-1)?.method === "PATCH" && forwarded.at(-1)?.body.includes('"name":""'));
  const calls = forwarded.length;
  const k5 = await post(`/api/portal/${P2}/subscriptions/sub_run/customer`);
  const k6 = await post(`/api/portal/${P2}/subscriptions/sub_run/cancel`, "PATCH", "{}");
  const k7 = await post(`/api/portal/${P2}/subscriptions/sub_run/delete`);
  const k8 = await post(`/api/portal/${P2}/subscriptions/sub%2F..%2Fx/cancel`);
  const k9 = await post(`/api/portal/ikke-et-token/subscriptions/sub_run/cancel`);
  check("feil verb, ukjent handling, rar id eller token: 404 uten kall",
    [k5, k6, k7, k8, k9].every(k => k.status === 404) && forwarded.length === calls);
  const k10 = await post(`/api/portal/${P2}/subscriptions/sub_boom/cancel`);
  check("500 blir 502 uten API-ets tekst", k10.status === 502 && !JSON.stringify(k10.body).includes("DynamoDB"));
  const r1 = await get(`/api/portal/${P2}/registry/12345`);
  check("registeret: ni sifre før kallet", r1.status === 400 && forwarded.at(-1)?.action !== "registry");
  const r2 = await fetch(`http://127.0.0.1:${PORT_APP}/api/portal/${P2}/registry/923609016`).then(r => r.json());
  check("registeret: svaret videre, c/o sagt", r2.status === "found" && r2.careOf === true && forwarded.at(-1)?.orgNr === "923609016");

  console.log("\n9. betalingshistorikken");
  check("uten payments i svaret: ingen betalingsliste", !live.html.includes("Alle betalinger") && !p2.html.includes("Alle betalinger"));
  const p3 = await get(`/portal/${P3}`);
  // Up to the next section, whatever its heading says.
  const pay = p3.html.split("Alle betalinger (")[1]?.split("</details>")[0] ?? "";
  check("alle betalinger, sammenfoldet etter kvitteringene (Chris' rekkefølge)", p3.status === 200 && pay.length > 0
    && p3.html.indexOf("Alle betalinger (") > p3.html.indexOf(">Kvitteringer og fakturaer<"));
  check("betalt, med lenke til kvitteringen", pay.includes(">Betalt<") && pay.includes(`https://pay.donepay.ai/kvittering/${RCPT}`) && pay.includes(">Kvittering<"));
  check("feilet: vår egen setning og forsøket", pay.includes("Det var ikke nok dekning på kortet.") && pay.includes("Forsøk 2."));
  check("ikke trukket: kortet må byttes", pay.includes(">Ikke trukket<") && pay.includes("Kortet kan ikke brukes lenger. Bytt kort for å betale."));
  check("delvis refundert med beløpet", pay.includes(">Delvis refundert<") && /100,00\s*kr er betalt tilbake/.test(pay));
  check("en ukjent kategori blir den generelle setningen, aldri teksten", pay.includes("Betalingen gikk ikke gjennom.") && !pay.includes("acquirer"));
  check("venter: Behandles", pay.includes(">Behandles<"));
  check("taket og en kilde som feilet sies", pay.includes("Viser de 100 siste betalingene.") && pay.includes("Noen betalinger kunne ikke hentes akkurat nå."));
  check("abonnementet: utestående beløp og kortet må byttes", /Utestående 998,00\s*kr/.test(p3.html) && p3.html.includes("Kortet må byttes"));
  check("uten historikken: ingen utestående på abonnementet", !live.html.includes("Utestående"));

  console.log("\n10. fakturaer, krav og farge");
  const docs = p3.html.split(">Kvitteringer og fakturaer<")[1] ?? "";
  check("med historikken: overskriften sier fakturaer", docs.length > 0);
  check("fakturaen: type, nummer, Forfalt og lenke", docs.includes("Faktura") && docs.includes("nr. F-10") && docs.includes(">Forfalt<") && docs.includes("https://pay.donepay.ai/faktura/inv_tok_10"));
  check("kreditnotaen og kravet med lenke til kravsiden", docs.includes("Kreditnota") && docs.includes("Betalingskrav") && docs.includes(">Til betaling<") && docs.includes("https://pay.donepay.ai/krav/krav_tok_9"));
  check("tenantens farge på siden", p3.html.includes("#123abc"));
  check("med logo: logoen med navnet som alt-tekst, ikke navnet som tekst, ingen bokstav", /<img[^>]*class="pt-logo"[^>]*src="https:\/\/logos\.example\.test\/fjordglott\.png\?X-Amz-Signature=abc"[^>]*alt="Fjordglott Trevare AS"|<img[^>]*alt="Fjordglott Trevare AS"[^>]*class="pt-logo"/.test(p3.html.replace(/&amp;/g, "&"))
    && !p3.html.includes("pt-merchant-name") && !p3.html.includes("pt-avatar"));
  check("uten logo: bare navnet som tekst, ingen bokstav, ingen bilde", live.html.includes('class="pt-merchant-name">Fjordglott Trevare AS<')
    && !live.html.includes("pt-avatar") && !live.html.includes("pt-logo"));
  const liveDocs = live.html.split(">Kvitteringer<")[1]?.split("</section>")[0] ?? "";
  check("uten historikken: «Kvitteringer», bare kvitteringer, ingen farge",
    liveDocs.length > 0 && !liveDocs.includes("inv_should_not_show") && !liveDocs.includes("Faktura") && !live.html.includes("#123abc"));

  console.log("\n6. loggen");
  check("ingen portaltoken i serverloggen", ![LIVE, DEAD, BROKEN, NOCHANGE, ODDURL, P2, P3].some(t => log.includes(t)));
} finally {
  await new Promise(r => { app.once("exit", r); app.kill(); setTimeout(r, 5000); });
  api.close();
}

console.log(`\n${pass}/${pass + fail} OK`);
if (fail) console.log(log.slice(-2000));
process.exit(fail ? 1 : 0);
