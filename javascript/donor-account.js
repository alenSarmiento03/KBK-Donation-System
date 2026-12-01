(() => {
  const byId = (id) => document.getElementById(id);
  const config = window.KBK_SUPABASE_CONFIG;
  const message = byId("accountMessage");
  if (!config?.url || !config?.anonKey || !window.supabase?.createClient) {
    message.dataset.error = "true";
    message.textContent = "Account sign-in is unavailable. Please try again later.";
    byId("accountSubmit").disabled = true;
    return;
  }
  const client = window.supabase.createClient(config.url, config.anonKey, {
    auth: { storageKey: "kbk-donor-auth", detectSessionInUrl: true },
  });
  let signingUp = false;
  let recovering = false;
  const validation = {
    name(value) {
      const text = value.trim();
      if (!text) return "Enter your full name.";
      if ((text.match(/\p{L}/gu) || []).length < 2) return "Enter a name with at least two letters.";
      return "";
    },
    phone(value) {
      const text = value.trim();
      if (!text) return "Enter your contact number.";
      const digits = text.replace(/\D/g, "");
      if (!/^\+?[\d\s().-]+$/.test(text) || digits.length < 7 || digits.length > 15) return "Enter a valid phone number with 7 to 15 digits.";
      return "";
    },
    email(value) {
      const text = value.trim();
      if (!text) return "Enter your email address.";
      return text.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? "" : "Enter a valid email address, such as name@example.com.";
    },
    password(value) {
      if (!value) return "Enter your password.";
      return signingUp && value.length < 8 ? "Use at least 8 characters for your password." : "";
    },
  };
  const fields = { signupName: "name", signupPhone: "phone", accountEmail: "email", accountPassword: "password", profileName: "name", profilePhone: "phone" };
  function validateField(id) {
    const input = byId(id);
    const error = validation[fields[id]](input.value);
    byId(`${id}Error`).textContent = error;
    input.setAttribute("aria-invalid", String(Boolean(error)));
    return !error;
  }
  Object.keys(fields).forEach((id) => {
    const input = byId(id);
    input.addEventListener("blur", () => {
      if ((id === "signupName" || id === "signupPhone") && !signingUp) return;
      validateField(id);
    });
    input.addEventListener("input", () => {
      byId(`${id}Error`).textContent = "";
      input.setAttribute("aria-invalid", "false");
    });
  });
  let submissionsUser = null;
  let pickupUser = null;
  async function loadPickups(userId) {
    const list = byId("accountPickupsList"), status = byId("accountPickupsMessage");
    if (!list || !status) return;
    pickupUser = userId; list.replaceChildren();
    if (!userId) { status.textContent = ""; return; }
    status.textContent = "Loading pickup codes…";
    try {
      const { data, error } = await client.functions.invoke("pickup-claims", { body: { action: "my-pickups" } });
      if (error || !Array.isArray(data?.pickups)) throw new Error("Unable to load pickup codes. Please try again later.");
      if (pickupUser !== userId) return;
      for (const item of data.pickups) {
        if (!["ready", "claimed", "expired"].includes(item.status) || (item.status === "ready" && !/^[0-9a-f]{64}$/.test(item.token))) continue;
        const row = document.createElement("li"), details = document.createElement("div");
        const title = document.createElement("strong"), description = document.createElement("p"), expires = document.createElement("p"), code = document.createElement("code"), qrBox = document.createElement("div"), download = document.createElement("a");
        const support = item.support || {};
        title.textContent = `Assistance request #${item.requestId}`;
        description.textContent = support.kind === "cash" ? `Cash assistance: ₱${Number(support.cashAmount).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `${support.itemQuantity} ${support.itemUnit} ${support.itemName}`;
        expires.textContent = item.status === "claimed" ? `Received · ${new Date(item.claimedAt).toLocaleString("en-PH")}` : item.status === "expired" ? "Pickup code expired. Contact KBK for assistance." : `Ready for pickup · available until ${new Date(item.expiresAt).toLocaleString("en-PH")}`;
        details.append(title, description, expires);
        if (item.status === "ready") {
          code.textContent = item.token; code.style.overflowWrap = "anywhere";
          const qrUrl = await window.KBKPickupQr(item.token);
          if (pickupUser !== userId) return;
          const qrImage = document.createElement("img"); qrImage.src = qrUrl; qrImage.alt = "Pickup QR code"; qrImage.width = 240; qrImage.height = 240; qrBox.append(qrImage);
          download.href = qrUrl; download.download = qrUrl.startsWith("data:image/png") ? "kbk-pickup.png" : "kbk-pickup.gif"; download.textContent = "Download QR"; download.className = "submission-link";
          details.append(qrBox, code, document.createElement("br"), download);
        }
        row.append(details); list.append(row);
      }
      status.textContent = list.children.length ? "Show your ready code to KBK. Received support remains listed here after confirmation." : "No pickup records yet. Requests made without signing in are not linked to this account.";
    } catch (error) { if (pickupUser === userId) status.textContent = error.message; }
  }
  byId("refreshAccountPickups")?.addEventListener("click", () => { if (pickupUser) void loadPickups(pickupUser); });
  const loadSubmissions = async (userId) => {
    const list = byId("donorSubmissionsList");
    const status = byId("donorSubmissionsMessage");
    if (!list || !status) return;
    submissionsUser = userId;
    list.textContent = "";
    if (!userId) { status.textContent = ""; return; }
    status.textContent = "Loading submissions…";
    try {
      const { data, error } = await client.from("kbk_online_donation_submissions")
        .select("donation_type,amount,item_description,status,created_at")
        .eq("user_id", userId).neq("status", "uploading")
        .order("created_at", { ascending: false }).limit(30);
      if (error) throw error;
      if (submissionsUser !== userId) return;
      const labels = { pending: "Awaiting review", reviewing: "Documents reviewed", rejected: "Not approved", completed: "Completed" };
      for (const item of data) {
        const row = document.createElement("li");
        const details = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = item.donation_type === "cash" ? `Cash donation · ₱${Number(item.amount).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `In-kind · ${item.item_description || "Donation"}`;
        const date = document.createElement("span");
        date.textContent = new Date(item.created_at).toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" });
        details.append(title, date);
        const badge = document.createElement("span"); badge.className = "donor-submission-status";
        badge.textContent = labels[item.status] || "In progress";
        row.append(details, badge); list.append(row);
      }
      status.textContent = data.length ? "Document review does not yet confirm that a donation was received." : "You have not submitted a donation yet.";
    } catch {
      if (submissionsUser === userId) status.textContent = "Unable to load your submissions. Please refresh or try again later.";
    }
  };
  const showMessage = (text, error = false) => { message.textContent = text; message.dataset.error = String(error); };
  const showSession = (session) => {
    if (recovering) return;
    byId("authView").hidden = Boolean(session);
    byId("signedInView").hidden = !session;
    byId("accountIdentity").textContent = session?.user?.email || "";
    void loadSubmissions(session?.user?.id || null);
    void loadPickups(session?.user?.id || null);
    if (session?.user) {
      byId("profileName").value = session.user.user_metadata?.full_name || "";
      byId("profilePhone").value = session.user.user_metadata?.contact_number || "";
      byId("profileAddress").value = session.user.user_metadata?.address || "";
      byId("profileCity").value = session.user.user_metadata?.city || "";
      byId("profileOrganization").value = session.user.user_metadata?.organization || "";
    }
  };
  const setMode = (create) => {
    signingUp = create;
    byId("signInTab").setAttribute("aria-pressed", String(!create));
    byId("signUpTab").setAttribute("aria-pressed", String(create));
    byId("formTitle").textContent = create ? "Create your account" : "Welcome back";
    byId("formDescription").textContent = create ? "Join KBK Community Care as a donor." : "Sign in to your KBK donor account.";
    byId("accountSubmit").textContent = create ? "Create account" : "Sign in";
    byId("accountPassword").autocomplete = create ? "new-password" : "current-password";
    if (create) byId("accountPassword").minLength = 8;
    else byId("accountPassword").removeAttribute("minlength");
    byId("passwordHint").hidden = !create;
    byId("signupDetails").hidden = !create;
    byId("signupName").required = create;
    byId("signupPhone").required = create;
    byId("resetPassword").hidden = create;
    ["signupName", "signupPhone", "accountEmail", "accountPassword"].forEach((id) => {
      byId(`${id}Error`).textContent = "";
      byId(id).setAttribute("aria-invalid", "false");
    });
    showMessage("");
  };
  byId("signInTab").addEventListener("click", () => setMode(false));
  byId("signUpTab").addEventListener("click", () => setMode(true));
  byId("accountForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const fieldsToCheck = signingUp ? ["signupName", "signupPhone", "accountEmail", "accountPassword"] : ["accountEmail", "accountPassword"];
    const invalid = fieldsToCheck.filter((id) => !validateField(id));
    if (invalid.length) { byId(invalid[0]).focus?.(); return; }
    const button = byId("accountSubmit");
    button.disabled = true;
    showMessage("");
    try {
      const email = byId("accountEmail").value.trim();
      const password = byId("accountPassword").value;
      const fullName = byId("signupName").value.trim();
      const contactNumber = byId("signupPhone").value.trim();
      if (signingUp && (!fullName || !contactNumber)) throw new Error("Enter your full name and contact number.");
      const result = signingUp
        ? await client.auth.signUp({ email, password, options: { emailRedirectTo: new URL("donor-account.html", location.href).href, data: { full_name: fullName, contact_number: contactNumber } } })
        : await client.auth.signInWithPassword({ email, password });
      if (result.error) throw result.error;
      byId("accountPassword").value = "";
      showSession(result.data.session);
      if (signingUp && !result.data.session) showMessage("If this email can be registered, check your inbox for a confirmation link.");
    } catch (error) { showMessage(error.message || "Unable to complete your request.", true); }
    finally { button.disabled = false; }
  });
  byId("profileForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const profileMessage = byId("profileMessage");
    const setProfileMessage = (text, error = false) => { profileMessage.textContent = text; profileMessage.dataset.error = String(error); };
    const fullName = byId("profileName").value.trim();
    const contactNumber = byId("profilePhone").value.trim();
    const invalid = ["profileName", "profilePhone"].filter((id) => !validateField(id));
    if (invalid.length) { setProfileMessage("Please correct the highlighted details.", true); byId(invalid[0]).focus?.(); return; }
    const button = byId("profileSubmit");
    button.disabled = true;
    button.textContent = "Saving…";
    setProfileMessage("Saving your details…");
    try {
      const { error } = await client.auth.updateUser({ data: {
        full_name: fullName,
        contact_number: contactNumber,
        address: byId("profileAddress").value.trim(),
        city: byId("profileCity").value.trim(),
        organization: byId("profileOrganization").value.trim(),
      } });
      if (error) throw error;
      setProfileMessage("Your details have been saved.");
    } catch (error) { setProfileMessage(error.message || "Unable to save your details. Please try again.", true); }
    finally { button.disabled = false; button.textContent = "Save details"; }
  });
  byId("accountSignOut").addEventListener("click", async () => {
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) return showMessage(error.message, true);
    showSession(null); showMessage("You have signed out.");
  });
  byId("resetPassword").addEventListener("click", async () => {
    const email = byId("accountEmail");
    if (!email.value || !email.checkValidity()) { email.reportValidity(); return; }
    const { error } = await client.auth.resetPasswordForEmail(email.value.trim(), { redirectTo: new URL("donor-account.html", location.href).href });
    showMessage(error ? error.message : "If an account exists for this email, a password reset link has been sent.", Boolean(error));
  });
  client.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") {
      recovering = true;
      byId("authView").hidden = true;
      byId("signedInView").hidden = true;
      byId("recoveryView").hidden = false;
      showMessage("");
    } else if (!recovering) showSession(session);
  });
  byId("recoveryForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button");
    button.disabled = true;
    try {
      const { data, error } = await client.auth.updateUser({ password: byId("newPassword").value });
      if (error) throw error;
      byId("newPassword").value = "";
      recovering = false;
      byId("recoveryView").hidden = true;
      showSession({ user: data.user });
      showMessage("Your password has been updated.");
    } catch (error) { showMessage(error.message || "Unable to update your password.", true); }
    finally { button.disabled = false; }
  });
  client.auth.getSession().then(({ data, error }) => {
    if (error) showMessage(error.message, true);
    else showSession(data.session);
  });
})();
