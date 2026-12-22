"use client";

import { useEffect, useRef, useState } from "react";
import "@adyen/adyen-web/styles/adyen.css";
import { isValidOrgNr, type CheckoutOrder, type PaymentLink } from "@/app/lib/paymentLink";
import {
  checkoutText,
  dropinLocale,
  formatCheckoutAmount,
  formatCheckoutDate,
  formatRate,
} from "@/app/lib/checkoutText";

/**
 * The order page of a Checkout Session (API `checkout/`, 22 December 2026):
 * Done Pay owns the page, the tenant keeps the plan picker. Layout and words
 * after Chris's checkout for Done, with one difference Bendik asked for: the
 * card is on this page, not on a next one.
 *
 * ── The order of things on Subscribe ────────────────────────────────────
 *
 * The provider session is opened when the page loads, so the card field is
 * there from the start. The buyer's details cannot ride on that call, because
 * nobody has typed them yet. So Subscribe does three things, in this order:
 *
 *   1. checks the form and the card field here, and stops on the first gap;
 *   2. saves the details (`POST /pay/{id}/buyer`, the session's own rules);
 *   3. only then sends the card.
 *
 * If 2 fails the card is never sent: a card stored without the details would
 * create a subscription for a company nobody named.
 */

type CardElement = {
  isValid: boolean;
  showValidation: () => void;
  submit: () => void;
  unmount: () => void;
};

type Phase =
  | { kind: "loading" }
  | { kind: "ready" }
  | { kind: "saving" }
  | { kind: "success" }
  | { kind: "error"; message: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COUNTRIES = ["NO", "SE", "DK", "FI"] as const;

function storedSessionId(): string | null {
  try {
    const raw = window.localStorage.getItem("adyen-checkout__session");
    const stored = raw ? (JSON.parse(raw) as { id?: string }) : null;
    return stored?.id ?? null;
  } catch {
    return null;
  }
}

function stripRedirectParams() {
  const url = new URL(window.location.href);
  url.searchParams.delete("redirectResult");
  url.searchParams.delete("sessionId");
  url.searchParams.delete("sessionResult");
  window.history.replaceState(null, "", url.toString());
}

/** `{CHECKOUT_SESSION_ID}` in the tenant's successUrl becomes the session id, as at Stripe. */
export function successTarget(order: CheckoutOrder, sessionId: string): string | undefined {
  return order.successUrl?.replace("{CHECKOUT_SESSION_ID}", encodeURIComponent(sessionId));
}

export function OrderSummary({ link, order }: { link: PaymentLink; order: CheckoutOrder }) {
  const t = checkoutText(order.locale);
  const money = (m: number) => formatCheckoutAmount(m, order.currency, order.locale);
  const startDay = formatCheckoutDate(order.startDate, order.locale);
  const seller = link.payeeName ?? link.merchantName ?? "";
  const vatRows = order.vatByRate.filter((g) => g.vatRate !== null && g.vat > 0);

  return (
    <section className="co-summary">
      <div className="co-merchant">
        {order.cancelUrl ? (
          <a className="co-back" href={order.cancelUrl} aria-label={t.back}>
            ←
          </a>
        ) : null}
        {/* The tenant's logo when it has one, else its name. Never a letter in a box. */}
        {order.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not a static asset
          <img className="co-logo" src={order.logoUrl} alt={seller} />
        ) : (
          <span className="co-merchant-name">{seller}</span>
        )}
      </div>

      <p className="co-subscribe-to">{t.subscribeTo(order.title)}</p>
      <p className="co-price">
        <span className="co-price-value">{money(order.total)}</span>{" "}
        <span className="co-price-per">{t.per[order.interval]}</span>
      </p>

      <ul className="co-lines">
        {order.lines.map((l, i) => (
          <li key={`${l.name}-${i}`} className="co-line">
            <span>
              <span className="co-line-name">{l.name}</span>
              <span className="co-line-sub">
                {l.quantity}
                {l.unit ? ` ${l.unit}` : ""} × {money(l.unitAmount)}
              </span>
            </span>
            <span className="co-line-amount">{money(l.amount)}</span>
          </li>
        ))}
        {vatRows.map((g) => (
          <li key={`vat-${g.vatRate}`} className="co-line co-line-vat">
            <span>
              {order.pricesIncludeVat
                ? t.vatIncluded(formatRate(g.vatRate, order.locale))
                : t.vat(formatRate(g.vatRate, order.locale))}
            </span>
            <span className="co-line-amount">{money(g.vat)}</span>
          </li>
        ))}
        <li className="co-line co-line-total">
          <span>{order.chargesToday ? t.totalToday : t.totalFrom(startDay)}</span>
          <span className="co-line-amount">{money(order.total)}</span>
        </li>
      </ul>

      <p className="co-when">{order.chargesToday ? t.chargedToday : t.nothingBefore(startDay)}</p>

      <p className="co-powered co-powered-side">
        {t.poweredBy} <strong>Done Pay</strong>
      </p>
    </section>
  );
}

