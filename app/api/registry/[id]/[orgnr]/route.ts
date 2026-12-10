import type { NextRequest } from "next/server";
import { PAYMENTS_API_BASE, PLOREA_TIMEOUT_MS, isTimeoutError } from "@/app/lib/paymentLink";

/**
 * Org.nr.-oppslaget for kjøperskjemaet, videre til `GET /pay/{id}/registry/{orgnr}`.
 *
 * Bare på nummeret — det finnes ingen navnesøk, her eller i API-et. Sifrene
 * sjekkes før kallet så en åpenbar skrivefeil ikke koster et oppslag; API-et
 * sjekker mod 11 og taket per lenke selv. Status 400, 404, 409, 410 og 429
 * sendes videre som de er, så skjemaet kan si hva som skjedde.
 */
export async function GET(
  _request: NextRequest,
  ctx: RouteContext<"/api/registry/[id]/[orgnr]">
) {
  const { id, orgnr } = await ctx.params;
  const digits = orgnr.replace(/\D/g, "");
  if (digits.length !== 9) {
    return Response.json({ error: "Ugyldig org.nr." }, { status: 400 });
  }

  let response: Response;
  try {
    response = await fetch(
      `${PAYMENTS_API_BASE}/pay/${encodeURIComponent(id)}/registry/${digits}`,
      {
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(PLOREA_TIMEOUT_MS),
      }
    );
  } catch (err) {
    console.error(`Registeroppslag for lenke ${id} feilet`, err);
    return Response.json({ error: "Oppslaget feilet" }, { status: isTimeoutError(err) ? 504 : 502 });
  }

  if ([400, 404, 409, 410, 429].includes(response.status)) {
    return Response.json({ error: "Oppslaget ble avvist" }, { status: response.status });
  }
  if (!response.ok) {
    console.error(`Registeroppslag for lenke ${id} feilet (${response.status})`);
    return Response.json({ error: "Oppslaget feilet" }, { status: 502 });
  }

  try {
    return Response.json(await response.json());
  } catch (err) {
    console.error(`Registersvaret for lenke ${id} kunne ikke leses`, err);
    return Response.json({ error: "Oppslaget feilet" }, { status: 502 });
  }
}
