import type { NextRequest } from "next/server";
import { PAYMENTS_API_BASE, PLOREA_TIMEOUT_MS, isTimeoutError } from "@/app/lib/paymentLink";
import { looksLikePortalToken } from "@/app/lib/portal";

/** Origin slik nettleseren ser den, samme regel som betalingssesjonen. */
function resolveOrigin(request: NextRequest): string {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (host) {
    const proto = request.headers.get("x-forwarded-proto") ?? "https";
    return `${proto}://${host}`;
  }
  return new URL(request.url).origin;
}

/**
 * Våre egne betalingsverter, eksakte origins og aldri et mønster — samme liste
 * som API-ets `PAY_ORIGINS_KEPT` pluss den nye verten. Siden sin egen origin
 * godtas også, så en forhåndsvisning sender til seg selv.
 */
const PAY_ORIGINS = ["https://pay.donepay.ai", "https://pay.plorea.no"];

function isOurCardPage(candidate: string, ownOrigin: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return false;
  }
  const originOk = PAY_ORIGINS.includes(parsed.origin) || parsed.origin === ownOrigin;
  return originOk && /^\/pl_[A-Za-z0-9]+$/.test(parsed.pathname) && !parsed.search && !parsed.hash;
}

/**
 * POST /api/portal/{token}/card-change
 *
 * Starter et kortbytte og svarer med lenken til vår egen kortside. Kunden
 * sendes tilbake hit etterpå, med `?kort=nytt`, så portalen kan si at kortet
 * er på vei. Ingenting byttes før kortet er bekreftet: det avgjør API-et når
 * registreringen er godkjent, ikke denne ruten.
 *
 * Tokenet logges aldri: en portallenke i en logg er en lenke gitt bort.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/portal/[token]/card-change">) {
  const { token } = await ctx.params;
  if (!looksLikePortalToken(token)) {
    return Response.json({ error: "Lenken virker ikke lenger" }, { status: 404 });
  }

  const returnUrl = `${resolveOrigin(request)}/portal/${encodeURIComponent(token)}?kort=nytt`;
  let response: Response;
  try {
    response = await fetch(`${PAYMENTS_API_BASE}/portal/${encodeURIComponent(token)}/card-setup`, {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ returnUrl }),
      signal: AbortSignal.timeout(PLOREA_TIMEOUT_MS),
    });
  } catch (err) {
    return Response.json(
      { error: "Kunne ikke starte kortbyttet akkurat nå" },
      { status: isTimeoutError(err) ? 504 : 502 }
    );
  }

  if (response.status === 404) {
    return Response.json({ error: "Lenken virker ikke lenger" }, { status: 404 });
  }
  if (response.status === 409) {
    return Response.json({ error: "Kortbytte er ikke tilgjengelig her ennå" }, { status: 409 });
  }
  if (response.status !== 201) {
    console.error("Portal: card change answered", response.status);
    return Response.json({ error: "Kunne ikke starte kortbyttet akkurat nå" }, { status: 502 });
  }

  const body = (await response.json().catch(() => null)) as { url?: unknown } | null;
  const url = typeof body?.url === "string" ? body.url : null;
  // Bare en lenke til vår egen kortside, aldri hvor som helst API-et måtte svare.
  if (!url || !isOurCardPage(url, resolveOrigin(request))) {
    console.error("Portal: card change answered without a card page link");
    return Response.json({ error: "Kunne ikke starte kortbyttet akkurat nå" }, { status: 502 });
  }
  return Response.json({ url }, { status: 201 });
}