export default function CheckoutPage({ link, order }: { link: PaymentLink; order: CheckoutOrder }) {
  const t = checkoutText(order.locale);
  const pre = link.buyerForm?.prefill;
  const seller = link.payeeName ?? link.merchantName ?? "";

  const [email, setEmail] = useState("");
  const [name, setName] = useState(pre?.name ?? "");
  const [orgNr, setOrgNr] = useState(pre?.orgNr ?? "");
  const [country, setCountry] = useState<string>(pre?.address?.country ?? "NO");
  const [line1, setLine1] = useState(pre?.address?.line1 ?? "");
  const [line2, setLine2] = useState(pre?.address?.line2 ?? "");
  const [postalCode, setPostalCode] = useState(pre?.address?.postalCode ?? "");
  const [city, setCity] = useState(pre?.address?.city ?? "");
  const [errors, setErrors] = useState<string[]>([]);
  const [lookup, setLookup] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const cardRef = useRef<CardElement | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const redirectHandledRef = useRef(false);
  const norwegian = country === "NO";

  const checkLine = (() => {
    const amount = formatCheckoutAmount(link.amount, link.currency, order.locale);
    if (link.cardCheck === "zero") return t.checkZero;
    if (link.cardCheck === "cancel") return t.checkCancel(amount);
    return t.checkCharged(amount);
  })();

  useEffect(() => {
    let cancelled = false;
    const onCompleted = (resultCode: string) => {
      if (resultCode === "Authorised") {
        setPhase({ kind: "success" });
        return;
      }
      // The card field stays, so the buyer can try another card on the same session.
      setErrors([resultCode === "Refused" ? t.refused : resultCode === "Cancelled" ? t.cancelled : t.failed]);
      setPhase({ kind: "ready" });
    };
    const common = {
      locale: dropinLocale(order.locale),
      countryCode: link.currency === "SEK" ? "SE" : "NO",
      amount: { value: link.amount, currency: link.currency },
      onPaymentCompleted: (data: { resultCode: string }) => onCompleted(data.resultCode),
      onPaymentFailed: (data?: { resultCode?: string }) => onCompleted(data?.resultCode ?? ""),
      onError: (error: unknown) => {
        console.error("Kortfeltet feilet", error);
        setPhase({ kind: "error", message: t.failed });
      },
    };

    async function completeRedirect(redirectResult: string) {
      try {
        const response = await fetch(`/api/session/${link.id}`);
        if (!response.ok) throw new Error(`Konfigurasjon feilet: ${response.status}`);
        const config = (await response.json()) as { clientKey: string; environment: "test" | "live" };
        const sessionId = new URLSearchParams(window.location.search).get("sessionId") ?? storedSessionId();
        if (!sessionId) throw new Error("Fant ingen sessionId");
        const { AdyenCheckout } = await import("@adyen/adyen-web/auto");
        const checkout = await AdyenCheckout({
          environment: config.environment,
          clientKey: config.clientKey,
          session: { id: sessionId } as { id: string; sessionData: string },
          ...common,
        });
        checkout.submitDetails({ details: { redirectResult } });
      } catch (error) {
        console.error("Kunne ikke fullføre etter redirect", error);
        setPhase({ kind: "error", message: t.failed });
      } finally {
        stripRedirectParams();
      }
    }

    async function start() {
      try {
        const response = await fetch(`/api/session/${link.id}`, { method: "POST" });
        if (!response.ok) throw new Error(`Sesjon feilet: ${response.status}`);
        const session = (await response.json()) as {
          sessionId: string;
          sessionData: string;
          clientKey: string;
          environment: "test" | "live";
        };
        const { AdyenCheckout, Card } = await import("@adyen/adyen-web/auto");
        if (cancelled || !containerRef.current) return;
        const checkout = await AdyenCheckout({
          environment: session.environment,
          clientKey: session.clientKey,
          session: { id: session.sessionId, sessionData: session.sessionData },
          ...common,
        });
        if (cancelled || !containerRef.current) return;
        // Our own Subscribe button sends the card, after the details are saved.
        cardRef.current = new Card(checkout, { showPayButton: false }).mount(
          containerRef.current
        ) as unknown as CardElement;
        setPhase({ kind: "ready" });
      } catch (error) {
        if (cancelled) return;
        console.error("Kunne ikke laste kortfeltet", error);
        setPhase({ kind: "error", message: t.startFailed });
      }
    }

    const redirectResult = new URLSearchParams(window.location.search).get("redirectResult");
    if (redirectResult) {
      if (!redirectHandledRef.current) {
        redirectHandledRef.current = true;
        setPhase({ kind: "saving" });
        completeRedirect(redirectResult);
      }
      return;
    }
    start();
    return () => {
      cancelled = true;
      try {
        cardRef.current?.unmount();
      } catch {
        // already gone
      }
    };
    // The order and the link do not change while the page is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link.id]);

  // Back to the tenant after a moment, as the card page does.
  useEffect(() => {
    const target = successTarget(order, link.id);
    if (phase.kind !== "success" || !target) return;
    const timer = setTimeout(() => {
      window.location.href = target;
    }, 2000);
    return () => clearTimeout(timer);
  }, [phase.kind, order, link.id]);

  async function lookUp() {
    const digits = orgNr.replace(/\D/g, "");
    if (!isValidOrgNr(digits)) {
      setLookup(t.lookupBad);
      return;
    }
    setLookup(t.lookupBusy);
    try {
      const res = await fetch(`/api/registry/${encodeURIComponent(link.id)}/${digits}`);
      if (!res.ok) {
        setLookup(t.lookupFailed);
        return;
      }
      const answer = (await res.json()) as {
        status?: string;
        name?: string;
        careOf?: boolean;
        address?: { line1?: string; postalCode?: string; city?: string } | null;
      };
      if (answer.status === "not_found") return setLookup(t.lookupNotFound);
      if (answer.status !== "found") return setLookup(t.lookupFailed);
      if (answer.name) setName(answer.name);
      if (answer.address) {
        setLine1(answer.address.line1 ?? "");
        setPostalCode(answer.address.postalCode ?? "");
        setCity(answer.address.city ?? "");
      }
      setLookup(answer.careOf ? t.lookupCareOf : t.lookupFound);
    } catch {
      setLookup(t.lookupFailed);
    }
  }

  async function subscribe(event: React.FormEvent) {
    event.preventDefault();
    if (phase.kind !== "ready") return;
    const problems: string[] = [];
    const trimmedEmail = email.trim();
    const digits = orgNr.replace(/\D/g, "");
    if (!trimmedEmail && !pre?.emailMasked) problems.push(t.emailMissing);
    if (trimmedEmail && !EMAIL.test(trimmedEmail)) problems.push(t.emailBad);
    if (!name.trim()) problems.push(t.companyMissing);
    if (norwegian && digits && !isValidOrgNr(digits)) problems.push(t.orgNrBad);
    if (!(line1.trim() && postalCode.trim() && city.trim())) problems.push(t.addressIncomplete);
    const card = cardRef.current;
    if (!card?.isValid) {
      card?.showValidation();
      problems.push(t.cardIncomplete);
    }
    setErrors(problems);
    if (problems.length || !card) return;

    setPhase({ kind: "saving" });
    const customer = {
      name: name.trim(),
      ...(trimmedEmail ? { email: trimmedEmail } : {}),
      ...(norwegian && digits ? { orgNr: digits } : {}),
      address: {
        line1: line1.trim(),
        ...(line2.trim() ? { line2: line2.trim() } : {}),
        postalCode: postalCode.trim(),
        city: city.trim(),
        country,
      },
    };
    try {
      const res = await fetch(`/api/checkout-buyer/${encodeURIComponent(link.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customer }),
      });
      if (!res.ok) {
        const answer = (await res.json().catch(() => ({}))) as { fields?: string[] };
        setErrors(answer.fields?.length ? [t.saveFailed, ...answer.fields] : [t.saveFailed]);
        setPhase({ kind: "ready" });
        return;
      }
    } catch {
      setErrors([t.saveFailed]);
      setPhase({ kind: "ready" });
      return;
    }
    // The details are saved: now, and only now, the card.
    card.submit();
  }

  const done = phase.kind === "success";
  const target = successTarget(order, link.id);

  return (
    <main className="co-shell">
      <OrderSummary link={link} order={order} />

      <section className="co-form-side">
        {done ? (
          <div className="pay-result">
            <span className="pay-result-icon pay-result-icon-success" aria-hidden="true">
              ✓
            </span>
            <h2 className="pay-result-title">{t.successTitle}</h2>
            <p className="pay-result-body">
              {t.successBody}
              {target ? ` ${t.redirecting}` : ""}
            </p>
          </div>
        ) : (
          <form className="co-form" onSubmit={subscribe} noValidate>
            <h2 className="co-heading">{t.billingInfo}</h2>
            <label className="co-label" htmlFor="co-email">
              {t.billingEmail}
            </label>
            <input
              id="co-email"
              className="co-input"
              type="email"
              autoComplete="email"
              value={email}
              placeholder={pre?.emailMasked ?? ""}
              onChange={(e) => setEmail(e.target.value)}
            />
            <p className="co-hint">{t.receiptsHere}</p>

            <label className="co-label" htmlFor="co-name">
              {t.company}
            </label>
            <div className="co-group">
              <input
                id="co-name"
                className="co-input co-input-grouped"
                autoComplete="organization"
                placeholder={t.companyName}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              {norwegian ? (
                <div className="co-orgnr">
                  <input
                    id="co-orgnr"
                    className="co-input co-input-grouped"
                    inputMode="numeric"
                    placeholder={t.orgNr}
                    aria-label={t.orgNr}
                    value={orgNr}
                    onChange={(e) => setOrgNr(e.target.value)}
                  />
                  <button type="button" className="co-lookup" onClick={lookUp}>
                    {t.lookUp}
                  </button>
                </div>
              ) : null}
            </div>
            {lookup ? <p className="co-hint">{lookup}</p> : null}

            <label className="co-label" htmlFor="co-country">
              {t.address}
            </label>
            <div className="co-group">
              <select
                id="co-country"
                className="co-input co-input-grouped"
                aria-label={t.country}
                value={country}
                onChange={(e) => setCountry(e.target.value)}
              >
                {COUNTRIES.map((c) => (
                  <option key={c} value={c}>
                    {t.countries[c]}
                  </option>
                ))}
              </select>
              <input
                className="co-input co-input-grouped"
                autoComplete="address-line1"
                placeholder={t.street}
                aria-label={t.street}
                value={line1}
                onChange={(e) => setLine1(e.target.value)}
              />
              <input
                className="co-input co-input-grouped"
                autoComplete="address-line2"
                placeholder={t.careOf}
                aria-label={t.careOf}
                value={line2}
                onChange={(e) => setLine2(e.target.value)}
              />
              <div className="co-row">
                <input
                  className="co-input co-input-grouped"
                  autoComplete="postal-code"
                  placeholder={t.postcode}
                  aria-label={t.postcode}
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                />
                <input
                  className="co-input co-input-grouped"
                  autoComplete="address-level2"
                  placeholder={t.city}
                  aria-label={t.city}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                />
              </div>
            </div>

            <h2 className="co-heading co-heading-payment">{t.paymentMethod}</h2>
            <p className="co-check">🔒 {checkLine}</p>
            <div ref={containerRef} id="co-card" className="co-card" />
            {phase.kind === "loading" ? <p className="co-hint">…</p> : null}

            {errors.length ? (
              <ul className="co-errors" role="alert">
                {errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            ) : null}
            {phase.kind === "error" ? (
              <p className="co-errors" role="alert">
                {phase.message}
              </p>
            ) : null}

            <button
              type="submit"
              className="co-subscribe"
              disabled={phase.kind !== "ready"}
            >
              {phase.kind === "saving" ? t.working : t.subscribe}
            </button>
            <p className="co-consent">
              {t.consent(seller)}
              {order.termsUrl ? (
                <>
                  {" "}
                  <a href={order.termsUrl} target="_blank" rel="noreferrer">
                    {t.readTerms}
                  </a>
                </>
              ) : null}
            </p>
          </form>
        )}
        {/* On a phone the order is the header, so this is the foot. */}
        <p className="co-powered co-powered-foot">
          {t.poweredBy} <strong>Done Pay</strong>
        </p>
      </section>
    </main>
  );
}
