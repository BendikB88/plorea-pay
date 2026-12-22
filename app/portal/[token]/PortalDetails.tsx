"use client";

import { useState } from "react";
import { isValidOrgNr } from "@/app/lib/paymentLink";
import { detailsFieldErrors, type PortalAddress, type PortalCustomer } from "@/app/lib/portal";

/**
 * Firmaopplysningene på ett abonnement: det neste kvittering skrives ut til.
 *
 * Samme felt og samme regel som kjøperskjemaet på betalingssiden: org.nr. slås
 * opp **på nummeret**, aldri på navn, og fyller ut firmanavn og adresse. En
 * c/o-adresse fylles ikke ut. Et navn som avviker fra registeret lagres og
 * vises med registerets navn ved siden av: et merkenavn er også et navn.
 *
 * E-posten vises maskert og står tom i feltet: tom betyr «behold den som er
 * lagret», ikke «fjern den».
 */
type RegistryAnswer = {
  status: "found" | "not_found" | "unavailable";
  name?: string | null;
  address?: PortalAddress | null;
  careOf?: boolean;
};

type Saved = {
  customer?: PortalCustomer;
  changed?: boolean;
  registry?: { status: string; registryName: string | null; nameDiffers: boolean | null } | null;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function PortalDetails({
  token,
  subscriptionIds,
  initial,
  disabled,
  onExpired,
}: {
  token: string;
  /** Every running subscription: the details are saved on each. Empty: read only. */
  subscriptionIds: string[];
  initial: PortalCustomer | null;
  disabled: boolean;
  onExpired: () => void;
}) {
  const [current, setCurrent] = useState<PortalCustomer | null>(initial);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(initial?.name ?? "");
  const [orgNr, setOrgNr] = useState(initial?.orgNr ?? "");
  const [email, setEmail] = useState("");
  const [line1, setLine1] = useState(initial?.address?.line1 ?? "");
  const [postalCode, setPostalCode] = useState(initial?.address?.postalCode ?? "");
  const [city, setCity] = useState(initial?.address?.city ?? "");
  const [note, setNote] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  async function lookUp() {
    const digits = orgNr.replace(/\D/g, "");
    if (!isValidOrgNr(digits)) {
      setNote("Org.nr. er ikke gyldig. Sjekk de ni sifrene.");
      return;
    }
    setNote("Slår opp …");
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(token)}/registry/${digits}`);
      if (res.status === 404) {
        onExpired();
        setNote(null);
        return;
      }
      if (res.status === 429) {
        setNote("For mange oppslag. Fyll ut firmanavn og adresse selv.");
        return;
      }
      if (!res.ok) {
        setNote("Oppslaget feilet. Fyll ut firmanavn og adresse selv.");
        return;
      }
      const answer = (await res.json()) as RegistryAnswer;
      if (answer.status === "not_found") {
        setNote("Fant ikke org.nr. i Brønnøysundregistrene.");
        return;
      }
      if (answer.status !== "found") {
        setNote("Registeret svarer ikke nå. Fyll ut firmanavn og adresse selv.");
        return;
      }
      if (answer.name) setName(answer.name);
      if (answer.address) {
        setLine1(answer.address.line1 ?? "");
        setPostalCode(answer.address.postalCode ?? "");
        setCity(answer.address.city ?? "");
      }
      setNote(
        answer.careOf
          ? "Fant firmaet. Adressen er en c/o-adresse og fylles ikke ut: skriv inn deres egen."
          : "Fant firmaet i Brønnøysundregistrene."
      );
    } catch {
      setNote("Oppslaget feilet. Fyll ut firmanavn og adresse selv.");
    }
  }

  async function save() {
    const problems: string[] = [];
    const digits = orgNr.replace(/\D/g, "");
    if (!name.trim()) problems.push("Fyll inn navn.");
    if (digits && !isValidOrgNr(digits)) problems.push("Org.nr. er ikke gyldig. Sjekk de ni sifrene.");
    if (email.trim() && !EMAIL.test(email.trim())) problems.push("Fyll inn en gyldig e-postadresse.");
    if (problems.length) {
      setErrors(problems);
      return;
    }
    const address: PortalAddress = {};
    if (line1.trim()) address.line1 = line1.trim();
    if (postalCode.trim()) address.postalCode = postalCode.trim();
    if (city.trim()) address.city = city.trim();
    const customer = {
      name: name.trim(),
      ...(digits ? { orgNr: digits } : {}),
      ...(email.trim() ? { email: email.trim() } : {}),
      ...(Object.keys(address).length ? { address: { ...address, country: "NO" } } : {}),
    };
    setBusy(true);
    setErrors([]);
    setSaved(null);
    try {
      // One customer, one set of details: saved on every running subscription,
      // one after the other, and the page stops at the first that says no.
      let res: Response | null = null;
      let body: (Saved & { fields?: unknown }) | null = null;
      let changedAny = false;
      for (const subscriptionId of subscriptionIds) {
        res = await fetch(
          `/api/portal/${encodeURIComponent(token)}/subscriptions/${encodeURIComponent(subscriptionId)}/customer`,
          { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ customer }) }
        );
        body = (await res.json().catch(() => null)) as (Saved & { fields?: unknown }) | null;
        if (!res.ok) break;
        if (body?.changed !== false) changedAny = true;
      }
      if (!res) return;
      if (res.status === 404) {
        onExpired();
        return;
      }
      if (res.status === 400) {
        setErrors(detailsFieldErrors(body?.fields));
        return;
      }
      if (!res.ok) {
        setErrors([res.status === 409 ? "Opplysningene kan ikke endres her. Ta kontakt med selgeren." : "Kunne ikke lagre akkurat nå."]);
        return;
      }
      // The answer masks the e-mail; the full one is the one just typed, or the one shown before.
      if (body?.customer) setCurrent({ ...body.customer, email: email.trim() || current?.email || null });
      setEmail("");
      setEditing(false);
      const reg = body?.registry;
      setSaved(
        !changedAny
          ? "Ingen endringer."
          : reg?.nameDiffers && reg.registryName
            ? `Lagret. Merk: Brønnøysundregistrene har navnet «${reg.registryName}» på dette org.nr.`
            : "Lagret. Gjelder kvitteringer fra neste trekk."
      );
    } catch {
      setErrors(["Kunne ikke lagre akkurat nå."]);
    } finally {
      setBusy(false);
    }
  }

  const address = current?.address;
  return (
    <div className="portal-details">
      {saved ? <p className="pt-notice" role="status">{saved}</p> : null}
      {!editing ? (
        <>
          <dl className="pt-facts">
            <dt>Firma</dt>
            <dd>{current?.name ?? "–"}</dd>
            <dt>Org.nr.</dt>
            <dd>{current?.orgNr ?? "–"}</dd>
            <dt>E-post</dt>
            <dd>{current?.email ?? current?.emailMasked ?? "–"}</dd>
            <dt>Adresse</dt>
            <dd>
              {address?.line1
                ? [address.line1, [address.postalCode, address.city].filter(Boolean).join(" ")].filter(Boolean).join(", ")
                : "–"}
            </dd>
          </dl>
          {subscriptionIds.length ? (
            <button type="button" className="pt-link pt-add" onClick={() => { setEditing(true); setSaved(null); }} disabled={disabled}>
              <span aria-hidden="true">✎</span> Oppdater
            </button>
          ) : null}
        </>
      ) : (
        <div className="portal-form">
          <label className="portal-field">
            <span>Org.nr. (for bedrift)</span>
            <span className="portal-inline">
              <input inputMode="numeric" autoComplete="off" value={orgNr} onChange={(e) => setOrgNr(e.target.value)} maxLength={11} />
              <button type="button" className="pay-button-secondary" onClick={lookUp} disabled={busy || disabled}>
                Slå opp
              </button>
            </span>
          </label>
          {note ? <p className="portal-muted portal-small">{note}</p> : null}
          <label className="portal-field">
            <span>Navn</span>
            <input autoComplete="organization" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} />
          </label>
          <label className="portal-field">
            <span>Adresse</span>
            <input autoComplete="address-line1" value={line1} onChange={(e) => setLine1(e.target.value)} />
          </label>
          <span className="portal-inline">
            <label className="portal-field">
              <span>Postnr.</span>
              <input autoComplete="postal-code" inputMode="numeric" value={postalCode} onChange={(e) => setPostalCode(e.target.value)} maxLength={10} />
            </label>
            <label className="portal-field">
              <span>Sted</span>
              <input autoComplete="address-level2" value={city} onChange={(e) => setCity(e.target.value)} />
            </label>
          </span>
          <label className="portal-field">
            <span>E-post for kvittering</span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              placeholder={current?.email || current?.emailMasked ? `Behold ${current?.email ?? current?.emailMasked}` : ""}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          {errors.length ? (
            <ul className="portal-error" role="alert">
              {errors.map((e) => <li key={e}>{e}</li>)}
            </ul>
          ) : null}
          <span className="portal-inline">
            <button type="button" className="pay-button" onClick={save} disabled={busy || disabled}>
              {busy ? "Lagrer …" : "Lagre"}
            </button>
            <button type="button" className="pay-button-secondary" onClick={() => { setEditing(false); setErrors([]); }} disabled={busy}>
              Avbryt
            </button>
          </span>
          <p className="portal-muted portal-small">
            Endringen gjelder kvitteringer fra neste trekk. Kvitteringer du alt har fått, endres ikke.
          </p>
        </div>
      )}
    </div>
  );
}
