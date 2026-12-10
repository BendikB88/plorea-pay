"use client";

import { useEffect, useRef, useState } from "react";
import "@adyen/adyen-web/styles/adyen.css";
import { formatAmount, type BuyerSubmission, type PaymentLink } from "@/app/lib/paymentLink";
import BuyerFields from "@/app/components/BuyerFields";

// Juster til de faktiske Done-sidene når de er på plass.
const TERMS_URL = "https://done.no/vilkar";
const PRIVACY_URL = "https://done.no/personvern";

type Status =
  | { kind: "form" }
  | { kind: "loading" }
  | { kind: "ready" }
  | { kind: "verifying" }
  | { kind: "success" }
  | { kind: "pending"; message: string }
  | { kind: "error"; message: string };

type SessionResponse = {
  sessionId: string;
  sessionData: string;
  clientKey: string;
  environment: "test" | "live";
};

type ConfigResponse = {
  clientKey: string;
  environment: "test" | "live";
};

/**
 * The words on the page, for a payment and for a card registration
 * (kind "setup", 4 December 2026). A payment link reads exactly what it read
 * before; the registration says what is actually happening — a card is saved
 * for later charges, and 1,00 kr confirms it.
 */
const TEXT = {
  payment: {
    loading: "Laster betalingsmåter …",
    verifying: "Bekrefter betalingen …",
    totalLabel: "Å betale",
    successTitle: "Betalingen er gjennomført",
    pendingTitle: "Betalingen behandles",
    errorTitle: "Betalingen ble ikke fullført",
    pending: "Betalingen er mottatt og under behandling. Du får beskjed så snart den er bekreftet.",
    refused: "Betalingen ble avvist. Prøv et annet kort eller kontakt banken din.",
    cancelled: "Betalingen ble avbrutt.",
    failed: "Betalingen kunne ikke fullføres. Prøv igjen om litt.",
    startFailed: "Vi fikk ikke startet betalingen. Prøv igjen om litt.",
    sdkError: "Noe gikk galt med betalingen. Last siden på nytt og prøv igjen.",
    redirectFailed:
      "Vi fikk ikke bekreftet betalingen. Ta kontakt hvis beløpet er trukket fra kontoen din.",
    fallbackName: "Betaling",
  },
  setup: {
    loading: "Laster kortregistrering …",
    verifying: "Bekrefter kortet …",
    totalLabel: "Bekreftelsesbeløp",
    successTitle: "Kortet er lagret",
    pendingTitle: "Kortet behandles",
    errorTitle: "Kortet ble ikke lagret",
    pending: "Kortet er mottatt og under behandling. Du får beskjed så snart det er bekreftet.",
    refused: "Kortet ble avvist. Prøv et annet kort eller kontakt banken din.",
    cancelled: "Kortregistreringen ble avbrutt.",
    failed: "Kortet kunne ikke lagres. Prøv igjen om litt.",
    startFailed: "Vi fikk ikke startet kortregistreringen. Prøv igjen om litt.",
    sdkError: "Noe gikk galt med kortregistreringen. Last siden på nytt og prøv igjen.",
    redirectFailed:
      "Vi fikk ikke bekreftet kortet. Ta kontakt hvis beløpet er trukket fra kontoen din.",
    fallbackName: "Kortregistrering",
  },
  /**
   * A card registration where nothing is charged (the API's `cardCheck`):
   * the amount is 0, or it is reserved and released again. The only sentence
   * that differs is the one that used to ask whether the amount was taken.
   */
  setupNoCharge: {
    loading: "Laster kortregistrering …",
    verifying: "Bekrefter kortet …",
    totalLabel: "Reserveres, trekkes ikke",
    successTitle: "Kortet er lagret",
    pendingTitle: "Kortet behandles",
    errorTitle: "Kortet ble ikke lagret",
    pending: "Kortet er mottatt og under behandling. Du får beskjed så snart det er bekreftet.",
    refused: "Kortet ble avvist. Prøv et annet kort eller kontakt banken din.",
    cancelled: "Kortregistreringen ble avbrutt.",
    failed: "Kortet kunne ikke lagres. Prøv igjen om litt.",
    startFailed: "Vi fikk ikke startet kortregistreringen. Prøv igjen om litt.",
    sdkError: "Noe gikk galt med kortregistreringen. Last siden på nytt og prøv igjen.",
    redirectFailed: "Vi fikk ikke bekreftet kortet. Ingenting er trukket. Prøv igjen om litt.",
    fallbackName: "Kortregistrering",
  },
} as const;

