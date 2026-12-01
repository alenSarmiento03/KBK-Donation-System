// Staged: deploy only after access-control and retention tests pass.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.8";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
async function notifyDonor(service: ReturnType<typeof createClient>, userId: string, id: string, accepted: boolean) {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  const sender = Deno.env.get("KBK_NOTIFICATION_FROM");
  if (!apiKey || !sender) return false;
  try {
    const { data, error } = await service.auth.admin.getUserById(userId);
    const email = data?.user?.email;
    if (error || !email || !data.user.email_confirmed_at) return false;
    const subject = accepted ? "KBK donation documents reviewed" : "Update on your KBK donation submission";
    const text = accepted
      ? "Hello,\n\nKBK has reviewed and approved the documents submitted with your donation. This does not yet mean your donation has been recorded as completed or added to funds or inventory. KBK will contact you if another step is needed.\n\nThank you,\nKBK Community Care"
      : "Hello,\n\nKBK reviewed your donation submission, but could not approve the documents. Please contact KBK for assistance or further information.\n\nThank you,\nKBK Community Care";
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": `kbk-donation-review-${id}` },
      body: JSON.stringify({ from: sender, to: [email], subject, text }),
      signal: AbortSignal.timeout(10000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authorization = request.headers.get("Authorization");
  if (!url || !key || !authorization?.startsWith("Bearer ")) return json({ error: "Sign in required." }, 401);
  const service = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await service.auth.getUser(authorization.slice(7));
  if (authError || !user) return json({ error: "Sign in required." }, 401);
  const { data: profile, error: profileError } = await service.from("kbk_profiles").select("role,active").eq("user_id", user.id).maybeSingle();
  if (profileError || !profile?.active || profile.role !== "admin") return json({ error: "Administrator access required." }, 403);
  if (Number(request.headers.get("content-length") || 0) > 4096) return json({ error: "Request too large." }, 413);
  let input: Record<string, unknown>;
  try { input = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  if (!input || typeof input.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.id)) return json({ error: "Invalid submission." }, 400);
  if (input.action === "file") {
    if (!["id", "selfie", "proof"].includes(String(input.kind))) return json({ error: "Invalid document." }, 400);
    const { data: file, error } = await service.from("kbk_online_donation_private_files").select("storage_path,deleted_at").eq("submission_id", input.id).eq("kind", input.kind).maybeSingle();
    if (error || !file || file.deleted_at) return json({ error: "Document unavailable." }, 404);
    const { data, error: signedError } = await service.storage.from("kbk-donor-review-private").createSignedUrl(file.storage_path, 60);
    if (signedError || !data?.signedUrl) return json({ error: "Unable to open document." }, 503);
    return json({ url: data.signedUrl });
  }
  if (!["approve", "reject", "notify"].includes(String(input.action))) return json({ error: "Invalid action." }, 400);
  const { data: submission, error } = await service.from("kbk_online_donation_submissions").select("id,user_id,donation_type,status,reviewed_at").eq("id", input.id).maybeSingle();
  if (error || !submission) return json({ error: "Submission unavailable." }, 404);
  if (input.action === "notify") {
    if (!submission.reviewed_at || !["reviewing", "rejected", "completed"].includes(submission.status)) return json({ error: "Review the submission first." }, 409);
    const sent = await notifyDonor(service, submission.user_id, submission.id, submission.status !== "rejected");
    return json({ ok: true, notification: sent ? "sent" : "not_sent" });
  }
  if (submission.status !== "pending" || submission.reviewed_at) return json({ error: "Submission has already been reviewed or is unavailable." }, 409);
  const accepted = input.action === "approve";
  const { data, error: updateError } = await service.from("kbk_online_donation_submissions").update({
    // Review does not record a completed donation or move funds.
    status: accepted ? "reviewing" : "rejected",
    identity_review: accepted ? "approved" : "rejected",
    payment_review: submission.donation_type === "cash" ? (accepted ? "approved" : "rejected") : "not_applicable",
    reviewed_at: new Date().toISOString(), reviewed_by: user.id,
  }).eq("id", input.id).eq("status", "pending").is("reviewed_at", null).select("id").maybeSingle();
  if (updateError) return json({ error: "Unable to save review." }, 503);
  if (!data) return json({ error: "Submission has already been reviewed." }, 409);
  const emailSent = await notifyDonor(service, submission.user_id, submission.id, accepted);
  return json({ ok: true, notification: emailSent ? "sent" : "not_sent" });
});
