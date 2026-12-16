import { kycRedirectTarget } from "@/app/lib/kycLink";

// Never cached: the answer depends only on the id, but a cached 302 at the
// edge would outlive a change of target.
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ legalEntityId: string }> }) {
  const { legalEntityId } = await params;
  const target = kycRedirectTarget(legalEntityId);
  if (!target) {
    return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
  return new Response(null, { status: 302, headers: { Location: target, "Cache-Control": "no-store" } });
}
