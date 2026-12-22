/**
 * Kundeportalen: pay.donepay.ai/portal/{token}
 *
 * Fase 1 er kort og kvitteringer (PLAN-kundeportal-donepay-20261208, punkt
 * 1–3 og 6). Tokenet i URL-en er hele tilgangen, som på kvitteringen, og
 * API-et svarer samme 404 for en lenke som er utløpt, erstattet, aldri laget
 * eller feilskrevet — en kunde skal ikke kunne lese av svaret hvilken. Siden
 * kan derfor bare skille «virker ikke» fra «kunne ikke spørre».
 *
 * Det ene den kan vite selv er utløpet: svaret sier `expiresAt`, og en side
 * som står åpen forbi det sier fra i stedet for å la kunden trykke på en
 * knapp som svarer 404.
 */
import { PAYMENTS_API_BASE, PLOREA_TIMEOUT_MS, isTimeoutError } from "./paymentLink";

export type PortalCard = {
  paymentMethodId: string;
  brand: string | null;
  last4: string | null;
  expiryMonth: string | null;
  expiryYear: string | null;
  isDefault: boolean;
  addedAt: string | null;
  /** A live subscription is charged on this card. */
  inUse: boolean;
};

export type PortalSubscription = {
  subscriptionId: string;
  title: string | null;
  status: string | null;
  amount: number;
  currency: string;
  interval: string | null;
  quantity: number | null;
  nextChargeAt: string | null;
  startedAt: string | null;
  cancelledAt: string | null;
  card: { brand: string | null; last4: string | null } | null;
  /** On a cancelled subscription, the end of the paid period. */
  accessEndsAt?: string | null;
  cancelledInPortal?: boolean;
  /** Only when the portal offers cancelling: the API would accept it now. */
  cancelable?: boolean;
  resumable?: boolean;
  /** Only when the details are editable. The e-mail is masked, the phone never shown. */
  customer?: PortalCustomer | null;
  /** Only with the payment history on, and only on a subscription that owes something. */
  outstanding?: { count: number; amount: number; currency: string | null; oldestPeriodStart: string | null };
  paidUntil?: string | null;
  cardNeedsReplacing?: boolean;
};

/** The fixed failure kinds the API sends. The page has one sentence for each. */
export type PortalFailureKind =
  | "card_unusable"
  | "insufficient_funds"
  | "card_expired"
  | "authentication_required"
  | "card_refused"
  | "payment_error";

export type PortalPaymentStatus =
  | "paid"
  | "refunded"
  | "partially_refunded"
  | "charged_back"
  | "pending"
  | "failed"
  | "not_attempted"
  | "cancelled"
  | "other";

/** One charge on one of the customer's subscriptions. */
export type PortalPayment = {
  id: string;
  subscriptionId: string | null;
  title: string | null;
  date: string | null;
  amount: number;
  currency: string;
  status: PortalPaymentStatus;
  failure?: PortalFailureKind;
  /** Which try: only on a retry, 2 for the second. */
  attempt?: number;
  refundedAmount?: number;
  receiptUrl: string | null;
};

export type PortalAddress = { line1?: string; postalCode?: string; city?: string; country?: string };

export type PortalCustomer = {
  name: string | null;
  orgNr: string | null;
  address: PortalAddress | null;
  emailMasked: string | null;
};

export type PortalDocument = {
  documentType: string;
  documentNumber: string | null;
  /** Invoices and payment requests: `sent`, `overdue`, `paid`, `open` … */
  status?: string | null;
  dueDate?: string | null;
  date: string | null;
  amount: number;
  currency: string;
  url: string | null;
};

