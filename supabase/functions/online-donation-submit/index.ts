// Staged only: requires verified private storage, abuse controls, review and
// retention cleanup before ONLINE_DONATION_SUBMISSION_ENABLED can be set.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.8";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: Record<string, unknown>, status: number) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const maxFile = 5 * 1024 * 1024;
const maxBody = 3 * maxFile + 65536;
const bucket = "kbk-donor-review-private";

async function limitedBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Missing body");
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBody) { await reader.cancel(); throw new Error("Body too large"); }
      parts.push(value);
    }
  } finally { reader.releaseLock(); }
  return new Blob(parts);
}

async function imageType(file: File) {
  if (!file.size || file.size > maxFile) return null;
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((value, index) => bytes[index] === value)) return "image/png";
  if (bytes.length >= 12 && new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" && new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (Deno.env.get("ONLINE_DONATION_SUBMISSION_ENABLED") !== "true") return json({ error: "Online submissions are unavailable." }, 503);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authorization = request.headers.get("Authorization");
  if (!url || !serviceKey || !authorization?.startsWith("Bearer ")) return json({ error: "Sign in required." }, 401);
  const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await service.auth.getUser(authorization.slice(7));
  if (authError || !user || !user.email_confirmed_at || user.is_anonymous) return json({ error: "A confirmed donor account is required." }, 401);
  if (Number(request.headers.get("content-length") || 0) > maxBody) return json({ error: "Submission is too large." }, 413);
  const { data: allowed, error: limitError } = await service.rpc("kbk_consume_online_donation_limit", { p_user_id: user.id });
  if (limitError) return json({ error: "Submissions are temporarily unavailable." }, 503);
  if (!allowed) return json({ error: "Too many submissions. Please try again later." }, 429);
  let form: FormData;
  try {
    const body = await limitedBody(request);
    form = await new Response(body, { headers: { "Content-Type": request.headers.get("content-type") || "" } }).formData();
  } catch { return json({ error: "Invalid or oversized submission." }, 400); }
  const donorName = String(form.get("donor_name") || "").trim();
  const type = String(form.get("donation_type") || "");
  const amountText = String(form.get("amount") || "");
  const amount = Number(amountText);
  const description = String(form.get("item_description") || "").trim();
  const campaignText = String(form.get("campaign_project_id") || "");
  if (campaignText && (!/^[1-9]\d{0,14}$/.test(campaignText) || !Number.isSafeInteger(Number(campaignText)))) return json({ error: "Invalid campaign." }, 400);
  if (campaignText) {
    const { data: ledger, error } = await service.from("kbk_app_data").select("data").eq("data_key", "kbk_projects").maybeSingle();
    if (error || !Array.isArray(ledger?.data) || !ledger.data.some((project: { id?: unknown; status?: unknown }) => String(project.id) === campaignText && String(project.status).toLowerCase() === "active")) return json({ error: "This campaign is unavailable." }, 400);
  }
  if (form.get("consent") !== "yes" || !donorName || donorName.length > 120 || !["cash", "in-kind"].includes(type) ||
      (type === "cash" && (!/^\d{1,10}(?:\.\d{1,2})?$/.test(amountText) || amount <= 0 || amount > 1000000000)) ||
      (type === "in-kind" && (!description || description.length > 500))) return json({ error: "Check the donation details." }, 400);
  const inputs = [{ key: "id_image", kind: "id" }, { key: "selfie", kind: "selfie" }, ...(type === "cash" ? [{ key: "proof", kind: "proof" }] : [])];
  const files: { kind: string; file: File; mime: string }[] = [];
  for (const input of inputs) {
    const file = form.get(input.key);
    if (!(file instanceof File)) return json({ error: "Choose the required images." }, 400);
    const mime = await imageType(file);
    if (!mime) return json({ error: "Use JPEG, PNG or WebP images up to 5 MB each." }, 400);
    files.push({ kind: input.kind, file, mime });
  }
  const id = crypto.randomUUID();
  const { error: insertError } = await service.from("kbk_online_donation_submissions").insert({ id, user_id: user.id, donor_name: donorName, donation_type: type, amount: type === "cash" ? amount : null, item_description: type === "in-kind" ? description : null, campaign_project_id: campaignText ? Number(campaignText) : null, payment_review: type === "in-kind" ? "not_applicable" : "pending", status: "uploading", consented_at: new Date().toISOString() });
  if (insertError) return json({ error: "Unable to begin submission." }, 503);
  const uploaded: string[] = [];
  try {
    for (const item of files) {
      const path = `${id}/${item.kind}-${crypto.randomUUID()}`;
      // Record the destination before upload so interrupted requests can be
      // found and cleaned up even if the function stops immediately afterward.
      const { error: recordError } = await service.from("kbk_online_donation_private_files").insert({ submission_id: id, kind: item.kind, storage_path: path });
      if (recordError) throw recordError;
      const { error } = await service.storage.from(bucket).upload(path, item.file, { contentType: item.mime, upsert: false });
      if (error) throw error;
      uploaded.push(path);
    }
    const { error } = await service.from("kbk_online_donation_submissions").update({ status: "pending" }).eq("id", id).eq("status", "uploading");
    if (error) throw error;
    return json({ ok: true }, 201);
  } catch {
    // Keep the uploading record for a privileged cleanup worker if any cleanup fails.
    if (uploaded.length) await service.storage.from(bucket).remove(uploaded);
    return json({ error: "Submission could not be completed. Please try again later." }, 503);
  }
});
