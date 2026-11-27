import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.8";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: Record<string, unknown>, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authorization = request.headers.get("Authorization");
  if (!url || !serviceKey || !authorization?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
  const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: userError } = await service.auth.getUser(authorization.slice(7));
  if (userError || !user) return json({ error: "Unauthorized" }, 401);
  const { data: profile, error: profileError } = await service.from("kbk_profiles").select("role, active").eq("user_id", user.id).maybeSingle();
  if (profileError || !profile?.active || profile.role !== "admin") return json({ error: "Administrator access required" }, 403);
  let input: { username?: unknown; email?: unknown; password?: unknown };
  try { input = await request.json(); } catch { return json({ error: "Invalid request" }, 400); }
  if (!input || typeof input.username !== "string" || typeof input.email !== "string" || typeof input.password !== "string") return json({ error: "Complete all fields" }, 400);
  const username = input.username.trim();
  const email = input.email.trim().toLowerCase();
  if (!username || username.length > 80 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || input.password.length < 12 || input.password.length > 128) return json({ error: "Enter a valid name, email, and password of at least 12 characters" }, 400);
  const { data, error } = await service.auth.admin.createUser({ email, password: input.password, email_confirm: true });
  if (error || !data.user) return json({ error: "Account could not be created. Check the email and password." }, 400);
  const { error: insertError } = await service.from("kbk_profiles").insert({ user_id: data.user.id, username, role: "admin", active: true });
  if (insertError) {
    const { error: cleanupError } = await service.auth.admin.deleteUser(data.user.id);
    if (cleanupError) console.error("Could not remove unprovisioned account", data.user.id);
    return json({ error: "Could not finish setting up the account. Contact the system administrator." }, 500);
  }
  return json({ success: true }, 201);
});
