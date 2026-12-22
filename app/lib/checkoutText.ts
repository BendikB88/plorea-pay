import type { CheckoutLocale, CheckoutOrder } from "./paymentLink";

/**
 * The order page's words, in the order's own language (`locale` on the
 * session: nb-NO by default, en-GB, sv-SE). Bendik, 22 December 2026: the
 * layout and the words follow Chris's checkout for Done, and the consent
 * sentence is fixed, with the seller's name.
 *
 * Swedish is written here but not yet read by a Swede.
 */
export type CheckoutText = {
  subscribeTo: (title: string) => string;
  per: Record<"month" | "year", string>;
  vat: (rate: string) => string;
  vatIncluded: (rate: string) => string;
  totalFrom: (date: string) => string;
  totalToday: string;
  nothingBefore: (date: string) => string;
  chargedToday: string;
  billingInfo: string;
  billingEmail: string;
  receiptsHere: string;
  company: string;
  companyName: string;
  orgNr: string;
  lookUp: string;
  address: string;
  country: string;
  street: string;
  careOf: string;
  postcode: string;
  city: string;
  paymentMethod: string;
  checkZero: string;
  checkCancel: (amount: string) => string;
  checkCharged: (amount: string) => string;
  subscribe: string;
  working: string;
  consent: (seller: string) => string;
  readTerms: string;
  poweredBy: string;
  back: string;
  successTitle: string;
  successBody: string;
  redirecting: string;
  processingTitle: string;
  processingBody: string;
  failedTitle: string;
  failedBody: string;
  expiredTitle: string;
  expiredBody: string;
  refused: string;
  cancelled: string;
  failed: string;
  startFailed: string;
  emailMissing: string;
  emailBad: string;
  companyMissing: string;
  orgNrBad: string;
  addressIncomplete: string;
  cardIncomplete: string;
  saveFailed: string;
  lookupBad: string;
  lookupBusy: string;
  lookupFound: string;
  lookupCareOf: string;
  lookupNotFound: string;
  lookupFailed: string;
  countries: Record<string, string>;
};

const NB: CheckoutText = {
  subscribeTo: (t) => `Abonner på ${t}`,
  per: { month: "per måned", year: "per år" },
  vat: (r) => `Mva. (${r})`,
  vatIncluded: (r) => `Herav mva. (${r})`,
  totalFrom: (d) => `Totalt fra ${d}`,
  totalToday: "Totalt i dag",
  nothingBefore: (d) => `Ingenting trekkes før ${d}.`,
  chargedToday: "Første betaling trekkes i dag.",
  billingInfo: "Fakturainformasjon",
  billingEmail: "Faktura-e-post",
  receiptsHere: "Kvitteringer sendes hit.",
  company: "Firma",
  companyName: "Firmanavn",
  orgNr: "Org.nr.",
  lookUp: "Slå opp",
  address: "Adresse",
  country: "Land",
  street: "Gateadresse",
  careOf: "c/o, etasje eller avdeling (valgfritt)",
  postcode: "Postnummer",
  city: "Sted",
  paymentMethod: "Betalingsmåte",
  checkZero: "Kortet sjekkes uten at noe trekkes.",
  checkCancel: (a) => `Kortet sjekkes med ${a}. Det er bare en sjekk, ikke en betaling.`,
  checkCharged: (a) => `Kortet bekreftes med ${a}.`,
  subscribe: "Abonner",
  working: "Lagrer …",
  consent: (s) => `Ved å abonnere lar du ${s} trekke kortet ditt for denne og fremtidige betalinger. Du kan si opp når som helst.`,
  readTerms: "Les vilkårene",
  poweredBy: "Drevet av",
  back: "Tilbake",
  successTitle: "Abonnementet er klart",
  successBody: "Takk! Kortet er lagret.",
  redirecting: "Du sendes tilbake om et øyeblikk …",
  processingTitle: "Abonnementet opprettes",
  processingBody: "Kortet er lagret. Du kan lukke denne siden.",
  failedTitle: "Abonnementet ble ikke opprettet",
  failedBody: "Kortet er lagret, men ingenting er trukket. Ta kontakt med selgeren.",
  expiredTitle: "Bestillingen er utløpt",
  expiredBody: "Gå tilbake og start bestillingen på nytt.",
  refused: "Kortet ble avvist. Prøv et annet kort eller kontakt banken din.",
  cancelled: "Kortsjekken ble avbrutt.",
  failed: "Kortet kunne ikke lagres. Prøv igjen om litt.",
  startFailed: "Vi fikk ikke lastet kortfeltet. Last siden på nytt.",
  emailMissing: "Faktura-e-post mangler.",
  emailBad: "E-postadressen ser ikke riktig ut.",
  companyMissing: "Firmanavn mangler.",
  orgNrBad: "Org.nr. er ikke gyldig.",
  addressIncomplete: "Adressen må ha gate, postnummer og sted.",
  cardIncomplete: "Fyll ut kortopplysningene.",
  saveFailed: "Opplysningene kunne ikke lagres. Sjekk feltene og prøv igjen.",
  lookupBad: "Org.nr. er ikke gyldig. Sjekk de ni sifrene.",
  lookupBusy: "Slår opp …",
  lookupFound: "Hentet fra Brønnøysundregistrene. Du kan rette før du abonnerer.",
  lookupCareOf: "Registrert adresse er en c/o-adresse og er ikke fylt ut. Skriv inn adressen selv.",
  lookupNotFound: "Fant ikke org.nr. i Brønnøysundregistrene.",
  lookupFailed: "Oppslaget feilet. Fyll ut firmanavn og adresse selv.",
  countries: { NO: "Norge", SE: "Sverige", DK: "Danmark", FI: "Finland" },
};