/**
 * The card form's language. The library knows Norwegian as "no-NO", not
 * "nb-NO": it matches the locale against its own list, finds nothing for
 * "nb-NO" and falls back to English without a warning. That is why the form
 * said "Card number" and "Pay NOK 1.00" on a Norwegian page (measured
 * 21 December 2026). The page's locale wins over the session's.
 */
const DROPIN_LOCALE = "no-NO";

/** What the page says under the amount on a card registration. */
const SETUP_NOTE = {
  charged: "Kortet lagres for senere trekk. Beløpet bekrefter at kortet er ditt.",
  cancel:
    "Kortet lagres for senere trekk. Beløpet reserveres for å bekrefte kortet og frigis igjen. Det trekkes ikke.",
  zero: "Kortet lagres for senere trekk. Ingenting trekkes nå.",
} as const;

type Text = (typeof TEXT)[keyof typeof TEXT];

function messageForResultCode(resultCode: string, text: Text): Status {
  switch (resultCode) {
    case "Pending":
    case "Received":
      return { kind: "pending", message: text.pending };
    case "Refused":
      return { kind: "error", message: text.refused };
    case "Cancelled":
      return { kind: "error", message: text.cancelled };
    default:
      return { kind: "error", message: text.failed };
  }
}

/** Adyen lagrer sesjonen i localStorage før redirect — fallback når URL-en mangler sessionId. */
function storedSessionId(): string | null {
  try {
    const raw = window.localStorage.getItem("adyen-checkout__session");
    const stored = raw ? (JSON.parse(raw) as { id?: string }) : null;
    return stored?.id ?? null;
  } catch {
    return null;
  }
}

/** Engangsparameterne skal ikke bli liggende — en refresh må ikke fullføre på nytt. */
function stripRedirectParams() {
  const url = new URL(window.location.href);
  url.searchParams.delete("redirectResult");
  url.searchParams.delete("sessionId");
  url.searchParams.delete("sessionResult");
  window.history.replaceState(null, "", url.toString());
}

