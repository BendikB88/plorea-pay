"use client";

import { useState } from "react";
import {
  isValidOrgNr,
  type BuyerAddress,
  type BuyerForm,
  type BuyerSubmission,
} from "@/app/lib/paymentLink";

/**
 * Kjøperens egne opplysninger, før kortfeltet (API `buyer/`, 10. desember 2026).
 *
 * E-post for kvitteringen, og «Jeg er bedrift» med org.nr. som slås opp i
 * Brønnøysund **på nummeret** — aldri på navn — og fyller ut firmanavn og
 * adresse. En c/o-adresse fylles ikke ut: API-et sender den ikke, og siden
 * sier hvorfor feltet står tomt.
 *
 * Komponenten sender ingenting selv. Den gir blokken til siden, som sender den
 * med sesjonen; API-et sjekker hvert felt på nytt og svarer 400 med navn.
 */

type RegistryAnswer = {
  status: "found" | "not_found" | "unavailable";
  name?: string | null;
  address?: BuyerAddress | null;
  careOf?: boolean;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function BuyerFields({
  linkId,
  form,
  isSetup,
  serverErrors,
  onSubmit,
}: {
  linkId: string;
  form: BuyerForm;
  isSetup: boolean;
  serverErrors: string[];
  onSubmit: (buyer: BuyerSubmission | null) => void;
}) {
  const pre = form.mode === "prefill" ? form.prefill : undefined;
  const [isBusiness, setIsBusiness] = useState(Boolean(pre?.orgNr));
  const [name, setName] = useState(pre?.name ?? "");
  const [email, setEmail] = useState("");
  const [orgNr, setOrgNr] = useState(pre?.orgNr ?? "");
  const [line1, setLine1] = useState(pre?.address?.line1 ?? "");
  const [postalCode, setPostalCode] = useState(pre?.address?.postalCode ?? "");
  const [city, setCity] = useState(pre?.address?.city ?? "");
  const [lookup, setLookup] = useState<
    { kind: "idle" } | { kind: "busy" } | { kind: "note"; text: string }
  >({ kind: "idle" });
  const [errors, setErrors] = useState<string[]>([]);
  // An address the tenant sent is shown to a consumer too: a field the buyer
  // never saw would otherwise be dropped from what they send.
  const showAddress = isBusiness || Boolean(pre?.address);

  async function lookUp() {
    const digits = orgNr.replace(/\D/g, "");
    if (!isValidOrgNr(digits)) {
      setLookup({ kind: "note", text: "Org.nr. er ikke gyldig. Sjekk de ni sifrene." });
      return;
    }
    setLookup({ kind: "busy" });
    try {
      const res = await fetch(`/api/registry/${encodeURIComponent(linkId)}/${digits}`);
      if (res.status === 429) {
        setLookup({ kind: "note", text: "For mange oppslag. Fyll ut firmanavn og adresse selv." });
        return;
      }
      if (!res.ok) {
        setLookup({ kind: "note", text: "Oppslaget feilet. Fyll ut firmanavn og adresse selv." });
        return;
      }
      const answer = (await res.json()) as RegistryAnswer;
      if (answer.status === "not_found") {
        setLookup({ kind: "note", text: "Fant ikke org.nr. i Brønnøysundregistrene." });
        return;
      }
      if (answer.status !== "found") {
        setLookup({ kind: "note", text: "Registeret svarer ikke nå. Fyll ut firmanavn og adresse selv." });
        return;
      }
      if (answer.name) setName(answer.name);
      if (answer.address) {
        setLine1(answer.address.line1 ?? "");
        setPostalCode(answer.address.postalCode ?? "");
        setCity(answer.address.city ?? "");
      }
      setLookup({
        kind: "note",
        text: answer.careOf
          ? "Registrert adresse er en c/o-adresse og er ikke fylt ut. Skriv inn adressen deres selv om dere vil ha den på kvitteringen."
          : "Hentet fra Brønnøysundregistrene. Du kan rette før du går videre.",
      });
    } catch {
      setLookup({ kind: "note", text: "Oppslaget feilet. Fyll ut firmanavn og adresse selv." });
    }
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const problems: string[] = [];
    const trimmedEmail = email.trim();
    const digits = orgNr.replace(/\D/g, "");
    if (!name.trim()) problems.push(isBusiness ? "Firmanavn mangler." : "Navn mangler.");
    if (trimmedEmail && !EMAIL.test(trimmedEmail)) problems.push("E-postadressen ser ikke riktig ut.");
    if (isBusiness && !isValidOrgNr(digits)) problems.push("Org.nr. er ikke gyldig.");
    if (!isBusiness && !trimmedEmail && !pre?.emailMasked) problems.push("E-post mangler.");
    const anyAddress = line1.trim() || postalCode.trim() || city.trim();
    if (anyAddress && !(line1.trim() && postalCode.trim() && city.trim())) {
      problems.push("Adressen må ha gate, postnummer og sted, eller stå tom.");
    }
    setErrors(problems);
    if (problems.length) return;

    onSubmit({
      name: name.trim(),
      ...(trimmedEmail ? { email: trimmedEmail } : {}),
      ...(isBusiness ? { orgNr: digits } : {}),
      ...(anyAddress
        ? { address: { line1: line1.trim(), postalCode: postalCode.trim(), city: city.trim(), country: "NO" } }
        : {}),
    });
  }

  const shown = [...errors, ...serverErrors];

  return (
    <form className="buyer-form" onSubmit={submit} noValidate>
      <h2 className="buyer-title">{isSetup ? "Hvem er kortet for?" : "Hvem betaler?"}</h2>

      <label className="buyer-check">
        <input type="checkbox" checked={isBusiness} onChange={(e) => setIsBusiness(e.target.checked)} />
        Jeg er bedrift
      </label>

      {isBusiness ? (
        <div className="buyer-row">
          <label className="buyer-field">
            <span>Org.nr.</span>
            <input
              inputMode="numeric"
              autoComplete="off"
              value={orgNr}
              onChange={(e) => setOrgNr(e.target.value)}
              placeholder="9 siffer"
            />
          </label>
          <button
            type="button"
            className="pay-button-secondary buyer-lookup"
            onClick={lookUp}
            disabled={lookup.kind === "busy"}
          >
            {lookup.kind === "busy" ? "Slår opp …" : "Hent"}
          </button>
        </div>
      ) : null}
      {lookup.kind === "note" ? <p className="buyer-note">{lookup.text}</p> : null}

      <label className="buyer-field">
        <span>{isBusiness ? "Firmanavn" : "Navn"}</span>
        <input
          autoComplete={isBusiness ? "organization" : "name"}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>

      <label className="buyer-field">
        <span>E-post for kvittering{isBusiness ? " (valgfri)" : ""}</span>
        <input
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={pre?.emailMasked ? `${pre.emailMasked} (behold)` : undefined}
        />
      </label>

      {showAddress ? (
        <fieldset className="buyer-address">
          <legend>Adresse (valgfri)</legend>
          <label className="buyer-field">
            <span>Gate</span>
            <input autoComplete="address-line1" value={line1} onChange={(e) => setLine1(e.target.value)} />
          </label>
          <div className="buyer-row">
            <label className="buyer-field buyer-postal">
              <span>Postnr.</span>
              <input
                inputMode="numeric"
                autoComplete="postal-code"
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
              />
            </label>
            <label className="buyer-field">
              <span>Sted</span>
              <input autoComplete="address-level2" value={city} onChange={(e) => setCity(e.target.value)} />
            </label>
          </div>
        </fieldset>
      ) : null}

      {shown.length ? (
        <ul className="buyer-errors" role="alert">
          {shown.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : null}

      <button type="submit" className="pay-button buyer-submit">
        {isSetup ? "Videre til kort" : "Videre til betaling"}
      </button>
    </form>
  );
}
