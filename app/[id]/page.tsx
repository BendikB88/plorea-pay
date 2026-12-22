import { notFound } from "next/navigation";
import { fetchPaymentLink } from "@/app/lib/paymentLink";
import LinkUnavailable from "./LinkUnavailable";
import PaymentPage from "./PaymentPage";
import { BrandAccent } from "@/app/components/BrandAccent";
import CheckoutPage from "./CheckoutPage";
import { checkoutText } from "@/app/lib/checkoutText";

export const metadata = {
  title: "Betaling · Plorea",
};

export default async function Page({ params }: PageProps<"/[id]">) {
  const { id } = await params;
  const result = await fetchPaymentLink(id);

  // A real 404 for a link that is not there, and only for that: a timeout
  // means we did not manage to ask, not that the link is gone.
  if (!result.ok) {
    if (result.reason === "not-found") notFound();
    return <LinkUnavailable message="Kunne ikke hente betalingslenken akkurat nå" />;
  }

  /**
   * An expired link stays 200 on purpose. It is not missing — it existed, it
   * was this one, and "gone" is a different thing to tell somebody than "never
   * was". 410 would be the literal answer and there is no way to send one from
   * here; 404 would be wrong, so the status stays 200 and the page says it.
   */
  /**
   * A Checkout Session (API `checkout/`). Its own page in its own language,
   * and its own words for the states after the card: the card page's «Kortet
   * er allerede lagret» would be true and say nothing about the subscription.
   */
  const order = result.link.checkout;
  if (order) {
    const t = checkoutText(order.locale);
    if (order.status === "expired" || result.link.expired) {
      return <LinkUnavailable message={t.expiredTitle} body={t.expiredBody} />;
    }
    if (order.status === "complete") {
      return <LinkUnavailable message={t.successTitle} body={t.successBody} />;
    }
    if (order.status === "processing") {
      return <LinkUnavailable message={t.processingTitle} body={t.processingBody} />;
    }
    if (order.status === "failed") {
      return <LinkUnavailable message={t.failedTitle} body={t.failedBody} />;
    }
    return (
      <>
        <BrandAccent color={result.link.brandColor} />
        <CheckoutPage link={result.link} order={order} />
      </>
    );
  }

  if (result.link.expired) {
    return result.link.kind === "setup" ? (
      <LinkUnavailable
        message="Lenken for kortregistrering er utløpt"
        body="Kontakt avsender for å få en ny lenke."
      />
    ) : (
      <LinkUnavailable message="Betalingslenken er utløpt" />
    );
  }

  /**
   * A card registration that has ended. The API refuses a second session
   * with 409 anyway; this says why before the member types a card number.
   */
  const { kind, setupStatus } = result.link;
  if (kind === "setup" && setupStatus && setupStatus !== "pending") {
    return setupStatus === "completed" ? (
      <LinkUnavailable message="Kortet er allerede lagret" body="Du kan lukke denne siden." />
    ) : (
      <LinkUnavailable
        message="Denne kortregistreringen er ikke lenger åpen"
        body="Kontakt avsender for å få en ny lenke."
      />
    );
  }

  /**
   * Selgerens farge, HANDOFF §42.1. Fragmentet er der for at stilen skal
   * kunne stå ved siden av siden — `BrandAccent` rendrer `null` når det ikke
   * er noen farge, så dette er samme tre som før for hver tenant uten en.
   */
  return (
    <>
      <BrandAccent color={result.link.brandColor} />
      <PaymentPage link={result.link} />
    </>
  );
}