const EN: CheckoutText = {
  subscribeTo: (t) => `Subscribe to ${t}`,
  per: { month: "per month", year: "per year" },
  vat: (r) => `VAT (${r})`,
  vatIncluded: (r) => `Including VAT (${r})`,
  totalFrom: (d) => `Total from ${d}`,
  totalToday: "Total today",
  nothingBefore: (d) => `Nothing is charged before ${d}.`,
  chargedToday: "The first payment is charged today.",
  billingInfo: "Billing information",
  billingEmail: "Billing email",
  receiptsHere: "Receipts are sent here.",
  company: "Company",
  companyName: "Company name",
  orgNr: "Org no.",
  lookUp: "Look up",
  address: "Address",
  country: "Country",
  street: "Street address",
  careOf: "c/o, floor or department (optional)",
  postcode: "Postcode",
  city: "City",
  paymentMethod: "Payment method",
  checkZero: "Your card is checked without charging anything.",
  checkCancel: (a) => `Your card is checked with ${a}. That's only a check, not a payment.`,
  checkCharged: (a) => `Your card is confirmed with ${a}.`,
  subscribe: "Subscribe",
  working: "Saving …",
  consent: (s) => `By subscribing, you let ${s} charge your card for this and future payments. You can cancel at any time.`,
  readTerms: "Read the terms",
  poweredBy: "Powered by",
  back: "Back",
  successTitle: "Your subscription is ready",
  successBody: "Thank you! Your card is saved.",
  redirecting: "Taking you back in a moment …",
  processingTitle: "Creating your subscription",
  processingBody: "Your card is saved. You can close this page.",
  failedTitle: "The subscription was not created",
  failedBody: "Your card is saved, but nothing was charged. Please contact the seller.",
  expiredTitle: "This order has expired",
  expiredBody: "Go back and start the order again.",
  refused: "Your card was declined. Try another card or contact your bank.",
  cancelled: "The card check was cancelled.",
  failed: "Your card could not be saved. Please try again shortly.",
  startFailed: "We could not load the card field. Reload the page.",
  emailMissing: "Billing email is missing.",
  emailBad: "The email address does not look right.",
  companyMissing: "Company name is missing.",
  orgNrBad: "The org no. is not valid.",
  addressIncomplete: "The address needs a street, postcode and city.",
  cardIncomplete: "Fill in your card details.",
  saveFailed: "Your details could not be saved. Check the fields and try again.",
  lookupBad: "The org no. is not valid. Check the nine digits.",
  lookupBusy: "Looking up …",
  lookupFound: "From the Norwegian business register. You can correct it before subscribing.",
  lookupCareOf: "The registered address is a c/o address and is not filled in. Enter the address yourself.",
  lookupNotFound: "The org no. was not found in the register.",
  lookupFailed: "The lookup failed. Fill in the company name and address yourself.",
  countries: { NO: "Norway", SE: "Sweden", DK: "Denmark", FI: "Finland" },
};

