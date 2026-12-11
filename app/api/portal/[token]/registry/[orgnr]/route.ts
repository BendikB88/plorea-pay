import type { NextRequest } from "next/server";
import { PAYMENTS_API_BASE, PLOREA_TIMEOUT_MS, isTimeoutError } from "@/app/lib/paymentLink";
import { looksLikePortalToken } from "@/app/lib/portal";

/**
 * Org.nr.-oppslaget for firmaopplysningene i portalen, videre til
 * `GET /portal/{token}/registry/{orgnr}`. Samme regel som kjøperskjemaet: bare
 * på nummeret, og sifrene sjekkes før kallet. 400, 404 og 429 sendes videre.
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/portal/[token]/registry/[orgnr]">) {
  const { token, orgnr } = await ctx.params;
  if (!looksLikePortalToken(token)) return Response.json({ error: "Fant ikke siden" }, { status: 404 });
  const digits = orgnr.replace(/\D/g, "");
  if (digits.length !== 9) return Response.json({ error: "Ugyldig org.nr." }, { status: 400 });

  let response: Response;
  try {
    response = await fetch(`${PAYMENTS_API_BASE}/portal/${encodeURIComponent(token)}/registry/${digits}`, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(PLOREA_TIMEOUT_MS),
    });
  } catch (err) {
    return Response.json({ error: "Oppslaget feilet" }, { status: isTimeoutError(err) ? 504 : 502 });
  }
  if ([400, 404, 429].includes(response.status)) {
    return Response.json({ error: "Oppslaget ble avvist" }, { status: response.status });
  }
  if (!response.ok) {
    console.error("Portal: registry answered", response.status);
    return Response.json({ error: "Oppslaget feilet" }, { status: 502 });
  }
  return Response.json(await response.json().catch(() => ({ status: "unavailable" })));
}
