import type { NextRequest } from "next/server";
import { PAYMENTS_API_BASE, PLOREA_TIMEOUT_MS, isTimeoutError } from "@/app/lib/paymentLink";
import { looksLikePortalToken } from "@/app/lib/portal";

/**
 * Si opp, angre og firmaopplysninger, videre til API-et:
 *
 *   POST  /api/portal/{token}/subscriptions/{id}/cancel    -> POST  …/cancel
 *   POST  /api/portal/{token}/subscriptions/{id}/resume    -> POST  …/resume
 *   PATCH /api/portal/{token}/subscriptions/{id}/customer  -> PATCH …/customer
 *
 * Ingenting avgjøres her: API-et sjekker sesjonen, bryterne og eierskapet. Svaret
 * sendes videre med statusen og kroppen API-et ga, unntatt en feil hos oss, som
 * blir 502 med en norsk setning. Tokenet logges aldri.
 */
const ACTIONS = { cancel: "POST", resume: "POST", customer: "PATCH" } as const;
type Action = keyof typeof ACTIONS;
type Ctx = RouteContext<"/api/portal/[token]/subscriptions/[id]/[action]">;

async function forward(request: NextRequest, ctx: Ctx, method: "POST" | "PATCH") {
  const { token, id, action } = await ctx.params;
  if (!looksLikePortalToken(token) || !(action in ACTIONS) || ACTIONS[action as Action] !== method) {
    return Response.json({ error: "Fant ikke siden" }, { status: 404 });
  }
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) {
    return Response.json({ error: "Fant ikke abonnementet" }, { status: 404 });
  }
  const body = method === "PATCH" ? await request.text() : "{}";
  if (body.length > 4000) return Response.json({ error: "For mye tekst" }, { status: 413 });

  let response: Response;
  try {
    response = await fetch(
      `${PAYMENTS_API_BASE}/portal/${encodeURIComponent(token)}/subscriptions/${encodeURIComponent(id)}/${action}`,
      {
        method,
        cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body,
        signal: AbortSignal.timeout(PLOREA_TIMEOUT_MS),
      }
    );
  } catch (err) {
    return Response.json({ error: "Kunne ikke lagre akkurat nå" }, { status: isTimeoutError(err) ? 504 : 502 });
  }
  if (response.status >= 500) {
    console.error("Portal:", action, "answered", response.status);
    return Response.json({ error: "Kunne ikke lagre akkurat nå" }, { status: 502 });
  }
  const answer = await response.json().catch(() => ({}));
  return Response.json(answer, { status: response.status });
}

export async function POST(request: NextRequest, ctx: Ctx) {
  return forward(request, ctx, "POST");
}

export async function PATCH(request: NextRequest, ctx: Ctx) {
  return forward(request, ctx, "PATCH");
}
