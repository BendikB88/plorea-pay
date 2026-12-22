export const PAYMENTS_API_BASE =
  process.env.PLOREA_API_BASE ?? "https://payments.plorea.no";

/** Maks ventetid mot Plorea API før vi gir opp og svarer 504. */
export const PLOREA_TIMEOUT_MS = 8000;

/** AbortSignal.timeout avbryter med en TimeoutError — både under kall og body-lesing. */
export function isTimeoutError(err: unknown): boolean {
  return (err as { name?: unknown } | null)?.name === "TimeoutError";
}

/** Betalingslenke slik pay.plorea.no bruker den. Beløp er i minste enhet (øre). */
export type PaymentLink = {
  /**
   * Selgerens aksentfarge, HANDOFF §42.1.
   *
   * Fraværende når tenanten ikke har satt en — ikke null, ikke en
   * standardfarge. BrandAccent tegner ingenting da, og siden står i Done
   * Pay-fiolett som før. Om fargen kan leses avgjøres her og ikke av
   * API-et: usableBrandColor krever 4,5:1 mot hvitt, fordi fargen bærer
   * beløpet og betal-knappen.
   */
  brandColor?: string;
  id: string;
  tenantId?: string;
  reference?: string;
  product?: string;
  amount: number;
  currency: string;
  merchantName?: string;
  /**
   * Who the payer is paying, from the API (0.89.0): the caller's name, then
   * the onboarded merchant, then the tenant's company name. Absent when the
   * API found none; the page then falls back to merchantName and "Betaling".
   */
  payeeName?: string;
  orgNr?: string;
  email?: string;
  returnUrl?: string;
  invoice_url?: string;
  environment: "test" | "live";
  expired: boolean;
  /**
   * "setup" for a card registration (API USE_OWN_SETUP_PAGE, 4 December
   * 2026): the page stores a card instead of taking a payment. The API leaves
   * the field out on a payment link, so every payment link reads "payment"
   * and renders exactly as before.
   */
  kind: "payment" | "setup";
  /** Only on a setup link: whether a session may still be opened on it. */
  setupStatus?: SetupStatus;
  /**
   * Only on a setup link, and only when the API says so (0 kr card check,
   * 18 December 2026). "cancel": the amount is reserved and released again,
   * never charged. "zero": the amount is 0 and nothing is reserved at all.
   * Absent, the page says what it always said about the amount.
   */
  cardCheck?: CardCheck;
  /**
   * The buyer form (API `buyer/`, 10 December 2026). Absent unless the API
   * switched it on for this link's tenant, and then the page renders exactly
   * as before.
   */
  buyerForm?: BuyerForm;
  /**
   * A Checkout Session's order (API `checkout/`, 22 December 2026). Absent on
   * every other link, and then the page is the page it was.
   */
  checkout?: CheckoutOrder;
};

export type CheckoutLocale = "nb-NO" | "en-GB" | "sv-SE";

export type CheckoutOrder = {
  status: "open" | "processing" | "complete" | "failed" | "expired";
  title: string;
  lines: { name: string; quantity: number; unitAmount: number; amount: number; vatRate: number; unit?: string }[];
  pricesIncludeVat: boolean;
  currency: string;
  interval: "month" | "year";
  subtotal: number;
  vatAmount: number;
  vatByRate: { vatRate: number | null; net: number; vat: number }[];
  total: number;
  startDate: string;
  chargesToday: boolean;
  locale: CheckoutLocale;
  successUrl?: string;
  cancelUrl?: string;
  termsUrl?: string;
  /** The tenant's own logo, a short-lived https link, only when it has one. */
  logoUrl?: string;
};

const CHECKOUT_STATUSES = ["open", "processing", "complete", "failed", "expired"] as const;
const CHECKOUT_LOCALES = ["nb-NO", "en-GB", "sv-SE"] as const;

function normalizeCheckout(raw: unknown): CheckoutOrder | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const status = CHECKOUT_STATUSES.find((s) => s === r.status);
  const interval = r.interval === "year" ? "year" : r.interval === "month" ? "month" : undefined;
  if (!status || !interval || !Array.isArray(r.lines)) return undefined;
  return {
    status,
    title: str(r.title) ?? "",
    lines: (r.lines as Record<string, unknown>[]).map((l) => ({
      name: str(l.name) ?? "",
      quantity: num(l.quantity) || 1,
      unitAmount: num(l.unitAmount),
      amount: num(l.amount),
      vatRate: num(l.vatRate),
      ...(str(l.unit) ? { unit: str(l.unit) } : {}),
    })),
    pricesIncludeVat: r.pricesIncludeVat === true,
    currency: str(r.currency) ?? "NOK",
    interval,
    subtotal: num(r.subtotal),
    vatAmount: num(r.vatAmount),
    vatByRate: Array.isArray(r.vatByRate)
      ? (r.vatByRate as Record<string, unknown>[]).map((g) => ({
          vatRate: typeof g.vatRate === "number" ? g.vatRate : null,
          net: num(g.net),
          vat: num(g.vat),
        }))
      : [],
    total: num(r.total),
    startDate: str(r.startDate) ?? "",
    chargesToday: r.chargesToday === true,
    locale: CHECKOUT_LOCALES.find((l) => l === r.locale) ?? "nb-NO",
    // The two the page navigates to are checked like every redirect here.
    successUrl: safeRedirectUrl(str(r.successUrl)),
    cancelUrl: safeRedirectUrl(str(r.cancelUrl)),
    termsUrl: safeRedirectUrl(str(r.termsUrl)),
    logoUrl: typeof r.logoUrl === "string" && r.logoUrl.startsWith("https://") ? r.logoUrl : undefined,
  };
}

export type BuyerAddress = {
  line1?: string;
  line2?: string;
  postalCode?: string;
  city?: string;
  country?: string;
};