export type Portal = {
  expiresAt: string;
  returnUrl: string | null;
  /** The tenant lets the customer cancel here (`portalCancelEnabled`). */
  cancelEnabled: boolean;
  /** The customer may edit the company details on a subscription. */
  customerEditable: boolean;
  seller: { name: string | null; orgNr: string | null };
  subscriptions: PortalSubscription[];
  documents: PortalDocument[];
  cards: PortalCard[];
  /**
   * The payment history. `null` when the API did not send it (the tenant has
   * not turned it on): the page then looks exactly as before.
   */
  payments: PortalPayment[] | null;
  paymentsSource: { failed: boolean; truncated: boolean } | null;
  /** The seller's accent. Only with the history on, and only when the tenant has one. */
  brandColor?: string;
};

export type PortalResult =
  | { ok: true; portal: Portal }
  | { ok: false; reason: "not-found" | "timeout" | "error" };

/** Samme form som API-ets `looksLikePortalToken`: alt annet spørres ikke om. */
export function looksLikePortalToken(value: string): boolean {
  return /^prtl_[A-Za-z0-9_-]{40,50}$/.test(value);
}

export async function fetchPortal(token: string): Promise<PortalResult> {
  if (!looksLikePortalToken(token)) return { ok: false, reason: "not-found" };
  let response: Response;
  try {
    response = await fetch(`${PAYMENTS_API_BASE}/portal/${encodeURIComponent(token)}`, {
      // Aldri cache: et kort som nettopp er byttet skal synes ved neste visning.
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(PLOREA_TIMEOUT_MS),
    });
  } catch (err) {
    return { ok: false, reason: isTimeoutError(err) ? "timeout" : "error" };
  }
  if (response.status === 404) return { ok: false, reason: "not-found" };
  if (!response.ok) return { ok: false, reason: "error" };
  try {
    const body = (await response.json()) as Partial<Portal>;
    return {
      ok: true,
      portal: {
        expiresAt: String(body.expiresAt ?? ""),
        returnUrl: typeof body.returnUrl === "string" ? body.returnUrl : null,
        cancelEnabled: body.cancelEnabled === true,
        customerEditable: body.customerEditable === true,
        seller: { name: body.seller?.name ?? null, orgNr: body.seller?.orgNr ?? null },
        subscriptions: Array.isArray(body.subscriptions) ? body.subscriptions : [],
        documents: Array.isArray(body.documents) ? body.documents : [],
        cards: Array.isArray(body.cards) ? body.cards : [],
        payments: Array.isArray(body.payments) ? body.payments : null,
        paymentsSource: Array.isArray(body.payments)
          ? {
              failed: body.paymentsSource?.failed === true,
              truncated: body.paymentsSource?.truncated === true,
            }
          : null,
        ...(typeof body.brandColor === "string" ? { brandColor: body.brandColor } : {}),
      },
    };
  } catch (err) {
    return { ok: false, reason: isTimeoutError(err) ? "timeout" : "error" };
  }
}

const INTERVALS: Record<string, string> = {
  day: "dag",
  week: "uke",
  month: "måned",
  quarter: "kvartal",
  year: "år",
};

/** «per måned», eller ingenting for et intervall vi ikke kjenner. */
export function intervalLabel(interval: string | null): string {
  const word = interval ? INTERVALS[interval] : undefined;
  return word ? `per ${word}` : "";
}

/** «Visa •••• 4242», eller «Kort» når vi ikke vet mer. */
export function cardText(card: { brand: string | null; last4: string | null } | null): string {
  if (!card) return "Kort";
  const brand = card.brand ? brandName(card.brand) : "Kort";
  return card.last4 ? `${brand} •••• ${card.last4}` : brand;
}

function brandName(brand: string): string {
  const b = brand.toLowerCase();
  if (b.startsWith("visa")) return "Visa";
  if (b.startsWith("mc") || b.includes("mastercard")) return "Mastercard";
  if (b.startsWith("amex")) return "American Express";
  return brand;
}

export function formatPortalDate(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("nb-NO", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Oslo",
  }).format(date);
}

/** Statusene kunden ser, på norsk. Et ukjent ord vises ikke i det hele tatt. */
export function statusLabel(status: string | null): string | null {
  switch (status) {
    case "active":
    case "trialing":
      return null;
    case "paused":
      return "Satt på pause";
    case "past_due":
      return "Betalingen feilet";
    case "canceled":
    case "cancelled":
      return "Avsluttet";
    default:
      return null;
  }
}

