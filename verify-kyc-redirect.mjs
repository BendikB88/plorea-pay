/**
 * The KYC link on our own domain (16 December 2026):
 * /kyc/<LE-id> answers 302 to platform.amendo.no/api/platform-kyc/<LE-id>,
 * and every other id answers 404, so it cannot be used as an open redirect.
 *
 *   npm run build && node verify-kyc-redirect.mjs
 *
 * The built Next server and nothing else: the route makes no calls, so no
 * stub of the payments API is needed. No deploy.
 */
import { spawn } from "node:child_process";
import http from "node:http";

const PORT_APP = 4976;
// next start listens on "::", so the probe does too. A probe on 127.0.0.1
// alone succeeded while an earlier run's server still held the port, and every
// check after it was answered by that old build (found 16 December 2026, when
// a red proof stayed green).
const taken = await new Promise(resolve => {
  const probe = http.createServer();
  probe.once("error", () => resolve(true));
  probe.once("listening", () => probe.close(() => resolve(false)));
  probe.listen(PORT_APP);
});
if (taken) {
  console.error(`AVBRYTER: port ${PORT_APP} er i bruk av en tidligere kjøring.`);
  process.exit(2);
}

const app = spawn(process.platform === "win32" ? "npx.cmd" : "npx", ["next", "start", "-p", String(PORT_APP)], {
  env: { ...process.env, PLOREA_API_BASE: "http://127.0.0.1:9" },
  stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32"
});
let log = "";
app.stdout.on("data", d => { log += d; });
app.stderr.on("data", d => { log += d; });
for (let i = 0; i < 60; i++) {
  try { await fetch(`http://127.0.0.1:${PORT_APP}/kyc/x`, { signal: AbortSignal.timeout(500), redirect: "manual" }); break; }
  catch { await new Promise(r => setTimeout(r, 500)); }
}

// A raw request, so the path reaches the server exactly as written: fetch
// would normalise "/kyc/../x" and "//evil" before sending them.
const raw = path => new Promise((resolve, reject) => {
  const req = http.request({ host: "127.0.0.1", port: PORT_APP, method: "GET", path }, res => {
    let body = "";
    res.on("data", d => { body += d; });
    res.on("end", () => resolve({ status: res.statusCode, location: res.headers.location ?? null, cache: res.headers["cache-control"] ?? "", body }));
  });
  req.on("error", reject);
  req.end();
});

let pass = 0, fail = 0;
const check = (name, ok, detail = "") => { if (ok) { pass++; console.log(`  ok    ${name}`); } else { fail++; console.log(`  FEIL  ${name}${detail ? `  -> ${detail}` : ""}`); } };

const LE = "LE322KH223222F5GVZQ4B2WS2";
try {
  console.log("1. en gyldig legal entity-id");
  const good = await raw(`/kyc/${LE}`);
  check("302", good.status === 302, String(good.status));
  check("Location er nøyaktig platform-kyc-lenken", good.location === `https://platform.amendo.no/api/platform-kyc/${LE}`, good.location);
  check("ikke cachet", /no-store/.test(good.cache), good.cache);
  const withQuery = await raw(`/kyc/${LE}?next=https://evil.example&url=//evil.example`);
  check("en query endrer ikke målet", withQuery.status === 302 && withQuery.location === `https://platform.amendo.no/api/platform-kyc/${LE}`, withQuery.location);

  console.log("\n2. alt annet er 404, uten Location");
  const bad = [
    ["for kort", `/kyc/${LE.slice(0, -1)}`],
    ["for langt", `/kyc/${LE}A`],
    ["små bokstaver", `/kyc/${LE.toLowerCase()}`],
    ["feil prefiks", `/kyc/BA${LE.slice(2)}`],
    ["bindestrek", `/kyc/${LE.slice(0, -1)}-`],
    ["full URL", "/kyc/https%3A%2F%2Fevil.example"],
    ["skråstrek kodet", `/kyc/${LE}%2Fevil`],
    ["@ i id-en", `/kyc/${LE}@evil.example`],
    ["prikk-prikk", `/kyc/..%2F..%2F${LE}`],
    ["mellomrom", `/kyc/%20${LE}`],
    ["unicode", `/kyc/${LE.slice(0, -1)}%C3%98`],
    ["tom", "/kyc/%20"]
  ];
  for (const [name, path] of bad) {
    const r = await raw(path);
    check(`${name}: 404 og ingen Location`, r.status === 404 && r.location === null, `${r.status} ${r.location}`);
  }
  // Next normalises a double slash itself, with a 308 to a path on this same
  // host. That is not our route answering, and it is not off-site: the rule
  // is that nothing ever points to another host.
  for (const [name, path] of [["to skråstreker", "/kyc//evil.example"], ["rå unicode", `/kyc/${LE.slice(0, -1)}Ø`], ["skråstrek-bakoverstrek", "/kyc/%5C%5Cevil.example"]]) {
    const r = await raw(path);
    const offSite = r.location !== null && !(r.location.startsWith("/") && !r.location.startsWith("//"));
    check(`${name}: ingen redirect til en annen host`, !offSite && r.location !== `https://platform.amendo.no/api/platform-kyc/${LE}`, `${r.status} ${r.location}`);
  }
  const deeper = await raw(`/kyc/${LE}/evil.example`);
  check("ekstra segment: ingen redirect", deeper.status !== 302 && deeper.status !== 301 && deeper.location === null, `${deeper.status} ${deeper.location}`);
} finally {
  // The tree first, then the shell: killing the shell first orphans next and
  // leaves taskkill /T nothing to follow. And wait for it to be gone, or the
  // next run meets this server.
  if (process.platform === "win32") {
    await new Promise(resolve => spawn("taskkill", ["/pid", String(app.pid), "/T", "/F"], { shell: true, stdio: "ignore" }).on("exit", resolve));
  }
  app.kill();
}

console.log(`\n${pass}/${pass + fail} OK`);
if (fail) console.log(log.slice(-2000));
process.exit(fail ? 1 : 0);