export type BuyerForm = {
  mode: "ask" | "prefill" | "hidden";
  submitted: boolean;
  prefill?: { name?: string; orgNr?: string; address?: BuyerAddress; emailMasked?: string };
};

/** What the page sends with the session. The API checks every field again. */
export type BuyerSubmission = {
  name: string;
  email?: string;
  orgNr?: string;
  address?: BuyerAddress;
};

const BUYER_MODES = ["ask", "prefill", "hidden"] as const;

function normalizeBuyerForm(raw: unknown): BuyerForm | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const mode = BUYER_MODES.find((m) => m === r.mode);
  if (!mode) return undefined;
  const p = r.prefill && typeof r.prefill === "object" ? (r.prefill as Record<string, unknown>) : null;
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const address = p?.address && typeof p.address === "object" ? (p.address as BuyerAddress) : undefined;
  return {
    mode,
    submitted: r.submitted === true,
    ...(p
      ? { prefill: { name: str(p.name), orgNr: str(p.orgNr), address, emailMasked: str(p.emailMasked) } }
      : {}),
  };
}

const SETUP_STATUSES = ["pending", "completed", "expired", "failed", "closed", "unknown"] as const;
export type SetupStatus = (typeof SETUP_STATUSES)[number];
const CARD_CHECKS = ["cancel", "zero"] as const;
export type CardCheck = (typeof CARD_CHECKS)[number];

export type PaymentLinkResult =
  | { ok: true; link: PaymentLink }
  | { ok: false; reason: "not-found" | "timeout" | "error" };

/** Slipper kun gjennom http(s) — URL-ene brukes i window.location og href. */
function safeRedirectUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;

  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:" ? value : undefined;
  } catch {
    return undefined;
  }
}

function normalize(id: string, raw: Record<string, unknown>): PaymentLink {
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

  return {
    /**
     * Selgerens farge, HANDOFF §42.1.
     *
     * Den måtte legges inn **her** og ikke bare i typen. Denne funksjonen
     * bygger svaret fra en navngitt liste, så et felt som ikke står i lista
     * blir borte uten at noe sier det — og det er samme felle
     * `buildPublicReceiptView` i API-et gikk i samme dag. Siden rendret,
     * svarte 200, og hadde ingen farge.
     *
     * `str` krever en ikke-tom streng; formen sjekkes der fargen brukes.
     */
    brandColor: str(raw.brandColor),
    id,
    tenantId: str(raw.tenantId),
    reference: str(raw.reference),
    product: str(raw.product),
    amount: typeof raw.amount === "number" ? raw.amount : 0,
    currency: str(raw.currency) ?? "NOK",
    merchantName: str(raw.merchantName),
    payeeName: str(raw.payeeName),
    orgNr: str(raw.merchantOrgNr) ?? str(raw.orgNr),
    email: str(raw.email) ?? str(raw.shopperEmail),
    returnUrl: safeRedirectUrl(str(raw.returnUrl)),
    invoice_url: safeRedirectUrl(str(raw.invoice_url) ?? str(raw.invoiceUrl)),
    environment: str(raw.environment) === "live" ? "live" : "test",
    expired: raw.expired === true || str(raw.status) === "expired",
    kind: str(raw.kind) === "setup" ? "setup" : "payment",
    setupStatus: SETUP_STATUSES.find((s) => s === str(raw.setupStatus)),
    // Named here because this function builds the link from a list: a field
    // that is not on it disappears without a word. Only read on a setup link.
    cardCheck:
      str(raw.kind) === "setup" ? CARD_CHECKS.find((c) => c === str(raw.cardCheck)) : undefined,
    // Named here like every other field: a field not on this list is dropped
    // without a word (the brandColor lesson, HANDOFF §42.1).
    buyerForm: normalizeBuyerForm(raw.buyerForm),
    checkout: normalizeCheckout(raw.checkout),
  };
}

/** Henter betalingslenken fra Plorea. Endepunktet krever ingen autentisering. */
export async function fetchPaymentLink(id: string): Promise<PaymentLinkResult> {
  let response: Response;

  try {
    response = await fetch(`${PAYMENTS_API_BASE}/pay/${encodeURIComponent(id)}`, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(PLOREA_TIMEOUT_MS),
    });
  } catch (err) {
    console.error(`Henting av betalingslenke ${id} feilet`, err);
    return { ok: false, reason: isTimeoutError(err) ? "timeout" : "error" };
  }

  if (response.status === 404 || response.status === 410) {
    return { ok: false, reason: "not-found" };
  }

  if (!response.ok) {
    console.error(`Henting av betalingslenke ${id} feilet (${response.status})`);
    return { ok: false, reason: "error" };
  }

  try {
    const raw = (await response.json()) as Record<string, unknown>;
    return { ok: true, link: normalize(id, raw) };
  } catch (err) {
    console.error(`Betalingslenke ${id} kunne ikke leses`, err);
    return { ok: false, reason: isTimeoutError(err) ? "timeout" : "error" };
  }
}

/** Formaterer minste enhet (øre) til «1 234,00 kr». */
export function formatAmount(minorUnits: number, currency: string): string {
  return new Intl.NumberFormat("nb-NO", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
  }).format(minorUnits / 100);
}

/**
 * Norwegian organisation number check (mod 11), the same rule the API applies
 * before it asks the register. Here only so the buyer hears about a typo
 * before a round trip; the API decides.
 */
export function isValidOrgNr(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 9) return false;
  const weights = [3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((n, w, i) => n + w * Number(digits[i]), 0);
  const remainder = sum % 11;
  if (remainder === 1) return false;
  const check = remainder === 0 ? 0 : 11 - remainder;
  return check === Number(digits[8]);
}
