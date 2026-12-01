function initializePublicDonorSession() {
  const nav = document.querySelector(".navbar");
  const config = window.KBK_SUPABASE_CONFIG;
  if (!nav || !config?.url || !config?.anonKey || !window.supabase?.createClient) return;
  const client = window.supabase.createClient(config.url, config.anonKey, {
    auth: { storageKey: "kbk-donor-auth", detectSessionInUrl: false },
  });
  const bar = document.createElement("div");
  bar.className = "public-donor-session";
  bar.hidden = true;
  bar.setAttribute("aria-label", "Donor account");
  const name = document.createElement("span");
  name.className = "public-donor-session-name";
  const account = document.createElement("a");
  account.href = "donor-account.html";
  account.textContent = "My account";
  const signOut = document.createElement("button");
  signOut.type = "button";
  signOut.className = "public-donor-signout";
  signOut.textContent = "Sign out";
  const status = document.createElement("span");
  status.className = "public-donor-session-status";
  status.setAttribute("role", "status");
  bar.append(name, account, signOut, status);
  nav.after(bar);
  const accountLink = document.getElementById("publicDonorAccountLink");
  function render(session) {
    const user = session?.user;
    bar.hidden = !user;
    if (accountLink) accountLink.textContent = user ? "Manage your account" : "Create an account or sign in";
    if (!user) { name.textContent = ""; return; }
    const displayName = typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name.trim() : "";
    name.textContent = `Signed in as ${displayName || user.email || "Donor"}`;
  }
  signOut.addEventListener("click", async () => {
    signOut.disabled = true;
    status.textContent = "Signing out…";
    try {
      const { error } = await client.auth.signOut({ scope: "local" });
      if (error) throw error;
      render(null);
      status.textContent = "";
    } catch (error) {
      status.textContent = error.message || "Could not sign out. Please try again.";
    } finally { signOut.disabled = false; }
  });
  client.auth.onAuthStateChange((_event, session) => render(session));
  client.auth.getSession().then(({ data, error }) => {
    if (error) console.error("Unable to check donor session.", error);
    else render(data.session);
  }).catch((error) => console.error("Unable to check donor session.", error));
}
