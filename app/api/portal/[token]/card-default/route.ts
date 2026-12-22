import type { NextRequest } from "next/server";
import { PAYMENTS_API_BASE, PLOREA_TIMEOUT_MS, isTimeoutError } from "@/app/lib/paymentLink";
import { looksLikePortalToken } from "@/app/lib/portal";

/**
 * POST /api/portal/{token}/card-default
 *
 * The customer chooses which stored card is the default, through
 * `POST /portal/{token}/card-default`. Only `paymentMethodId` is sent on:
 * the API checks that the card is this customer's and is a stored card, and
 * answers 404 otherwise. The token is never logged.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/portal/[token]/card-default">) {
  const { token } = await ctx.params;
  if (!looksLikePortalToken(token)) return Response.json({ error: "Lenken virker ikke lenger" }, { status: 404 });
  const body = (await request.json().catch(() => null)) as { paymentMethodId?: unknown } | null;
  const paymentMethodId = typeof body?.paymentMethodId === "string" ? body.paymentMethodId : "";
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(paymentMethodId)) {
    return Response.json({ error: "Ukjent kort" }, { status: 400 });
  }
  let response: Response;
  try {
    response = await fetch(`${PAYMENTS_API_BASE}/portal/${encodeURIComponent(token)}/card-default`, {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ paymentMethodId }),
      signal: AbortSignal.timeout(PLOREA_TIMEOUT_MS),
    });
  } catch (err) {
    return Response.json({ error: "Kunne ikke lagre akkurat nå" }, { status: isTimeoutError(err) ? 504 : 502 });
  }
  if (response.status === 404) return Response.json({ error: "Fant ikke kortet" }, { status: 404 });
  if (!response.ok) {
    console.error("Portal: card default answered", response.status);
    return Response.json({ error: "Kunne ikke lagre akkurat nå" }, { status: 502 });
  }
  return Response.json({ paymentMethodId }, { status: 200 });
}
