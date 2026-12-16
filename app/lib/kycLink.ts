/**
 * The merchant's KYC link on our own domain (Bendik, 16 December 2026):
 *
 *   https://pay.donepay.ai/kyc/<LE-id>  ->  302  https://platform.amendo.no/api/platform-kyc/<LE-id>
 *
 * The id is the only thing taken from the request, and it is only let through
 * in the one shape a legal entity id has: "LE" and 23 capital letters or
 * digits. All 59 rows in the partner merchant table had exactly that on this
 * day. Anything else is a 404, so the route cannot be made to send anyone
 * anywhere else: the host and path of the target are constants, never read
 * from the request or the environment.
 */
export const KYC_TARGET_ORIGIN = "https://platform.amendo.no";
export const KYC_TARGET_PATH = "/api/platform-kyc/";
export const LEGAL_ENTITY_ID = /^LE[0-9A-Z]{23}$/;

/** The URL to send the merchant to, or null when the id is not a legal entity id. */
export function kycRedirectTarget(id: unknown): string | null {
  if (typeof id !== "string" || !LEGAL_ENTITY_ID.test(id)) return null;
  return `${KYC_TARGET_ORIGIN}${KYC_TARGET_PATH}${id}`;
}
