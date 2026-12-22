"use client";

import { useEffect, useState } from "react";
import { formatAmount } from "@/app/lib/paymentLink";
import {
  cardText,
  documentStatusLabel,
  documentTypeLabel,
  failureText,
  formatPortalDate,
  intervalLabel,
  isCancelled,
  isEnding,
  paymentStatusLabel,
  statusLabel,
  subscriptionName,
  type Portal,
  type PortalCard,
  type PortalDocument,
  type PortalSubscription,
} from "@/app/lib/portal";
import PortalDetails from "./PortalDetails";

const TERMS_URL = "https://done.no/vilkar";
const PRIVACY_URL = "https://done.no/personvern";
const RECEIPTS_SHOWN = 5;

/**
 * The customer portal, laid out after Chris's portal for Done (22 December
 * 2026): the seller and who is billed on the left, and on the right, in this
 * order, the subscriptions, the payment methods, the billing details and the
 * receipts. One column on a phone.
 *
 * Cancelling and the details are shown only when the API says the tenant has
 * them (`cancelEnabled`, `customerEditable`). A new card is used from the next
 * charge: the subscriptions move only when the payment provider has confirmed
 * it, so the page says «on its way» and not «changed» when the customer
 * comes back.
 */
export default function PortalView({
  token,
  portal,
  cardJustAdded,
}: {
  token: string;
  portal: Portal;
  cardJustAdded: boolean;
}) {
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subs, setSubs] = useState<PortalSubscription[]>(portal.subscriptions);
  const [cards, setCards] = useState<PortalCard[]>(portal.cards);
  const [cardBusy, setCardBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ id: string; text: string } | null>(null);
  const [allReceipts, setAllReceipts] = useState(false);

  async function subscriptionAction(s: PortalSubscription, action: "cancel" | "resume") {
    setRowBusy(s.subscriptionId);
    setRowError(null);
    try {
      const res = await fetch(
        `/api/portal/${encodeURIComponent(token)}/subscriptions/${encodeURIComponent(s.subscriptionId)}/${action}`,
        { method: "POST" }
      );
      const body = (await res.json().catch(() => null)) as
        | { status?: string; accessEndsAt?: string; cancelledAt?: string; nextChargeAt?: string }
        | null;
      if (res.status === 404) {
        setExpired(true);
        return;
      }
      if (!res.ok || !body) {
        setRowError({
          id: s.subscriptionId,
          text:
            res.status === 409
              ? action === "cancel"
                ? "Abonnementet kan ikke sies opp her akkurat nå. Last siden på nytt, eller ta kontakt med selgeren."
                : "Oppsigelsen kan ikke angres her. Ta kontakt med selgeren."
              : "Kunne ikke lagre akkurat nå. Prøv igjen om litt.",
        });
        return;
      }
      setSubs((all) =>
        all.map((x) =>
          x.subscriptionId !== s.subscriptionId
            ? x
            : action === "cancel"
              ? { ...x, status: "canceled", accessEndsAt: body.accessEndsAt ?? null, cancelledAt: body.cancelledAt ?? null,
                  nextChargeAt: null, cancelledInPortal: true, cancelable: false, resumable: true }
              : { ...x, status: body.status ?? "active", nextChargeAt: body.nextChargeAt ?? null, accessEndsAt: null,
                  cancelledAt: null, cancelledInPortal: false, cancelable: true, resumable: false }
        )
      );
      setConfirming(null);
    } catch {
      setRowError({ id: s.subscriptionId, text: "Kunne ikke lagre akkurat nå. Prøv igjen om litt." });
    } finally {
      setRowBusy(null);
    }
  }

  useEffect(() => {
    const ms = new Date(portal.expiresAt).getTime() - Date.now();
    if (!Number.isFinite(ms)) return;
    if (ms <= 0) {
      setExpired(true);
      return;
    }
    const timer = setTimeout(() => setExpired(true), Math.min(ms, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [portal.expiresAt]);

  async function changeCard() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(token)}/card-change`, { method: "POST" });
      const body = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
      if (res.status === 404) {
        setExpired(true);
        return;
      }
      if (!res.ok || !body?.url) {
        setError(body?.error ?? "Kunne ikke åpne kortsiden akkurat nå");
        return;
      }
      window.location.href = body.url;
    } catch {
      setError("Kunne ikke åpne kortsiden akkurat nå");
    } finally {
      setBusy(false);
    }
  }

  // The default changes on the page only after the API has said yes.
  async function makeDefault(card: PortalCard) {
    setCardBusy(card.paymentMethodId);
    setError(null);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(token)}/card-default`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentMethodId: card.paymentMethodId }),
      });
      if (!res.ok) {
        setError(res.status === 404 ? "Kortet kan ikke velges her. Last siden på nytt." : "Kunne ikke lagre akkurat nå.");
        return;
      }
      setCards((all) => all.map((c) => ({ ...c, isDefault: c.paymentMethodId === card.paymentMethodId })));
    } catch {
      setError("Kunne ikke lagre akkurat nå.");
    } finally {
      setCardBusy(null);
    }
  }

  const seller = portal.seller.name ?? "Selgeren";
  const billedAs = portal.billing?.name ?? portal.customer?.name ?? null;
  const live = subs.filter((s) => !isCancelled(s.status) || isEnding(s));
  const ended = subs.filter((s) => isCancelled(s.status) && !isEnding(s));
  const editable = portal.customerEditable ? subs.filter((s) => !isCancelled(s.status)) : [];
  const historyOn = portal.payments !== null;
  const documents = portal.documents.filter((d) => (historyOn || d.documentType === "receipt") && d.url);
  const shownDocuments = allReceipts ? documents : documents.slice(0, RECEIPTS_SHOWN);
  // «Standard»: the card marked default, else the one the subscriptions are
  // charged on, which is the default in all but name (most cards carry no flag).
  const defaultId = (cards.find((c) => c.isDefault) ?? cards.find((c) => c.inUse))?.paymentMethodId ?? null;
  const byId = new Map(subs.map((s) => [s.subscriptionId, s]));

  // What a receipt is for: the subscription's name, or the kind of document.
  const documentWhat = (d: PortalDocument) => {
    const sub = d.subscriptionId ? byId.get(d.subscriptionId) : undefined;
    if (sub) return subscriptionName(sub);
    return `${documentTypeLabel(d.documentType)}${d.documentNumber ? ` nr. ${d.documentNumber}` : ""}`;
  };

  return (
    <main className="pt-shell">
      <aside className="pt-side">
        {/* The tenant's logo when it has one, else its name. Never a letter in a box. */}
        <div className="pt-merchant">
          {portal.seller.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not a static asset
            <img className="pt-logo" src={portal.seller.logoUrl} alt={seller} />
          ) : (
            <span className="pt-merchant-name">{seller}</span>
          )}
        </div>
        {portal.returnUrl ? (
          <a className="pt-back" href={portal.returnUrl}>
            <span aria-hidden="true">←</span> Tilbake til appen
          </a>
        ) : null}
        <p className="pt-intro">
          {billedAs ? (
            <>
              Fakturering for <strong>{billedAs}</strong>.{" "}
            </>
          ) : null}
          {seller} bruker Done Pay til å ta betalt.
        </p>
        <Powered className="pt-powered pt-powered-side" />
      </aside>

      <div className="pt-main">
        <div className="pt-column">
          {expired ? (
            <p className="pt-notice pt-notice-warn" role="status">
              Lenken er utløpt. Åpne kundesiden på nytt fra der du fikk lenken for å gjøre endringer.
            </p>
          ) : null}
          {cardJustAdded && !expired ? (
            <p className="pt-notice" role="status">
              Det nye kortet er registrert. Det brukes fra neste trekk, så snart betalingsleverandøren har
              bekreftet det, vanligvis i løpet av et minutt. Oppdater siden for å se det.
            </p>
          ) : null}

          <section className="pt-section" aria-labelledby="pt-subs">
            <h2 id="pt-subs" className="pt-label">{live.length > 1 ? "Nåværende abonnementer" : "Nåværende abonnement"}</h2>
            {live.length ? (
              live.map((s) => (
                <article key={s.subscriptionId} className="pt-sub">
                  <h3 className="pt-sub-name">
                    {subscriptionName(s)}
                    {isEnding(s) ? (
                      <span className="pt-badge">Avsluttes {formatPortalDate(s.accessEndsAt ?? null)}</span>
                    ) : statusLabel(s.status) ? (
                      <span className="pt-badge pt-badge-warn">{statusLabel(s.status)}</span>
                    ) : s.status === "trialing" ? (
                      <span className="pt-badge">Prøveperiode</span>
                    ) : null}
                  </h3>
                  <p className="pt-price">
                    <span className="pt-price-value">{formatAmount(s.amount, s.currency)}</span>{" "}
                    <span className="pt-price-per">{intervalLabel(s.interval)} · inkl. mva.</span>
                  </p>
                  {/* One line that is the subscription itself says nothing the name and price did not. */}
                  {s.lines && s.lines.length && !(s.lines.length === 1 && s.lines[0].quantity === 1
                    && s.lines[0].description.trim() === subscriptionName(s)) ? (
                    <ul className="pt-lines">
                      {s.lines.map((l, i) => (
                        <li key={i} className="pt-line">
                          <span>
                            {l.description}
                            {l.quantity > 1 ? <span className="pt-muted"> × {l.quantity}</span> : null}
                          </span>
                          <span>{l.amount === null ? "" : formatAmount(l.amount, s.currency)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <p className="pt-renews">
                    {[
                      isEnding(s)
                        ? `Tilgang til ${formatPortalDate(s.accessEndsAt ?? null)}`
                        : s.nextChargeAt
                          ? `${s.status === "trialing" ? "Første trekk" : "Fornyes"} ${formatPortalDate(s.nextChargeAt)}`
                          : "",
                      s.card ? cardText(s.card) : "",
                    ].filter(Boolean).join(" · ")}
                  </p>
                  {s.outstanding && s.outstanding.count > 0 ? (
                    <p className="pt-warn">
                      Utestående {formatAmount(s.outstanding.amount, s.outstanding.currency ?? s.currency)}
                    </p>
                  ) : null}
                  {s.cardNeedsReplacing ? <p className="pt-warn">Kortet må byttes. Legg til et nytt kort under.</p> : null}
                  {portal.cancelEnabled && (s.cancelable || s.resumable) && confirming !== s.subscriptionId ? (
                    <p className="pt-actions">
                      {s.cancelable ? (
                        <button type="button" className="pt-link" disabled={expired || rowBusy !== null}
                          onClick={() => { setConfirming(s.subscriptionId); setRowError(null); }}>
                          Si opp
                        </button>
                      ) : null}
                      {s.resumable ? (
                        <button type="button" className="pt-link" disabled={expired || rowBusy !== null}
                          onClick={() => subscriptionAction(s, "resume")}>
                          {rowBusy === s.subscriptionId ? "Angrer …" : "Angre oppsigelsen"}
                        </button>
                      ) : null}
                    </p>
                  ) : null}
                  {confirming === s.subscriptionId ? (
                    <div className="pt-confirm" role="group" aria-label="Bekreft oppsigelse">
                      <p>
                        Abonnementet avsluttes når perioden du har betalt for er ute
                        {s.nextChargeAt ? ` (${formatPortalDate(s.nextChargeAt)})` : ""}. Du trekkes ikke mer, og
                        du får ikke penger tilbake for perioden du er i. Du kan angre fram til da.
                      </p>
                      <span className="pt-inline">
                        <button type="button" className="pt-button" disabled={expired || rowBusy !== null}
                          onClick={() => subscriptionAction(s, "cancel")}>
                          {rowBusy === s.subscriptionId ? "Sier opp …" : "Ja, si opp"}
                        </button>
                        <button type="button" className="pt-button-quiet" disabled={rowBusy !== null}
                          onClick={() => setConfirming(null)}>
                          Avbryt
                        </button>
                      </span>
                    </div>
                  ) : null}
                  {rowError?.id === s.subscriptionId ? <p className="pt-error" role="alert">{rowError.text}</p> : null}
                </article>
              ))
            ) : (
              <p className="pt-muted">Ingen aktive abonnementer.</p>
            )}
          </section>

          <section className="pt-section" aria-labelledby="pt-cards">
            <h2 id="pt-cards" className="pt-label">Betalingsmetoder</h2>
            {cards.length ? (
              <ul className="pt-cards">
                {cards.map((card) => (
                  <li key={card.paymentMethodId} className="pt-card">
                    <span className="pt-brand" aria-hidden="true">{(card.brand ?? "kort").slice(0, 4).toUpperCase()}</span>
                    <span className="pt-card-text">{cardText(card)}</span>
                    <span className="pt-muted pt-card-exp">
                      {card.expiryMonth && card.expiryYear
                        ? `Utløper ${String(card.expiryMonth).padStart(2, "0")}/${card.expiryYear}`
                        : ""}
                    </span>
                    {card.paymentMethodId === defaultId ? (
                      <span className="pt-badge pt-badge-default">Standard</span>
                    ) : (
                      <button type="button" className="pt-link pt-card-action" disabled={expired || cardBusy !== null}
                        onClick={() => makeDefault(card)}>
                        {cardBusy === card.paymentMethodId ? "Lagrer …" : "Gjør til standard"}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="pt-muted">Ingen lagrede kort.</p>
            )}
            <button type="button" className="pt-link pt-add" onClick={changeCard} disabled={busy || expired}>
              <span aria-hidden="true">+</span> {busy ? "Åpner kortsiden …" : "Legg til betalingsmetode"}
            </button>
            <p className="pt-muted pt-small">Det nye kortet brukes fra neste trekk.</p>
            {error ? <p className="pt-error" role="alert">{error}</p> : null}
          </section>

          {portal.billing || editable.length ? (
            <section className="pt-section" aria-labelledby="pt-billing">
              <h2 id="pt-billing" className="pt-label">Fakturainformasjon</h2>
              <PortalDetails
                token={token}
                subscriptionIds={editable.map((s) => s.subscriptionId)}
                initial={portal.billing ?? editable[0]?.customer ?? null}
                disabled={expired}
                onExpired={() => setExpired(true)}
              />
            </section>
          ) : null}

          <section className="pt-section" aria-labelledby="pt-receipts">
            <h2 id="pt-receipts" className="pt-label">{historyOn ? "Kvitteringer og fakturaer" : "Kvitteringer"}</h2>
            {documents.length ? (
              <ul className="pt-receipts">
                {shownDocuments.map((d) => (
                  <li key={`${d.documentType}-${d.documentNumber}-${d.date}`} className="pt-receipt">
                    <span className="pt-receipt-date">{formatPortalDate(d.date)}</span>
                    <span className="pt-receipt-what">
                      {documentWhat(d)}
                      {historyOn && documentStatusLabel(d) ? <span className="pt-badge">{documentStatusLabel(d)}</span> : null}
                    </span>
                    <span className="pt-receipt-amount">{formatAmount(d.amount, d.currency)}</span>
                    <a href={d.url ?? "#"} target="_blank" rel="noreferrer" className="pt-link">Last ned</a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="pt-muted">Ingen kvitteringer ennå.</p>
            )}
            {documents.length > RECEIPTS_SHOWN ? (
              <button type="button" className="pt-link pt-more" onClick={() => setAllReceipts((v) => !v)}>
                {allReceipts ? "Vis færre" : `Vis alle (${documents.length})`}
              </button>
            ) : null}
          </section>

          {portal.payments && portal.payments.length ? (
            <details className="pt-section pt-fold">
              <summary className="pt-label">Alle betalinger ({portal.payments.length})</summary>
              <ul className="pt-receipts">
                {portal.payments.map((p) => {
                  const sub = p.subscriptionId ? byId.get(p.subscriptionId) : undefined;
                  return (
                    <li key={p.id} className="pt-receipt">
                      <span className="pt-receipt-date">{formatPortalDate(p.date)}</span>
                      <span className="pt-receipt-what">
                        {sub ? subscriptionName(sub) : p.title ?? "Betaling"}
                        <span className={`pt-badge pt-badge-${p.status}`}>{paymentStatusLabel(p)}</span>
                        {p.status === "failed" || p.status === "not_attempted" ? (
                          <span className="pt-muted pt-small pt-block">
                            {failureText(p.failure)}
                            {p.attempt ? ` Forsøk ${p.attempt}.` : ""}
                          </span>
                        ) : null}
                        {p.refundedAmount && p.status === "partially_refunded" ? (
                          <span className="pt-muted pt-small pt-block">
                            {formatAmount(p.refundedAmount, p.currency)} er betalt tilbake.
                          </span>
                        ) : null}
                      </span>
                      <span className="pt-receipt-amount">{formatAmount(p.amount, p.currency)}</span>
                      {p.receiptUrl ? (
                        <a href={p.receiptUrl} target="_blank" rel="noreferrer" className="pt-link">Kvittering</a>
                      ) : <span />}
                    </li>
                  );
                })}
              </ul>
              {portal.paymentsSource?.truncated ? <p className="pt-muted pt-small">Viser de 100 siste betalingene.</p> : null}
              {portal.paymentsSource?.failed ? (
                <p className="pt-muted pt-small">Noen betalinger kunne ikke hentes akkurat nå. Last inn siden på nytt for å se alle.</p>
              ) : null}
            </details>
          ) : null}

          {ended.length ? (
            <details className="pt-section pt-fold">
              <summary className="pt-label">Avsluttede abonnementer ({ended.length})</summary>
              <ul className="pt-receipts">
                {ended.map((s) => (
                  <li key={s.subscriptionId} className="pt-receipt">
                    <span className="pt-receipt-date">{formatPortalDate(s.accessEndsAt ?? s.cancelledAt)}</span>
                    <span className="pt-receipt-what">{subscriptionName(s)}</span>
                    <span className="pt-receipt-amount">
                      {formatAmount(s.amount, s.currency)} <span className="pt-muted">{intervalLabel(s.interval)}</span>
                    </span>
                    <span />
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {/* On a phone the left column is the header, so this is the foot. */}
          <Powered className="pt-powered pt-powered-foot" />
        </div>
      </div>
    </main>
  );
}

function Powered({ className }: { className: string }) {
  return (
    <p className={className}>
      Drevet av <strong>Done Pay</strong>
      <span className="pt-legal">
        <a href={TERMS_URL} target="_blank" rel="noreferrer">Vilkår</a>
        {" · "}
        <a href={PRIVACY_URL} target="_blank" rel="noreferrer">Personvern</a>
      </span>
    </p>
  );
}
