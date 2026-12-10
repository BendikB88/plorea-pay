import type { NextRequest } from "next/server";
import {
  PAYMENTS_API_BASE,
  PLOREA_TIMEOUT_MS,
  fetchPaymentLink,
  isTimeoutError,
  type PaymentLinkResult,
} from "@/app/lib/paymentLink";

/** 404 når lenken ikke finnes, 504 ved timeout mot Plorea, ellers 502. */
function linkErrorResponse(reason: Extract<PaymentLinkResult, { ok: false }>["reason"]) {
  if (reason === "not-found") {
    return Response.json({ error: "Fant ikke betalingslenken" }, { status: 404 });
  }

  return Response.json(
    { error: "Kunne ikke hente betalingslenken" },
    { status: reason === "timeout" ? 504 : 502 }
  );
}

/** Origin slik nettleseren ser den — Adyen krever at returnUrl matcher client key sine origins. */
function resolveOrigin(request: NextRequest): string {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");

  if (host) {
    const proto = request.headers.get("x-forwarded-proto") ?? "https";
    return `${proto}://${host}`;
  }

  return new URL(request.url).origin;
}

export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/session/[id]">
) {
  const { id } = await ctx.params;

  const result = await fetchPaymentLink(id);
  if (!result.ok) return linkErrorResponse(result.reason);

  const { link } = result;
  if (link.expired) {
    return Response.json({ error: "Betalingslenken er utløpt" }, { status: 410 });
  }

  // Miljøet på lenken avgjør hvilket nøkkelpar vi bruker — både mot Plorea og Adyen.
  const isLive = link.environment === "live";

  // /payments/session er uautentisert — paymentLinkId er hemmeligheten. Nøkkelen
  // sendes likevel når den finnes, men mangler den er det ikke lenger blokkerende.
  const apiKey = isLive
    ? process.env.PLOREA_API_KEY_LIVE
    : process.env.PLOREA_API_KEY_TEST;

  const clientKey = isLive
    ? process.env.ADYEN_CLIENT_KEY_LIVE
    : process.env.ADYEN_CLIENT_KEY_TEST;

  if (!clientKey) {
    console.error(`Adyen client key mangler for miljø ${link.environment}`);
    return Response.json({ error: "Betaling er ikke konfigurert" }, { status: 500 });
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "X-Environment": isLive ? "live" : "test",
  };

  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  /**
   * Kjøperens egne opplysninger fra skjemaet (API `buyer/`), når siden har et.
   * Sendes videre urørt: API-et er det som sjekker dem, og det leser feltet
   * bare for en lenke der skjemaet er på. Ingen kropp er det samme som før.
   */
  let customer: unknown = undefined;
  try {
    const text = await request.text();
    if (text) customer = (JSON.parse(text) as { customer?: unknown })?.customer;
  } catch {
    return Response.json({ error: "Kunne ikke lese opplysningene" }, { status: 400 });
  }

  // Engangsbetaling: beløp, referanse, splits og merchant hentes fra link-recorden
  // på serversiden, så vi sender kun lenke-id og hvor kunden skal tilbake.
  let setupResponse: Response;
  try {
    setupResponse = await fetch(`${PAYMENTS_API_BASE}/payments/session`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        paymentLinkId: id,
        returnUrl: `${resolveOrigin(request)}/${id}`,
        ...(customer !== undefined ? { customer } : {}),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(PLOREA_TIMEOUT_MS),
    });
  } catch (err) {
    console.error(`Sesjonsoppretting for lenke ${id} feilet`, err);
    return Response.json(
      { error: "Kunne ikke starte betalingen" },
      { status: isTimeoutError(err) ? 504 : 502 }
    );
  }

  if (!setupResponse.ok) {
    const { status } = setupResponse;
    const body = await setupResponse.text().catch(() => "");
    // Bare statusen i loggen når kjøperen sendte opplysninger: et 400-svar på
    // dem navngir feltene, og verdiene skal ikke ligge i en logg.
    console.error(
      `Sesjonsoppretting for lenke ${id} feilet (${status})`,
      customer !== undefined ? "(kjøperopplysninger sendt, svaret logges ikke)" : body.slice(0, 500)
    );

    // Et 400 på kjøperens opplysninger går tilbake til skjemaet med feltene.
    if (status === 400 && customer !== undefined) {
      let fields: string[] = [];
      try {
        const parsed = JSON.parse(body) as { fields?: unknown };
        if (Array.isArray(parsed.fields)) fields = parsed.fields.filter((f): f is string => typeof f === "string");
      } catch {
        // Ingen felter å vise; skjemaet viser den generelle meldingen.
      }
      return Response.json({ error: "Opplysningene kunne ikke brukes", fields }, { status: 400 });
    }

    // 404/409 sendes videre så klienten ser hva som skjedde; alt annet er en feil hos Plorea.
    return Response.json(
      { error: "Kunne ikke starte betalingen" },
      { status: status === 404 || status === 409 ? status : 502 }
    );
  }

  // Plorea kan sende videre Adyen sitt sesjonssvar (id/data) i stedet for sessionId/sessionData.
  let session: { sessionId?: string; id?: string; sessionData?: string; data?: string };
  try {
    session = ((await setupResponse.json()) ?? {}) as typeof session;
  } catch (err) {
    console.error(`Sesjonssvaret for lenke ${id} kunne ikke leses`, err);
    return Response.json(
      { error: "Kunne ikke starte betalingen" },
      { status: isTimeoutError(err) ? 504 : 502 }
    );
  }

  // Debug: hvilke felt Plorea faktisk returnerer — kun nøklene, aldri verdiene.
  console.log(`Sesjonssvar for lenke ${id} (${setupResponse.status})`, Object.keys(session));

  const sessionId = session.sessionId ?? session.id;
  const sessionData = session.sessionData ?? session.data;

  if (!sessionId || !sessionData) {
    console.error(`Sesjonssvaret for lenke ${id} manglet sessionId/sessionData`);
    return Response.json({ error: "Kunne ikke starte betalingen" }, { status: 502 });
  }

  return Response.json({
    sessionId,
    sessionData,
    clientKey,
    environment: link.environment,
  });
}

/**
 * Konfigurasjon uten å opprette sesjon. Brukes når kunden kommer tilbake fra en
 * redirect (Vipps, 3DS) og betalingen bare skal fullføres — da finnes sesjonen
 * allerede, og lenken kan ha blitt markert som betalt/utløpt i mellomtiden.
 */
export async function GET(
  _request: NextRequest,
  ctx: RouteContext<"/api/session/[id]">
) {
  const { id } = await ctx.params;

  const result = await fetchPaymentLink(id);
  if (!result.ok) return linkErrorResponse(result.reason);

  const { link } = result;
  const clientKey =
    link.environment === "live"
      ? process.env.ADYEN_CLIENT_KEY_LIVE
      : process.env.ADYEN_CLIENT_KEY_TEST;

  if (!clientKey) {
    console.error(`Adyen client key mangler for miljø ${link.environment}`);
    return Response.json({ error: "Betaling er ikke konfigurert" }, { status: 500 });
  }

  return Response.json({ clientKey, environment: link.environment });
}
