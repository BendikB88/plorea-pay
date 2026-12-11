/**
 * The buyer form (API `buyer/`, 10 December 2026).
 *
 *   npm run build && node verify-buyer-form.mjs
 *
 * A stub of the payments API, the built Next server against it, and the pages
 * and two proxy routes the form uses. No deploy, no real tenant. What the API
 * does with the block is proved on the API side by scripts/test-buyer-data.mjs.
 *
 *   1. no buyerForm          -> the page it was, to the word
 *   2. ask                   -> the form first, nothing of the tenant's block
 *   3. prefill               -> the tenant's name, the e-mail masked, no phone
 *   4. hidden / submitted    -> no form, the card form as before
 *   5. a card registration   -> the form says whose card it is
 *   6. POST /api/session     -> the customer goes through untouched; without
 *                               one the body is what it was; a 400 on it comes
 *                               back with the fields and no values in the log
 *   7. GET /api/registry     -> by number, nine digits checked before the call
 */
import { spawn } from "node:child_process";
import http from "node:http";

const PORT_API = 4983;
const PORT_APP = 4984;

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

const TENANT_EMAIL = "ola.tenant@example.test";
const TENANT_PHONE = "+47 91234567";
const base = { reference: "zz-buyer", product: "Medlemskap", amount: 49900, currency: "NOK", environment: "test", expired: false, payeeName: "Fjordglott Trevare AS" };
const LINKS = {
  pl_plain: { ...base, id: "pl_plain" },
  pl_ask: { ...base, id: "pl_ask", buyerForm: { mode: "ask", submitted: false } },
  pl_pre: { ...base, id: "pl_pre", buyerForm: { mode: "prefill", submitted: false, prefill: { name: "Ola Tenantkunde", address: { line1: "Testveien 1", postalCode: "0150", city: "Oslo" }, emailMasked: "o•••@example.test" } } },
  pl_hidden: { ...base, id: "pl_hidden", buyerForm: { mode: "hidden" } },
  pl_answered: { ...base, id: "pl_answered", buyerForm: { mode: "ask", submitted: true } },
  pl_setup: { ...base, id: "pl_setup", amount: 100, kind: "setup", setupStatus: "pending", buyerForm: { mode: "ask", submitted: false } },
  pl_bad: { ...base, id: "pl_bad", buyerForm: { mode: "ask", submitted: false } }
};

const sessionBodies = [];
const registryCalls = [];
const api = http.createServer((req, res) => {
  let raw = "";
  req.on("data", c => { raw += c; });
  req.on("end", () => {
    const url = req.url || "";
    const send = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (req.method === "POST" && url === "/payments/session") {
      const body = JSON.parse(raw || "{}");
      sessionBodies.push(body);
      if (body.paymentLinkId === "pl_bad") return send(400, { error: "customer could not be used: customer.email is not an e-mail address", fields: ["customer.email is not an e-mail address"] });
      return send(201, { sessionId: "CS_stub", sessionData: "stub", environment: "test", clientKey: "test_stub" });
    }
    const reg = url.match(/^\/pay\/([^/]+)\/registry\/(\d+)$/);
    if (reg) {
      registryCalls.push(url);
      return send(200, { status: "found", orgNr: reg[2], name: "EQUINOR ASA", address: null, careOf: true });
    }
    const id = url.split("/").pop();
    const link = url.startsWith("/pay/") ? LINKS[id] : null;
    return send(link ? 200 : 404, link ?? { error: "Not found" });
  });
});
await new Promise(r => api.listen(PORT_API, "127.0.0.1", r));