const SV: CheckoutText = {
  subscribeTo: (t) => `Prenumerera på ${t}`,
  per: { month: "per månad", year: "per år" },
  vat: (r) => `Moms (${r})`,
  vatIncluded: (r) => `Varav moms (${r})`,
  totalFrom: (d) => `Totalt från ${d}`,
  totalToday: "Totalt i dag",
  nothingBefore: (d) => `Inget dras före ${d}.`,
  chargedToday: "Den första betalningen dras i dag.",
  billingInfo: "Faktureringsuppgifter",
  billingEmail: "Faktura-e-post",
  receiptsHere: "Kvitton skickas hit.",
  company: "Företag",
  companyName: "Företagsnamn",
  orgNr: "Org.nr",
  lookUp: "Sök",
  address: "Adress",
  country: "Land",
  street: "Gatuadress",
  careOf: "c/o, våning eller avdelning (valfritt)",
  postcode: "Postnummer",
  city: "Ort",
  paymentMethod: "Betalningssätt",
  checkZero: "Kortet kontrolleras utan att något dras.",
  checkCancel: (a) => `Kortet kontrolleras med ${a}. Det är bara en kontroll, inte en betalning.`,
  checkCharged: (a) => `Kortet bekräftas med ${a}.`,
  subscribe: "Prenumerera",
  working: "Sparar …",
  consent: (s) => `Genom att prenumerera låter du ${s} debitera ditt kort för denna och framtida betalningar. Du kan säga upp när som helst.`,
  readTerms: "Läs villkoren",
  poweredBy: "Drivs av",
  back: "Tillbaka",
  successTitle: "Prenumerationen är klar",
  successBody: "Tack! Kortet är sparat.",
  redirecting: "Du skickas tillbaka om ett ögonblick …",
  processingTitle: "Prenumerationen skapas",
  processingBody: "Kortet är sparat. Du kan stänga sidan.",
  failedTitle: "Prenumerationen skapades inte",
  failedBody: "Kortet är sparat, men inget har dragits. Kontakta säljaren.",
  expiredTitle: "Beställningen har gått ut",
  expiredBody: "Gå tillbaka och börja om beställningen.",
  refused: "Kortet nekades. Prova ett annat kort eller kontakta din bank.",
  cancelled: "Kortkontrollen avbröts.",
  failed: "Kortet kunde inte sparas. Försök igen om en stund.",
  startFailed: "Vi kunde inte ladda kortfältet. Ladda om sidan.",
  emailMissing: "Faktura-e-post saknas.",
  emailBad: "E-postadressen ser inte rätt ut.",
  companyMissing: "Företagsnamn saknas.",
  orgNrBad: "Org.nr är inte giltigt.",
  addressIncomplete: "Adressen behöver gata, postnummer och ort.",
  cardIncomplete: "Fyll i kortuppgifterna.",
  saveFailed: "Uppgifterna kunde inte sparas. Kontrollera fälten och försök igen.",
  lookupBad: "Org.nr är inte giltigt. Kontrollera de nio siffrorna.",
  lookupBusy: "Söker …",
  lookupFound: "Hämtat från det norska företagsregistret. Du kan rätta innan du prenumererar.",
  lookupCareOf: "Den registrerade adressen är en c/o-adress och är inte ifylld. Skriv in adressen själv.",
  lookupNotFound: "Org.nr hittades inte i registret.",
  lookupFailed: "Sökningen misslyckades. Fyll i företagsnamn och adress själv.",
  countries: { NO: "Norge", SE: "Sverige", DK: "Danmark", FI: "Finland" },
};

const TEXTS: Record<CheckoutLocale, CheckoutText> = { "nb-NO": NB, "en-GB": EN, "sv-SE": SV };

export function checkoutText(locale: CheckoutLocale): CheckoutText {
  return TEXTS[locale] ?? NB;
}

/**
 * Money as the reader of that language writes it: «9 735,00 kr» in Norwegian,
 * «NOK 9,735.00» in English (Chris's page), «9 735,00 kr» in Swedish.
 */
export function formatCheckoutAmount(minor: number, currency: string, locale: CheckoutLocale): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    currencyDisplay: locale === "en-GB" ? "code" : "symbol",
    minimumFractionDigits: 2,
  })
    .format(minor / 100)
    .replace(/ /g, " ");
}

/** «1. januar 2027», «1 January 2027», «1 januari 2027». The day is Oslo's, as the API says it. */
export function formatCheckoutDate(day: string, locale: CheckoutLocale): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`)
  );
}

/** «25 %», «12,5 %» or «12.5%». */
export function formatRate(rate: number | null, locale: CheckoutLocale): string {
  if (rate === null) return "";
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 })
    .format(rate)
    .replace(/ /g, " ");
}

/** The card form's language: the provider knows Norwegian as no-NO, not nb-NO. */
export function dropinLocale(locale: CheckoutLocale): string {
  return locale === "nb-NO" ? "no-NO" : locale;
}

/** What the amount line under the price says: per month or per year. */
export function perInterval(order: CheckoutOrder, text: CheckoutText): string {
  return text.per[order.interval];
}
