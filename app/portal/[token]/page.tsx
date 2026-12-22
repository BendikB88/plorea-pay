/**
 * Kundeportalen: pay.donepay.ai/portal/{token}
 *
 * Fase 1: kortet og kvitteringene. Firmaopplysninger og oppsigelse kommer
 * senere (PLAN-kundeportal-donepay-20261208, punkt 4 og 5), og siden later
 * ikke som om de finnes.
 */
import { notFound } from "next/navigation";
import LinkUnavailable from "@/app/[id]/LinkUnavailable";
import { fetchPortal } from "@/app/lib/portal";
import PortalView from "./PortalView";
import { BrandAccent } from "@/app/components/BrandAccent";

export const metadata = {
  title: "Kundeside · Done Pay",
  // En personlig side bak et token skal aldri havne i et søk.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ kort?: string }>;
}) {
  const { token } = await params;
  const { kort } = await searchParams;
  const result = await fetchPortal(token);

  // Samme regel som kvitteringen: bare et ekte «finnes ikke» blir 404. Et
  // tidsavbrudd er ikke det, og skal ikke se ut som at lenken er død.
  if (!result.ok) {
    if (result.reason === "not-found") notFound();
    return (
      <LinkUnavailable
        message="Kunne ikke hente kundesiden akkurat nå"
        body="Prøv igjen om litt."
      />
    );
  }

  // The seller's colour, as on the payment page. Renders nothing without one.
  return (
    <>
      <BrandAccent color={result.portal.brandColor} />
      <PortalView token={token} portal={result.portal} cardJustAdded={kort === "nytt"} />
    </>
  );
}