// Next straight from node, without npx or a shell, so the process held is
// the server: through npx.cmd neither kill nor taskkill /T reached it on
// Windows, and every run left one listening on PORT_APP.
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
  return { status: res.status, html: (await res.text()).replace(/<!-- -->/g, "") };
};
const post = async (path, body) => {
  const res = await fetch(`http://127.0.0.1:${PORT_APP}${path}`, {
    method: "POST",
    ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {})
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

let pass = 0, fail = 0;
const check = (name, ok) => { if (ok) { pass++; console.log(`  ok    ${name}`); } else { fail++; console.log(`  FEIL  ${name}`); } };
const FORM = "Jeg er bedrift";

try {
  console.log("1. ingen buyerForm");
  const plain = await get("/pl_plain");
  check("ingen skjema", plain.status === 200 && !plain.html.includes(FORM));
  check("«Laster betalingsmåter» som før", plain.html.includes("Laster betalingsmåter"));

  console.log("\n2. ask");
  const ask = await get("/pl_ask");
  check("skjemaet først", ask.html.includes(FORM) && ask.html.includes("Hvem betaler?") && ask.html.includes("Videre til betaling"));
  check("ingen lasting av kortfeltet før skjemaet er sendt", !ask.html.includes("Laster betalingsmåter"));

  console.log("\n3. prefill");
  const pre = await get("/pl_pre");
  check("tenantens navn i feltet", pre.html.includes('value="Ola Tenantkunde"'));
  check("adressen i feltene", pre.html.includes('value="Testveien 1"') && pre.html.includes('value="0150"'));
  check("e-posten maskert som plassholder", pre.html.includes("o•••@example.test (behold)"));
  check("aldri e-posten i klartekst eller telefonen", !pre.html.includes(TENANT_EMAIL) && !pre.html.includes(TENANT_PHONE));

  console.log("\n4. hidden og allerede svart");
  const hidden = await get("/pl_hidden");
  check("hidden: intet skjema, kortfeltet lastes", !hidden.html.includes(FORM) && hidden.html.includes("Laster betalingsmåter"));
  const answered = await get("/pl_answered");
  check("svart før: intet skjema", !answered.html.includes(FORM) && answered.html.includes("Laster betalingsmåter"));

  console.log("\n5. kortregistrering");
  const setup = await get("/pl_setup");
  check("«Hvem er kortet for?» og «Videre til kort»", setup.html.includes("Hvem er kortet for?") && setup.html.includes("Videre til kort"));

  console.log("\n6. sesjonen");
  const buyer = { name: "Kari Nordmann", email: "kari.verify@example.test" };
  const s1 = await post("/api/session/pl_ask", { customer: buyer });
  const sent1 = sessionBodies.at(-1);
  check("201/200 og sesjonen tilbake", s1.status === 200 && s1.body.sessionId === "CS_stub");
  check("customer sendes urørt videre", JSON.stringify(sent1?.customer) === JSON.stringify(buyer));
  const s2 = await post("/api/session/pl_plain");
  const sent2 = sessionBodies.at(-1);
  check("uten kropp: ingen customer i kallet, som før", s2.status === 200 && sent2 && !("customer" in sent2) && Object.keys(sent2).sort().join() === "paymentLinkId,returnUrl");
  const s3 = await post("/api/session/pl_bad", { customer: { name: "X", email: "ikke-en-adresse" } });
  check("400 kommer tilbake til skjemaet med feltene", s3.status === 400 && Array.isArray(s3.body.fields) && s3.body.fields[0]?.includes("customer.email"));
  check("verdiene står ikke i serverloggen", !log.includes("ikke-en-adresse") && !log.includes("kari.verify@example.test"));

  console.log("\n7. registeroppslaget");
  const r1 = await fetch(`http://127.0.0.1:${PORT_APP}/api/registry/pl_ask/923609016`);
  const r1b = await r1.json();
  check("på nummeret, videre til API-et", r1.status === 200 && r1b.name === "EQUINOR ASA" && registryCalls.at(-1) === "/pay/pl_ask/registry/923609016");
  const before = registryCalls.length;
  const r2 = await fetch(`http://127.0.0.1:${PORT_APP}/api/registry/pl_ask/12345`);
  check("ikke ni sifre: 400 uten kall", r2.status === 400 && registryCalls.length === before);
} finally {
  await new Promise(r => { app.once("exit", r); app.kill(); setTimeout(r, 5000); });
  api.close();
}

console.log(`\n${pass}/${pass + fail} OK`);
if (fail) console.log(log.slice(-2000));
process.exit(fail ? 1 : 0);
