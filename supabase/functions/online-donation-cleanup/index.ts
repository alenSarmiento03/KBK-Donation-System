// Staged scheduled worker: intended for a trusted scheduler with a dedicated secret.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.8";
const respond = (status: number, body: string) => new Response(body, { status, headers: { "Cache-Control": "no-store" } });
async function sameSecret(left: string, right: string) {
  const encoder = new TextEncoder();
  const a = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(left)));
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(right)));
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}
Deno.serve(async (request) => {
  if (request.method !== "POST") return respond(405, "Method not allowed");
  const secret = Deno.env.get("ONLINE_DONATION_CLEANUP_SECRET");
  const supplied = request.headers.get("x-cleanup-secret");
  if (!secret || !supplied || !(await sameSecret(secret, supplied))) return respond(401, "Unauthorized");
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return respond(503, "Unavailable");
  const service = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const cutoff = new Date(Date.now() - 30 * 86400 * 1000).toISOString();
  const orphanCutoff = new Date(Date.now() - 86400 * 1000).toISOString();
  const reviewed = await service.from("kbk_online_donation_submissions").select("id").lt("reviewed_at", cutoff).is("private_files_deleted_at", null).limit(100);
  const interrupted = await service.from("kbk_online_donation_submissions").select("id").eq("status", "uploading").lt("created_at", orphanCutoff).is("private_files_deleted_at", null).limit(100);
  if (reviewed.error || interrupted.error) return respond(503, "Unable to load cleanup candidates");
  let failed = false;
  for (const item of [...reviewed.data.map((value) => ({ ...value, orphan: false })), ...interrupted.data.map((value) => ({ ...value, orphan: true }))]) {
    let query = service.from("kbk_online_donation_private_files").select("kind,storage_path").eq("submission_id", item.id).is("deleted_at", null);
    if (!item.orphan) query = query.in("kind", ["id", "selfie"]);
    const files = await query;
    if (files.error) { failed = true; continue; }
    const paths = files.data.map((file) => file.storage_path);
    if (paths.length) {
      const removed = await service.storage.from("kbk-donor-review-private").remove(paths);
      if (removed.error) { failed = true; continue; }
      const updated = await service.from("kbk_online_donation_private_files").update({ deleted_at: new Date().toISOString() }).eq("submission_id", item.id).in("storage_path", paths);
      if (updated.error) { failed = true; continue; }
    }
    const done = await service.from("kbk_online_donation_submissions").update({ private_files_deleted_at: new Date().toISOString() }).eq("id", item.id);
    if (done.error) failed = true;
  }
  return failed ? respond(503, "Cleanup incomplete; retry required") : respond(200, "Cleanup completed");
});
