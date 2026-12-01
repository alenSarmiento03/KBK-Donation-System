function initializeOnlineDonationReview() {
  const tbody = document.getElementById("onlineDonationsBody");
  const status = document.getElementById("onlineDonationsStatus");
  const refresh = document.getElementById("refreshOnlineDonations");
  if (!tbody || !status || !refresh || !supabaseClient || getUserRole() !== "admin") return;
  async function load() {
    refresh.disabled = true;
    status.textContent = "Loading online submissions…";
    try {
      const { data, error } = await supabaseClient.from("kbk_online_donation_submissions")
        .select("id,donor_name,donation_type,amount,item_description,status,created_at,reviewed_at")
        .neq("status", "uploading").order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      tbody.innerHTML = "";
      for (const item of data) {
        const row = document.createElement("tr");
        const labels = { pending: "Awaiting review", reviewing: "Documents reviewed", rejected: "Not approved", completed: "Completed" };
        const values = [item.donor_name, item.donation_type === "cash" ? `Cash · ${peso(item.amount)}` : `In-kind · ${item.item_description}`, new Date(item.created_at).toLocaleDateString(), labels[item.status] || item.status];
        for (const value of values) { const cell = document.createElement("td"); cell.textContent = value; row.append(cell); }
        const actions = document.createElement("td");
        const add = (label, action, kind) => {
          const button = document.createElement("button"); button.type = "button"; button.className = "btn btn-outline btn-xs"; button.textContent = label;
          button.addEventListener("click", () => run(item, action, kind)); actions.append(button, document.createTextNode(" "));
        };
        add("ID", "file", "id"); add("Selfie", "file", "selfie");
        add("Run AI checks", "ai");
        if (item.donation_type === "cash") add("Payment proof", "file", "proof");
        if (item.status === "pending") { add("Approve documents", "approve"); add("Reject", "reject"); }
        else if (item.reviewed_at && ["reviewing", "rejected", "completed"].includes(item.status)) add("Send status email", "notify");
        row.append(actions); tbody.append(row);
      }
      status.textContent = data.length ? `${data.length} submission(s). Review documents before approving. Approval does not record funds.` : "No online submissions yet.";
    } catch { tbody.innerHTML = ""; status.textContent = "Online donation review is unavailable. Check the secure setup before use."; }
    finally { refresh.disabled = false; }
  }
  async function run(item, action, kind) {
    if (action === "ai") {
      if (window.location.protocol === "file:") {
        status.textContent = "AI checks require the online preview. Open it and sign in as an administrator: ";
        const link = document.createElement("a");
        link.href = "https://kbkdonationsystem-38ypchb14-kbk-donation-system.vercel.app/html/donations.html";
        link.textContent = "Open online admin preview";
        status.append(link);
        return;
      }
      status.textContent = "Running AI checks. This can take a while…";
      try {
        const { data: { session } } = await supabaseClient.auth.getSession();
        if (!session?.access_token) throw new Error("Please sign in again.");
        const response = await fetch("/api/verify-donation", {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
          body: JSON.stringify({ id: item.id }), cache: "no-store"
        });
        const data = await response.json();
        if (!response.ok || !data.result) throw new Error(data.error || "AI checks are unavailable.");
        const result = data.result;
        const dialog = document.createElement("dialog");
        const title = document.createElement("h2"); title.textContent = "AI results — manual review required";
        const explanation = document.createElement("p");
        explanation.textContent = `Face similarity: ${result.face_similarity}. Anti-spoof model score: ${result.anti_spoof_score}. These scores do not prove identity, liveness, or ID authenticity.`;
        const textLabel = document.createElement("h3"); textLabel.textContent = "ID text (may contain errors)";
        const text = document.createElement("pre"); text.textContent = (result.id_text || []).join("\n");
        text.style.cssText = "white-space:pre-wrap;max-height:40vh;overflow:auto";
        const close = document.createElement("button"); close.type = "button"; close.className = "btn btn-primary"; close.textContent = "Close";
        close.addEventListener("click", () => dialog.close()); dialog.addEventListener("close", () => dialog.remove());
        dialog.append(title, explanation, textLabel, text, close); document.body.append(dialog); dialog.showModal();
        status.textContent = "AI checks complete. Review the documents and results manually.";
      } catch (error) { status.textContent = error instanceof TypeError ? "Cannot reach AI checks. Check your connection and open the online preview." : (error.message || "AI checks are unavailable. Review manually."); }
      return;
    }
    if (action !== "file" && !window.confirm(action === "approve" ? "Have you manually reviewed the ID, selfie and applicable payment proof? This does not record funds." : action === "notify" ? "Send this donor an email about the current document review status?" : "Reject this submission after manual review?")) return;
    const tab = action === "file" ? window.open("about:blank", "_blank") : null;
    if (action === "file" && !tab) { status.textContent = "Allow pop-ups to view private documents."; return; }
    if (tab) tab.opener = null;
    try {
      const { data, error } = await supabaseClient.functions.invoke("online-donation-review", { body: { id: item.id, action, kind } });
      if (error || data?.error) throw new Error(data?.error || "Review request failed.");
      if (tab) {
        const url = new URL(data.url);
        if (url.protocol !== "https:" || url.origin !== new URL(window.KBK_SUPABASE_CONFIG.url).origin) throw new Error("Invalid document link.");
        tab.location.replace(url.href);
      } else {
        await load();
        status.textContent = data.notification === "sent"
          ? "The status email was accepted by the email service."
          : "The status email could not be sent. Check the email service setup and try Send status email.";
      }
    } catch (error) { if (tab) tab.close(); status.textContent = error.message || "Unable to complete review."; }
  }
  refresh.addEventListener("click", load);
  void load();
}
