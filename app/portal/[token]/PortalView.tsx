"use client";

import { useEffect, useState } from "react";
import { formatAmount } from "@/app/lib/paymentLink";
import {
  cardText,
  formatPortalDate,
  intervalLabel,
  statusLabel,
  type Portal,
} from "@/app/lib/portal";

const TERMS_URL = "https://done.no/vilkar";
const PRIVACY_URL = "https://done.no/personvern";

/**
 * To kort, som planen sier for fase 1: betalingskortet (med abonnementene det
 * trekkes for) og kvitteringene.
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
  const live = portal.subscriptions.filter((s) => s.status !== "cancelled");
  const ended = portal.subscriptions.filter((s) => s.status === "cancelled");
  const receipts = portal.documents.filter((d) => d.documentType === "receipt" && d.url);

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
                    <li key={s.subscriptionId} className="portal-row">
                      <span>
                        {s.title ?? "Abonnement"}
                        {statusLabel(s.status) ? (
                          <span className="portal-badge">{statusLabel(s.status)}</span>
                        ) : null}
                      </span>
                      <span className="portal-muted">
                        {formatAmount(s.amount, s.currency)} {intervalLabel(s.interval)}
                        {s.card ? ` · ${cardText(s.card)}` : ""}
                        {s.nextChargeAt ? ` · Neste trekk ${formatPortalDate(s.nextChargeAt)}` : ""}
                      </span>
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

        <section className="pay-card portal-card" aria-labelledby="portal-receipts">
          <div className="portal-section">
            <h2 id="portal-receipts" className="portal-title">Kvitteringer</h2>
            {receipts.length ? (
              <ul className="portal-list">
                {receipts.map((d) => (
                  <li key={`${d.documentNumber}-${d.date}`} className="portal-row">
                    <span>
                      {formatPortalDate(d.date)}
                      {d.documentNumber ? (
                        <span className="portal-muted"> · Nr. {d.documentNumber}</span>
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
