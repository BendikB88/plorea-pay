import type { NextRequest } from "next/server";
import { PAYMENTS_API_BASE, PLOREA_TIMEOUT_MS, isTimeoutError } from "@/app/lib/paymentLink";

/**
 * The order page's buyer details, on to `POST /pay/{id}/buyer` (API
 * `checkout/`, 22 December 2026). Saved when the buyer presses Subscribe,
 * just before the card is sent; the API checks every field with the same
 * rules the card page's session uses.
 *
 * Only `customer` is passed on, and the details are never written to the log:
 * a 400 comes back with the API's field names, which say what is wrong
 * without repeating what the buyer typed.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/checkout-buyer/[id]">) {
  const { id } = await ctx.params;
  let customer: unknown;
  try {
    customer = ((await request.json()) as { customer?: unknown }).customer;
  } catch {
    return Response.json({ error: "Ugyldig forespørsel" }, { status: 400 });
  }

  let response: Response;
  try {
    response = await fetch(`${PAYMENTS_API_BASE}/pay/${encodeURIComponent(id)}/buyer`, {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ customer }),
      signal: AbortSignal.timeout(PLOREA_TIMEOUT_MS),
    });
  } catch (err) {
    console.error(`Kjøperen for bestilling ${id} ble ikke lagret`, (err as Error)?.name);
    return Response.json({ error: "Lagringen feilet" }, { status: isTimeoutError(err) ? 504 : 502 });
  }

  if (response.status === 400) {
    const answer = (await response.json().catch(() => ({}))) as { fields?: unknown };
    const fields = Array.isArray(answer.fields) ? answer.fields.filter((f) => typeof f === "string") : [];
    return Response.json({ error: "Opplysningene kunne ikke brukes", fields }, { status: 400 });
  }
  if ([404, 409, 410].includes(response.status)) {
    return Response.json({ error: "Bestillingen er ikke åpen" }, { status: response.status });
  }
  if (!response.ok) {
    console.error(`Kjøperen for bestilling ${id} ble ikke lagret (${response.status})`);
    return Response.json({ error: "Lagringen feilet" }, { status: 502 });
  }
  return Response.json({ saved: true });
}
