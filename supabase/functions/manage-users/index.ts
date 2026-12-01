import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.8";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), authorization = request.headers.get("Authorization");
  if (!url || !key || !authorization?.startsWith("Bearer ")) return json({ error: "Sign in required." }, 401);
  const service = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await service.auth.getUser(authorization.slice(7));
  if (authError || !user) return json({ error: "Sign in required." }, 401);
  const { data: actor, error: actorError } = await service.from("kbk_profiles").select("role,active").eq("user_id", user.id).maybeSingle();
  if (actorError || actor?.role !== "admin" || !actor.active) return json({ error: "Administrator access required." }, 403);
  if (Number(request.headers.get("content-length") || 0) > 4096) return json({ error: "Request too large." }, 413);
  let input: Record<string, unknown>;
  try { input = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  if (!input || typeof input !== "object" || Array.isArray(input)) return json({ error: "Invalid request." }, 400);
  if (input.action === "create") {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    const phone = typeof input.phone === "string" ? input.phone.trim() : "";
    const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
    const password = typeof input.password === "string" ? input.password : "";
    if ((name.match(/\p{L}/gu) || []).length < 2 || name.length > 120 || !/^\+?[\d\s().-]{7,30}$/.test(phone) || phone.replace(/\D/g, "").length < 7 || phone.replace(/\D/g, "").length > 15 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || password.length > 128 || input.consent !== true) return json({ error: "Enter valid account details, a password of at least 8 characters, and confirm permission." }, 400);
    const { data, error } = await service.auth.admin.createUser({ email, password, email_confirm: false, user_metadata: { full_name: name, contact_number: phone } });
    if (error || !data.user) return json({ error: "Unable to create the account. Check the details and whether the email is already registered." }, 400);
    let confirmationSent = false;
    try { const { error: sendError } = await service.auth.resend({ type: "signup", email }); confirmationSent = !sendError; } catch { /* Account exists; the admin can retry once email is configured. */ }
    return json({ ok: true, confirmation_sent: confirmationSent }, 201);
  }
  if (input.action === "list") {
    const page = Number(input.page || 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000) return json({ error: "Invalid page." }, 400);
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 50 });
    if (error) return json({ error: "Unable to load accounts." }, 503);
    const ids = data.users.map((u) => u.id);
    const { data: profiles, error: profilesError } = ids.length ? await service.from("kbk_profiles").select("user_id,username,role,active").in("user_id", ids) : { data: [], error: null };
    if (profilesError) return json({ error: "Unable to load account roles." }, 503);
    const users = data.users.map((u) => {
      const profile = profiles?.find((p) => p.user_id === u.id);
      const banned = Boolean(u.banned_until && new Date(u.banned_until).getTime() > Date.now());
      return { id: u.id, name: profile?.username || u.user_metadata?.full_name || "", email: u.email || "", phone: u.user_metadata?.contact_number || "", role: profile?.role || "donor", active: (profile ? Boolean(profile.active) : true) && !banned, email_confirmed: Boolean(u.email_confirmed_at), created_at: u.created_at };
    });
    return json({ users, hasMore: data.users.length === 50 });
  }
  if (!["edit", "delete", "resend"].includes(String(input.action)) || typeof input.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.id)) return json({ error: "Invalid request." }, 400);
  const id = input.id;
  if (id === user.id) return json({ error: "You cannot change your own account here." }, 403);
  const { data: targetProfile, error: targetError } = await service.from("kbk_profiles").select("role").eq("user_id", id).maybeSingle();
  if (targetError) return json({ error: "Unable to verify account role." }, 503);
  if (targetProfile) return json({ error: "Administrator and staff accounts must be managed separately." }, 403);
  if (input.action === "resend") {
    const { data, error } = await service.auth.admin.getUserById(id);
    if (error || !data.user?.email || data.user.email_confirmed_at) return json({ error: "An unconfirmed email account is required." }, 400);
    const { error: sendError } = await service.auth.resend({ type: "signup", email: data.user.email });
    if (sendError) return json({ error: "Confirmation email could not be sent. Check the email service or try again later." }, 503);
    return json({ ok: true });
  }
  if (input.action === "delete") {
    const { error } = await service.auth.admin.deleteUser(id);
    if (error) return json({ error: "Account could not be deleted. Linked records or storage may prevent deletion." }, 409);
    return json({ ok: true });
  }
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const phone = typeof input.phone === "string" ? input.phone.trim() : "";
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  if ((name.match(/\p{L}/gu) || []).length < 2 || name.length > 120 || !/^\+?[\d\s().-]{7,30}$/.test(phone) || phone.replace(/\D/g, "").length < 7 || phone.replace(/\D/g, "").length > 15 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Enter a valid name, contact number and email." }, 400);
  const { data: target, error: getError } = await service.auth.admin.getUserById(id);
  if (getError || !target.user) return json({ error: "Account unavailable." }, 404);
  const { error } = await service.auth.admin.updateUserById(id, { email, user_metadata: { ...target.user.user_metadata, full_name: name, contact_number: phone } });
  if (error) return json({ error: "Unable to update the account. Check whether the email is already in use." }, 409);
  return json({ ok: true });
});
