// Administrative pickup operations. A code alone never confirms a hand-off.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.8";
import { derivePickupToken, digestPickupToken } from "../_shared/pickup-token.ts";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
function reply(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const auth = request.headers.get("Authorization");
  if (!url || !secret || !auth?.startsWith("Bearer ")) return reply({ error: "Sign in required." }, 401);
  const service = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await service.auth.getUser(auth.slice(7));
  if (authError || !user) return reply({ error: "Sign in required." }, 401);
  if (Number(request.headers.get("content-length") || 0) > 2048) return reply({ error: "Request too large." }, 413);
  let input: Record<string, unknown>;
  try {
    const reader = request.body?.getReader();
    if (!reader) return reply({ error: "Invalid request." }, 400);
    const parts: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 2048) { await reader.cancel(); return reply({ error: "Request too large." }, 413); }
      parts.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.length; }
    input = JSON.parse(new TextDecoder().decode(bytes));
  } catch { return reply({ error: "Invalid request." }, 400); }
  if (!input || typeof input !== "object" || Array.isArray(input)) return reply({ error: "Invalid request." }, 400);
  const tokenSecret = Deno.env.get("KBK_PICKUP_TOKEN_SECRET") || "";
  if (new TextEncoder().encode(tokenSecret).length < 32) return reply({ error: "Pickup service is not configured." }, 503);
  if (input.action === "my-pickups") {
    if (user.is_anonymous) return reply({ error: "Sign in required." }, 401);
    const { data: requests, error: requestsError } = await service.from("kbk_assistance_requests").select("id,status").eq("owner_user_id", user.id).limit(100);
    if (requestsError) return reply({ error: "Unable to load pickups." }, 503);
    if (!requests?.length) return reply({ pickups: [] });
    const requestIds = requests.map((entry: { id: number }) => entry.id);
    const { data: claims, error: claimsError } = await service.from("kbk_pickup_claims").select("id,request_id,distribution_snapshot,token_hash,expires_at,status,claimed_at").in("request_id", requestIds).in("status", ["ready", "claimed"]).limit(100);
    if (claimsError) return reply({ error: "Unable to load pickups." }, 503);
    const pickups = await Promise.all((claims || []).map(async (claim: { id: string; request_id: number; distribution_snapshot: Record<string, unknown>; token_hash: string; expires_at: string; status: string; claimed_at: string | null }) => {
      const request = requests.find((entry: { id: number; status: string }) => entry.id === claim.request_id);
      if (!request || (claim.status === "ready" && request.status !== "Approved")) return null;
      const status = claim.status === "claimed" ? "claimed" : Date.parse(claim.expires_at) <= Date.now() ? "expired" : "ready";
      const token = status === "ready" ? await derivePickupToken(claim.id, tokenSecret) : null;
      if (token && await digestPickupToken(token) !== claim.token_hash) return null;
      const item = claim.distribution_snapshot;
      return { requestId: claim.request_id, token, status, claimedAt: claim.claimed_at, expiresAt: claim.expires_at, support: { kind: item.kind, cashAmount: item.cashAmount ?? null, itemName: item.itemName ?? null, itemQuantity: item.itemQuantity ?? null, itemUnit: item.itemUnit ?? null } };
    }));
    return reply({ pickups: pickups.filter(Boolean) });
  }
  const { data: profile } = await service.from("kbk_profiles").select("role,active").eq("user_id", user.id).maybeSingle();
  if (!profile?.active || profile.role !== "admin") return reply({ error: "Administrator access required." }, 403);
  if (input.action === "issue") {
    if (!Number.isSafeInteger(input.requestId) || !Number.isSafeInteger(input.distributionId) || Number(input.requestId) <= 0 || Number(input.distributionId) <= 0) return reply({ error: "Choose an approved request and a planned distribution." }, 400);
    const claimId = crypto.randomUUID();
    const token = await derivePickupToken(claimId, tokenSecret);
    const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
    const { error } = await service.rpc("kbk_prepare_pickup", { p_claim_id: claimId, p_request_id: input.requestId, p_distribution_id: input.distributionId, p_token_hash: await digestPickupToken(token), p_expires_at: expiresAt, p_admin_id: user.id });
    if (error) return reply({ error: "Unable to issue a pickup code. Check that the request is approved, the planned distribution is available, and balance protection is installed." }, 409);
    return reply({ token, expiresAt });
  }
  if (input.action !== "inspect" && input.action !== "confirm") return reply({ error: "Invalid action." }, 400);
  if (typeof input.token !== "string" || !/^[0-9a-f]{64}$/.test(input.token)) return reply({ error: "Invalid pickup code." }, 400);
  const hash = await digestPickupToken(input.token);
  if (input.action === "confirm") {
    const { error } = await service.rpc("kbk_confirm_pickup", { p_token_hash: hash, p_admin_id: user.id });
    if (error) return reply({ error: "Pickup could not be confirmed. The code may be expired, already used, or the available balance may be insufficient." }, 409);
    return reply({ ok: true });
  }
  const { data: claim, error } = await service.from("kbk_pickup_claims").select("request_id,distribution_id,distribution_snapshot,status,expires_at").eq("token_hash", hash).maybeSingle();
  if (error || !claim || claim.status !== "ready" || Date.parse(claim.expires_at) <= Date.now()) return reply({ error: "Pickup code is unavailable or expired." }, 404);
  const [{ data: assistance }, { data: ledger }] = await Promise.all([
    service.from("kbk_assistance_requests").select("requester_name,status").eq("id", claim.request_id).maybeSingle(),
    service.from("kbk_app_data").select("data").eq("data_key", "kbk_distributions").maybeSingle(),
  ]);
  const matches = Array.isArray(ledger?.data) ? ledger.data.filter((item: { id?: unknown }) => String(item.id) === String(claim.distribution_id)) : [];
  // The database compares JSON values atomically again during confirmation.
  // Display the originally issued details, not a later edited distribution.
  if (assistance?.status !== "Approved" || matches.length !== 1 || String(matches[0].status).toLowerCase() !== "planned" || String(matches[0].assistanceRequestId) !== String(claim.request_id)) return reply({ error: "Pickup is no longer available." }, 409);
  const item = claim.distribution_snapshot;
  return reply({ requester: assistance.requester_name, kind: item.kind, cashAmount: item.cashAmount ?? null, itemName: item.itemName ?? null, itemQuantity: item.itemQuantity ?? null, itemUnit: item.itemUnit ?? null, expiresAt: claim.expires_at });
});
