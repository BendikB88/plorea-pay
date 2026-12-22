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
  type Portal,
  type PortalSubscription,
} from "@/app/lib/portal";
import PortalDetails from "./PortalDetails";

const TERMS_URL = "https://done.no/vilkar";
const PRIVACY_URL = "https://done.no/personvern";

/**
 * Betalingskortet (med abonnementene det trekkes for), firmaopplysningene og
 * kvitteringene. Si opp og firmaopplysninger vises bare når API-et sier at
 * tenanten har dem (`cancelEnabled`, `customerEditable`).
 *
 * Kortbyttet går til vår egen kortside og tilbake hit. Abonnementene flyttes
 * først når det nye kortet er bekreftet, så siden sier «på vei» og ikke
 * «byttet» når kunden kommer tilbake — bekreftelsen kommer fra
 * betalingsleverandøren noen sekunder senere, ikke fra at kunden trykket.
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
  // The subscriptions as the page knows them now: a cancel or an undo updates
  // the one row from the API's answer, without a reload.
  const [subs, setSubs] = useState<PortalSubscription[]>(portal.subscriptions);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ id: string; text: string } | null>(null);

  /**
   * Si opp og angre. Ingen av dem gjør noe på siden før API-et har svart: en
   * knapp som sa «sagt opp» før svaret kom, ville løyet den gangen det feilet.
   */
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

  // Utløpet er det ene siden vet selv: står den åpen forbi det, sier den fra i
  // stedet for å la en knapp svare 404.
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
        setError(body?.error ?? "Kunne ikke starte kortbyttet akkurat nå");
        return;
      }
      window.location.href = body.url;
    } catch {
      setError("Kunne ikke starte kortbyttet akkurat nå");
    } finally {
      setBusy(false);
    }
  }

  const seller = portal.seller.name;
  // Running, or cancelled but paid for until a date still ahead: both are on
  // the list. The rest has ended.
  const live = subs.filter((s) => !isCancelled(s.status) || isEnding(s));
  const ended = subs.filter((s) => isCancelled(s.status) && !isEnding(s));
  const editable = portal.customerEditable ? subs.filter((s) => !isCancelled(s.status)) : [];
  /**
   * With the history on (`payments` is sent) the list is every document the
   * API gives: invoices, credit notes and payment requests beside the
   * receipts. Without it, receipts only, exactly as before.
   */
  const historyOn = portal.payments !== null;
  const receipts = portal.documents.filter((d) => (historyOn || d.documentType === "receipt") && d.url);

  return (
    <main className="pay-shell">
      <div className="portal">
        <header className="portal-head">
          <div className="pay-merchant">
            <span className="pay-avatar" aria-hidden="true">
              {(seller ?? "D").trim().charAt(0).toUpperCase()}
            </span>
            <div>
              <p className="pay-merchant-name">{seller ?? "Kundeside"}</p>
              <p className="portal-sub">Dine abonnementer, kort og kvitteringer</p>
            </div>
          </div>
          {portal.returnUrl ? (
            <a className="pay-button-secondary" href={portal.returnUrl}>
              Tilbake
            </a>
          ) : null}
        </header>

        {expired ? (
          <p className="portal-notice portal-notice-warn" role="status">
            Lenken er utløpt. Åpne kundesiden på nytt fra der du fikk lenken for å gjøre endringer.
          </p>
        ) : null}
        {cardJustAdded && !expired ? (
          <p className="portal-notice" role="status">
            Det nye kortet er registrert. Abonnementene flyttes over så snart betalingsleverandøren
            har bekreftet det, vanligvis i løpet av et minutt. Oppdater siden for å se det.
          </p>
        ) : null}

        <section className="pay-card portal-card" aria-labelledby="portal-cards">
          <div className="portal-section">
            <h2 id="portal-cards" className="portal-title">Betalingskort</h2>
            {portal.cards.length ? (
              <ul className="portal-list">
                {portal.cards.map((card) => (
                  <li key={card.paymentMethodId} className="portal-row">
                    <span>{cardText(card)}</span>
                    <span className="portal-muted">
                      {card.expiryMonth && card.expiryYear
                        ? `Utløper ${card.expiryMonth}/${String(card.expiryYear).slice(-2)}`
                        : ""}
                      {card.inUse ? " · I bruk" : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="portal-muted">Ingen lagrede kort.</p>
            )}

            {live.length ? (
              <>
                <h3 className="portal-subtitle">Abonnementer</h3>
                <ul className="portal-list">
                  {live.map((s) => (
                    <li key={s.subscriptionId}>
                      <div className="portal-row">
                        <span>
                          {s.title ?? "Abonnement"}
                          {isEnding(s) ? (
                            <span className="portal-badge">Avsluttes {formatPortalDate(s.accessEndsAt ?? null)}</span>
                          ) : statusLabel(s.status) ? (
                            <span className="portal-badge">{statusLabel(s.status)}</span>
                          ) : null}
                        </span>
                        <span className="portal-muted">
                          {formatAmount(s.amount, s.currency)} {intervalLabel(s.interval)}
                          {s.card ? ` · ${cardText(s.card)}` : ""}
                          {s.nextChargeAt ? ` · Neste trekk ${formatPortalDate(s.nextChargeAt)}` : ""}
                          {s.outstanding && s.outstanding.count > 0
                            ? ` · Utestående ${formatAmount(s.outstanding.amount, s.outstanding.currency ?? s.currency)}`
                            : ""}
                          {s.cardNeedsReplacing ? " · Kortet må byttes" : ""}
                          {portal.cancelEnabled && s.cancelable && confirming !== s.subscriptionId ? (
                            <>
                              {" · "}
                              <button type="button" className="portal-link-button" disabled={expired || rowBusy !== null}
                                onClick={() => { setConfirming(s.subscriptionId); setRowError(null); }}>
                                Si opp
                              </button>
                            </>
                          ) : null}
                          {portal.cancelEnabled && s.resumable ? (
                            <>
                              {" · "}
                              <button type="button" className="portal-link-button" disabled={expired || rowBusy !== null}
                                onClick={() => subscriptionAction(s, "resume")}>
                                {rowBusy === s.subscriptionId ? "Angrer …" : "Angre oppsigelsen"}
                              </button>
                            </>
                          ) : null}
                        </span>
                      </div>
                      {confirming === s.subscriptionId ? (
                        <div className="portal-confirm" role="group" aria-label="Bekreft oppsigelse">
                          <p className="portal-small">
                            Abonnementet avsluttes når perioden du har betalt for er ute
                            {s.nextChargeAt ? ` (${formatPortalDate(s.nextChargeAt)})` : ""}. Du trekkes ikke mer,
                            og du får ikke penger tilbake for perioden du er i. Du kan angre fram til da.
                          </p>
                          <span className="portal-inline">
                            <button type="button" className="pay-button" disabled={expired || rowBusy !== null}
                              onClick={() => subscriptionAction(s, "cancel")}>
                              {rowBusy === s.subscriptionId ? "Sier opp …" : "Ja, si opp"}
                            </button>
                            <button type="button" className="pay-button-secondary" disabled={rowBusy !== null}
                              onClick={() => setConfirming(null)}>
                              Avbryt
                            </button>
                          </span>
                        </div>
                      ) : null}
                      {rowError?.id === s.subscriptionId ? (
                        <p className="portal-error" role="alert">{rowError.text}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}

            <button
              type="button"
              className="pay-button-secondary portal-action"
              onClick={changeCard}
              disabled={busy || expired}
            >
              {busy ? "Åpner kortsiden …" : "Bytt kort"}
            </button>
            <p className="portal-muted portal-small">
              Abonnementene trekkes på kortet de har nå, til det nye kortet er bekreftet.
            </p>
            {error ? (
              <p className="portal-error" role="alert">
                {error}
              </p>
            ) : null}
          </div>
        </section>

        {editable.length ? (
          <section className="pay-card portal-card" aria-labelledby="portal-details">
            <div className="portal-section">
              <h2 id="portal-details" className="portal-title">Firmaopplysninger</h2>
              <p className="portal-muted portal-small">Navnet og adressen kvitteringene skrives ut til.</p>
              <ul className="portal-list">
                {editable.map((s) => (
                  <PortalDetails
                    key={s.subscriptionId}
                    token={token}
                    subscriptionId={s.subscriptionId}
                    title={s.title ?? "Abonnement"}
                    initial={s.customer ?? null}
                    disabled={expired}
                    onExpired={() => setExpired(true)}
                  />
                ))}
              </ul>
            </div>
          </section>
        ) : null}

        {portal.payments ? (
          <section className="pay-card portal-card" aria-labelledby="portal-payments">
            <div className="portal-section">
              <h2 id="portal-payments" className="portal-title">Betalinger</h2>
              {portal.payments.length ? (
                <ul className="portal-list">
                  {portal.payments.map((p) => (
                    <li key={p.id} className="portal-payment">
                      <div className="portal-row">
                        <span>
                          {formatPortalDate(p.date)}
                          <span className="portal-muted"> · {p.title ?? "Abonnement"}</span>
                        </span>
                        <span>
                          {formatAmount(p.amount, p.currency)}{" "}
                          <span className={`portal-badge portal-badge-${p.status}`}>{paymentStatusLabel(p)}</span>
                          {p.receiptUrl ? (
                            <>
                              {" "}
                              <a href={p.receiptUrl} target="_blank" rel="noreferrer" className="portal-link">
                                Kvittering
                              </a>
                            </>
                          ) : null}
                        </span>
                      </div>
                      {p.status === "failed" || p.status === "not_attempted" ? (
                        <p className="portal-muted portal-small">
                          {failureText(p.failure)}
                          {p.attempt ? ` Forsøk ${p.attempt}.` : ""}
                        </p>
                      ) : null}
                      {p.refundedAmount && p.status === "partially_refunded" ? (
                        <p className="portal-muted portal-small">
                          {formatAmount(p.refundedAmount, p.currency)} er betalt tilbake.
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="portal-muted">Ingen betalinger ennå.</p>
              )}
              {portal.paymentsSource?.truncated ? (
                <p className="portal-muted portal-small">Viser de 100 siste betalingene.</p>
              ) : null}
              {portal.paymentsSource?.failed ? (
                <p className="portal-muted portal-small">
                  Noen betalinger kunne ikke hentes akkurat nå. Last inn siden på nytt for å se alle.
                </p>
              ) : null}
            </div>
          </section>
        ) : null}

        <section className="pay-card portal-card" aria-labelledby="portal-receipts">
          <div className="portal-section">
            <h2 id="portal-receipts" className="portal-title">{historyOn ? "Kvitteringer og fakturaer" : "Kvitteringer"}</h2>
            {receipts.length ? (
              <ul className="portal-list">
                {receipts.map((d) => (
                  <li key={`${d.documentType}-${d.documentNumber}-${d.date}`} className="portal-row">
                    <span>
                      {formatPortalDate(d.date)}
                      {historyOn ? <span className="portal-muted"> · {documentTypeLabel(d.documentType)}</span> : null}
                      {d.documentNumber ? (
                        <span className="portal-muted"> · Nr. {d.documentNumber}</span>
                      ) : null}
                      {historyOn && documentStatusLabel(d) ? (
                        <span className="portal-badge">{documentStatusLabel(d)}</span>
                      ) : null}
                    </span>
                    <span>
                      {formatAmount(d.amount, d.currency)}{" "}
                      <a href={d.url ?? "#"} target="_blank" rel="noreferrer" className="portal-link">
                        Vis
                      </a>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="portal-muted">Ingen kvitteringer ennå.</p>
            )}
            {ended.length ? (
              <p className="portal-muted portal-small">
                Avsluttede abonnementer: {ended.map((s) => s.title ?? "Abonnement").join(", ")}
              </p>
            ) : null}
          </div>
        </section>

        <p className="pay-footer">
          Drevet av Done Pay <span className="pay-footer-sep">|</span>{" "}
          <a href={TERMS_URL} target="_blank" rel="noreferrer">
            Vilkår
          </a>{" "}
          <span className="pay-footer-sep">|</span>{" "}
          <a href={PRIVACY_URL} target="_blank" rel="noreferrer">
            Personvern
          </a>
        </p>
      </div>
    </main>
  );
}