/**
 * Has it ended? The API writes `canceled` (one l); until 11 December 2026 the
 * page compared with `cancelled` and listed every cancelled subscription as
 * running, without a label. Both spellings are read.
 */
export function isCancelled(status: string | null): boolean {
  return status === "canceled" || status === "cancelled";
}

/**
 * Cancelled, but paid for until a date that has not come: still on the page
 * with «Avsluttes …», and an undo if the customer did it here.
 */
export function isEnding(s: PortalSubscription, now = Date.now()): boolean {
  if (!isCancelled(s.status) || !s.accessEndsAt) return false;
  const end = new Date(s.accessEndsAt).getTime();
  return Number.isFinite(end) && end > now;
}

/**
 * The API's field errors for the details form, in Norwegian. Matched on the
 * field name in the sentence; anything unknown becomes one general line, so a
 * new rule on the API side is never shown in English.
 */
export function detailsFieldErrors(fields: unknown): string[] {
  if (!Array.isArray(fields)) return ["Sjekk opplysningene og prøv igjen."];
  const out = new Set<string>();
  for (const f of fields.map(String)) {
    if (f.startsWith("customer.name")) out.add("Fyll inn navn.");
    else if (f.startsWith("customer.orgNr")) out.add("Org.nr. er ikke gyldig. Sjekk de ni sifrene.");
    else if (f.startsWith("customer.email")) out.add("Fyll inn en gyldig e-postadresse, eller et org.nr.");
    else if (f.startsWith("customer.address")) out.add("Sjekk adressen.");
    else out.add("Sjekk opplysningene og prøv igjen.");
  }
  return [...out];
}

/** The status of a payment, in Norwegian. */
export function paymentStatusLabel(p: PortalPayment): string {
  switch (p.status) {
    case "paid":
      return "Betalt";
    case "refunded":
      return "Refundert";
    case "partially_refunded":
      return "Delvis refundert";
    case "charged_back":
      return "Tilbakeført av banken";
    case "pending":
      return "Behandles";
    case "failed":
      return "Feilet";
    case "not_attempted":
      return "Ikke trukket";
    case "cancelled":
      return "Avbrutt";
    default:
      return "Ukjent status";
  }
}

/**
 * Why a payment failed, in one sentence the customer can act on. The API
 * sends a fixed kind and never the provider's own words; anything this page
 * does not know is the general sentence.
 */
export function failureText(kind: PortalFailureKind | undefined): string {
  switch (kind) {
    case "card_unusable":
      return "Kortet kan ikke brukes lenger. Bytt kort for å betale.";
    case "insufficient_funds":
      return "Det var ikke nok dekning på kortet.";
    case "card_expired":
      return "Kortet er utløpt. Bytt kort for å betale.";
    case "authentication_required":
      return "Banken ba om bekreftelse av betalingen.";
    case "card_refused":
      return "Banken avviste betalingen.";
    default:
      return "Betalingen gikk ikke gjennom.";
  }
}

/** What a document is, in Norwegian. */
export function documentTypeLabel(type: string): string {
  switch (type) {
    case "invoice":
      return "Faktura";
    case "credit_note":
      return "Kreditnota";
    case "payment_request":
      return "Betalingskrav";
    default:
      return "Kvittering";
  }
}

/** Where an invoice or a payment request stands. Nothing for a receipt or a status we do not know. */
export function documentStatusLabel(d: PortalDocument): string | null {
  if (d.documentType === "receipt") return null;
  switch (d.status) {
    case "paid":
      return "Betalt";
    case "overdue":
      return "Forfalt";
    case "sent":
    case "finalized":
    case "open":
      return "Til betaling";
    case "credited":
    case "partially_credited":
      return "Kreditert";
    default:
      return null;
  }
}
