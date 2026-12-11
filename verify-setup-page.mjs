/**
 * The card registration page (kind "setup", API USE_OWN_SETUP_PAGE,
 * 4 December 2026).
 *
 *   npm run build && node verify-setup-page.mjs
 *
 * A stub of the payments API, the built Next server against it, and four
 * pages: an open registration, a completed one, an expired one, and an
 * ordinary payment link that must read exactly what it read before. No
 * deploy, no real tenant. The payment itself (Drop-in, the provider) is
 * proved on the API side by scripts/test-own-setup-page.mjs.
 */
import { spawn } from "node:child_process";
import http from "node:http";

const PORT_API = 4973;
const PORT_APP = 4974;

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

const base = { reference: "pmsetup_zz", amount: 100, currency: "NOK", environment: "test", expired: false, payeeName: "Fjordglott Trevare AS" };
const LINKS = {
  pl_open: { ...base, id: "pl_open", kind: "setup", setupStatus: "pending", product: "Medlemskap" },
  pl_done: { ...base, id: "pl_done", kind: "setup", setupStatus: "completed" },
  pl_gone: { ...base, id: "pl_gone", kind: "setup", setupStatus: "pending", expired: true },
  pl_pay: { id: "pl_pay", reference: "zz-verify", product: "Medlemskap", amount: 49900, currency: "NOK", merchantName: "Fjordglott Trevare AS", environment: "test", status: "created", expired: false }
};

const api = http.createServer((req, res) => {
  const id = (req.url || "").split("/").pop();
  const body = (req.url || "").startsWith("/pay/") ? LINKS[id] : null;
  res.writeHead(body ? 200 : 404, { "content-type": "application/json" });
  res.end(JSON.stringify(body ?? { error: "Not found" }));
});
await new Promise(r => api.listen(PORT_API, "127.0.0.1", r));

// Next straight from node, without npx or a shell, so the process held is
// the server: through npx.cmd neither kill nor taskkill /T reached it on
// Windows, and every run left one listening on PORT_APP.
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

let pass = 0, fail = 0;
const check = (name, ok) => { if (ok) { pass++; console.log(`  ok    ${name}`); } else { fail++; console.log(`  FEIL  ${name}`); } };

try {
  console.log("1. en åpen kortregistrering");
  const open = await get("/pl_open");
  check("200 og siden, ikke fallback", open.status === 200 && !open.html.includes('class="unavailable"'));
  check("sier hva beløpet er", open.html.includes("Bekreftelsesbeløp"));
  check("forklarer at kortet lagres", open.html.includes("Kortet lagres for senere trekk"));
  check("laster kortregistrering, ikke betalingsmåter", open.html.includes("Laster kortregistrering") && !open.html.includes("Laster betalingsmåter"));
  check("ikke «Å betale»", !open.html.includes("Å betale"));
  check("1,00 kr", /1,00\s*kr/.test(open.html));
  check("mottakerens navn", open.html.includes("Fjordglott Trevare AS"));

  console.log("\n2. en fullført kortregistrering");
  const done = await get("/pl_done");
  check("fallback-siden", done.html.includes('class="unavailable"'));
  check("«Kortet er allerede lagret»", done.html.includes("Kortet er allerede lagret"));
  // The rendered paragraph, not the whole HTML: the not-found boundary is
  // preloaded in the RSC payload and carries the payment link's sentence.
  check("avsnittet sier «Du kan lukke denne siden.»", done.html.includes('<p class="unavailable-body">Du kan lukke denne siden.</p>'));

  console.log("\n3. en utløpt kortregistrering");
  const gone = await get("/pl_gone");
  check("«Lenken for kortregistrering er utløpt»", gone.html.includes("Lenken for kortregistrering er utløpt"));

  console.log("\n4. en vanlig betalingslenke er uendret");
  const pay = await get("/pl_pay");
  check("«Å betale» og «Laster betalingsmåter»", pay.html.includes("Å betale") && pay.html.includes("Laster betalingsmåter"));
  check("ingen kortregistreringstekst", !pay.html.includes("Bekreftelsesbeløp") && !pay.html.includes("Kortet lagres"));
} finally {
  await new Promise(r => { app.once("exit", r); app.kill(); setTimeout(r, 5000); });
  api.close();
}

console.log(`\n${pass}/${pass + fail} OK`);
if (fail) console.log(log.slice(-2000));
process.exit(fail ? 1 : 0);