export default function PaymentPage({ link }: { link: PaymentLink }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const redirectHandledRef = useRef(false);
  /**
   * Kjøperskjemaet (API `buyer/`). Vises før kortfeltet når API-et har slått
   * det på for lenken, i modus ask eller prefill, og kjøperen ikke har svart
   * før. Sesjonen startes først når skjemaet er sendt, fordi opplysningene
   * følger med sesjonen. Uten `buyerForm` er siden som før.
   */
  const form = link.buyerForm;
  const wantsBuyer =
    !!form &&
    form.mode !== "hidden" &&
    !form.submitted &&
    (link.kind !== "setup" || link.setupStatus === undefined || link.setupStatus === "pending");
  const [buyer, setBuyer] = useState<BuyerSubmission | null>(null);
  const [buyerErrors, setBuyerErrors] = useState<string[]>([]);
  const buyerReady = !wantsBuyer || buyer !== null;
  // The form is the first thing the buyer sees when there is one, also in the
  // server-rendered page, so there is no "loading" flash before it.
  const [status, setStatus] = useState<Status>(wantsBuyer ? { kind: "form" } : { kind: "loading" });
  const text: Text =
    link.kind === "setup" ? (link.cardCheck ? TEXT.setupNoCharge : TEXT.setup) : TEXT.payment;
  // A check at 0 has no amount to show: "0,00 kr" under a heading is a price.
  const zeroCheck = link.kind === "setup" && link.cardCheck === "zero";


  useEffect(() => {
    let cancelled = false;
    let dropin: { unmount: () => void } | null = null;

    const applyResultCode = (resultCode: string) =>
      setStatus(
        resultCode === "Authorised"
          ? { kind: "success" }
          : messageForResultCode(resultCode, text)
      );

    const reportAdyenError = (error: unknown) => {
      console.error("Adyen-feil", error);
      setStatus({
        kind: "error",
        message: text.sdkError,
      });
    };

    // Kunden kommer tilbake fra Vipps/3DS med ?redirectResult=… — da skal betalingen
    // fullføres, ikke startes på nytt. Statusoppdateringene her sjekker ikke `cancelled`:
    // React kjører effekten to ganger i dev, og runde to hopper over jobben (se ref-en).
    async function completeRedirect(redirectResult: string) {
      try {
        // GET oppretter ingen ny sesjon — den gir bare client key og miljø.
        const response = await fetch(`/api/session/${link.id}`);
        if (!response.ok) {
          throw new Error(`Konfigurasjon feilet: ${response.status}`);
        }

        const config = (await response.json()) as ConfigResponse;

        // Adyen sender sessionId tilbake i URL-en; sessionData ligger igjen i
        // localStorage og hentes av SDK-en når vi kun oppgir id-en.
        const sessionId =
          new URLSearchParams(window.location.search).get("sessionId") ??
          storedSessionId();

        if (!sessionId) {
          throw new Error("Fant ingen sessionId å fullføre betalingen mot");
        }

        const { AdyenCheckout } = await import("@adyen/adyen-web/auto");

        const checkout = await AdyenCheckout({
          environment: config.environment,
          clientKey: config.clientKey,
          session: { id: sessionId } as { id: string; sessionData: string },
          locale: DROPIN_LOCALE,
          countryCode: "NO",
          amount: { value: link.amount, currency: link.currency },
          onPaymentCompleted: (data) => applyResultCode(data.resultCode),
          onPaymentFailed: (data) =>
            setStatus(messageForResultCode(data?.resultCode ?? "", text)),
          onError: reportAdyenError,
        });

        checkout.submitDetails({ details: { redirectResult } });
      } catch (error) {
        console.error("Kunne ikke fullføre betalingen etter redirect", error);
        setStatus({
          kind: "error",
          message: text.redirectFailed,
        });
      } finally {
        stripRedirectParams();
      }
    }

    async function setup() {
      try {
        const response = await fetch(`/api/session/${link.id}`, {
          method: "POST",
          ...(buyer
            ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ customer: buyer }) }
            : {}),
        });
        // API-et godtok ikke opplysningene: tilbake til skjemaet, med feltene.
        if (response.status === 400 && buyer) {
          const answer = (await response.json().catch(() => ({}))) as { fields?: string[] };
          if (cancelled) return;
          setBuyerErrors(
            answer.fields?.length ? answer.fields : ["Opplysningene kunne ikke brukes. Sjekk feltene."]
          );
          setBuyer(null);
          return;
        }
        if (!response.ok) {
          throw new Error(`Sesjon feilet: ${response.status}`);
        }

        const session = (await response.json()) as SessionResponse;
        const { AdyenCheckout, Dropin, Card } = await import("@adyen/adyen-web/auto");

        if (cancelled || !containerRef.current) return;

        const checkout = await AdyenCheckout({
          environment: session.environment,
          clientKey: session.clientKey,
          session: { id: session.sessionId, sessionData: session.sessionData },
          locale: DROPIN_LOCALE,
          countryCode: "NO",
          amount: { value: link.amount, currency: link.currency },
          onPaymentCompleted: (data) => applyResultCode(data.resultCode),
          onPaymentFailed: (data) =>
            setStatus(messageForResultCode(data?.resultCode ?? "", text)),
          onError: reportAdyenError,
          // With amount 0 the button reads the library's "payButton.saveDetails"
          // ("Lagre detaljer" in Norwegian, seen 22 December 2026), not
          // confirmPreauthorization, which it uses only for a preauthorisation.
          // Nothing is authorised here, so it says what the button does.
          ...(zeroCheck
            ? { translations: { [DROPIN_LOCALE]: { "payButton.saveDetails": "Lagre kortet" } } }
            : {}),
        });

        if (cancelled || !containerRef.current) return;

        // Card må registreres eksplisitt, ellers feiler Drop-in med «'scheme' component not configured».
        // Utover det er ingen metoder hardkodet — Drop-in viser kun det som er aktivert på kontoen.
        dropin = new Dropin(checkout, {
          paymentMethodComponents: [Card],
        }).mount(containerRef.current);
        setStatus({ kind: "ready" });
      } catch (error) {
        if (cancelled) return;
        console.error("Kunne ikke starte betalingen", error);
        setStatus({
          kind: "error",
          message: text.startFailed,
        });
      }
    }

    const redirectResult = new URLSearchParams(window.location.search).get(
      "redirectResult"
    );

    if (redirectResult) {
      if (!redirectHandledRef.current) {
        redirectHandledRef.current = true;
        setStatus({ kind: "verifying" });
        completeRedirect(redirectResult);
      }
      return;
    }

    if (!buyerReady) {
      setStatus({ kind: "form" });
      return;
    }

    setStatus({ kind: "loading" });
    setup();

    return () => {
      cancelled = true;
      try {
        dropin?.unmount();
      } catch {
        // Drop-in var allerede fjernet.
      }
    };
  }, [link.id, link.amount, link.currency, text, zeroCheck, buyerReady, buyer]);

  // La success-meldingen stå litt før vi sender kunden tilbake til avsender.
  useEffect(() => {
    const returnUrl = link.returnUrl;
    if (status.kind !== "success" || !returnUrl) return;

    const timer = setTimeout(() => {
      window.location.href = returnUrl;
    }, 2000);

    return () => clearTimeout(timer);
  }, [status.kind, link.returnUrl]);

  const merchantName = link.payeeName ?? link.merchantName ?? text.fallbackName;
  const initial = merchantName.trim().charAt(0).toUpperCase() || "•";
  const showDropin = status.kind === "loading" || status.kind === "ready";

  return (
    <main className="pay-shell">
      <div className="pay-card">
        <section className="pay-summary">
          <div className="pay-merchant">
            <span className="pay-avatar" aria-hidden="true">
              {initial}
            </span>
            <span className="pay-merchant-name">{merchantName}</span>
          </div>

          <dl className="pay-details">
            {link.reference ? (
              <div className="pay-detail">
                <dt>Referanse</dt>
                <dd>{link.reference}</dd>
              </div>
            ) : null}
            {link.product ? (
              <div className="pay-detail">
                <dt>Gjelder</dt>
                <dd>{link.product}</dd>
              </div>
            ) : null}
            {link.orgNr ? (
              <div className="pay-detail">
                <dt>Org.nr</dt>
                <dd>{link.orgNr}</dd>
              </div>
            ) : null}
          </dl>

          {zeroCheck ? null : (
            <div className="pay-total">
              <span className="pay-total-label">{text.totalLabel}</span>
              <span className="pay-total-value">
                {formatAmount(link.amount, link.currency)}
              </span>
            </div>
          )}

          {link.kind === "setup" ? (
            <p className="pay-setup-note">{SETUP_NOTE[link.cardCheck ?? "charged"]}</p>
          ) : null}

          {link.invoice_url ? (
            <a
              href={link.invoice_url}
              target="_blank"
              rel="noopener noreferrer"
              className="pay-button-secondary"
            >
              Last ned faktura
            </a>
          ) : null}
        </section>

        <section className="pay-checkout">
          {status.kind === "form" && form ? (
            <BuyerFields
              linkId={link.id}
              form={form}
              isSetup={link.kind === "setup"}
              serverErrors={buyerErrors}
              onSubmit={(value) => {
                setBuyerErrors([]);
                setBuyer(value);
              }}
            />
          ) : null}

          {status.kind === "loading" ? (
            <p className="pay-status pay-status-muted">{text.loading}</p>
          ) : null}

          {status.kind === "verifying" ? (
            <p className="pay-status pay-status-muted">{text.verifying}</p>
          ) : null}

          {status.kind === "success" ? (
            <div className="pay-result">
              <span className="pay-result-icon pay-result-icon-success" aria-hidden="true">
                ✓
              </span>
              <h2 className="pay-result-title">{text.successTitle}</h2>
              <p className="pay-result-body">
                {link.kind === "setup"
                  ? "Takk! Kortet er klart for senere trekk."
                  : `Takk! Kvittering sendes til deg${(buyer?.email ?? link.email) ? ` på ${buyer?.email ?? link.email}` : ""}.`}
                {link.returnUrl ? " Du sendes tilbake om et øyeblikk …" : ""}
              </p>
            </div>
          ) : null}

          {status.kind === "pending" ? (
            <div className="pay-result">
              <span className="pay-result-icon" aria-hidden="true">
                ⏳
              </span>
              <h2 className="pay-result-title">{text.pendingTitle}</h2>
              <p className="pay-result-body">{status.message}</p>
            </div>
          ) : null}

          {status.kind === "error" ? (
            <div className="pay-result">
              <span className="pay-result-icon pay-result-icon-error" aria-hidden="true">
                !
              </span>
              <h2 className="pay-result-title">{text.errorTitle}</h2>
              <p className="pay-result-body">{status.message}</p>
            </div>
          ) : null}

          <div
            ref={containerRef}
            id="dropin-container"
            style={showDropin ? undefined : { display: "none" }}
          />

          <p className="pay-footer">
            Ingen gebyr · Drevet av Done Pay{" "}
            <span className="pay-footer-sep">|</span>{" "}
            <a href={TERMS_URL} target="_blank" rel="noreferrer">
              Vilkår
            </a>{" "}
            <span className="pay-footer-sep">|</span>{" "}
            <a href={PRIVACY_URL} target="_blank" rel="noreferrer">
              Personvern
            </a>
          </p>
        </section>
      </div>
    </main>
  );
}
