/* ============================================
   KBK DONATION SYSTEM — SHARED JAVASCRIPT
   Uses Supabase for shared storage with a local browser cache
   ============================================ */

const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;
const STORAGE_KEY = "kbk_donations";
const DONOR_KEY = "kbk_donors";
const BENEFICIARY_KEY = "kbk_beneficiaries";
const PROJECT_KEY = "kbk_projects";
const DISTRIBUTION_KEY = "kbk_distributions";
const EXPENSE_KEY = "kbk_expenses";
const ASSISTANCE_REQUEST_KEY = "kbk_assistance_requests";
const ACCOUNT_KEY = "kbk_accounts";
const ACTIVITY_KEY = "kbk_activity_log";
const INVENTORY_KEY = "kbk_inventory";
const FEEDBACK_KEY = "kbk_public_feedback";
const PUBLIC_CACHE_PREFIX = "kbk_public_snapshot_";
const DONATION_RECEIPTS_BUCKET = "kbk-donation-receipts";
const PUBLIC_TRANSPARENCY_BUCKET = "kbk-public-transparency";
const PUBLIC_TRANSPARENCY_TYPES = new Map([
  ["application/pdf", "pdf"],
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);
let publicTransparencyEvidence = [];
const DONATION_RECEIPT_TYPES = new Map([
  ["application/pdf", "pdf"],
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);
const KBK_CONTACT_EMAIL = "ryealensarmiento@gmail.com";
const AUTH_KEY = "kbk_user_logged_in";
const ROLE_KEY = "kbk_user_role";
const USER_KEY = "kbk_username";
const SIDEBAR_SCROLL_KEY = "kbk_admin_sidebar_scroll_top";
const PUBLIC_SIDEBAR_SCROLL_KEY = "kbk_public_sidebar_scroll_top";
const SHARED_DATA_KEYS = [
  STORAGE_KEY,
  DONOR_KEY,
  BENEFICIARY_KEY,
  PROJECT_KEY,
  DISTRIBUTION_KEY,
  EXPENSE_KEY,
  ACTIVITY_KEY,
  INVENTORY_KEY,
];
let supabaseClient = null;
let supabaseUser = null;
let supabaseInitializationError = null;
let lucideIconsPromise = null;
const pendingSharedWrites = new Map();
const remoteRevisions = new Map();
let publicUniqueDonorCount = null;
let publicBeneficiariesHelped = null;
let publicDataUnavailable = false;
let publicDataLoadedAt = null;
const turnstileWidgets = new Map();
let turnstileScriptPromise = null;
let remoteAssistanceRequests = null;
let remoteFeedbackMessages = null;
let donationSaveInProgress = false;
let expenseSaveInProgress = false;
function showSystemStatus(message, isError = false) {
  let status = document.getElementById("kbkSystemStatus");
  if (!status) {
    status = document.createElement("div");
    status.id = "kbkSystemStatus";
    status.setAttribute("role", isError ? "alert" : "status");
    status.style.cssText =
      "position:fixed;z-index:10000;bottom:12px;left:12px;right:12px;max-width:760px;margin:auto;padding:12px 16px;border-radius:8px;background:#fff3cd;color:#664d03;border:1px solid #ffecb5;font:14px/1.45 sans-serif;box-shadow:0 2px 10px #0002";
    document.body.appendChild(status);
  }
  status.textContent = message;
  status.style.background = isError ? "#f8d7da" : "#fff3cd";
  status.style.color = isError ? "#842029" : "#664d03";
  status.style.borderColor = isError ? "#f5c2c7" : "#ffecb5";
  status.setAttribute("role", isError ? "alert" : "status");
  const isRevisionConflict = message.includes("Another administrator changed");
  if (isError && isRevisionConflict) {
    const reloadButton = document.createElement("button");
    reloadButton.type = "button";
    reloadButton.textContent = "Save a recovery copy and reload";
    reloadButton.style.cssText =
      "margin-left:12px;padding:5px 10px;border:1px solid currentColor;border-radius:5px;background:transparent;color:inherit;cursor:pointer";
    reloadButton.addEventListener("click", () => {
      const recovery = {};
      [...pendingSharedWrites.keys()].forEach((key) => {
        const value = localStorage.getItem(key);
        if (value !== null) recovery[key] = JSON.parse(value);
      });
      const blob = new Blob(
        [JSON.stringify({ savedAt: new Date().toISOString(), lists: recovery }, null, 2)],
        { type: "application/json" },
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `kbk-unsynced-recovery-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (
        window.confirm(
          "A recovery file has been downloaded. Reload now to get the latest shared records? Unsynced edits will be replaced in this browser.",
        )
      )
        window.location.reload();
    });
    status.appendChild(reloadButton);
  } else if (isError && pendingSharedWrites.size) {
    const retryButton = document.createElement("button");
    retryButton.type = "button";
    retryButton.textContent = "Retry sync";
    retryButton.style.cssText =
      "margin-left:12px;padding:5px 10px;border:1px solid currentColor;border-radius:5px;background:transparent;color:inherit;cursor:pointer";
    retryButton.addEventListener("click", retryPendingSharedWrites);
    status.appendChild(retryButton);
  }
}

function clearSystemStatus() {
  document.getElementById("kbkSystemStatus")?.remove();
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = resolve;
    script.onerror = () =>
      reject(new Error(`Unable to load ${src}. Check your network and hosting settings.`));
    document.head.appendChild(script);
  });
}

async function initializeMotionEnhancements(page) {
  if (!["dashboard", "login"].includes(page)) return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

  try {
    await loadScript("https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js");
    await Promise.all([
      loadScript("https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/ScrollTrigger.min.js"),
      loadScript("https://unpkg.com/lenis@1.3.26/dist/lenis.min.js"),
    ]);

    const { gsap, ScrollTrigger, Lenis } = window;
    if (!gsap || !ScrollTrigger || !Lenis) return;
    gsap.registerPlugin(ScrollTrigger);

    const lenis = new Lenis({
      autoRaf: false,
      anchors: true,
      allowNestedScroll: true,
    });
    lenis.on("scroll", ScrollTrigger.update);
    const updateLenis = (time) => lenis.raf(time * 1000);
    gsap.ticker.add(updateLenis);
    gsap.ticker.lagSmoothing(0);
    window.kbkLenis = lenis;

    const revealTargets = page === "login"
      ? ".login-card"
      : ".admin-context-bar, .main-content > .page-header, .main-content > .section-block";
    const animations = gsap.matchMedia();
    animations.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.utils.toArray(revealTargets).forEach((element) => {
        gsap.fromTo(
          element,
          { autoAlpha: 0, y: 14 },
          {
            autoAlpha: 1,
            y: 0,
            duration: 0.45,
            ease: "power2.out",
            clearProps: "transform,opacity,visibility",
            scrollTrigger: {
              trigger: element,
              start: "top 94%",
              once: true,
            },
          },
        );
      });
    });
    window.addEventListener(
      "pagehide",
      () => {
        animations.revert();
        lenis.destroy();
        gsap.ticker.remove(updateLenis);
      },
      { once: true },
    );
  } catch {
    // Motion is an enhancement; core navigation and page content work without the CDNs.
  }
}

async function initializeSupabaseClient() {
  if (
    !window.KBK_SUPABASE_CONFIG?.url ||
    !window.KBK_SUPABASE_CONFIG?.anonKey ||
    window.KBK_SUPABASE_CONFIG.url.includes("YOUR_PROJECT_ID") ||
    window.KBK_SUPABASE_CONFIG.anonKey.includes("YOUR_SUPABASE")
  ) {
    try {
      await loadScript("/javascript/supabase-config.js");
    } catch {
      throw new Error(
        "Supabase is not configured. Create supabase-config.js using the example in SUPABASE_SETUP.md and enter the project URL and publishable key.",
      );
    }
  }
  const config = window.KBK_SUPABASE_CONFIG;
  if (
    !config?.url ||
    !config?.anonKey ||
    config.url.includes("YOUR_PROJECT_ID") ||
    config.anonKey.includes("YOUR_SUPABASE")
  ) {
    throw new Error(
      "Supabase is not configured. Create supabase-config.js using the example in SUPABASE_SETUP.md and enter the project URL and publishable key.",
    );
  }
  let projectUrl;
  try {
    projectUrl = new URL(config.url);
  } catch {
    throw new Error(
      "The Supabase URL is invalid. Use the project URL, for example https://YOUR_PROJECT_ID.supabase.co.",
    );
  }
  if (
    !["https:", "http:"].includes(projectUrl.protocol) ||
    !["", "/"].includes(projectUrl.pathname) ||
    projectUrl.search ||
    projectUrl.hash
  ) {
    throw new Error(
      "Use the Supabase project URL (https://YOUR_PROJECT_ID.supabase.co), not an API endpoint such as /rest/v1/.",
    );
  }
  if (!window.supabase?.createClient) {
    await loadScript("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js");
  }
  if (!window.supabase?.createClient) throw new Error("Supabase client did not load.");
  supabaseClient = window.supabase.createClient(projectUrl.origin, config.anonKey);
}

function cacheRemoteValue(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    throw new Error(`Unable to cache shared ${key} data in this browser: ${error.message}`);
  }
}

function publicSnapshotCacheKey(key) {
  return `${PUBLIC_CACHE_PREFIX}${key}`;
}

function sharedCacheKey(key) {
  return document.body?.dataset?.page === "public" ? publicSnapshotCacheKey(key) : key;
}

function readSharedCache(key) {
  return localStorage.getItem(sharedCacheKey(key));
}

function writeSharedCache(key, value) {
  localStorage.setItem(sharedCacheKey(key), JSON.stringify(value));
}

function cachePublicSnapshotValue(key, value) {
  try {
    localStorage.setItem(publicSnapshotCacheKey(key), JSON.stringify(value));
  } catch (error) {
    throw new Error(`Unable to cache public ${key} data in this browser: ${error.message}`);
  }
}

async function loadAdminSharedData() {
  const { data, error } = await supabaseClient
    .from("kbk_app_data")
    .select("data_key,data,revision");
  if (error) throw new Error(`Unable to load shared KBK records: ${error.message}`);

  const remoteData = new Map(data.map((row) => [row.data_key, row]));
  const missingKeys = [];
  SHARED_DATA_KEYS.forEach((key) => {
    if (remoteData.has(key)) {
      const row = remoteData.get(key);
      cacheRemoteValue(key, row.data);
      remoteRevisions.set(key, row.revision);
    } else {
      cacheRemoteValue(key, []);
      missingKeys.push({ data_key: key, data: [], updated_by: supabaseUser.id, revision: 1 });
    }
  });
  if (missingKeys.length) {
    const { error: insertError } = await supabaseClient
      .from("kbk_app_data")
      .upsert(missingKeys, { onConflict: "data_key" });
    if (insertError)
      throw new Error(`Unable to initialize shared KBK records: ${insertError.message}`);
    missingKeys.forEach((row) => remoteRevisions.set(row.data_key, row.revision));
  }
}

function preserveLegacyBrowserData() {
  SHARED_DATA_KEYS.forEach((key) => {
    const legacyValue = localStorage.getItem(key);
    const backupKey = `kbk_legacy_backup_${key}`;
    if (legacyValue && !localStorage.getItem(backupKey))
      localStorage.setItem(backupKey, legacyValue);
  });
}

async function loadPublicSharedData() {
  const { data, error } = await supabaseClient.rpc("kbk_public_snapshot");
  if (error) throw new Error(`Unable to load public transparency data: ${error.message}`);
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error(
      "The public data service returned an invalid response. Please try again later.",
    );
  }
  publicUniqueDonorCount = Number.isInteger(data?.kbk_public_metadata?.uniqueDonors)
    ? data.kbk_public_metadata.uniqueDonors
    : null;
  publicBeneficiariesHelped = Number.isInteger(data?.kbk_public_metadata?.beneficiariesHelped)
    ? data.kbk_public_metadata.beneficiariesHelped
    : null;
  for (const key of SHARED_DATA_KEYS) {
    if (Object.prototype.hasOwnProperty.call(data, key)) cachePublicSnapshotValue(key, data[key]);
    else cachePublicSnapshotValue(key, []);
  }
  publicDataUnavailable = false;
  publicDataLoadedAt = new Date();
}

async function loadPublicTransparencyEvidence() {
  const container = document.getElementById("publicTransparencyEvidence");
  if (!container) return;
  if (!supabaseClient) {
    container.innerHTML =
      '<p class="transparency-intro">Published documents are unavailable until the shared data service is configured.</p>';
    return;
  }
  container.innerHTML = '<p class="transparency-intro">Loading published documents…</p>';
  const { data, error } = await supabaseClient
    .from("kbk_public_transparency_evidence")
    .select("id,title,description,document_date,storage_path,created_at")
    .order("document_date", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });
  if (error) {
    container.innerHTML =
      '<p class="transparency-intro">Published documents are temporarily unavailable.</p>';
    console.error("Unable to load public transparency documents.", error);
    return;
  }
  publicTransparencyEvidence = data || [];
  renderPublicTransparencyEvidence();
}

function renderPublicTransparencyEvidence() {
  const container = document.getElementById("publicTransparencyEvidence");
  if (!container) return;
  container.innerHTML =
    publicTransparencyEvidence
      .map((item) => {
        const { data } = supabaseClient.storage
          .from(PUBLIC_TRANSPARENCY_BUCKET)
          .getPublicUrl(item.storage_path);
        return `<article class="public-evidence-card"><div><h3>${escapeHtml(item.title)}</h3>${item.document_date ? `<p class="public-evidence-date">${escapeHtml(formatDate(item.document_date))}</p>` : ""}<p>${escapeHtml(item.description || "")}</p></div><a class="btn btn-outline" href="${escapeHtml(data.publicUrl)}" target="_blank" rel="noopener">View document</a></article>`;
      })
      .join("") ||
    '<p class="transparency-intro">No public supporting documents have been published yet.</p>';
}

async function loadAdminTransparencyEvidence() {
  const { data, error } = await supabaseClient
    .from("kbk_public_transparency_evidence")
    .select("id,title,description,document_date,storage_path,created_at")
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  publicTransparencyEvidence = data || [];
  renderAdminTransparencyEvidence();
  renderPublicTransparencyEvidence();
}

function renderAdminTransparencyEvidence() {
  const tbody = document.getElementById("transparencyEvidenceTableBody");
  if (!tbody) return;
  tbody.innerHTML =
    publicTransparencyEvidence
      .map(
        (item) =>
          `<tr><td>${escapeHtml(item.title)}</td><td>${item.document_date ? escapeHtml(formatDate(item.document_date)) : "—"}</td><td><a href="${escapeHtml(supabaseClient.storage.from(PUBLIC_TRANSPARENCY_BUCKET).getPublicUrl(item.storage_path).data.publicUrl)}" target="_blank" rel="noopener">Preview</a></td><td><button class="btn btn-danger btn-xs" type="button" data-transparency-evidence-delete="${Number(item.id)}">Remove</button></td></tr>`,
      )
      .join("") ||
    '<tr><td colspan="4" class="empty-table">No public documents published.</td></tr>';
  tbody
    .querySelectorAll("[data-transparency-evidence-delete]")
    .forEach((button) =>
      button.addEventListener("click", () =>
        deletePublicTransparencyEvidence(Number(button.dataset.transparencyEvidenceDelete)),
      ),
    );
}

async function handleTransparencyEvidenceSubmit(event) {
  event.preventDefault();
  if (getUserRole() !== "admin") return;
  const form = event.currentTarget;
  const submit = form.querySelector('button[type="submit"]');
  const file = document.getElementById("transparencyEvidenceFile").files?.[0];
  if (
    !file ||
    !PUBLIC_TRANSPARENCY_TYPES.has(file.type) ||
    file.size < 1 ||
    file.size > MAX_UPLOAD_BYTES
  ) {
    window.alert("Choose a PDF, JPEG, PNG, or WebP file up to 30 MB.");
    return;
  }
  submit.disabled = true;
  const path = `${window.crypto.randomUUID()}.${PUBLIC_TRANSPARENCY_TYPES.get(file.type)}`;
  try {
    const { error: uploadError } = await supabaseClient.storage
      .from(PUBLIC_TRANSPARENCY_BUCKET)
      .upload(path, file, { contentType: file.type, upsert: false });
    if (uploadError) throw new Error(uploadError.message);
    const { error } = await supabaseClient.from("kbk_public_transparency_evidence").insert({
      title: document.getElementById("transparencyEvidenceTitle").value.trim(),
      description: document.getElementById("transparencyEvidenceDescription").value.trim() || null,
      document_date: document.getElementById("transparencyEvidenceDate").value || null,
      storage_path: path,
      created_by: supabaseUser.id,
    });
    if (error) {
      await supabaseClient.storage.from(PUBLIC_TRANSPARENCY_BUCKET).remove([path]);
      throw new Error(error.message);
    }
    form.reset();
    await loadAdminTransparencyEvidence();
    showSystemStatus("Redacted document published on the public transparency page.");
  } catch (error) {
    console.error("Unable to publish transparency document.", error);
    window.alert(`Unable to publish document: ${error.message}`);
  } finally {
    submit.disabled = false;
  }
}

async function deletePublicTransparencyEvidence(id) {
  if (getUserRole() !== "admin") return;
  const item = publicTransparencyEvidence.find((record) => Number(record.id) === id);
  if (!item || !window.confirm(`Remove “${item.title}” from the public transparency page?`)) return;
  const { error: storageError } = await supabaseClient.storage
    .from(PUBLIC_TRANSPARENCY_BUCKET)
    .remove([item.storage_path]);
  if (storageError) {
    window.alert(`Unable to remove the public document file: ${storageError.message}`);
    return;
  }
  const { error } = await supabaseClient
    .from("kbk_public_transparency_evidence")
    .delete()
    .eq("id", id);
  if (error) {
    window.alert(
      `The file was removed, but the listing could not be deleted. Refresh and retry: ${error.message}`,
    );
    return;
  }
  await loadAdminTransparencyEvidence();
}

async function loadAdminAssistanceRequests() {
  if (!supabaseClient || !supabaseUser || getUserRole() !== "admin") {
    throw new Error("A signed-in KBK administrator is required to load assistance requests.");
  }
  const { data, error } = await supabaseClient
    .from("kbk_assistance_requests")
    .select(
      "id,requester_name,contact,assistance_type,quantity,description,status,submitted_at,reviewed_at",
    )
    .order("submitted_at", { ascending: false });
  if (error) throw new Error(error.message);
  remoteAssistanceRequests = data.map((request) => ({
    id: request.id,
    name: request.requester_name || "",
    contact: request.contact,
    type: request.assistance_type,
    quantity: request.quantity || "",
    description: request.description,
    status: request.status,
    submittedAt: request.submitted_at,
    reviewedAt: request.reviewed_at,
  }));
}

async function loadAdminFeedbackMessages() {
  if (!supabaseClient || !supabaseUser || getUserRole() !== "admin") {
    throw new Error("A signed-in KBK administrator is required to load contact messages.");
  }
  const { data, error } = await supabaseClient
    .from("kbk_public_feedback_messages")
    .select("id,requester_name,contact,subject,message,status,submitted_at")
    .order("submitted_at", { ascending: false });
  if (error) throw new Error(error.message);
  remoteFeedbackMessages = data.map((item) => ({
    id: item.id,
    name: item.requester_name || "",
    contact: item.contact,
    subject: item.subject,
    message: item.message,
    status: item.status,
    submittedAt: item.submitted_at,
  }));
}

async function initializeSupabaseForPage(page) {
  try {
    localStorage.removeItem(ACCOUNT_KEY);
    await initializeSupabaseClient();
    const {
      data: { session },
      error,
    } = await supabaseClient.auth.getSession();
    if (error) throw new Error(`Unable to check sign-in status: ${error.message}`);

    if (session) {
      const { data: profile, error: profileError } = await supabaseClient
        .from("kbk_profiles")
        .select("username,role,active")
        .eq("user_id", session.user.id)
        .maybeSingle();
      if (profileError)
        throw new Error(`Unable to verify your KBK account: ${profileError.message}`);
      if (!profile || !profile.active || String(profile.role).toLowerCase() !== "admin") {
        await supabaseClient.auth.signOut();
        clearAuthSession();
        throw new Error("This account is not active for the KBK system. Contact an administrator.");
      }
      supabaseUser = session.user;
      sessionStorage.setItem(AUTH_KEY, "true");
      sessionStorage.setItem(ROLE_KEY, String(profile.role).toLowerCase());
      sessionStorage.setItem(USER_KEY, profile.username);
    } else {
      clearAuthSession();
    }

    if (page === "dashboard") {
      if (!session) return;
      preserveLegacyBrowserData();
      if (String(sessionStorage.getItem(ROLE_KEY)).toLowerCase() === "admin") {
        await loadAdminSharedData();
        await ensureCommunityFoodPackCampaign();
      } else {
        const { data, error: readError } = await supabaseClient
          .from("kbk_app_data")
          .select("data_key,data");
        if (readError) throw new Error(`Unable to load shared KBK records: ${readError.message}`);
        const remoteData = new Map(data.map((row) => [row.data_key, row.data]));
        SHARED_DATA_KEYS.forEach((key) => cacheRemoteValue(key, remoteData.get(key) ?? []));
      }
    } else if (page === "public") {
      await loadPublicSharedData();
    }
    clearSystemStatus();
  } catch (error) {
    clearAuthSession();
    supabaseInitializationError = error;
    if (page === "public") publicDataUnavailable = true;
    console.error("Supabase initialization failed.", error);
    showSystemStatus(error.message, true);
  }
}

const confirmingLists = new Set();

async function writeSharedRevision(key, value) {
  const revision = remoteRevisions.get(key);
  if (!Number.isInteger(revision))
    throw new Error(
      "This record has no loaded server revision. Reload the page before saving.",
    );
  const { data, error } = await supabaseClient
    .from("kbk_app_data")
    .update({
      data: value,
      updated_by: supabaseUser.id,
      updated_at: new Date().toISOString(),
      revision: revision + 1,
    })
    .eq("data_key", key)
    .eq("revision", revision)
    .select("revision")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data)
    throw new Error(
      "Another administrator changed this data after you opened the page. Reload before making further changes.",
    );
  remoteRevisions.set(key, data.revision);
}

// Keep the previously confirmed value visible until the server accepts the revision.
async function saveConfirmedList(key, list) {
  if (!supabaseUser || !supabaseClient) throw new Error("Sign in and reload before saving.");
  if (confirmingLists.has(key) || pendingSharedWrites.has(key))
    throw new Error("Finish syncing the previous change before saving again.");
  confirmingLists.add(key);
  try {
    await writeSharedRevision(key, list);
    writeSharedCache(key, list);
  } finally {
    confirmingLists.delete(key);
  }
}

function persistSharedData(key, value) {
  if (!SHARED_DATA_KEYS.includes(key) || !supabaseClient || !supabaseUser) return;
  const previousWrite = pendingSharedWrites.get(key) || Promise.resolve();
  const nextWrite = previousWrite
    .catch(() => {})
    .then(() => writeSharedRevision(key, value));
  pendingSharedWrites.set(key, nextWrite);
  nextWrite
    .then(() => {
      if (pendingSharedWrites.get(key) === nextWrite) pendingSharedWrites.delete(key);
      if (!pendingSharedWrites.size) clearSystemStatus();
    })
    .catch((error) => {
      console.error(`Unable to sync ${key} with Supabase.`, error);
      showSystemStatus(
        `A change to shared ${key.replace("kbk_", "").replace(/_/g, " ")} did not sync: ${error.message}. Your browser has an unsynced local copy; ask an administrator to retry before using another device.`,
        true,
      );
    });
  return nextWrite;
}

async function retryPendingSharedWrites() {
  const retryButton = document.querySelector("#kbkSystemStatus button");
  if (retryButton) retryButton.disabled = true;
  try {
    const retries = [...pendingSharedWrites.keys()].map((key) => {
      const value = JSON.parse(localStorage.getItem(key) || "null");
      if (!Array.isArray(value))
        throw new Error(`The local ${key} copy is not a valid record list.`);
      return persistSharedData(key, value);
    });
    await Promise.all(retries);
    const form = document.getElementById("allocationForm");
    if (form?.dataset.awaitingSync === "true") {
      delete form.dataset.awaitingSync;
      closeAllocationModal();
      renderDashboard();
    }
    clearSystemStatus();
  } catch (error) {
    console.error("Unable to retry shared-data synchronization.", error);
    showSystemStatus(`Shared-data synchronization still failed: ${error.message}`, true);
  }
}

/* ---------- DEFAULT SEED DATA ---------- */
const DEFAULT_DONATIONS = [
  {
    id: 1,
    donor: "Juan Dela Cruz",
    type: "cash",
    amount: 500,
    item: "",
    category: "Fiesta Project",
    date: "2026-09-06",
    status: "verified",
  },
  {
    id: 2,
    donor: "Maria Santos",
    type: "cash",
    amount: 1000,
    item: "",
    category: "Feeding Program",
    date: "2026-09-05",
    status: "verified",
  },
  {
    id: 3,
    donor: "Pedro Reyes",
    type: "in-kind",
    amount: 0,
    item: "rice",
    quantity: 10,
    unit: "sacks",
    category: "Feeding Program",
    date: "2026-09-04",
    status: "received",
  },
  {
    id: 4,
    donor: "Ana Lopez",
    type: "cash",
    amount: 2500,
    item: "",
    category: "Education Fund",
    date: "2026-09-03",
    status: "allocated",
  },
  {
    id: 5,
    donor: "Carlos Mendoza",
    type: "cash",
    amount: 1500,
    item: "",
    category: "Medical Assistance",
    date: "2026-09-02",
    status: "verified",
  },
  {
    id: 6,
    donor: "Liza Cruz",
    type: "in-kind",
    amount: 0,
    item: "canned goods",
    quantity: 5,
    unit: "boxes",
    category: "Feeding Program",
    date: "2026-09-01",
    status: "verified",
  },
];

const DONATION_STATUSES = [
  "received",
  "verified",
  "allocated",
  "distributed",
  "completed",
  "rejected",
];
const DISTRIBUTION_STATUSES = ["Planned", "Distributed", "Completed"];
const PUBLIC_DISTRIBUTION_CATEGORIES = [
  "Food Packs",
  "School Supplies",
  "Hygiene Kits",
  "Medical Assistance",
  "Cash Assistance",
  "Other Support",
];

const DEFAULT_DONORS = [
  {
    id: 1,
    name: "Juan Dela Cruz",
    type: "Individual",
    email: "juan.delacruz@example.com",
    phone: "0917-123-4567",
    organization: "",
    status: "active",
    lastDonation: "2026-09-06",
  },
  {
    id: 2,
    name: "Maria Santos",
    type: "Individual",
    email: "maria.santos@example.com",
    phone: "0918-765-4321",
    organization: "",
    status: "active",
    lastDonation: "2026-09-05",
  },
  {
    id: 3,
    name: "Pedro Reyes",
    type: "Business",
    email: "pedro.reyes@harvestco.ph",
    phone: "0922-334-9901",
    organization: "Harvest Co.",
    status: "active",
    lastDonation: "2026-09-04",
  },
  {
    id: 4,
    name: "Ana Lopez",
    type: "Organization",
    email: "ana@communitycare.ph",
    phone: "0998-112-7745",
    organization: "Community Care Inc.",
    status: "active",
    lastDonation: "2026-09-03",
  },
  {
    id: 5,
    name: "Carlos Mendoza",
    type: "Individual",
    email: "carlos.mendoza@example.com",
    phone: "0933-889-2211",
    organization: "",
    status: "inactive",
    lastDonation: "2026-09-02",
  },
];

const DEFAULT_BENEFICIARIES = [
  {
    id: 1,
    name: "Rosa Mendoza",
    type: "Individual",
    contact: "0917-555-0140",
    location: "Barangay San Isidro",
    notes: "Senior citizen",
    assistance: [
      {
        date: "2026-09-06",
        description: "Food pack",
        value: "Rice, canned goods, and cooking oil",
      },
    ],
  },
  {
    id: 2,
    name: "Santos Family",
    type: "Family",
    contact: "0918-555-0182",
    location: "Barangay Mabini",
    notes: "Five household members",
    assistance: [
      { date: "2026-09-04", description: "Emergency grocery assistance", value: "₱1,500.00" },
    ],
  },
  {
    id: 3,
    name: "San Isidro Youth Group",
    type: "Group",
    contact: "0922-555-0166",
    location: "Barangay San Isidro",
    notes: "",
    assistance: [],
  },
];

const DEFAULT_PROJECTS = [
  {
    id: 1,
    name: "Back-to-School Drive",
    budget: 30000,
    description: "School supplies and learning support",
    status: "Active",
    donationIds: [],
  },
  {
    id: 2,
    name: "Food Distribution",
    budget: 20000,
    description: "Food packs for local families",
    status: "Active",
    donationIds: [],
  },
  {
    id: 3,
    name: "Christmas Giving",
    budget: 25000,
    description: "Seasonal community giving",
    status: "Planned",
    donationIds: [],
  },
  {
    id: 4,
    name: "Youth Outreach",
    budget: 12000,
    description: "Youth engagement and activities",
    status: "Active",
    donationIds: [],
  },
  {
    id: 5,
    name: "Community Assistance",
    budget: 18000,
    description: "Emergency and community support",
    status: "Active",
    donationIds: [],
  },
  {
    id: 6,
    name: "Community Food Pack Campaign",
    budget: 30000,
    description: "Fundraising campaign to provide food packs for local families.",
    status: "Active",
    donationIds: [],
  },
];

/* ---------- DATA HELPERS ---------- */
function getDonations() {
  if (publicDataUnavailable && document.body.dataset.page === "public") return [];
  const raw = readSharedCache(STORAGE_KEY);
  if (!raw) {
    writeSharedCache(STORAGE_KEY, DEFAULT_DONATIONS);
    return [...DEFAULT_DONATIONS];
  }
  try {
    const donations = JSON.parse(raw);
    if (!Array.isArray(donations)) throw new Error("Donation storage must contain a list.");
    const hasTrackingCodes = donations.some((donation) =>
      Object.prototype.hasOwnProperty.call(donation, "trackingCode"),
    );
    const cleanedDonations = donations.map((donation) => {
      const cleanDonation = { ...donation };
      delete cleanDonation.trackingCode;
      return {
        ...normalizeInKindDonation(cleanDonation),
        status: normalizeDonationStatus(cleanDonation.status),
        allocations: Array.isArray(cleanDonation.allocations) ? cleanDonation.allocations : [],
      };
    });
    if (hasTrackingCodes) {
      try {
        writeSharedCache(STORAGE_KEY, cleanedDonations);
      } catch (error) {
        console.error(
          "Unable to remove obsolete donation tracking codes from browser storage.",
          error,
        );
      }
    }
    return cleanedDonations;
  } catch (error) {
    console.error("Unable to read saved donations.", error);
    return [...DEFAULT_DONATIONS];
  }
}

function getDonationDonorName(donation) {
  if (donation.donorId != null) {
    const linkedDonor = getDonors().find((donor) => String(donor.id) === String(donation.donorId));
    if (linkedDonor) return linkedDonor.name;
  }
  return String(donation.donor || "").trim() || "Anonymous Donor";
}

function getDonationDonorProfile(donation) {
  return donation.donorId == null
    ? null
    : getDonors().find((donor) => String(donor.id) === String(donation.donorId)) || null;
}

function legacyDonorMatches(donation, donors) {
  if (donation.donorId != null || donation.anonymous) return [];
  const name = String(donation.donor || "").trim().toLocaleLowerCase();
  if (!name || name === "anonymous donor") return [];
  return donors.filter((donor) => String(donor.name || "").trim().toLocaleLowerCase() === name);
}

function donationStatusLabel(donation) {
  return donation.voidRecord ? "Voided" : capitalize(normalizeDonationStatus(donation.status));
}

function populateDonationDonorOptions(selectedValue = "", searchValue = "") {
  const select = document.getElementById("donorSelection");
  if (!select) return;
  const query = searchValue.trim().toLocaleLowerCase();
  const donors = getDonors()
    .filter(
      (donor) =>
        !query ||
        String(donor.name || "")
          .toLocaleLowerCase()
          .includes(query) ||
        String(donor.organization || "")
          .toLocaleLowerCase()
          .includes(query),
    )
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  select.innerHTML = [
    '<option value="">Select a donor</option>',
    '<optgroup label="Existing donors">',
    ...donors.map(
      (donor) =>
        `<option value="${escapeHtml(String(donor.id))}">${escapeHtml(donor.name)} (#${escapeHtml(donor.id)})${donor.organization ? ` — ${escapeHtml(donor.organization)}` : ""}</option>`,
    ),
    ...(donors.length ? [] : ['<option value="" disabled>No matching donors</option>']),
    '</optgroup>',
    '<optgroup label="Other options">',
    '<option value="__new__">Add a new donor</option>',
    '<option value="__anonymous__">Anonymous / identity not provided</option>',
    '</optgroup>',
  ].join("");
  const selectionAvailable = !selectedValue || selectedValue.startsWith("__") || donors.some((donor) => String(donor.id) === selectedValue);
  select.value = selectionAvailable ? selectedValue : "";
  const hint = document.getElementById("donationDonorSearchHint");
  if (hint) {
    hint.textContent = query
      ? `${donors.length} matching donor${donors.length === 1 ? "" : "s"}.${selectionAvailable ? "" : " Previous selection cleared; choose a donor."}`
      : "Search existing donors, then select one below.";
  }
  updateDonationDonorFields();
}

function updateDonationDonorFields() {
  const selection = document.getElementById("donorSelection");
  const nameInput = document.getElementById("donorName");
  const newDonorGroup = document.getElementById("newDonorGroup");
  const recognitionLabel = document.getElementById("donorPublicRecognitionLabel");
  const recognition = document.getElementById("donorPublicRecognition");
  if (!selection || !nameInput || !newDonorGroup || !recognitionLabel || !recognition) return;

  const isNewDonor = selection.value === "__new__";
  const isAnonymous = selection.value === "__anonymous__";
  newDonorGroup.hidden = !isNewDonor;
  nameInput.required = isNewDonor;
  recognitionLabel.hidden = isAnonymous;
  if (isAnonymous) recognition.checked = false;
}

function handleDonationDonorSelection() {
  const selection = document.getElementById("donorSelection");
  const search = document.getElementById("donationDonorSearch");
  const nameInput = document.getElementById("donorName");
  if (selection?.value === "__new__" && search?.value.trim() && nameInput && !nameInput.value.trim()) {
    nameInput.value = search.value.trim();
  }
  updateDonationDonorFields();
}

function migrateDonationDonorLinks() {
  if (getUserRole() !== "admin") return;
  const donors = getDonors();
  const donations = getDonations();
  let changed = false;
  donations.forEach((donation) => {
    const matches = legacyDonorMatches(donation, donors);
    if (matches.length !== 1) return;
    donation.donorId = matches[0].id;
    changed = true;
  });
  if (changed) saveDonations(donations);
}

async function resolveDonationDonor(selection, enteredName) {
  if (selection === "__anonymous__") {
    return { donorId: null, donor: "Anonymous Donor", anonymous: true };
  }
  const donors = getDonors();
  if (selection === "__new__") {
    const name = enteredName.trim();
    if (!name) throw new Error("Enter the new donor’s name.");
    const matchingDonors = donors.filter(
      (donor) =>
        String(donor.name || "")
          .trim()
          .toLocaleLowerCase() === name.toLocaleLowerCase(),
    );
    if (matchingDonors.length > 1) {
      throw new Error(
        "More than one donor profile has this name. Select the correct existing donor or resolve the duplicate profiles first.",
      );
    }
    if (matchingDonors.length === 1) {
      return { donorId: matchingDonors[0].id, donor: matchingDonors[0].name, anonymous: false };
    }
    const donor = {
      id: nextId(donors),
      name,
      type: "Individual",
      email: "",
      phone: "",
      organization: "",
      status: "active",
      lastDonation: "",
    };
    await saveConfirmedList(DONOR_KEY, [...donors, donor]);
    document.getElementById("donationDonorSearch").value = "";
    populateDonationDonorOptions(String(donor.id));
    return { donorId: donor.id, donor: donor.name, anonymous: false };
  }
  const donor = donors.find((item) => String(item.id) === selection);
  if (!donor)
    throw new Error(
      "That donor profile is no longer available. Refresh the donor list and select again.",
    );
  return { donorId: donor.id, donor: donor.name, anonymous: false };
}

function saveDonations(list) {
  if (!supabaseClient || !supabaseUser) throw new Error("Reconnect and sign in before saving donations.");
  const currentBalances = calculateDonationBalances(getDonations(), getDistributions());
  const nextBalances = calculateDonationBalances(list, getDistributions());
  if (nextBalances.cashAvailable < -0.001 && nextBalances.cashAvailable < currentBalances.cashAvailable - 0.001)
    throw new Error("This change would reduce verified cash below the amount already distributed.");
  for (const item of nextBalances.items) {
    const previous = currentBalances.items.find((entry) => entry.key === item.key);
    if (item.available < -0.000001 && item.available < (previous?.available ?? 0) - 0.000001)
      throw new Error(`This change would reduce ${item.name} below the quantity already distributed.`);
  }
  const cleanedDonations = list.map((donation) => {
    const cleanDonation = { ...donation };
    delete cleanDonation.trackingCode;
    return cleanDonation;
  });
  return saveStoredList(STORAGE_KEY, cleanedDonations);
}

async function uploadDonationReceipt(file, donationId) {
  if (!supabaseClient || getUserRole() !== "admin") {
    throw new Error("A signed-in administrator is required to upload donation receipts.");
  }
  const extension = DONATION_RECEIPT_TYPES.get(file.type);
  if (!extension) throw new Error("Choose a PDF, JPEG, PNG, or WebP receipt.");
  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
    throw new Error("Receipt files must be between 1 byte and 30 MB.");
  }
  if (!window.crypto?.randomUUID) {
    throw new Error(
      "This browser cannot create a secure receipt file name. Use an up-to-date browser and try again.",
    );
  }

  const path = `${donationId}/${window.crypto.randomUUID()}.${extension}`;
  const { error } = await supabaseClient.storage
    .from(DONATION_RECEIPTS_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(`Unable to upload the receipt: ${error.message}`);

  return {
    path,
    name: file.name.replace(/[\\/]/g, "_").slice(0, 120) || `receipt.${extension}`,
    type: file.type,
  };
}

async function deleteStoredDonationReceipt(proof) {
  if (!proof?.path) return;
  const { error } = await supabaseClient.storage
    .from(DONATION_RECEIPTS_BUCKET)
    .remove([proof.path]);
  if (error) throw new Error(`Unable to remove the previous receipt: ${error.message}`);
}

async function uploadExpenseReceipt(file, expenseId) {
  if (!supabaseClient || getUserRole() !== "admin") {
    throw new Error("A signed-in administrator is required to upload expense receipts.");
  }
  const extension = DONATION_RECEIPT_TYPES.get(file.type);
  if (!extension) throw new Error("Choose a PDF, JPEG, PNG, or WebP receipt.");
  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
    throw new Error("Receipt files must be between 1 byte and 30 MB.");
  }
  if (!window.crypto?.randomUUID) {
    throw new Error(
      "This browser cannot create a secure receipt file name. Use an up-to-date browser and try again.",
    );
  }

  const path = `expenses/${expenseId}/${window.crypto.randomUUID()}.${extension}`;
  const { error } = await supabaseClient.storage
    .from(DONATION_RECEIPTS_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(`Unable to upload the expense receipt: ${error.message}`);

  return {
    path,
    name: file.name.replace(/[\\/]/g, "_").slice(0, 120) || `receipt.${extension}`,
    type: file.type,
  };
}

async function openExpenseReceipt(path) {
  if (
    getUserRole() !== "admin" ||
    !/^expenses\/\d+\/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/i.test(path)
  ) {
    throw new Error("This expense receipt is not available to this account.");
  }
  const receiptWindow = window.open("about:blank", "_blank");
  if (!receiptWindow) throw new Error("Allow pop-ups for this site, then open the receipt again.");
  receiptWindow.opener = null;

  try {
    const { data, error } = await supabaseClient.storage
      .from(DONATION_RECEIPTS_BUCKET)
      .createSignedUrl(path, 60);
    if (error) throw new Error(error.message);
    receiptWindow.location.replace(data.signedUrl);
  } catch (error) {
    receiptWindow.close();
    throw new Error(`Unable to open the private expense receipt: ${error.message}`);
  }
}

function createDonationAcknowledgement(donation) {
  if (getUserRole() !== "admin") return;
  const receiptWindow = window.open("", "_blank");
  if (!receiptWindow) {
    window.alert("Allow pop-ups for this site to create the KBK donation receipt.");
    return;
  }

  const isCash = donation.type === "cash";
  const donationDetail = isCash
    ? `<strong class="amount">${escapeHtml(peso(donation.amount))}</strong><span>Cash donation</span>`
    : `<strong>${escapeHtml(formatInKindDonation(donation))}</strong><span>In-kind donation</span>`;
  const project = getProjects().find((item) => Number(item.id) === Number(donation.projectId));
  const projectName =
    project?.name ||
    (donation.projectId ? "Project details unavailable" : "General community support");
  const status = donationStatusLabel(donation);
  const donor = getDonationDonorName(donation);
  const generatedDate = new Date().toLocaleString("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const logoUrl = new URL("../photo.png/kbk-receipt-logo.png", document.baseURI).href;
  const receiptHtml = `<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>KBK Donation Acknowledgment — ${escapeHtml(donationReference(donation.id))}</title>
    <style>
        :root { color-scheme: light; --green: #176b45; --deep-green: #124d36; --gold: #d5a832; --ink: #1d2a24; --muted: #66736c; --line: #dfe8e1; }
        * { box-sizing: border-box; }
        body { margin: 0; padding: 34px 18px; background: #f1f5f2; color: var(--ink); font: 15px/1.5 Arial, Helvetica, sans-serif; }
        .toolbar { max-width: 760px; margin: 0 auto 16px; display: flex; justify-content: flex-end; gap: 10px; }
        .toolbar button { border: 0; border-radius: 8px; background: var(--green); color: #fff; padding: 11px 16px; font: inherit; font-weight: 700; cursor: pointer; }
        .toolbar button.secondary { background: #e4ece6; color: var(--deep-green); }
        .receipt { position: relative; overflow: hidden; max-width: 760px; min-height: 920px; margin: auto; padding: 42px 48px; background: #fff; border: 1px solid var(--line); border-top: 7px solid var(--green); border-radius: 14px; box-shadow: 0 12px 36px #163f2b16; }
        .receipt:after { content: ""; position: absolute; z-index: 0; width: 250px; height: 250px; right: -130px; top: 180px; border: 24px solid #eaf3ec; border-radius: 50%; pointer-events: none; }
        .receipt > * { position: relative; z-index: 1; }
        .brand { display: flex; align-items: center; gap: 18px; padding-bottom: 24px; border-bottom: 1px solid var(--line); }
        .brand img { width: 76px; height: 76px; flex: 0 0 76px; object-fit: contain; border-radius: 12px; }
        .brand h1 { margin: 0; color: var(--deep-green); font-size: 21px; line-height: 1.25; }
        .brand p { margin: 5px 0 0; color: var(--muted); font-size: 13px; }
        .title-row { display: flex; justify-content: space-between; gap: 18px; align-items: flex-start; padding: 30px 0 22px; }
        .eyebrow { margin: 0 0 5px; color: var(--green); font-size: 11px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; }
        .title-row h2 { margin: 0; font-size: 27px; line-height: 1.2; }
        .ref { flex: 0 0 auto; padding: 9px 12px; border: 1px solid #dbe8df; border-radius: 9px; color: var(--deep-green); background: #f5faf6; font-weight: 800; letter-spacing: .04em; }
        .thank-you { margin: 0 0 23px; color: var(--muted); }
        .donation-card { display: flex; align-items: center; gap: 16px; padding: 19px; border: 1px solid #dceadf; border-radius: 12px; background: linear-gradient(110deg, #f1f8f2, #fffdf6); }
        .icon-badge { display: grid; width: 48px; height: 48px; flex: 0 0 auto; place-items: center; border-radius: 50%; background: #e0efe4; color: var(--green); }
        .icon-badge svg, .detail-icon svg { width: 23px; height: 23px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
        .donation-card strong { display: block; color: var(--deep-green); font-size: 21px; }
        .donation-card strong.amount { font-size: 27px; }
        .donation-card span { color: var(--muted); font-size: 13px; }
        .section-label { margin: 27px 0 11px; color: var(--muted); font-size: 11px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; }
        .details { display: grid; grid-template-columns: 1fr 1fr; gap: 0 26px; border-top: 1px solid var(--line); }
        .detail { display: flex; gap: 11px; min-width: 0; padding: 15px 0; border-bottom: 1px solid var(--line); }
        .detail-icon { display: grid; width: 34px; height: 34px; flex: 0 0 auto; place-items: center; border-radius: 9px; background: #f1f6f2; color: var(--green); }
        .detail small { display: block; margin-bottom: 3px; color: var(--muted); font-size: 11px; }
        .detail strong { display: block; overflow-wrap: anywhere; font-size: 14px; }
        .status { display: inline-flex !important; width: fit-content; align-items: center; gap: 6px; padding: 4px 9px; border-radius: 20px; background: #edf5ef; color: var(--deep-green); font-size: 12px !important; }
        .status:before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--gold); }
        .note { margin-top: 25px; padding: 13px 15px; border-left: 3px solid var(--gold); border-radius: 4px 9px 9px 4px; background: #fff9e9; color: #65552b; font-size: 12px; }
        .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 38px; margin-top: 45px; }
        .signature { padding-top: 9px; border-top: 1px solid #99a69e; color: var(--muted); font-size: 12px; }
        footer { margin-top: 35px; padding-top: 16px; border-top: 1px solid var(--line); color: var(--muted); text-align: center; font-size: 11px; }
        @page { size: A4; margin: 12mm; }
        @media print {
            body { padding: 0; background: #fff; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
            .toolbar { display: none !important; }
            .receipt { width: 100%; max-width: none; min-height: 0; padding: 25px 30px; border-radius: 0; border-left: 0; border-right: 0; box-shadow: none; }
            .receipt:after { right: -130px; }
            .details, .donation-card, .signatures { break-inside: avoid; }
        }
        @media (max-width: 600px) {
            body { padding: 14px 8px; }
            .receipt { min-height: 0; padding: 25px 20px; }
            .title-row { flex-direction: column; }
            .details { grid-template-columns: 1fr; }
            .brand img { width: 60px; height: 60px; }
            .brand h1 { font-size: 18px; }
        }
    </style>
</head>
<body>
    <div class="toolbar"><button class="secondary" type="button" onclick="window.close()">Close</button><button type="button" onclick="window.print()">Print / Save as PDF</button></div>
    <main class="receipt">
        <header class="brand"><img id="receiptLogo" src="${escapeHtml(logoUrl)}" alt="KBK logo"><div><h1>KBK Community Donation Tracking System</h1><p>Transparency · Accountability · Community</p></div></header>
        <div class="title-row"><div><p class="eyebrow">Donation record</p><h2>Donation acknowledgment</h2></div><div class="ref">${escapeHtml(donationReference(donation.id))}</div></div>
        <p class="thank-you">Thank you, <strong>${escapeHtml(donor)}</strong>, for supporting our community. This record acknowledges the donation entered into the KBK system.</p>
        <section class="donation-card"><span class="icon-badge"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18m5-14H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg></span><div>${donationDetail}</div></section>
        <p class="section-label">Donation details</p>
        <section class="details">
            <div class="detail"><span class="detail-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg></span><div><small>Donor</small><strong>${escapeHtml(donor)}</strong></div></div>
            <div class="detail"><span class="detail-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4m8-4v4M4 10h16"/></svg></span><div><small>Date received</small><strong>${escapeHtml(formatDate(donation.date))}</strong></div></div>
            <div class="detail"><span class="detail-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16v13H4zM8 7V4h8v3m-8 5h8m-8 4h5"/></svg></span><div><small>Donation type</small><strong>${isCash ? "Cash donation" : "In-kind donation"}</strong></div></div>
            <div class="detail"><span class="detail-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 4 7v5c0 5 3.5 8 8 9 4.5-1 8-4 8-9V7l-8-4Z"/><path d="m9 12 2 2 4-4"/></svg></span><div><small>Record status</small><strong><span class="status">${escapeHtml(status)}</span></strong></div></div>
            <div class="detail"><span class="detail-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg></span><div><small>Purpose</small><strong>${escapeHtml(donation.category || "Community support")}</strong></div></div>
            <div class="detail"><span class="detail-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10 12 4l9 6v10H3zM9 20v-6h6v6"/></svg></span><div><small>Project / activity</small><strong>${escapeHtml(projectName)}</strong></div></div>
        </section>
        <div class="note"><strong>Please note:</strong> This is a donation acknowledgment generated from the KBK system. It is not a tax invoice, official government receipt, or certification of tax deductibility.</div>
        <section class="signatures"><div class="signature">Donor acknowledgment (optional)</div><div class="signature">KBK representative</div></section>
        <footer>Generated ${escapeHtml(generatedDate)} · Keep this record for your reference.<br>KBK Community Donation Tracking System</footer>
    </main>
</body>
</html>`;

  receiptWindow.opener = null;
  receiptWindow.document.open();
  receiptWindow.document.write(receiptHtml);
  receiptWindow.document.close();
  const logo = receiptWindow.document.getElementById("receiptLogo");
  let printScheduled = false;
  const schedulePrint = () => {
    if (printScheduled) return;
    printScheduled = true;
    receiptWindow.setTimeout(() => receiptWindow.print(), 300);
  };
  if (logo.complete) schedulePrint();
  else {
    logo.addEventListener("load", schedulePrint, { once: true });
    logo.addEventListener("error", schedulePrint, { once: true });
    receiptWindow.setTimeout(schedulePrint, 1500);
  }
}

function getDonors() {
  if (publicDataUnavailable && document.body.dataset.page === "public") return [];
  const raw = readSharedCache(DONOR_KEY);
  if (!raw) {
    writeSharedCache(DONOR_KEY, DEFAULT_DONORS);
    return [...DEFAULT_DONORS];
  }
  try {
    return JSON.parse(raw);
  } catch {
    return [...DEFAULT_DONORS];
  }
}

function saveDonors(list) {
  saveStoredList(DONOR_KEY, list);
}

function manualBeneficiaryRecords(beneficiaries, distributions) {
  return beneficiaries.map((beneficiary) => {
    const history = Array.isArray(beneficiary.assistance) ? beneficiary.assistance : [];
    const linkedIds = new Set(history.map((entry) => String(entry.distributionId)));
    const legacy = distributions.filter((item) =>
      Number(item.beneficiaryId) === Number(beneficiary.id) && !linkedIds.has(String(item.id)));
    const assistance = history.filter((entry) => {
      if (entry.distributionId != null) return false;
      if (entry.source === "manual") return true;
      // Older generated entries had no ID. Match at most one per distribution.
      const index = legacy.findIndex((item) => item.date === entry.date &&
        item.itemAmount === entry.description && (item.quantity || item.itemAmount) === entry.value);
      if (index < 0) return true;
      legacy.splice(index, 1);
      return false;
    }).map((entry) => ({ ...entry, source: "manual" }));
    return { ...beneficiary, assistance };
  });
}

function getBeneficiaries() {
  const distributions = getDistributions();
  const records = readStoredList(BENEFICIARY_KEY, "beneficiaries", DEFAULT_BENEFICIARIES);
  return manualBeneficiaryRecords(records, distributions).map((beneficiary) => {
    const deliveries = distributions.filter((item) =>
      Number(item.beneficiaryId) === Number(beneficiary.id) &&
      ["distributed", "completed"].includes(String(item.status).toLowerCase()));
    return { ...beneficiary, assistance: beneficiary.assistance.concat(deliveries.map((item) => ({
      distributionId: item.id, date: item.date, description: item.itemAmount,
      value: item.quantity || item.itemAmount, status: item.status,
    }))) };
  });
}

function saveBeneficiaries(list) {
  return saveStoredList(BENEFICIARY_KEY, list.map((beneficiary) => ({
    ...beneficiary, assistance: beneficiary.assistance.filter((entry) => entry.distributionId == null)
      .map((entry) => ({ ...entry, source: "manual" })),
  })));
}

async function saveDistributionRecords(list) {
  const balances = calculateDonationBalances(getDonations(), list);
  const unknownCount = (entries) => entries.filter((item) => ["distributed", "completed"].includes(String(item.status).toLowerCase()) &&
    !(item.kind === "cash" && Number(item.cashAmount) > 0) &&
    !(item.kind === "in-kind" && item.itemName && item.itemUnit && Number(item.itemQuantity) > 0)).length;
  if (unknownCount(list) > 0 && unknownCount(list) >= unknownCount(getDistributions())) throw new Error("Classify older completed distributions before recording further changes.");
  if (balances.cashAvailable < -0.001) throw new Error("Cash distribution exceeds verified available cash.");
  const insufficient = balances.items.find((item) => item.available < -0.000001);
  if (insufficient) throw new Error(`Not enough ${insufficient.name} (${insufficient.unit}) is available.`);
  // Retire legacy mirrored history before changing its source. Either save can safely be retried.
  const stored = readStoredList(BENEFICIARY_KEY, "beneficiaries", DEFAULT_BENEFICIARIES);
  const manual = manualBeneficiaryRecords(stored, getDistributions());
  if (JSON.stringify(stored) !== JSON.stringify(manual))
    await saveConfirmedList(BENEFICIARY_KEY, manual);
  await saveConfirmedList(DISTRIBUTION_KEY, list);
}

function readStoredList(key, label, defaults = []) {
  if (publicDataUnavailable && document.body.dataset.page === "public") return [];
  const raw = readSharedCache(key);
  if (!raw) {
    writeSharedCache(key, defaults);
    return [...defaults];
  }
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) throw new Error(`${label} storage must contain a list.`);
    return list;
  } catch (error) {
    console.error(`Unable to read saved ${label}.`, error);
    return [];
  }
}

function saveStoredList(key, list) {
  if (confirmingLists.has(key)) throw new Error("Please wait for the current save to finish.");
  localStorage.setItem(key, JSON.stringify(list));
  return persistSharedData(key, list);
}

function getProjects() {
  return readStoredList(PROJECT_KEY, "projects", DEFAULT_PROJECTS);
}

async function ensureCommunityFoodPackCampaign() {
  const projects = getProjects();
  const campaignExists = projects.some(
    (project) => String(project.name).trim().toLocaleLowerCase() === "community food pack campaign",
  );
  if (campaignExists) return;

  projects.push({
    id: nextId(projects),
    name: "Community Food Pack Campaign",
    budget: 30000,
    description: "Fundraising campaign to provide food packs for local families.",
    status: "Active",
    donationIds: [],
  });
  await saveStoredList(PROJECT_KEY, projects);
}

function getDistributions() {
  return readStoredList(DISTRIBUTION_KEY, "distributions");
}

function getExpenses() {
  return readStoredList(EXPENSE_KEY, "expenses");
}

function getAssistanceRequests() {
  return readStoredList(ASSISTANCE_REQUEST_KEY, "assistance requests");
}

function getActivityLog() {
  return readStoredList(ACTIVITY_KEY, "activity log");
}

function getInventory() {
  return readStoredList(INVENTORY_KEY, "inventory");
}

function getPublicFeedback() {
  return readStoredList(FEEDBACK_KEY, "public feedback");
}

function logActivity(action) {
  const activity = getActivityLog();
  activity.unshift({
    action,
    user: sessionStorage.getItem(USER_KEY) || sessionStorage.getItem(ROLE_KEY) || "unknown",
    date: new Date().toISOString(),
  });
  const save = saveStoredList(ACTIVITY_KEY, activity.slice(0, 100));
  renderActivityLog();
  return save;
}

function nextId(list) {
  return list.length ? Math.max(...list.map((d) => d.id)) + 1 : 1;
}

/* ---------- FORMATTERS ---------- */
function peso(n) {
  return (
    "₱" + Number(n).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  );
}

function formatDate(dateStr) {
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" });
}

function normalizeDonationStatus(status) {
  if (status === "pending") return "received";
  return DONATION_STATUSES.includes(status) ? status : "received";
}

// Reserve shared references separately from the editable donation list.
async function advanceDonationReference(records, reserveNew) {
  if (!supabaseClient || !supabaseUser) throw new Error("Sign in before updating donation references.");
  const key = "kbk_donation_reference_counter";
  let floor = records.reduce((max, item) => Math.max(max, Number(item.id)), 0);
  for (const entry of getActivityLog()) {
    for (const match of String(entry.action || "").matchAll(/\bDON-(\d+)\b/g)) {
      floor = Math.max(floor, Number(match[1]));
    }
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    const table = supabaseClient.from("kbk_app_data");
    const { data: row, error } = await table.select("data,revision").eq("data_key", key).maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) {
      const { error: initError } = await table.upsert(
        { data_key: key, data: floor, revision: 1, updated_by: supabaseUser.id },
        { onConflict: "data_key", ignoreDuplicates: true },
      );
      if (initError) throw new Error(initError.message);
      continue;
    }
    const next = Math.max(floor, row.data) + (reserveNew ? 1 : 0);
    if (!Number.isSafeInteger(row.data) || !Number.isSafeInteger(next))
      throw new Error("Invalid donation reference counter. Review the shared records.");
    if (next === row.data) return next;
    const { data: saved, error: saveError } = await table.update({
      data: next, revision: row.revision + 1, updated_by: supabaseUser.id,
      updated_at: new Date().toISOString(),
    }).eq("data_key", key).eq("revision", row.revision).select("revision").maybeSingle();
    if (saveError) throw new Error(saveError.message);
    if (saved) return next;
  }
  throw new Error("Another administrator is reserving a reference. Please try again.");
}

function donationReference(id) {
  const numericId = Number(id);
  return Number.isSafeInteger(numericId) && numericId > 0
    ? `DON-${String(numericId).padStart(4, "0")}`
    : "DON-INVALID";
}

function normalizeInKindDonation(donation) {
  if (donation.type !== "in-kind") return donation;
  const normalized = { ...donation };
  if (
    Number.isFinite(Number(normalized.quantity)) &&
    Number(normalized.quantity) > 0 &&
    normalized.unit
  ) {
    normalized.quantity = Number(normalized.quantity);
    normalized.unit = String(normalized.unit).trim().toLowerCase();
    return normalized;
  }
  const legacyItem = String(normalized.item || "");
  const match = legacyItem.match(
    /^\s*(\d+(?:\.\d+)?)\s+(pieces?|pcs?|items?|sets?|packs?|boxes?|sacks?|bags?|bottles?|cans?|kilograms?|kgs?|grams?|g|kg|liters?|litres?)\s+(?:of\s+)?(.*)$/i,
  );
  if (!match) {
    normalized.quantity = null;
    normalized.unit = "";
    return normalized;
  }
  const unitAliases = {
    piece: "pieces",
    pieces: "pieces",
    pc: "pieces",
    pcs: "pieces",
    item: "items",
    items: "items",
    set: "sets",
    sets: "sets",
    pack: "packs",
    packs: "packs",
    box: "boxes",
    boxes: "boxes",
    sack: "sacks",
    sacks: "sacks",
    bag: "bags",
    bags: "bags",
    bottle: "bottles",
    bottles: "bottles",
    can: "cans",
    cans: "cans",
    kilogram: "kg",
    kilograms: "kg",
    kg: "kg",
    kgs: "kg",
    gram: "g",
    grams: "g",
    g: "g",
    liter: "liters",
    liters: "liters",
    litre: "liters",
    litres: "liters",
  };
  normalized.quantity = Number(match[1]);
  normalized.unit = unitAliases[match[2].toLowerCase()] || match[2].toLowerCase();
  normalized.item = match[3].trim() || "Donated items";
  return normalized;
}

function formatInKindDonation(donation) {
  const normalized = normalizeInKindDonation(donation);
  if (
    !Number.isFinite(Number(normalized.quantity)) ||
    Number(normalized.quantity) <= 0 ||
    !normalized.unit
  ) {
    return normalized.item || "In-kind donation";
  }
  return `${Number(normalized.quantity).toLocaleString("en-PH")} ${normalized.unit} of ${normalized.item || "Donated items"}`;
}

function formatInKindTotals(donations) {
  const totals = new Map();
  donations
    .filter((donation) => donation.type === "in-kind")
    .forEach((donation) => {
      const normalized = normalizeInKindDonation(donation);
      if (
        !Number.isFinite(Number(normalized.quantity)) ||
        Number(normalized.quantity) <= 0 ||
        !normalized.unit
      )
        return;
      const item = String(normalized.item || "Donated items").trim();
      const key = `${normalized.unit.toLowerCase()}|${item.toLowerCase()}`;
      const current = totals.get(key) || { unit: normalized.unit, item, quantity: 0 };
      current.quantity += Number(normalized.quantity);
      totals.set(key, current);
    });
  return (
    [...totals.values()]
      .map(({ unit, item, quantity }) => `${quantity.toLocaleString("en-PH")} ${unit} of ${item}`)
      .join(" · ") || "0"
  );
}

/* ---------- STATS ---------- */
// Allocations describe plans and must not be deducted a second time. Only
// explicitly classified delivered distributions affect these balances.
function calculateDonationBalances(donations, distributions) {
  const confirmed = donations.filter((donation) =>
    ["verified", "allocated", "distributed", "completed"].includes(String(donation.status).toLowerCase()));
  const toCents = (value) => {
    const amount = Number(value);
    return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) : 0;
  };
  const cashReceived = confirmed.filter((item) => item.type === "cash")
    .reduce((sum, item) => sum + toCents(item.amount), 0);
  const stock = new Map();
  let cashNeedsReview = false;
  let itemNeedsReview = false;
  const keyFor = (name, unit) => `${String(name).trim().toLocaleLowerCase()}|${String(unit).trim().toLocaleLowerCase()}`;
  for (const donation of confirmed.filter((item) => item.type === "in-kind")) {
    if (!donation.item || !donation.unit || !Number.isFinite(Number(donation.quantity)) || Number(donation.quantity) <= 0) { itemNeedsReview = true; continue; }
    const item = normalizeInKindDonation(donation);
    if (!item.item || !item.unit || !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0) continue;
    const key = keyFor(item.item, item.unit);
    const existing = stock.get(key) || { key, name: item.item, unit: item.unit, received: 0, distributed: 0, planned: 0 };
    existing.received = Math.round((existing.received + Number(item.quantity)) * 1000) / 1000;
    stock.set(key, existing);
  }
  let cashDistributed = 0;
  let cashPlanned = 0;
  for (const item of distributions) {
    const state = String(item.status || "").toLowerCase();
    const delivered = ["distributed", "completed"].includes(state);
    if (!delivered && state !== "planned") continue;
    if (item.kind === "cash" && Number.isFinite(Number(item.cashAmount)) && Number(item.cashAmount) > 0) {
      if (delivered) cashDistributed += toCents(item.cashAmount);
      else cashPlanned += toCents(item.cashAmount);
    } else if (item.kind === "in-kind" && item.itemName && item.itemUnit && Number.isFinite(Number(item.itemQuantity)) && Number(item.itemQuantity) > 0) {
      const key = keyFor(item.itemName, item.itemUnit);
      const entry = stock.get(key) || { key, name: item.itemName, unit: item.itemUnit, received: 0, distributed: 0, planned: 0 };
      const column = delivered ? "distributed" : "planned";
      entry[column] = Math.round((entry[column] + Number(item.itemQuantity)) * 1000) / 1000;
      stock.set(key, entry);
    } else if (delivered) { cashNeedsReview = true; itemNeedsReview = true; }
  }
  return { cashReceived: cashReceived / 100, cashDistributed: cashDistributed / 100,
    cashPlanned: cashPlanned / 100, cashAvailable: (cashReceived - cashDistributed) / 100,
    cashNeedsReview, itemNeedsReview, needsReview: cashNeedsReview || itemNeedsReview,
    items: [...stock.values()].map((item) => ({ ...item, available: Math.round((item.received - item.distributed) * 1000) / 1000 })) };
}

function computeStats(list = getDonations()) {
  const totalCash = list
    .filter((d) => d.type === "cash")
    .reduce((s, d) => s + Number(d.amount || 0), 0);
  const uniqueDonors = new Set(
    list
      .map((d) =>
        d.donorId != null
          ? `id:${d.donorId}`
          : `name:${String(d.donor || "")
              .trim()
              .toLocaleLowerCase()}`,
      )
      .filter((key) => key !== "name:"),
  ).size;
  const inKindCount = list.filter((d) => d.type === "in-kind").length;
  const inKindUnits = formatInKindTotals(list);
  const cashCount = list.filter((d) => d.type === "cash").length;
  return { totalCash, uniqueDonors, inKindCount, inKindUnits, cashCount, totalCount: list.length };
}

function computePublicStats(donations) {
  const verifiedDonations = donations.filter((donation) =>
    ["verified", "allocated", "distributed", "completed"].includes(
      String(donation.status).toLowerCase(),
    ),
  );
  const cashDonations = verifiedDonations.filter((donation) => donation.type === "cash");
  const totalCash = cashDonations.reduce((sum, donation) => sum + Number(donation.amount || 0), 0);
  const allocated = cashDonations.reduce(
    (sum, donation) =>
      sum +
      (Array.isArray(donation.allocations)
        ? donation.allocations.reduce(
            (allocationSum, allocation) => allocationSum + Number(allocation.amount || 0),
            0,
          )
        : 0),
    0,
  );
  const balances = calculateDonationBalances(verifiedDonations, getDistributions());
  const used = balances.cashDistributed;
  const beneficiaries = getBeneficiaries();
  return {
    totalCash,
    allocated,
    used,
    cashBalanceKnown: !balances.cashNeedsReview && balances.cashAvailable >= 0,
    beneficiariesHelped: beneficiaries.filter((item) => item.assistance.length > 0).length,
    activeProjects: getProjects().filter(
      (project) => String(project.status).toLowerCase() === "active",
    ).length,
  };
}

/* ---------- AUTH ---------- */
function isLoggedIn() {
  return sessionStorage.getItem(AUTH_KEY) === "true";
}

function getUserRole() {
  return sessionStorage.getItem(ROLE_KEY) || "guest";
}

function clearAuthSession() {
  sessionStorage.removeItem(AUTH_KEY);
  sessionStorage.removeItem(ROLE_KEY);
  sessionStorage.removeItem(USER_KEY);
}

function requireAuth() {
  if (!isLoggedIn() || getUserRole() !== "admin") {
    clearAuthSession();
    window.location.replace("login.html");
    return false;
  }
  return true;
}

async function logout() {
  try {
    await logActivity("Logged out");
  } catch (error) {
    console.error("Unable to record logout activity.", error);
  } finally {
    if (supabaseClient) {
      const { error } = await supabaseClient.auth.signOut();
      if (error) {
        console.error("Unable to end the Supabase session.", error);
        showSystemStatus(`Unable to sign out securely: ${error.message}`, true);
        return;
      }
    }
    clearAuthSession();
    window.location.replace("login.html?loggedOut=1");
  }
}

/* ---------- RENDER: PUBLIC PAGE ---------- */
let selectedCategory = null;

function updatePublicDataStatus() {
  const status = document.getElementById("publicDataStatus");
  if (!status) return;
  if (supabaseInitializationError) {
    status.hidden = false;
    status.textContent =
      "Live community data is unavailable. Figures and records are hidden until KBK data can be loaded. Please try again later.";
    return;
  }
  status.hidden = false;
  status.textContent = publicDataLoadedAt
    ? `Updated at ${publicDataLoadedAt.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" })}`
    : "Loading the latest community data…";
}

function applyPublicLoadingSkeletons() {
  document.querySelectorAll('[data-page="public"] [aria-busy="true"]').forEach((container) => {
    if (container.dataset.loadingEnhanced === "true") return;
    container.dataset.loadingEnhanced = "true";
    container.innerHTML = '<div class="public-loading-skeleton" role="status"><span></span><span></span><span></span><em>Loading verified community data…</em></div>';
  });
}

function renderPublicPage() {
  updatePublicDataStatus();
  const publicDonations = getDonations().filter((donation) =>
    ["verified", "allocated", "distributed", "completed"].includes(
      String(donation.status).toLowerCase(),
    ),
  );
  const stats = computeStats(publicDonations);
  const publicStats = computePublicStats(publicDonations);
  const balances = calculateDonationBalances(publicDonations, getDistributions());

  setText("publicTotal", peso(stats.totalCash));
  setText("publicCashTotal", peso(stats.totalCash));
  setText("publicDonors", publicUniqueDonorCount ?? stats.uniqueDonors);
  setText("publicInKind", stats.inKindUnits);
  setText(
    "publicInKindRecords",
    publicDonations.filter((donation) => donation.type === "in-kind").length,
  );
  setText("publicVerifiedCount", publicDonations.length);
  const beneficiariesHelped = publicBeneficiariesHelped ?? publicStats.beneficiariesHelped;
  setText("publicBeneficiaries", beneficiariesHelped);
  setText("publicAllocated", peso(publicStats.allocated));
  setText("publicUsed", publicStats.cashBalanceKnown ? peso(publicStats.used) : "Under review");
  setText("publicAvailableCash", publicStats.cashBalanceKnown ? peso(publicStats.totalCash - publicStats.used) : "Under review");
  setText("publicBalanceNote", publicStats.cashBalanceKnown ? "Only distributed or completed cash assistance is deducted. Allocations are shown separately." : "Some older distributions need review before a cash balance can be shown.");
  setText("publicHelped", beneficiariesHelped);
  setText("publicProjects", publicStats.activeProjects);
  const publicItems = document.getElementById("publicItemBalances");
  if (publicItems) publicItems.innerHTML = balances.items.map((item) => `<tr><td>${escapeHtml(item.name)}</td><td>${escapeHtml(String(item.received))} ${escapeHtml(item.unit)}</td><td>${balances.itemNeedsReview ? "Under review" : `${escapeHtml(String(item.distributed))} ${escapeHtml(item.unit)}`}</td><td>${balances.itemNeedsReview ? "Under review" : `${escapeHtml(String(item.available))} ${escapeHtml(item.unit)}`}</td></tr>`).join("") || `<tr><td colspan="4" class="empty-table">${balances.itemNeedsReview ? "Item quantities are under review." : "No verified item quantities recorded."}</td></tr>`;

  const totalCash = publicStats.totalCash;
  [
    ["publicAllocatedProgress", "publicAllocatedPercent", publicStats.allocated],
    ["publicUsedProgress", "publicUsedPercent", publicStats.used],
  ].forEach(([progressId, percentId, amount]) => {
    const percentage = totalCash > 0 ? (amount / totalCash) * 100 : 0;
    const progress = document.getElementById(progressId);
    if (progress) progress.value = Math.min(percentage, 100);
    setText(percentId, progressId === "publicUsedProgress" && !publicStats.cashBalanceKnown ? "" : `${Number.isInteger(percentage) ? percentage : percentage.toFixed(1)}%`);
    if (progress && progressId === "publicUsedProgress") progress.hidden = !publicStats.cashBalanceKnown;
  });
  renderPublicImpact(publicDonations);
  renderPublicCampaignProgress(publicDonations);
  renderPublicProjectTransparency(publicDonations);
  renderPublicNeeds();
  renderHomeNeedProgress();
  renderHomeLatestUpdate();
  renderPublicDonorRecognition(publicDonations);
  renderPublicDonationList(publicDonations);
  renderPublicDistributions();
  renderPublicProjects();
  renderPublicNews();
  document.querySelectorAll('.public-dashboard-page [aria-busy="true"]').forEach((container) => {
    container.setAttribute("aria-busy", "false");
  });
}

function publicCampaignProgressMarkup(project, donations) {
  const target = Number(project.budget);
  if (!Number.isFinite(target) || target <= 0) return "";
  const raised = donations
    .filter(
      (donation) => donation.type === "cash" && Number(donation.projectId) === Number(project.id),
    )
    .reduce((sum, donation) => sum + Number(donation.amount || 0), 0);
  const percentage = (raised / target) * 100;
  const progressValue = Math.min(percentage, 100);
  const percentageLabel = `${Number.isInteger(percentage) ? percentage : percentage.toFixed(2)}%`;
  return `<div class="campaign-progress">
        <div class="progress-label"><span>${peso(raised)} raised of ${peso(target)}</span><strong>${percentageLabel}</strong></div>
        <progress max="100" value="${progressValue}" aria-label="${escapeHtml(project.name)} campaign progress">${progressValue}%</progress>
        ${project.deadline ? `<p class="campaign-deadline">Campaign deadline: <strong>${escapeHtml(formatDate(project.deadline))}</strong></p>` : ""}
    </div>`;
}

function renderPublicCampaignProgress(donations) {
  const container = document.getElementById("publicCampaignProgress");
  if (!container) return;
  const campaigns = getProjects().filter(
    (project) =>
      String(project.status).toLowerCase() === "active" &&
      Number.isFinite(Number(project.budget)) &&
      Number(project.budget) > 0,
  );
  container.innerHTML =
    campaigns
      .map(
        (project) => `
        <article class="impact-card campaign-donation-card">
            <span class="badge badge-success">Active campaign</span>
            <h3>${escapeHtml(project.name)}</h3>
            <p>${escapeHtml(project.description || "Community project or activity.")}</p>
            ${publicCampaignProgressMarkup(project, donations)}
            <div class="campaign-donation-action"><a class="campaign-donate-button" href="donation-submit.html">Donate <span aria-hidden="true">→</span></a><span>Tell KBK which campaign you want to support when your donation is reviewed.</span></div>
        </article>
    `,
      )
      .join("") ||
    '<p class="empty-table">No active campaigns with a fundraising target are currently listed.</p>';
}

function getProjectFundingSummary(projectId, donations = getDonations()) {
  const eligibleDonations = donations.filter(
    (donation) =>
      donation.type === "cash" &&
      Number(donation.projectId) === Number(projectId) &&
      ["verified", "allocated", "distributed", "completed"].includes(
        String(donation.status).toLowerCase(),
      ),
  );
  const allocated = eligibleDonations.reduce(
    (sum, donation) =>
      sum +
      (Array.isArray(donation.allocations)
        ? donation.allocations.reduce(
            (allocationSum, allocation) => allocationSum + Number(allocation.amount || 0),
            0,
          )
        : 0),
    0,
  );
  const projectExpenses = getExpenses().filter(
    (expense) => Number(expense.projectId) === Number(projectId),
  );
  const verifiedExpenses = projectExpenses
    .filter((expense) => expense.verified === true)
    .reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
  const pendingExpenses = projectExpenses
    .filter((expense) => expense.verified !== true)
    .reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
  return { allocated, verifiedExpenses, pendingExpenses, available: allocated - verifiedExpenses };
}

function renderPublicProjectTransparency(donations) {
  const container = document.getElementById("publicProjectTransparency");
  if (!container) return;
  const cards = getProjects()
    .map((project) => {
      const linkedCashDonations = donations.filter(
        (donation) => donation.type === "cash" && Number(donation.projectId) === Number(project.id),
      );
      const received = linkedCashDonations.reduce(
        (sum, donation) => sum + Number(donation.amount || 0),
        0,
      );
      const allocated = getProjectFundingSummary(project.id, donations).allocated;
      if (received === 0 && allocated === 0) return "";
      return `<article class="impact-card project-transparency-card">
            <h3>${escapeHtml(project.name)}</h3>
            <p>${escapeHtml(project.description || "Community project or activity.")}</p>
            <dl class="project-fund-summary">
                <div><dt>Verified donations received</dt><dd>${peso(received)}</dd></div>
                <div><dt>Funds allocated</dt><dd>${peso(allocated)}</dd></div>
            </dl>
        </article>`;
    })
    .filter(Boolean);
  container.innerHTML =
    cards.join("") ||
    '<p class="empty-table">Project funding details will appear when verified project donations or allocations are recorded.</p>';
}

function renderPublicNeeds() {
  const container = document.getElementById("publicCurrentNeeds");
  if (!container) return;
  const needs = getInventory().filter(
    (item) =>
      item.showPublicNeed === true &&
      Number.isFinite(Number(item.targetQuantity)) &&
      Number(item.targetQuantity) > 0,
  );
  const categoryMatches = (item) =>
    !selectedCategory ||
    ({ Food: "Feeding Program", Education: "Education Fund", Medical: "Medical Assistance" }[
      item.category
    ] || item.category) === selectedCategory;
  const visibleNeeds = needs.filter(categoryMatches);
  container.innerHTML =
    visibleNeeds
      .map((item) => {
        const stock = Math.max(0, Number(item.quantity) || 0);
        const target = Number(item.targetQuantity);
        const fulfilled = stock >= target;
        const percentage = Math.min((stock / target) * 100, 100);
        const label = fulfilled
          ? "Fully supplied"
          : item.urgent === true
            ? "Urgent need"
            : "Still needed";
        const statusClass = fulfilled
          ? "need-status-complete"
          : item.urgent === true
            ? "need-status-urgent"
            : "need-status-open";
        const categoryFilter =
          { Food: "Feeding Program", Education: "Education Fund", Medical: "Medical Assistance" }[
            item.category
          ] || item.category;
        const hidden = selectedCategory && categoryFilter !== selectedCategory;
        const lastUpdated = publicNeedUpdatedLabel(item.publicUpdatedAt);
        return `<article class="public-need-card need-card" data-category="${escapeHtml(categoryFilter)}"${hidden ? " hidden" : ""}>
            <div class="public-need-heading"><h3>${escapeHtml(item.name)}</h3><span class="public-need-status ${statusClass}">${label}</span></div>
            <p class="public-need-category">${escapeHtml(item.category)} · Current community need</p>
            <dl class="public-need-breakdown"><div><dt>Received</dt><dd>${stock.toLocaleString("en-PH")} ${escapeHtml(item.unit)}</dd></div><div><dt>Target</dt><dd>${target.toLocaleString("en-PH")} ${escapeHtml(item.unit)}</dd></div><div><dt>Remaining</dt><dd>${Math.max(target - stock, 0).toLocaleString("en-PH")} ${escapeHtml(item.unit)}</dd></div></dl>
            <progress max="100" value="${percentage}" aria-label="${escapeHtml(item.name)} need progress">${percentage}%</progress>
            <span class="public-need-progress">${fulfilled ? "Need fulfilled" : `${(target - stock).toLocaleString("en-PH")} ${escapeHtml(item.unit)} still needed`} · Updated ${escapeHtml(lastUpdated)}</span>
            ${fulfilled ? "" : '<a class="btn btn-primary need-donate-link" href="contact.html">Coordinate Donation →</a>'}
        </article>`;
      })
      .join("") ||
    `<div class="empty-table public-empty-state" role="status"><strong>${selectedCategory ? "No requests in this category" : "No open donation requests"}</strong><p>${selectedCategory ? `There are no published requests for ${escapeHtml(selectedCategory)}. Select it again to see all categories.` : "Check KBK’s updates for new requests and other ways to help."}</p><a class="btn btn-outline" href="updates.html">View KBK Updates</a></div>`;
}

function publicNeedUpdatedLabel(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "when published";
  return date.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
}

function renderHomeNeedProgress() {
  const container = document.getElementById("homeNeedProgress");
  if (!container) return;
  const needs = getInventory()
    .filter(
      (item) =>
        item.showPublicNeed === true &&
        Number.isFinite(Number(item.targetQuantity)) &&
        Number(item.targetQuantity) > 0,
    )
    .sort((a, b) => Number(b.urgent === true) - Number(a.urgent === true))
    .slice(0, 3);
  container.innerHTML =
    needs
      .map((item) => {
        const received = Math.max(0, Number(item.quantity) || 0);
        const target = Number(item.targetQuantity);
        const percentage = Math.min((received / target) * 100, 100);
        const remaining = Math.max(target - received, 0);
        return `<article class="home-need-progress-card">
          <div><span class="home-need-category">${escapeHtml(item.category || "Community need")}</span><span class="home-need-urgency${item.urgent === true ? " is-urgent" : ""}">${item.urgent === true ? "Urgent" : "Open"}</span></div>
          <h3>${escapeHtml(item.name)}</h3>
          <div class="home-need-figures"><strong>${received.toLocaleString("en-PH")}</strong><span>of ${target.toLocaleString("en-PH")} ${escapeHtml(item.unit)}</span></div>
          <progress max="100" value="${percentage}" aria-label="${escapeHtml(item.name)} progress">${percentage}%</progress>
          <p>${remaining ? `${remaining.toLocaleString("en-PH")} ${escapeHtml(item.unit)} still needed` : "Need fulfilled"}</p>
        </article>`;
      })
      .join("") ||
    '<div class="home-need-empty"><p>No verified donation needs are listed yet.</p><a class="public-text-link" href="updates.html">Check Updates</a></div>';
  container.setAttribute("aria-busy", "false");
}

function renderHomeLatestUpdate() {
  const container = document.getElementById("publicHomeLatest");
  if (!container) return;
  const latestDistribution = getDistributions()
    .filter((item) => ["distributed", "completed"].includes(String(item.status).toLowerCase()))
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")))[0];
  const nextDistribution = getDistributions()
    .filter((item) => String(item.status).toLowerCase() === "planned")
    .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")))[0];
  const item = latestDistribution || nextDistribution;
  if (!item) {
    container.innerHTML = "<p>Updates from KBK will appear here as community activities are recorded.</p>";
    return;
  }
  const isUpcoming = item === nextDistribution && !latestDistribution;
  container.innerHTML = `<span>${isUpcoming ? "Coming up" : "Community update"}</span><h3>${isUpcoming ? "Upcoming distribution" : "Distribution update"}</h3><p>${escapeHtml(item.category || "Community support")} ${item.date ? `· ${escapeHtml(formatDate(item.date))}` : ""}</p>`;
}

function publicDonorDisplayName(donation) {
  if (donation.publicRecognition !== true || donation.anonymous === true) return "Anonymous Donor";
  const parts = String(donation.donor || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length < 2) return "Anonymous Donor";
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

function renderPublicDonationList(donations) {
  const body = document.getElementById("publicDonationListBody");
  if (!body) return;
  const approved = donations
    .filter((donation) =>
      ["verified", "allocated", "distributed", "completed"].includes(
        normalizeDonationStatus(donation.status),
      ),
    )
    .sort(
      (a, b) =>
        String(b.date || "").localeCompare(String(a.date || "")) || Number(b.id) - Number(a.id),
    );
  setText(
    "publicDonationListDescription",
    `${approved.length} approved ${approved.length === 1 ? "donation" : "donations"}`,
  );
  body.innerHTML =
    approved
      .map((donation) => {
        const status = normalizeDonationStatus(donation.status);
        const donationDetails =
          donation.type === "cash"
            ? peso(donation.amount)
            : escapeHtml(formatInKindDonation(donation));
        const statusLabel = status.charAt(0).toUpperCase() + status.slice(1);
        return `<tr>
            <td>${escapeHtml(donationReference(donation.id))}</td>
            <td>${escapeHtml(publicDonorDisplayName(donation))}</td>
            <td>${escapeHtml(donation.date ? formatDate(donation.date) : "Not recorded")}</td>
            <td>${donationDetails}</td>
            <td>${escapeHtml(donation.category || "Community support")}</td>
            <td><span class="badge badge-success">${escapeHtml(statusLabel)}</span></td>
        </tr>`;
      })
      .join("") ||
    '<tr><td colspan="6" class="empty-table">Approved donations will appear here after KBK reviews them.</td></tr>';
}

function renderPublicDonorRecognition(donations) {
  const container = document.getElementById("publicDonorRecognition");
  if (!container) return;
  const verified = donations
    .filter((donation) =>
      ["verified", "allocated", "distributed", "completed"].includes(
        String(donation.status).toLowerCase(),
      ),
    )
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  container.innerHTML =
    verified
      .map((donation) => {
        const contribution =
          donation.type === "cash"
            ? peso(donation.amount)
            : escapeHtml(formatInKindDonation(donation));
        return `<article class="donor-recognition-card">
            <div class="recognition-person">
                <span class="recognition-avatar" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 20c.5-4 3-6 7.5-6s7 2 7.5 6"/></svg></span>
                <span class="recognition-person-copy"><strong class="recognition-name">${escapeHtml(publicDonorDisplayName(donation))}</strong><small>Verified community supporter</small></span>
            </div>
            <div class="recognition-contribution${donation.type === "cash" ? " is-cash" : ""}">
                <span class="recognition-contribution-icon" aria-hidden="true"><svg viewBox="0 0 24 24">${
                  donation.type === "cash"
                    ? '<path d="M12 3v18m4-14.5c-.8-1-2-1.5-4-1.5-2.2 0-3.5 1.1-3.5 2.7S10 10 12 10.5s3.5 1.4 3.5 3-1.3 2.8-3.5 2.8c-1.8 0-3.3-.6-4.2-1.7"/>'
                    : '<path d="M3 9h18v12H3zM2 5h20v4H2zM12 5v16m0-16c-3.5 0-5-1-5-2.5S8 .5 9.5 2 12 5 12 5Zm0 0c3.5 0 5-1 5-2.5S16 .5 14.5 2 12 5 12 5Z"/>'
                }</svg></span>
                <strong>${contribution}</strong>
            </div>
        </article>`;
      })
      .join("") ||
    '<p class="empty-table">Verified contributions will appear here after review.</p>';
}

function renderPublicProjects() {
  const container = document.getElementById("publicProjectCards");
  if (!container) return;
  const activeCampaignsOnly = new URLSearchParams(location.search).get("status") === "active";
  const verifiedDonations = getDonations().filter((donation) =>
    ["verified", "allocated", "distributed", "completed"].includes(
      normalizeDonationStatus(donation.status),
    ),
  );
  const projects = getProjects().filter((project) => {
    const status = String(project.status).toLowerCase();
    return activeCampaignsOnly
      ? status === "active"
      : ["active", "planned", "completed"].includes(status);
  });
  if (!activeCampaignsOnly) {
    const proposedProjects = [
      {
        name: "Community Feeding Project",
        status: "Proposed",
        description: "A proposed effort to prepare and share meals with local families in coordination with Alitagtag LGUs.",
        imageUrl: "../photo.png/community-feeding-project.jpg",
        imageAlt: "Children gathered around a table with plates and cups",
      },
      {
        name: "Community Planting Project",
        status: "Proposed",
        description: "A proposed volunteer project to plant seedlings and care for shared green spaces in Alitagtag.",
        imageUrl: "../photo.png/community-planting-project.jpg",
        imageAlt: "People tending vegetables in raised garden beds",
      },
    ];
    const existingNames = new Set(getProjects().map((project) => String(project.name).trim().toLowerCase()));
    projects.push(...proposedProjects.filter((project) => !existingNames.has(project.name.toLowerCase())));
  }
  setText("publicProjectsHeading", activeCampaignsOnly ? "Active Campaigns" : "Projects");
  setText(
    "publicProjectsDescription",
    activeCampaignsOnly
      ? "Campaigns currently marked active by KBK."
      : "Explore active, planned, and completed projects, along with proposed community activities.",
  );
  container.innerHTML =
    projects
      .map(
        (project) => `
        <article class="impact-card">
            ${projectImageMarkup(project)}
            <span class="badge ${String(project.status).toLowerCase() === "active" ? "badge-success" : "badge-pending"}">${escapeHtml(project.status)}</span>
            <h3>${escapeHtml(project.name)}</h3>
            <p>${escapeHtml(project.description || "Community project or activity.")}</p>
            ${String(project.status).toLowerCase() === "active" ? publicCampaignProgressMarkup(project, verifiedDonations) : ""}
        </article>
    `,
      )
      .join("") ||
    '<p class="empty-table">No public projects or activities are currently listed.</p>';
  const fallbackImage = new URL("../photo.png/hero-projects.jpg", window.location.href).href;
  for (const image of container.querySelectorAll(".public-card-image")) {
    image.addEventListener("error", () => {
      if (image.src !== fallbackImage) image.src = fallbackImage;
    }, { once: true });
  }
}

function projectImageMarkup(project) {
  const isFoodPackCampaign =
    String(project.name).trim().toLowerCase() === "community food pack campaign";
  const fallback = new URL(
    isFoodPackCampaign
      ? "../photo.png/community-food-pack-campaign.webp"
      : "../photo.png/hero-projects.jpg",
    window.location.href,
  );
  let url = fallback;
  try {
    const imageUrl = String(project.imageUrl || "").trim();
    if (imageUrl) {
      const candidate = new URL(imageUrl, window.location.href);
      const localImage = candidate.origin === fallback.origin && candidate.protocol === fallback.protocol;
      if (localImage || candidate.protocol === "https:") url = candidate;
    }
  } catch {
    // Keep the default illustration if a saved image URL cannot be parsed.
  }
  const alt = url.href === fallback.href
    ? (isFoodPackCampaign ? "Illustrative collage of people handing out food packs" : "")
    : (project.imageAlt || "");
  return `<img class="public-card-image" src="${escapeHtml(url.href)}" alt="${escapeHtml(alt)}" loading="lazy">`;
}

function renderPublicNews() {
  const container = document.getElementById("publicNewsList");
  if (!container) return;
  const today = new Date().toISOString().slice(0, 10);
  const plannedDistributions = getDistributions()
    .filter(
      (item) => String(item.status).toLowerCase() === "planned" && String(item.date || "") >= today,
    )
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const completedProjects = getProjects().filter(
    (project) => String(project.status).toLowerCase() === "completed",
  );
  const completedDistributions = getDistributions()
    .filter((item) => ["distributed", "completed"].includes(String(item.status).toLowerCase()))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 5);
  const announcements = [
    ...plannedDistributions.map((item) => ({
      title: "Upcoming Distribution",
      label: "Coming up",
      kind: "upcoming",
      detail: `${item.category || "Community support"} — ${formatDate(item.date)}`,
    })),
    ...completedProjects.map((project) => ({
      title: "Completed Project",
      label: "Milestone",
      kind: "project",
      detail: project.name,
    })),
    ...completedDistributions.map((item) => ({
      title: "Distribution Update",
      label: "Community update",
      kind: "distribution",
      detail: `${item.category || "Community support"} completed on ${formatDate(item.date)}`,
    })),
  ];
  container.innerHTML =
    announcements
      .map(
        (item) => `
        <article class="impact-card update-card update-card-${item.kind}">
            <span class="update-card-icon" aria-hidden="true"><svg viewBox="0 0 24 24">${
              item.kind === "upcoming"
                ? '<rect x="3.5" y="5" width="17" height="16" rx="2"/><path d="M7.5 3v4m9-4v4M3.5 10h17m-12 4 2.2 2.2 4.8-5"/>'
                : item.kind === "project"
                  ? '<path d="M5 21V4m0 1c5-3 9 3 14 0v10c-5 3-9-3-14 0"/><path d="m9 10 2 2 4-4"/>'
                  : '<path d="m3 8 9-5 9 5-9 5-9-5Zm0 0v9l9 5 9-5V8m-9 5v9"/><path d="m8 11 2 2 5-5"/>'
            }</svg></span>
            <span class="update-card-label">${escapeHtml(item.label)}</span>
            <h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.detail)}</p>
        </article>
    `,
      )
      .join("");
}

function renderPublicImpact(donations) {
  const container = document.getElementById("publicImpactCards");
  if (!container) return;
  const projects = getProjects();
  const distributions = getDistributions().filter((distribution) =>
    ["distributed", "completed"].includes(String(distribution.status).toLowerCase()),
  );
  const cards = projects
    .map((project) => {
      const projectDonations = donations.filter(
        (donation) => Number(donation.projectId) === Number(project.id),
      );
      const projectDistributions = distributions.filter(
        (distribution) => Number(distribution.projectId) === Number(project.id),
      );
      if (!projectDonations.length && !projectDistributions.length)
        return "";

      const donatedCash = projectDonations
        .filter((donation) => donation.type === "cash")
        .reduce((sum, donation) => sum + Number(donation.amount || 0), 0);
      const outcomes = projectDistributions
        .map((distribution) => {
          const quantity = publicDistributionQuantity(distribution.quantity);
          return `<li>${escapeHtml(publicDistributionCategory(distribution))}${quantity ? ` — ${escapeHtml(quantity)}` : ""}</li>`;
        })
        .join("");

      return `<article class="impact-card">
            <h3>${escapeHtml(project.name)}</h3>
            <ol class="impact-flow">
                <li><strong>${peso(donatedCash)}</strong><span>linked cash donations</span></li>
                <li><strong>${projectDistributions.length}</strong><span>recorded distributions</span>${outcomes ? `<ul class="impact-outcomes">${outcomes}</ul>` : '<span class="muted-text">No distribution outcomes recorded yet.</span>'}</li>
            </ol>
        </article>`;
    })
    .filter(Boolean);
  container.innerHTML =
    cards.join("") ||
    '<p class="empty-table">Project-linked impact will appear when donations or completed distributions are recorded.</p>';
}

function renderPublicDistributions() {
  const container = document.getElementById("publicDistributionRecords");
  if (!container) return;
  const beneficiaries = new Set(
    getBeneficiaries()
      .filter((beneficiary) => beneficiary.id != null)
      .map((beneficiary) => String(beneficiary.id)),
  );
  const distributions = getDistributions().filter(
    (distribution) =>
      ["distributed", "completed"].includes(String(distribution.status).toLowerCase()) &&
      /^\d{4}-\d{2}/.test(String(distribution.date || "")),
  );
  const months = new Map();
  distributions.forEach((distribution) => {
    const month = String(distribution.date).slice(0, 7);
    if (!months.has(month)) months.set(month, { items: new Map(), beneficiaries: new Set() });
    const summary = months.get(month);
    const name = publicDistributionCategory(distribution);
    if (!summary.items.has(name)) summary.items.set(name, []);
    const quantity = publicDistributionQuantity(distribution.quantity);
    if (quantity) summary.items.get(name).push(quantity);
    if (
      distribution.beneficiaryId != null &&
      beneficiaries.has(String(distribution.beneficiaryId))
    ) {
      summary.beneficiaries.add(String(distribution.beneficiaryId));
    }
  });
  const cards = [...months.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([month, summary]) => {
      const monthDate = new Date(`${month}-01T00:00:00`);
      const monthLabel = monthDate.toLocaleDateString("en-PH", { month: "long", year: "numeric" });
      const items = [...summary.items.entries()]
        .map(
          ([name, quantities]) =>
            `<li><span>${escapeHtml(name)}</span><strong>${quantities.length ? escapeHtml([...new Set(quantities)].join(", ")) : "Recorded"}</strong></li>`,
        )
        .join("");
      return `<article class="public-distribution-card">
            <h3>${escapeHtml(monthLabel)} Distribution</h3>
            <p>${summary.beneficiaries.size} ${summary.beneficiaries.size === 1 ? "beneficiary" : "beneficiaries"} assisted</p>
            <ul>${items}</ul>
        </article>`;
    });
  container.innerHTML =
    cards.join("") ||
    '<p class="empty-table">No completed distributions have been recorded yet.</p>';
}

function publicDistributionCategory(distribution) {
  return PUBLIC_DISTRIBUTION_CATEGORIES.includes(distribution.category)
    ? distribution.category
    : "Community assistance";
}

function publicDistributionQuantity(value) {
  const match = String(value || "")
    .trim()
    .match(/^(\d+(?:[.,]\d+)?)\s*([a-z]*)$/i);
  if (!match) return "";
  const unit = match[2].toLowerCase();
  const allowedUnits = [
    "pack",
    "packs",
    "set",
    "sets",
    "kit",
    "kits",
    "box",
    "boxes",
    "piece",
    "pieces",
    "pc",
    "pcs",
    "bag",
    "bags",
    "meal",
    "meals",
    "item",
    "items",
    "unit",
    "units",
    "bottle",
    "bottles",
  ];
  if (unit && !allowedUnits.includes(unit)) return "";
  return `${match[1]}${unit ? ` ${unit}` : ""}`;
}

function handlePublicAssistanceSubmit(event) {
  void submitPublicAssistanceRequest(event);
}

async function submitPublicAssistanceRequest(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const message = form.querySelector(".request-form-message");
  const submitButton = form.querySelector('button[type="submit"]');
  const contactInput = form.querySelector("#requestContact");
  const contact = contactInput.value.trim();
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const phonePattern = /^\+?[\d\s().-]{7,20}$/;
  const phoneDigits = contact.replace(/\D/g, "");
  contactInput.setCustomValidity(
    emailPattern.test(contact) ||
      (phonePattern.test(contact) && phoneDigits.length >= 7 && phoneDigits.length <= 15)
      ? ""
      : "Enter a valid email address or phone number.",
  );
  const representativeInput = form.querySelector("#representativeName");
  const officeInput = form.querySelector("#requestName");
  const quantityInput = form.querySelector("#requestQuantity");
  representativeInput.setCustomValidity((representativeInput.value.trim().match(/\p{L}/gu) || []).length >= 2 ? "" : "Enter the representative's name using at least two letters.");
  officeInput.setCustomValidity((officeInput.value.trim().match(/\p{L}/gu) || []).length >= 2 ? "" : "Enter a valid LGU office or department.");
  const quantity = quantityInput.value.trim();
  const quantityMatch = quantity.match(/^(\d+(?:\.\d+)?)(?:\s*[\p{L}][\p{L}\s.-]*)?$/u);
  quantityInput.setCustomValidity(quantityMatch && Number(quantityMatch[1]) > 0 ? "" : "Enter a quantity greater than zero, for example 20 packs or 10 kg.");
  message.dataset.error = "false";
  if (!form.reportValidity()) return;

  const representative = form.querySelector("#representativeName").value.trim();
  const itemChoice = form.querySelector("#requestItemChoice");
  const specificItem = itemChoice && itemChoice.value !== "__other__"
    ? itemChoice.value.trim() : form.querySelector("#requestSpecificItem").value.trim();
  const details = form.querySelector("#requestDescription").value.trim();
  const category = form.closest("#categoryAssistancePanel") ? selectedCategory : null;
  const description = `Representative: ${representative}\n${category ? `Selected program: ${category}\n` : ""}Requested item or assistance: ${specificItem}\n${details}`;
  if (!representative || !specificItem || details.length < 10 || description.length > 1500) {
    message.dataset.error = "true";
    message.textContent = !representative ? "Enter the representative’s full name." :
      !specificItem ? "Enter the specific item or assistance needed." :
      details.length < 10 ? "Describe the request in at least 10 characters." :
      `Shorten the request by ${description.length - 1500} characters to include the representative and requested item.`;
    return;
  }
  const request = {
    name: form.querySelector("#requestName").value.trim(),
    lguAttestation: form.querySelector("#requestLguEligibility").checked,
    contact,
    type: form.querySelector("#requestType").value,
    description,
    quantity: form.querySelector("#requestQuantity").value.trim(),
  };
  if (
    !request.name ||
    !request.type ||
    !request.description ||
    !form.querySelector("#requestLguEligibility").checked
  ) {
    message.dataset.error = "true";
    message.textContent =
      "Complete the required fields and confirm you are submitting for a Alitagtag LGU before submitting.";
    return;
  }

  if (!supabaseClient || supabaseInitializationError) {
    message.dataset.error = "true";
    message.textContent =
      "Online request submission is not available right now. Please contact KBK by email or try again later.";
    return;
  }
  const turnstileToken = getPublicSubmissionToken(form);
  if (!turnstileToken) {
    message.dataset.error = "true";
    message.textContent = "Complete the security check before submitting.";
    return;
  }

  submitButton.disabled = true;
  form.setAttribute("aria-busy", "true");
  message.textContent = "Submitting your request securely…";
  try {
    const donorClient = window.supabase.createClient(window.KBK_SUPABASE_CONFIG.url, window.KBK_SUPABASE_CONFIG.anonKey, { auth: { storageKey: "kbk-donor-auth", detectSessionInUrl: false } });
    const { data: donorSession, error: donorSessionError } = await donorClient.auth.getSession();
    if (donorSessionError) throw new Error("Unable to check your account. Please sign in again or try later.");
    const donorToken = donorSession?.session?.access_token;
    const { error } = await supabaseClient.functions.invoke("public-submit", {
      ...(donorToken ? { headers: { Authorization: `Bearer ${donorToken}` } } : {}),
      body: {
        type: "assistance",
        account_required: Boolean(donorToken),
        token: turnstileToken,
        request: {
          requester_name: request.name || null,
          lgu_attestation: request.lguAttestation,
          contact: request.contact,
          assistance_type: request.type,
          description: request.description,
          quantity: request.quantity || null,
        },
      },
    });
    if (error)
      throw new Error(
        await getPublicSubmissionError(
          error,
          "We could not save your request. Please try again later.",
        ),
      );
    form.reset();
    if (category) updateCategoryAssistanceForm(category);
    else updateStandaloneAssistanceItems("");
    message.dataset.error = "false";
    message.textContent =
      "Your request was sent to KBK. An administrator will review it; contact KBK directly if you need urgent help.";
  } catch (error) {
    console.error("Unable to submit assistance request.", error);
    message.dataset.error = "true";
    message.textContent = error.message;
  } finally {
    resetPublicSubmissionChallenge(form);
    form.removeAttribute("aria-busy");
  }
}

function renderAssistanceRequests() {
  renderAdminNotifications();
  const tbody = document.getElementById("assistanceRequestTableBody");
  if (!tbody) return;
  const canReview = getUserRole() !== "staff";
  if (!canReview) {
    tbody.innerHTML =
      '<tr><td colspan="7" class="empty-table">Only active administrators can view assistance request details.</td></tr>';
    return;
  }
  if (remoteAssistanceRequests === null) {
    tbody.innerHTML =
      '<tr><td colspan="7" class="empty-table">The shared request inbox could not be loaded. Check the status message above and try again after correcting the issue.</td></tr>';
    return;
  }
  const allRequests = (remoteAssistanceRequests || [])
    .slice()
    .sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)));
  const requestFilter = document.getElementById("assistanceRequestFilter")?.value || "all";
  const requestQuery = (document.getElementById("assistanceRequestSearch")?.value || "")
    .trim()
    .toLocaleLowerCase();
  const requests = allRequests.filter((request) => {
    const matchesStatus = requestFilter === "all" || request.status === requestFilter;
    const searchable = [
      request.name,
      request.contact,
      request.type,
      request.quantity,
      request.description,
    ]
      .join(" ")
      .toLocaleLowerCase();
    return matchesStatus && (!requestQuery || searchable.includes(requestQuery));
  });
  const requestCounts = ["Pending", "Approved", "Declined"]
    .map(
      (status) => `${status}: ${allRequests.filter((request) => request.status === status).length}`,
    )
    .join(" · ");
  const requestStatus = document.getElementById("assistanceRequestStatus");
  if (requestStatus)
    requestStatus.textContent = `${requests.length} shown of ${allRequests.length} assistance requests · ${requestCounts}`;
  tbody.innerHTML =
    requests
      .map((request) => {
        const submitted = request.submittedAt
          ? new Date(request.submittedAt).toLocaleString("en-PH")
          : "—";
        const actions = canReview
          ? `<div class="request-review-cell"><span class="badge badge-pending">${escapeHtml(request.status || "Pending")}</span><div class="action-group request-review-buttons">${request.status === "Pending" ? `<button class="btn btn-primary btn-xs" type="button" data-request-action="Approved" data-request-id="${Number(request.id)}">Approve</button><button class="btn btn-outline btn-xs" type="button" data-request-action="Declined" data-request-id="${Number(request.id)}">Decline</button>` : ""}<button class="btn btn-outline btn-xs" type="button" data-request-edit="${Number(request.id)}">Edit</button><button class="btn btn-danger btn-xs" type="button" data-request-delete="${Number(request.id)}">Delete</button></div>${renderReplyLink(request.contact, `KBK assistance request ${request.id}`)}</div>`
          : `<div class="request-review-cell"><span class="badge badge-pending">${escapeHtml(request.status || "Pending")}</span></div>`;
        return `<tr>
            <td>${escapeHtml(submitted)}</td>
            <td>${escapeHtml(request.name || "Not provided")}</td>
            <td>${escapeHtml(request.contact)}</td>
            <td>${escapeHtml(request.type)}</td>
            <td>${escapeHtml(request.quantity || "—")}</td>
            <td>${escapeHtml(request.description)}</td>
            <td>${actions}</td>
        </tr>`;
      })
      .join("") ||
    '<tr><td colspan="7" class="empty-table">No assistance requests have been submitted.</td></tr>';
  tbody.querySelectorAll("[data-request-action]").forEach((button) => {
    button.addEventListener("click", () =>
      updateAssistanceRequest(Number(button.dataset.requestId), button.dataset.requestAction),
    );
  });
  tbody.querySelectorAll("[data-request-edit]").forEach((button) =>
    button.addEventListener("click", () => {
      if (!canReview) return;
      const request = remoteAssistanceRequests?.find(
        (item) => Number(item.id) === Number(button.dataset.requestEdit),
      );
      if (!request) return;
      const updated = promptRecordUpdate(request, [
        { key: "name", label: "Requester name" },
        { key: "contact", label: "Contact information", required: true },
        { key: "type", label: "Assistance type", required: true },
        { key: "quantity", label: "Quantity" },
        { key: "description", label: "Description", required: true },
      ]);
      if (!updated) return;
      void updateRemoteAssistanceRequest(
        request,
        {
          requester_name: updated.name || null,
          contact: updated.contact,
          assistance_type: updated.type,
          quantity: updated.quantity || null,
          description: updated.description,
        },
        `Updated assistance request from ${updated.name || "requester"}`,
      );
    }),
  );
  tbody.querySelectorAll("[data-request-delete]").forEach((button) =>
    button.addEventListener("click", () => {
      if (!canReview) return;
      const request = remoteAssistanceRequests?.find(
        (item) => Number(item.id) === Number(button.dataset.requestDelete),
      );
      if (
        !request ||
        !window.confirm(`Delete the assistance request from ${request.name || "this requester"}?`)
      )
        return;
      void deleteRemoteAssistanceRequest(request);
    }),
  );
}

async function updateRemoteAssistanceRequest(request, changes, activityMessage) {
  try {
    const { data, error } = await supabaseClient
      .from("kbk_assistance_requests")
      .update(changes)
      .eq("id", request.id)
      .select(
        "id,requester_name,contact,assistance_type,quantity,description,status,submitted_at,reviewed_at",
      )
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data)
      throw new Error(
        "This request could not be found or you no longer have permission to update it.",
      );
    Object.assign(request, {
      name: data.requester_name || "",
      contact: data.contact,
      type: data.assistance_type,
      quantity: data.quantity || "",
      description: data.description,
      status: data.status,
      submittedAt: data.submitted_at,
      reviewedAt: data.reviewed_at,
    });
    logActivity(activityMessage);
    renderAssistanceRequests();
  } catch (error) {
    console.error("Unable to update assistance request.", error);
    window.alert(`Unable to update this request in Supabase: ${error.message}`);
  }
}

async function deleteRemoteAssistanceRequest(request) {
  try {
    const { error } = await supabaseClient
      .from("kbk_assistance_requests")
      .delete()
      .eq("id", request.id);
    if (error) throw new Error(error.message);
    remoteAssistanceRequests = remoteAssistanceRequests.filter((item) => item.id !== request.id);
    logActivity(`Deleted assistance request ${request.id}`);
    renderAssistanceRequests();
  } catch (error) {
    console.error("Unable to delete assistance request.", error);
    window.alert(`Unable to delete this request from Supabase: ${error.message}`);
  }
}

function handlePublicFeedbackSubmit(event) {
  void submitPublicFeedback(event);
}

async function submitPublicFeedback(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const status = document.getElementById("feedbackFormMessage");
  const submitButton = form.querySelector('button[type="submit"]');
  const contactInput = document.getElementById("feedbackContact");
  const contact = contactInput.value.trim();
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const phonePattern = /^\+?[\d\s().-]{7,20}$/;
  const phoneDigits = contact.replace(/\D/g, "");
  contactInput.setCustomValidity(
    emailPattern.test(contact) ||
      (phonePattern.test(contact) && phoneDigits.length >= 7 && phoneDigits.length <= 15)
      ? ""
      : "Enter a valid email address or phone number.",
  );
  const subjectChoice = document.getElementById("feedbackSubject");
  const otherSubject = document.getElementById("feedbackOtherSubject");
  const feedbackMessage = document.getElementById("feedbackMessage");
  if (otherSubject) otherSubject.setCustomValidity(subjectChoice.value === "__other__" && otherSubject.value.trim().length < 3 ? "Enter a subject of at least 3 characters." : "");
  feedbackMessage.setCustomValidity(feedbackMessage.value.trim().length >= 10 ? "" : "Enter a message of at least 10 characters.");
  status.dataset.error = "false";
  if (!form.reportValidity()) return;

  const entry = {
    name: document.getElementById("feedbackName").value.trim(),
    contact,
    subject: subjectChoice.value === "__other__" ? otherSubject.value.trim() : subjectChoice.value.trim(),
    message: document.getElementById("feedbackMessage").value.trim(),
  };
  if (
    !entry.contact ||
    !entry.subject ||
    entry.subject.length > 160 ||
    entry.message.length < 10 ||
    entry.message.length > 2000
  ) {
    status.dataset.error = "true";
    status.textContent =
      "Enter a valid contact method, a subject, and a message between 10 and 2,000 characters.";
    return;
  }
  if (!supabaseClient || supabaseInitializationError) {
    status.dataset.error = "true";
    status.textContent = `Online message delivery is not available. Please email KBK directly at ${KBK_CONTACT_EMAIL}.`;
    return;
  }
  const turnstileToken = getPublicSubmissionToken(form);
  if (!turnstileToken) {
    status.dataset.error = "true";
    status.textContent = "Complete the security check before sending your message.";
    return;
  }

  submitButton.disabled = true;
  form.setAttribute("aria-busy", "true");
  status.textContent = "Sending your message securely…";
  try {
    const { error } = await supabaseClient.functions.invoke("public-submit", {
      body: {
        type: "feedback",
        token: turnstileToken,
        request: {
          requester_name: entry.name || null,
          contact: entry.contact,
          subject: entry.subject,
          message: entry.message,
        },
      },
    });
    if (error)
      throw new Error(
        await getPublicSubmissionError(
          error,
          "We could not save your message. Please try again later.",
        ),
      );
    form.reset();
    if (otherSubject) { otherSubject.required = false; document.getElementById("feedbackOtherSubjectGroup").hidden = true; }
    status.dataset.error = "false";
    status.textContent = "Your message was saved in KBK’s shared admin inbox.";
  } catch (error) {
    console.error("Unable to send public feedback.", error);
    status.dataset.error = "true";
    status.textContent = `${error.message} If you need help, email KBK at ${KBK_CONTACT_EMAIL}.`;
  } finally {
    resetPublicSubmissionChallenge(form);
    form.removeAttribute("aria-busy");
  }
}

function getPublicSubmissionToken(form) {
  return form.querySelector('input[name="cf-turnstile-response"]')?.value || "";
}

async function getPublicSubmissionError(error, fallback) {
  try {
    const response = error?.context?.clone?.();
    if (response) {
      const body = await response.json();
      if (typeof body?.error === "string") return body.error;
    }
  } catch {
    // Use a safe generic message when the function response is not readable.
  }
  return fallback;
}

function resetPublicSubmissionChallenge(form) {
  const widgetId = turnstileWidgets.get(form.id);
  if (widgetId && window.turnstile) window.turnstile.reset(widgetId);
  const submitButton = form.querySelector('button[type="submit"]');
  if (submitButton) submitButton.disabled = true;
}

async function initializePublicSubmissionProtection() {
  const forms = ["publicAssistanceForm", "publicFeedbackForm"]
    .map((id) => document.getElementById(id))
    .filter(Boolean);
  if (!forms.length) return;
  const siteKey = window.KBK_SUPABASE_CONFIG?.turnstileSiteKey;
  const hasUsableSiteKey =
    typeof siteKey === "string" && siteKey.trim() && !siteKey.includes("YOUR_");
  for (const form of forms) {
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
  }
  if (!hasUsableSiteKey) {
    forms.forEach((form) => {
      const message = form.querySelector(".request-form-message");
      if (message) {
        message.dataset.error = "true";
        message.textContent =
          "Online submissions are temporarily unavailable while KBK configures its security check. Please contact KBK directly.";
      }
    });
    return;
  }
  try {
    if (!turnstileScriptPromise) {
      turnstileScriptPromise = loadScript(
        "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
      );
    }
    await turnstileScriptPromise;
    for (const form of forms) {
      const container = document.createElement("div");
      container.className = "public-turnstile-widget";
      const button = form.querySelector('button[type="submit"]');
      form.insertBefore(container, button);
      const widgetId = window.turnstile.render(container, {
        sitekey: siteKey,
        callback: () => {
          if (button) button.disabled = false;
        },
        "expired-callback": () => {
          if (button) button.disabled = true;
        },
        "error-callback": () => {
          if (button) button.disabled = true;
          const message = form.querySelector(".request-form-message");
          if (message) {
            message.dataset.error = "true";
            message.textContent =
              "The security check could not load. Refresh the page and try again.";
          }
        },
      });
      turnstileWidgets.set(form.id, widgetId);
    }
  } catch (error) {
    console.error("Unable to initialize public form security checks.", error);
    forms.forEach((form) => {
      const message = form.querySelector(".request-form-message");
      if (message) {
        message.dataset.error = "true";
        message.textContent =
          "The security check could not load. Refresh the page or contact KBK directly.";
      }
    });
  }
}

function renderPublicFeedback() {
  renderAdminNotifications();
  const tbody = document.getElementById("publicFeedbackTableBody");
  if (!tbody) return;
  if (getUserRole() !== "admin") {
    tbody.innerHTML =
      '<tr><td colspan="6" class="empty-table">Only active administrators can view contact messages.</td></tr>';
    return;
  }
  if (remoteFeedbackMessages === null) {
    tbody.innerHTML =
      '<tr><td colspan="6" class="empty-table">The shared contact inbox could not be loaded. Check the status message above and confirm the latest database setup has been applied.</td></tr>';
    return;
  }
  const allRows = remoteFeedbackMessages
    .slice()
    .sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)));
  const feedbackFilter = document.getElementById("publicFeedbackFilter")?.value || "all";
  const feedbackQuery = (document.getElementById("publicFeedbackSearch")?.value || "")
    .trim()
    .toLocaleLowerCase();
  const rows = allRows.filter((item) => {
    const matchesStatus = feedbackFilter === "all" || item.status === feedbackFilter;
    const searchable = [item.name, item.contact, item.subject, item.message]
      .join(" ")
      .toLocaleLowerCase();
    return matchesStatus && (!feedbackQuery || searchable.includes(feedbackQuery));
  });
  const feedbackCounts = ["New", "Replied", "Resolved"]
    .map((status) => `${status}: ${allRows.filter((item) => item.status === status).length}`)
    .join(" · ");
  const feedbackStatus = document.getElementById("publicFeedbackStatus");
  if (feedbackStatus)
    feedbackStatus.textContent = `${rows.length} shown of ${allRows.length} contact messages · ${feedbackCounts}`;
  tbody.innerHTML =
    rows
      .map(
        (item) => `<tr>
        <td>${escapeHtml(item.submittedAt ? new Date(item.submittedAt).toLocaleString("en-PH") : "—")}</td>
        <td>${escapeHtml(item.name || "Not provided")}</td><td>${escapeHtml(item.contact)}</td>
        <td>${escapeHtml(item.subject)}</td><td>${escapeHtml(item.message)}</td>
        <td><div class="action-group feedback-actions">${renderReplyLink(item.contact, `Re: ${item.subject}`)}<select class="form-control" aria-label="Status for ${escapeHtml(item.subject)}" data-feedback-status="${Number(item.id)}"><option ${item.status === "New" ? "selected" : ""}>New</option><option ${item.status === "Replied" ? "selected" : ""}>Replied</option><option ${item.status === "Resolved" ? "selected" : ""}>Resolved</option></select><button class="btn btn-danger btn-xs" type="button" data-feedback-delete="${Number(item.id)}">Delete</button></div></td>
    </tr>`,
      )
      .join("") ||
    '<tr><td colspan="6" class="empty-table">No contact messages have been received.</td></tr>';
  tbody.querySelectorAll("[data-feedback-status]").forEach((select) =>
    select.addEventListener("change", () => {
      void updateRemoteFeedbackMessage(Number(select.dataset.feedbackStatus), {
        status: select.value,
      });
    }),
  );
  tbody.querySelectorAll("[data-feedback-delete]").forEach((button) =>
    button.addEventListener("click", () => {
      const item = remoteFeedbackMessages.find(
        (record) => Number(record.id) === Number(button.dataset.feedbackDelete),
      );
      if (!item || !window.confirm(`Permanently delete the message “${item.subject}”?`)) return;
      void deleteRemoteFeedbackMessage(item);
    }),
  );
}

function renderReplyLink(contact, subject) {
  const value = String(contact || "").trim();
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  if (email) {
    const encodedEmail = value.split("@").map(encodeURIComponent).join("@");
    const href = `mailto:${encodedEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent("Hello,\n\nThank you for contacting KBK. We are following up on your submission.\n\nKBK")}`;
    return `<a class="btn btn-outline btn-xs" href="${escapeHtml(href)}">Reply by email</a>`;
  }
  const digits = value.replace(/\D/g, "");
  if (digits.length >= 7 && digits.length <= 15) {
    const href = `sms:${value.replace(/[^\d+]/g, "")}?body=${encodeURIComponent("Hello, this is KBK following up on your message.")}`;
    return `<a class="btn btn-outline btn-xs" href="${escapeHtml(href)}">Reply by SMS</a>`;
  }
  return "";
}

async function updateRemoteFeedbackMessage(id, changes) {
  try {
    const { data, error } = await supabaseClient
      .from("kbk_public_feedback_messages")
      .update(changes)
      .eq("id", id)
      .select("id,status")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data)
      throw new Error(
        "This message could not be found or you no longer have permission to update it.",
      );
    const item = remoteFeedbackMessages.find((record) => Number(record.id) === Number(id));
    if (item) item.status = data.status;
    logActivity(`Updated public feedback ${id} status to ${data.status}`);
    renderPublicFeedback();
  } catch (error) {
    console.error("Unable to update public feedback status.", error);
    window.alert(`Unable to update the contact message: ${error.message}`);
    renderPublicFeedback();
  }
}

async function deleteRemoteFeedbackMessage(item) {
  try {
    const { error } = await supabaseClient
      .from("kbk_public_feedback_messages")
      .delete()
      .eq("id", item.id);
    if (error) throw new Error(error.message);
    remoteFeedbackMessages = remoteFeedbackMessages.filter((record) => record.id !== item.id);
    logActivity(`Deleted public feedback ${item.id}`);
    renderPublicFeedback();
  } catch (error) {
    console.error("Unable to delete public feedback.", error);
    window.alert(`Unable to delete the contact message: ${error.message}`);
  }
}

function renderInventory() {
  const tbody = document.getElementById("inventoryTableBody");
  if (!tbody) return;
  const items = getInventory();
  tbody.innerHTML =
    items
      .map(
        (item) => `<tr>
        <td>${escapeHtml(item.name)}</td><td>${escapeHtml(item.category)}</td>
        <td><strong>${escapeHtml(item.quantity)}</strong> ${escapeHtml(item.unit)}</td>
        <td>${
          item.showPublicNeed === true && Number(item.targetQuantity) > 0
            ? `<strong>${Number(item.quantity) >= Number(item.targetQuantity) ? "Fully supplied" : item.urgent === true ? "Urgent" : "Published"}</strong><span class="muted-text">${Number(item.quantity)} received of ${escapeHtml(item.targetQuantity)} ${escapeHtml(item.unit)} · Updated ${escapeHtml(publicNeedUpdatedLabel(item.publicUpdatedAt))}</span>`
            : "Not listed"
        }</td>
        <td>${escapeHtml(item.location || "—")}</td>
        <td>${getUserRole() === "staff" ? "View only" : `<div class="action-group"><button class="btn btn-outline btn-xs" type="button" data-inventory-adjust="${Number(item.id)}" data-adjustment="-1" aria-label="Remove one ${escapeHtml(item.name)}">-1</button><button class="btn btn-outline btn-xs" type="button" data-inventory-adjust="${Number(item.id)}" data-adjustment="1" aria-label="Add one ${escapeHtml(item.name)}">+1</button><button class="btn btn-outline btn-xs" type="button" data-inventory-edit="${Number(item.id)}">Edit</button><button class="btn btn-danger btn-xs" type="button" data-inventory-delete="${Number(item.id)}">Delete</button></div>`}</td>
    </tr>`,
      )
      .join("") ||
    '<tr><td colspan="6" class="empty-table">No inventory items have been recorded.</td></tr>';
  tbody.querySelectorAll("[data-inventory-adjust]").forEach((button) =>
    button.addEventListener("click", () => {
      if (getUserRole() === "staff") return;
      const inventory = getInventory();
      const item = inventory.find((record) => record.id === Number(button.dataset.inventoryAdjust));
      if (!item) return;
      const nextQuantity = Number(item.quantity) + Number(button.dataset.adjustment);
      if (nextQuantity < 0) return;
      item.quantity = nextQuantity;
      if (item.showPublicNeed === true) item.publicUpdatedAt = new Date().toISOString();
      try {
        saveStoredList(INVENTORY_KEY, inventory);
      } catch (error) {
        console.error("Unable to update inventory.", error);
        window.alert("Unable to update inventory in browser storage.");
        return;
      }
      logActivity(`Adjusted inventory: ${item.name} (${nextQuantity} ${item.unit})`);
      renderInventory();
      renderPublicNeeds();
    }),
  );
  tbody.querySelectorAll("[data-inventory-edit]").forEach((button) =>
    button.addEventListener("click", () => {
      if (getUserRole() === "staff") return;
      const inventory = getInventory();
      const item = inventory.find((record) => record.id === Number(button.dataset.inventoryEdit));
      if (!item) return;
      const updated = promptRecordUpdate(item, [
        { key: "name", label: "Item name", required: true },
        { key: "category", label: "Category", required: true },
        { key: "quantity", label: "Quantity", type: "number", required: true },
        { key: "unit", label: "Unit", required: true },
        { key: "location", label: "Storage location" },
        {
          key: "targetQuantity",
          label: "Requested quantity for public need (0 to hide)",
          type: "number",
        },
        { key: "showPublicNeed", label: "Show as a public need? Enter yes or no", type: "boolean" },
        { key: "urgent", label: "Mark as urgent while needed? Enter yes or no", type: "boolean" },
      ]);
      if (
        !updated ||
        !Number.isInteger(updated.quantity) ||
        updated.quantity < 0 ||
        !Number.isInteger(updated.targetQuantity) ||
        updated.targetQuantity < 0 ||
        (updated.showPublicNeed && updated.targetQuantity <= 0)
      ) {
        if (updated)
          window.alert(
            "Inventory stock and requested quantities must be valid whole numbers. A public need must have a requested quantity greater than zero.",
          );
        return;
      }
      inventory[inventory.indexOf(item)] = updated;
      if (updated.showPublicNeed === true) updated.publicUpdatedAt = new Date().toISOString();
      try {
        saveStoredList(INVENTORY_KEY, inventory);
      } catch (error) {
        console.error("Unable to edit inventory item.", error);
        window.alert("Unable to save the inventory changes in browser storage.");
        return;
      }
      logActivity(`Updated inventory item: ${updated.name}`);
      renderInventory();
      renderPublicNeeds();
    }),
  );
  tbody.querySelectorAll("[data-inventory-delete]").forEach((button) =>
    button.addEventListener("click", () => {
      if (getUserRole() === "staff") return;
      const inventory = getInventory();
      const item = inventory.find((record) => record.id === Number(button.dataset.inventoryDelete));
      if (!item || !window.confirm(`Delete inventory item ${item.name}?`)) return;
      try {
        saveStoredList(
          INVENTORY_KEY,
          inventory.filter((record) => record.id !== item.id),
        );
      } catch (error) {
        console.error("Unable to delete inventory item.", error);
        window.alert("Unable to delete this inventory item in browser storage.");
        return;
      }
      logActivity(`Deleted inventory item: ${item.name}`);
      renderInventory();
      renderPublicNeeds();
    }),
  );
}

function renderSystemSettings() {
  if (!document.getElementById("settingsRole")) return;
  setText("settingsRole", "Administrator");
  setText("settingsUsername", sessionStorage.getItem(USER_KEY) || "Unknown");
  setText("settingsDonationCount", getDonations().length);
  setText("settingsDonorCount", getDonors().length);
  setText("settingsBeneficiaryCount", getBeneficiaries().length);
  setText("settingsProjectCount", getProjects().length);
  setText("settingsStorageCount", localStorage.length);
}

function handleInventorySubmit(event) {
  event.preventDefault();
  if (getUserRole() === "staff") return;
  const inventory = getInventory();
  const item = {
    id: nextId(inventory),
    name: document.getElementById("inventoryName").value.trim(),
    category: document.getElementById("inventoryCategory").value,
    quantity: Number(document.getElementById("inventoryQuantity").value),
    unit: document.getElementById("inventoryUnit").value.trim(),
    location: document.getElementById("inventoryLocation").value.trim(),
    targetQuantity: Number(document.getElementById("inventoryTargetQuantity").value || 0),
    showPublicNeed: document.getElementById("inventoryPublicNeed").checked,
    urgent: document.getElementById("inventoryUrgent").checked,
    publicUpdatedAt: new Date().toISOString(),
  };
  if (
    !item.name ||
    !item.category ||
    !Number.isInteger(item.quantity) ||
    item.quantity < 0 ||
    !item.unit ||
    !Number.isInteger(item.targetQuantity) ||
    item.targetQuantity < 0 ||
    (item.showPublicNeed && item.targetQuantity <= 0)
  ) {
    window.alert(
      "Enter valid whole-number stock and requested quantities. A public need must have a requested quantity greater than zero.",
    );
    return;
  }
  try {
    inventory.push(item);
    saveStoredList(INVENTORY_KEY, inventory);
  } catch (error) {
    console.error("Unable to save inventory item.", error);
    window.alert("Unable to save this inventory item in browser storage.");
    return;
  }
  logActivity(`Added inventory item: ${item.name}`);
  event.currentTarget.reset();
  renderInventory();
  renderPublicNeeds();
}

function renderSiteNavigation() {
  if (
    document.body.dataset.page === "public" &&
    !document.getElementById("publicNavigationStyles")
  ) {
    const stylesheet = document.createElement("link");
    stylesheet.id = "publicNavigationStyles";
    stylesheet.rel = "stylesheet";
    stylesheet.href = "../css/public-navigation.css?v=20261130-2";
    document.head.append(stylesheet);
    const polish = document.createElement("link");
    polish.id = "publicPolishStyles";
    polish.rel = "stylesheet";
    polish.href = "../css/public-polish.css?v=20261128-25";
    document.head.append(polish);
  }
  const publicMenu = document.querySelector(".navbar-menu");
  const currentPage = location.pathname.split("/").pop() || "index.html";
  const publicIcon = (name) =>
    `<span class="public-nav-icon" aria-hidden="true"><i data-lucide="${name}"></i></span>`;
  const publicGroups = [
    {
      label: "Current Needs",
      href: "categories.html",
      icon: "package",
      description: "Community needs",
    },
    {
      label: "Projects",
      href: "public-projects.html",
      icon: "heart",
      description: "Community projects",
    },
    { label: "Events", href: "events.html", icon: "calendar", description: "Published events" },
    {
      label: "Home",
      href: "index.html",
      icon: "house",
      description: "Go to the public home page.",
    },
    {
      label: "About KBK",
      href: "about.html",
      icon: "info",
      description: "Learn about KBK and its community work.",
    },
    {
      label: "Donate",
      href: "donate.html",
      icon: "heart-handshake",
      description: "Learn how to support the community.",
    },
    {
      label: "Transparency",
      href: "transparency.html",
      icon: "chart-no-axes-column-increasing",
      description: "See donation totals and community impact.",
    },
    {
      label: "Updates",
      href: "updates.html",
      icon: "newspaper",
      description: "Read community news and updates.",
    },
    {
      label: "Request Assistance",
      href: "assistance.html",
      icon: "circle-help",
      description: "Submit an assistance request on behalf of a Alitagtag LGU.",
    },
    {
      label: "Contact Us",
      href: "contact.html",
      icon: "message-square",
      description: "Send a question or message to KBK.",
    },
  ];
  if (publicMenu) {
    const brand = publicMenu.closest(".navbar")?.querySelector(".brand-name");
    if (brand)
      brand.innerHTML = "<strong>KBK Community</strong><small>Donation Tracking System</small>";
    const menuOrder = [
      "index.html",
      "about.html",
      "categories.html",
      "transparency.html",
      "donate.html",
      "public-projects.html",
      "events.html",
      "updates.html",
      "assistance.html",
      "contact.html",
    ];
    publicGroups.sort((a, b) => menuOrder.indexOf(a.href) - menuOrder.indexOf(b.href));
    publicMenu.innerHTML = publicGroups.map((group) => {
      const active = group.href === currentPage ? ' class="active" aria-current="page"' : "";
      return `<li><a href="${group.href}" title="${group.description}"${active}>${publicIcon(group.icon)}<span>${group.label}</span></a></li>`;
    }).join("");
    renderPublicPageLayout(publicMenu);
  }
  void renderLucideIcons().catch((error) =>
    console.error("Unable to render Lucide navigation icons.", error),
  );

  const adminMenu = document.querySelector(".sidebar-menu");
  if (!adminMenu) return;
  const adminGroups = [
    {
      label: null,
      links: [
        [
          "Overview",
          "dashboard.html",
          "dashboard",
          "See a summary of donations and community activity.",
        ],
      ],
    },
    {
      label: "Donations",
      links: [
        ["Donation Records", "donations.html", "donations", "View and manage recorded donations."],
        ["Donors", "donors.html", "donors", "View donor profiles and giving history."],
      ],
    },
    {
      label: "Community Support",
      links: [
        [
          "Assistance & Messages",
          "requests.html",
          "requests",
          "Review assistance requests and messages from the community.",
        ],
        [
          "People Helped",
          "beneficiaries.html",
          "beneficiaries",
          "View people and families who received support.",
        ],
        [
          "Projects & Campaigns",
          "projects.html",
          "projects",
          "Manage community programs and fundraising campaigns.",
        ],
      ],
    },
    {
      label: "Operations",
      links: [
        [
          "Supplies & Needs",
          "inventory.html",
          "inventory",
          "Track available supplies and items the community needs.",
        ],
        [
          "Funds & Distributions",
          "allocations.html",
          "allocations",
          "Assign donation funds and record items given out.",
        ],
        ["Expenses", "expenses.html", "expenses", "Record and review program spending."],
      ],
    },
    {
      label: "Reports & Settings",
      links: [
        ["Events", "admin-events.html", "projects", "Manage community events"],
        ["Landing Page Management", "landing-management.html", "transparency", "Edit home content"],
        [
          "Picture / Media Management",
          "media-management.html",
          "inventory",
          "Approve public images",
        ],
        ["Distributions", "distributions.html", "allocations", "Manage distributions"],
        [
          "Contact Messages",
          "requests.html#publicFeedbackTableBody",
          "requests",
          "Private messages",
        ],
        ["User Management", "accounts.html", "donors", "Manage user accounts"],
        ["Reports", "reports.html", "reports", "Review donation, assistance, and expense reports."],
        [
          "Public Transparency",
          "admin-transparency.html",
          "transparency",
          "Manage documents shared on the public transparency page.",
        ],
        [
          "Activity Log",
          "accounts.html#activityLogBody",
          "activity",
          "Review recent changes made in the system.",
        ],
        ["System Settings", "settings.html", "settings", "Review and manage system settings."],
      ],
    },
  ];
  const adminIcons = {
    dashboard: "layout-dashboard",
    donations: "hand-coins",
    donors: "users-round",
    requests: "clipboard-list",
    beneficiaries: "hand-heart",
    projects: "panels-top-left",
    inventory: "package",
    allocations: "workflow",
    expenses: "wallet",
    reports: "chart-no-axes-column-increasing",
    transparency: "globe",
    activity: "activity",
    settings: "settings",
    logout: "log-out",
  };
  const iconMarkup = (key) => `<i data-lucide="${adminIcons[key]}" aria-hidden="true"></i>`;
  const adminCurrentPage = location.pathname.split("/").pop() || "dashboard.html";
  adminMenu.innerHTML =
    adminGroups
      .map(
        (group) =>
          (group.label
            ? `<li class="sidebar-group"><span class="sidebar-group-label">${group.label}</span></li>`
            : "") +
          group.links
            .map(([label, href, icon, description]) => {
              const [target, fragment] = href.split("#");
              const [targetPage, query] = target.split("?");
              const queryMatches =
                new URLSearchParams(query || "").toString() ===
                new URLSearchParams(location.search).toString();
              const active =
                targetPage === adminCurrentPage &&
                queryMatches &&
                (fragment ? location.hash === `#${fragment}` : !location.hash);
              return `<li><a href="${href}" title="${description}"${active ? ' class="active" aria-current="page"' : ""}><span class="admin-nav-icon">${iconMarkup(icon)}</span><span>${label}</span></a></li>`;
            })
            .join(""),
      )
      .join("") +
    `<li class="sidebar-account" aria-label="Signed-in account"><span class="sidebar-account-label">Signed in as</span><strong>${escapeHtml(sessionStorage.getItem(USER_KEY) || "Administrator")}</strong></li>` +
    `<li class="sidebar-utility"><a href="index.html" title="Open the public-facing KBK website."><span class="admin-nav-icon">${iconMarkup("transparency")}</span><span>View Public Website</span></a></li><li class="sidebar-logout"><a href="login.html?loggedOut=1" id="logoutBtn" title="Sign out of your administrator account."><span class="admin-nav-icon">${iconMarkup("logout")}</span><span>Logout</span></a></li>`;
  void renderLucideIcons().catch((error) =>
    console.error("Unable to render Lucide navigation icons.", error),
  );
}

async function renderLucideIcons() {
  if (!window.lucide?.createIcons) {
    if (!lucideIconsPromise) {
      lucideIconsPromise = loadScript(
        "https://cdn.jsdelivr.net/npm/lucide@0.468.0/dist/umd/lucide.min.js",
      );
    }
    await lucideIconsPromise;
  }
  if (!window.lucide?.createIcons) throw new Error("Lucide icons did not load.");
  window.lucide.createIcons({ attrs: { "stroke-width": 1.8 } });
}

function insertAdminPageChrome(section) {
  const main = document.querySelector(".main-content");
  if (!main || main.querySelector(".admin-context-bar")) return;
  const currentUser = sessionStorage.getItem(USER_KEY) || "Administrator";
  const contextBar = document.createElement("header");
  contextBar.className = "admin-context-bar";
  contextBar.innerHTML = `
        <nav class="admin-breadcrumb" aria-label="Breadcrumb">
            <a href="dashboard.html">Home</a><span aria-hidden="true">/</span><span aria-current="page">${escapeHtml(section)}</span>
        </nav>
        <div class="admin-context-actions">
            <details class="admin-notifications">
            <summary class="admin-notification-link">
                <span class="admin-notification-icon" aria-hidden="true"><i data-lucide="bell"></i></span><span>Notifications</span><strong id="adminPendingBadge">0</strong>
            </summary>
            <div class="admin-notification-panel">
              <a href="donations.html#donation-tracking">Donations to verify <strong id="adminDonationAlerts">0</strong></a>
              <a href="requests.html#assistanceRequestTableBody" data-admin-inbox-alert hidden>Pending assistance requests <strong id="adminAssistanceAlerts">—</strong></a>
              <a href="requests.html#publicFeedbackTableBody" data-admin-inbox-alert hidden>New contact messages <strong id="adminContactAlerts">—</strong></a>
              <small id="adminNotificationStatus" role="status"></small>
            </div>
            </details>
            <a class="admin-profile-link" href="accounts.html"><span class="admin-profile-avatar" aria-hidden="true"><i data-lucide="user-round"></i></span><span>${escapeHtml(currentUser)}</span></a>
            <time class="admin-context-clock" aria-label="Current time"></time>
        </div>`;
  main.prepend(contextBar);
  const clock = contextBar.querySelector(".admin-context-clock");
  const updateClock = () => {
    const now = new Date();
    clock.dateTime = now.toISOString();
    clock.textContent = now.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", hour12: true });
  };
  updateClock();
  setInterval(updateClock, 1000);
}

function insertAdminPageGuide() {
  const main = document.querySelector(".main-content");
  if (!main || main.querySelector(".admin-page-guide")) return;

  const guides = {
    "dashboard.html": {
      summary: "See what needs attention and open the right page.",
      tips: [
        "Verify donations before allocating funds.",
        "Check recent activity to see what changed.",
      ],
    },
    "donations.html": {
      summary: "Add donations, update their status, and create receipts.",
      tips: [
        "Search for a donor before adding a new profile.",
        "Check donation details and proof before verifying.",
        "Use the status filter to find records.",
      ],
    },
    "donors.html": {
      summary: "Manage donor profiles and giving history.",
      tips: ["Search before adding a donor.", "Keep contact details up to date."],
    },
    "requests.html": {
      summary: "Review assistance requests and contact messages.",
      tips: [
        "Only active admins can view assistance requests.",
        "Review requests before approving or declining.",
        "Mark messages reviewed after you follow up. Delete sensitive records when no longer needed.",
        "Older messages may be saved only in the browser where they were submitted.",
      ],
    },
    "beneficiaries.html": {
      summary: "Manage recipient details and assistance history.",
      tips: [
        "Search before adding a recipient.",
        "Keep personal details private. Record only what is needed.",
      ],
    },
    "projects.html": {
      summary: "Manage projects, budgets, and related records.",
      tips: [
        "Use a clear name and purpose.",
        "Keep the status and budget current.",
        "Link donations and distributions to the right project.",
      ],
    },
    "inventory.html": {
      summary: "Track stock and update public needs.",
      tips: [
        "Update stock when items arrive or are given out.",
        "Confirm the item and quantity before posting a need.",
        "Mark a need urgent only when necessary.",
      ],
    },
    "allocations.html": {
      summary: "Assign verified cash to a purpose.",
      tips: [
        "Verify a donation before allocating it.",
        "Do not exceed the remaining balance.",
        "Enter a clear purpose for each allocation.",
      ],
    },
    "distributions.html": {
      summary: "Record support delivered to recipients.",
      tips: [
        "Enter the project, recipient, items, and delivery date.",
        "Mark complete after delivery. Record confirmation when available.",
        "Keep recipient details private.",
      ],
    },
    "expenses.html": {
      summary: "Record project costs and review their proof.",
      tips: [
        "Choose the right project and add a clear description.",
        "Check receipts before verifying an expense.",
        "Expense details are restricted to administrators.",
      ],
    },
    "reports.html": {
      summary: "Choose a report and date range, then export a CSV.",
      tips: [
        "Date filters do not affect records without dates.",
        "All Records combines donations, donors, recipients, deliveries, expenses, and projects. Private messages are excluded.",
        "Keep exported contact details secure. Share them only with authorized people.",
      ],
    },
    "admin-transparency.html": {
      summary: "Review the totals shown on the public page.",
      tips: [
        "Check donations, allocations, and distribution totals.",
        "Open Public View to see what visitors see.",
        "Private contact details are not shown.",
      ],
    },
    "accounts.html": {
      summary: "Manage account access and review system activity.",
      tips: [
        "Manage accounts and roles in Supabase, not on this page.",
        "Review the backup before importing. Importing replaces matching shared records.",
        "Check the activity log to review recent changes.",
      ],
    },
    "settings.html": {
      summary: "Check your account, access, and system links.",
      tips: [
        "Record counts show data available in this browser, not backup status.",
        "Manage passwords and roles through account administration.",
        "Open Public Transparency to review visitor-facing data.",
      ],
    },
  };
  const page = location.pathname.split("/").pop()?.toLowerCase() || "dashboard.html";
  const guideContent = guides[page];
  if (!guideContent) return;

  const guide = document.createElement("details");
  guide.className = "admin-page-guide";
  guide.setAttribute("aria-labelledby", "admin-page-guide-title");
  const heading = document.createElement("summary");
  heading.id = "admin-page-guide-title";
  heading.textContent = "How to use this page";
  const summary = document.createElement("p");
  summary.textContent = guideContent.summary;
  const tips = document.createElement("ul");
  guideContent.tips.forEach((tip) => {
    const item = document.createElement("li");
    item.textContent = tip;
    tips.append(item);
  });
  guide.append(heading, summary, tips);

  const pageHeader = main.querySelector(".page-header");
  if (pageHeader) pageHeader.after(guide);
  else main.prepend(guide);
}

function renderPublicPageLayout(publicMenu) {
  const body = document.body;
  const nav = publicMenu.closest(".navbar");
  if (!nav) return;
  const main = document.querySelector("main");
  if (main) {
    if (!main.id) main.id = "main-content";
    if (!document.querySelector(".skip-link")) {
      const skipLink = document.createElement("a");
      skipLink.className = "skip-link";
      skipLink.href = `#${main.id}`;
      skipLink.textContent = "Skip to main content";
      body.prepend(skipLink);
    }
  }
  if (
    !body.classList.contains("public-dashboard-page") &&
    !body.classList.contains("public-page-layout")
  ) {
    const main = document.querySelector("main");
    if (!main) return;

    const editorialPage = body.classList.contains("public-editorial-page");
    const pageHero = [...body.children].find(
      (element) =>
        element.classList.contains("hero") || element.classList.contains("public-page-hero"),
    );
    if (pageHero) main.prepend(pageHero);

    let pageHeader = null;
    if (!editorialPage) {
      const heading = pageHero?.querySelector("h1") || main.querySelector("h1, .section-title");
      pageHeader = document.createElement("header");
      pageHeader.className = "public-page-header";
      if (heading) {
        const subtitle = heading.nextElementSibling;
        pageHeader.append(heading);
        if (subtitle?.tagName === "P") pageHeader.append(subtitle);
        if (pageHero && !pageHero.querySelector("h1, p, a, button")) pageHero.remove();
      } else {
        const fallbackHeading = document.createElement("h1");
        fallbackHeading.textContent = document.title.split(/[—|]/)[0].trim();
        pageHeader.append(fallbackHeading);
      }
    }

    const content = document.createElement("div");
    content.className = "public-page-content";
    body.classList.add("public-page-layout");
    nav.classList.add("public-sidebar");
    nav.setAttribute("aria-label", "Public navigation");
    body.insertBefore(content, main);
    if (pageHeader) content.append(pageHeader);
    content.append(main);

    const footer = [...body.children].find((element) => element.tagName === "FOOTER");
    if (footer) content.append(footer);
  }
  let publicFooter = document.querySelector(".footer");
  if (!publicFooter) {
    publicFooter = document.createElement("footer");
    publicFooter.className = "footer";
    publicFooter.textContent =
      "KBK Community Donation Tracking System · Transparency. Accountability. Community.";
    (document.querySelector(".public-page-content") || body).append(publicFooter);
  }
  if (publicFooter && !publicFooter.querySelector(".legal-footer-links")) {
    const policyNav = document.createElement("nav");
    policyNav.className = "legal-footer-links";
    policyNav.setAttribute("aria-label", "Privacy and donation information");
    policyNav.innerHTML =
      '<a href="public-projects.html">Projects</a><a href="events.html">Events</a><a href="contact.html">Contact</a><a href="privacy.html">Privacy</a>';
    publicFooter.append(policyNav);
  }
  initializePublicNavigation(nav);
  applyPublicLoadingSkeletons();
  addPublicIllustrations();
}

function addPublicIllustrations() {
  const route = location.pathname.split("/").pop() || "index.html";
  const banners = {
    "index.html": ["community-volunteers", "GIVING WITH CARE", "home-community-circle"],
    "about.html": ["hero-about", "THE PEOPLE BEHIND THE PURPOSE", "about-seedling-circle"],
    "donate.html": ["community-needs", "GIVE WITH CARE", "donate-food-packs"],
    "categories.html": ["hero-categories", "EVERYDAY ESSENTIALS", "needs-community-checkup"],
    "transparency.html": ["hero-transparency", "OPEN BOOKS · SHARED PROGRESS", "transparency-community-gathering"],
    "public-projects.html": ["hero-projects", "BUILDING TOGETHER", "projects-community-games"],
    "events.html": ["community-gathering", "BAYANIHAN IN ACTION", "events-community-festival"],
    "updates.html": ["hero-updates", "LATEST FROM THE COMMUNITY", "updates-community-planning"],
    "assistance.html": ["hero-assistance", "WORKING TOGETHER", "assistance-community-outreach"],
    "contact.html": ["hero-contact", "LET’S CONNECT", "contact-hands-together"],
    "privacy.html": ["hero-privacy", "YOUR INFORMATION MATTERS"],
    "impact.html": ["hero-impact", "GIVING THAT MAKES A DIFFERENCE"],
    "public-distributions.html": ["hero-distributions", "SUPPORT REACHING COMMUNITIES"],
    "track-donation.html": ["hero-donationlist", "VERIFIED COMMUNITY GIVING"],
  };
  const banner = banners[route];
  if (!banner) return;
  let hero = document.querySelector(
    ".public-home-hero, .public-page-hero, .editorial-hero, .public-page-header",
  );
  if (!hero) {
    const heading = document.querySelector("main h1");
    if (!heading) return;
    hero = document.createElement("header");
    const subtitle = heading.nextElementSibling;
    hero.append(heading);
    if (subtitle?.tagName === "P") hero.append(subtitle);
    document.querySelector("main").prepend(hero);
  }
  hero.classList.add("public-image-hero");
  const [bannerId, labelText, photo] = banner;
  hero.dataset.banner = bannerId;
  hero.style.setProperty("--page-hero-image", `url("../photo.png/${photo || bannerId}.jpg")`);
  let copy = hero.querySelector(".hero-inner, .public-page-hero-copy, .editorial-hero-copy");
  if (!copy) {
    copy = document.createElement("div");
    while (hero.firstChild) copy.append(hero.firstChild);
    hero.append(copy);
  }
  copy.classList.add("public-banner-copy");
  if (!copy.querySelector(".eyebrow, .hero-badge")) {
    const label = document.createElement("p");
    label.className = "eyebrow";
    label.textContent = labelText;
    copy.prepend(label);
  }
  // Previously decorative art is superseded by the page-specific background.
  hero
    .querySelectorAll(
      ".hero-art, .editorial-hero-art, .donor-hero-art, .progress-hero-art, .updates-hero-art, .assistance-hero-art, .contact-hero-art, .community-visual",
    )
    .forEach((art) => art.remove());
  copy.querySelector(".event-art-note")?.remove();
  if (photo) return;
  const note = document.createElement("small");
  note.className = "banner-art-note";
  note.textContent = "Background: AI-generated community illustration";
  copy.append(note);
}

function initializePublicNavigation(nav) {
  const menu = nav.querySelector(".navbar-menu");
  if (!menu) return;
  if (!menu.id) menu.id = "publicSiteMenu";
  let mobileToggle = document.querySelector(".public-nav-mobile-toggle");
  if (!mobileToggle) {
    mobileToggle = document.createElement("button");
    mobileToggle.className = "public-nav-mobile-toggle";
    mobileToggle.type = "button";
    mobileToggle.setAttribute("aria-label", "Open navigation");
    document.body.append(mobileToggle);
  }
  mobileToggle.setAttribute("aria-controls", menu.id);
  mobileToggle.setAttribute(
    "aria-expanded",
    String(document.body.classList.contains("public-nav-open")),
  );

  let backdrop = document.querySelector(".public-nav-backdrop");
  if (!backdrop) {
    backdrop = document.createElement("button");
    backdrop.className = "public-nav-backdrop";
    backdrop.type = "button";
    backdrop.setAttribute("aria-label", "Close navigation");
    backdrop.tabIndex = -1;
    document.body.append(backdrop);
  }
  const closeMobileMenu = () => {
    const wasOpen = document.body.classList.contains("public-nav-open");
    document.body.classList.remove("public-nav-open");
    mobileToggle.textContent = "Menu";
    mobileToggle.setAttribute("aria-expanded", "false");
    mobileToggle.setAttribute("aria-label", "Open navigation");
    if (wasOpen) mobileToggle.focus({ preventScroll: true });
  };
  const handleMobileToggle = () => {
    const open = !document.body.classList.contains("public-nav-open");
    document.body.classList.toggle("public-nav-open", open);
    mobileToggle.textContent = open ? "Close menu" : "Menu";
    mobileToggle.setAttribute("aria-expanded", String(open));
    mobileToggle.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
    if (open) menu.querySelector("a")?.focus({ preventScroll: true });
  };
  mobileToggle.addEventListener("click", handleMobileToggle);
  backdrop.addEventListener("click", closeMobileMenu);
  menu.querySelectorAll("a").forEach((link) =>
    link.addEventListener("click", () => {
      if (window.innerWidth <= 900) closeMobileMenu();
    }),
  );
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeMobileMenu();
  });
  window.addEventListener("resize", () => {
    if (window.innerWidth > 900) closeMobileMenu();
    mobileToggle.textContent = document.body.classList.contains("public-nav-open")
      ? "Close menu"
      : "Menu";
  });
  mobileToggle.textContent = "Menu";
}

async function updateAssistanceRequest(id, status) {
  if (getUserRole() === "staff" || !["Approved", "Declined"].includes(status)) return;
  const request = remoteAssistanceRequests?.find(
    (item) => Number(item.id) === Number(id) && item.status === "Pending",
  );
  if (!request) return;
  try {
    const { data, error } = await supabaseClient
      .from("kbk_assistance_requests")
      .update({ status, reviewed_at: new Date().toISOString() })
      .eq("id", request.id)
      .eq("status", "Pending")
      .select("id,status,reviewed_at")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data)
      throw new Error(
        "This request is no longer pending or you no longer have permission to review it.",
      );
    request.status = data.status;
    request.reviewedAt = data.reviewed_at;
  } catch (error) {
    console.error("Unable to save the assistance request decision.", error);
    window.alert(`Unable to save the request decision to Supabase: ${error.message}`);
    return;
  }
  logActivity(`${status} assistance request ${request.id}`);
  renderAssistanceRequests();
}

function selectCategory(category) {
  selectedCategory = selectedCategory === category ? null : category;
  document.querySelectorAll(".category-card").forEach((card) => {
    const active = card.dataset.category === selectedCategory;
    card.classList.toggle("active", active);
    card.setAttribute("aria-pressed", String(active));
  });
  document.querySelectorAll(".need-card").forEach((card) => {
    card.hidden = Boolean(selectedCategory && card.dataset.category !== selectedCategory);
  });
  renderPublicPage();
  updateCategoryAssistanceForm(selectedCategory);
  const target = selectedCategory
    ? document.getElementById("categoryAssistancePanel")
    : document.getElementById("needs");
  target?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function updateCategoryAssistanceForm(category) {
  const panel = document.getElementById("categoryAssistancePanel");
  if (!panel) return;
  panel.hidden = !category;
  if (!category) return;
  const requestType = {
    "Feeding Program": "Food",
    "Education Fund": "Education",
    "Medical Assistance": "Medical",
    "Fiesta Project": "Other",
    Hygiene: "Other",
    Other: "Other",
  }[category] || "Other";
  const heading = panel.querySelector("#categoryAssistanceHeading");
  const intro = panel.querySelector("#categoryAssistanceIntro");
  const type = panel.querySelector("#requestType");
  const choice = panel.querySelector("#requestItemChoice");
  const otherGroup = panel.querySelector("#requestOtherItemGroup");
  const other = panel.querySelector("#requestSpecificItem");
  const description = panel.querySelector("#requestDescription");
  if (heading) heading.textContent = `Request ${category} assistance`;
  if (intro) intro.textContent = `Send a ${category} assistance request directly to KBK administrators for review.`;
  if (type) type.value = requestType;
  if (choice) {
    const options = {
      "Feeding Program": ["Rice", "Vegetables", "Food packs", "Canned goods"],
      "Education Fund": ["School supplies", "Books", "School bags"],
      "Medical Assistance": ["Medical supplies", "Medical consultation", "Medicines"],
      "Fiesta Project": ["Rice", "Vegetables", "Food packs", "Supplies"],
      Hygiene: ["Soap", "Hygiene kits", "Toothbrushes", "Toothpaste"],
      Other: [],
    }[category] || [];
    choice.innerHTML = '<option value="">Select an item</option>' + options.map((item) => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join("") + '<option value="__other__">Others</option>';
  }
  if (otherGroup) otherGroup.hidden = true;
  if (other) { other.value = ""; other.required = false; }
  if (description) description.placeholder = `Describe the ${category.toLowerCase()} support your LGU needs.`;
}

function updateStandaloneAssistanceItems(type) {
  const form = document.getElementById("publicAssistanceForm");
  if (!form || form.closest("#categoryAssistancePanel")) return;
  const choice = form.querySelector("#requestItemChoice");
  if (!choice) return;
  const options = { Food: ["Rice", "Vegetables", "Food packs", "Canned goods", "Drinking water"], Education: ["School supplies", "Books", "School bags"], Medical: ["Medical supplies", "Medical consultation", "Medicines"], Emergency: ["Food packs", "Drinking water", "Hygiene kits", "Blankets"], Other: [] }[type] || [];
  choice.innerHTML = '<option value="">Select an item</option>' + options.map(item => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join("") + '<option value="__other__">Others</option>';
  const other = form.querySelector("#requestSpecificItem");
  const group = form.querySelector("#requestOtherItemGroup");
  if (group) group.hidden = true;
  if (other) { other.value = ""; other.required = false; }
}

/* ---------- RENDER: ADMIN DASHBOARD ---------- */
let editingId = null;
let editingBeneficiaryId = null;
let editingProjectId = null;
let editingDistributionId = null;
let editingExpenseId = null;
let editingInventoryId = null;
let editingAllocationIndex = null;

function renderDashboard() {
  const list = getDonations();
  const stats = computeStats();
  const statusFilter = document.getElementById("donationStatusFilter")?.value || "all";
  const visibleDonations =
    statusFilter === "all"
      ? list
      : list.filter((donation) => normalizeDonationStatus(donation.status) === statusFilter);
  const pendingCount = list.filter(
    (donation) => normalizeDonationStatus(donation.status) === "received",
  ).length;

  setText("adminTotal", peso(stats.totalCash));
  setText("adminDonors", stats.uniqueDonors);
  setText("adminCashCount", stats.cashCount);
  setText("adminInKind", stats.inKindCount);
  setText("adminTotalCount", visibleDonations.length);
  setText("donationListHeading", "Donation Tracking");
  const shownLabel = visibleDonations.length === 1 ? "record" : "records";
  const pendingLabel = pendingCount === 1 ? "donation" : "donations";
  setText(
    "donationListDescription",
    `${visibleDonations.length} ${shownLabel} shown · ${pendingCount} ${pendingLabel} awaiting verification.`,
  );

  renderAdminOverview();
  renderAdminTable(visibleDonations);
  renderLegacyReceiptMigrationButton();
  renderDonorTable();
}

function renderLegacyReceiptMigrationButton() {
  const button = document.getElementById("migrateLegacyReceiptsBtn");
  if (!button) return;
  const count = getDonations().filter(
    (donation) => donation.proof?.dataUrl && !donation.proof.path,
  ).length;
  button.hidden = getUserRole() !== "admin" || count === 0;
  button.textContent = `Move ${count} old receipt${count === 1 ? "" : "s"} to private storage`;
}

async function migrateLegacyDonationReceipts() {
  if (getUserRole() !== "admin") return;
  if (!supabaseClient) {
    window.alert(
      "Private receipt storage is unavailable. Check the Supabase configuration and try again.",
    );
    return;
  }
  const donations = getDonations();
  const legacyDonations = donations.filter(
    (donation) => donation.proof?.dataUrl && !donation.proof.path,
  );
  if (!legacyDonations.length) return;
  if (
    !window.confirm(
      `Move ${legacyDonations.length} existing receipt(s) to private Supabase Storage? The old embedded copies will be removed from the shared donation records after the move succeeds.`,
    )
  )
    return;

  const button = document.getElementById("migrateLegacyReceiptsBtn");
  if (button) button.disabled = true;
  const originalDonations = JSON.stringify(donations);
  const uploadedProofs = [];
  let migrationSaved = false;
  let migrationSaveAttempted = false;
  try {
    for (const donation of legacyDonations) {
      const response = await fetch(donation.proof.dataUrl);
      if (!response.ok)
        throw new Error(`Could not read the old receipt for ${donationReference(donation.id)}.`);
      const blob = await response.blob();
      const file = new File([blob], donation.proof.name || `receipt-${donation.id}`, {
        type: blob.type || donation.proof.type,
      });
      const proof = await uploadDonationReceipt(file, donation.id);
      uploadedProofs.push(proof);
      donation.proof = proof;
    }

    migrationSaveAttempted = true;
    await saveDonations(donations);
    migrationSaved = true;
    logActivity(`Moved ${legacyDonations.length} old donation receipt(s) to private storage`);
    renderDashboard();
    showSystemStatus(
      `Moved ${legacyDonations.length} existing receipt(s) to private storage. Only active administrators can open them.`,
    );
  } catch (error) {
    console.error("Unable to move legacy donation receipts to private storage.", error);
    if (!migrationSaveAttempted) {
      try {
        localStorage.setItem(STORAGE_KEY, originalDonations);
      } catch (restoreError) {
        console.error(
          "Unable to restore the local donation list after receipt migration failed.",
          restoreError,
        );
      }
    }
    const cleanupErrors = [];
    for (const proof of uploadedProofs) {
      if (migrationSaveAttempted) break;
      try {
        await deleteStoredDonationReceipt(proof);
      } catch (cleanupError) {
        cleanupErrors.push(cleanupError.message);
      }
    }
    const cleanupMessage = cleanupErrors.length
      ? ` Some temporary uploads could not be removed: ${cleanupErrors.join("; ")}.`
      : "";
    const statusMessage = migrationSaved
      ? `Receipts moved to private storage, but the page could not finish refreshing: ${error.message}.`
      : migrationSaveAttempted
        ? `Receipt migration save could not be confirmed: ${error.message}. Refresh Donation Tracking before retrying; the old files were kept and the private uploads were preserved to avoid breaking a save that may have completed.`
        : `Receipt migration stopped: ${error.message}. Existing embedded receipts were kept.${cleanupMessage}`;
    showSystemStatus(statusMessage, true);
  } finally {
    if (button) button.disabled = false;
    renderLegacyReceiptMigrationButton();
  }
}

function renderAdminNotifications() {
  if (!document.getElementById("adminPendingBadge")) return;
  const donations = getDonations().filter(
    (item) => normalizeDonationStatus(item.status) === "received",
  ).length;
  const isAdmin = getUserRole() === "admin";
  const requests = isAdmin ? remoteAssistanceRequests?.filter((item) => item.status === "Pending").length : 0;
  const messages = isAdmin ? remoteFeedbackMessages?.filter((item) => item.status === "New").length : 0;
  document.querySelectorAll("[data-admin-inbox-alert]").forEach((link) => {
    link.hidden = !isAdmin;
  });
  setText("adminDonationAlerts", donations);
  setText("adminAssistanceAlerts", requests ?? "—");
  setText("adminContactAlerts", messages ?? "—");
  setText("adminPendingBadge", donations + (requests ?? 0) + (messages ?? 0));
}

function renderAdminOverview() {
  const list = getDonations();
  const verifiedDonations = list.filter((donation) =>
    ["verified", "allocated", "distributed", "completed"].includes(
      normalizeDonationStatus(donation.status),
    ),
  );
  const totalCash = verifiedDonations
    .filter((donation) => donation.type === "cash")
    .reduce((sum, donation) => sum + Number(donation.amount || 0), 0);
  const pendingCount = list.filter(
    (donation) => normalizeDonationStatus(donation.status) === "received",
  ).length;
  const activities = getActivityLog();
  const recent = activities.slice(0, 5);

  setText("totalDonations", list.length);
  setText("totalCashReceived", peso(totalCash));
  setText("totalDonatedItems", formatInKindTotals(verifiedDonations));
  const balances = calculateDonationBalances(list, getDistributions());
  setText("balanceCashReceived", peso(balances.cashReceived));
  setText("balanceCashAllocated", peso(verifiedDonations.filter((item) => item.type === "cash").reduce((sum, item) => sum + (Array.isArray(item.allocations) ? item.allocations.reduce((total, allocation) => total + (Number(allocation.amount) || 0), 0) : 0), 0)));
  setText("balanceCashPlanned", peso(balances.cashPlanned));
  setText("balanceCashDistributed", balances.cashNeedsReview ? "Under review" : peso(balances.cashDistributed));
  setText("balanceCashAvailable", balances.cashNeedsReview || balances.cashAvailable < 0 ? "Under review" : peso(balances.cashAvailable));
  setText("balanceReviewNotice", balances.needsReview ? "Some older distributions need classification before balances can be confirmed." : "Balances are based on verified donations and recorded deliveries.");
  const itemBalances = document.getElementById("donatedItemBalances");
  if (itemBalances) itemBalances.innerHTML = balances.items.map((item) => `<tr><td>${escapeHtml(item.name)}</td><td>${escapeHtml(String(item.received))} ${escapeHtml(item.unit)}</td><td>${escapeHtml(String(item.planned))} ${escapeHtml(item.unit)}</td><td>${balances.itemNeedsReview ? "Under review" : `${escapeHtml(String(item.distributed))} ${escapeHtml(item.unit)}`}</td><td>${balances.itemNeedsReview ? "Under review" : `${escapeHtml(String(item.available))} ${escapeHtml(item.unit)}`}</td></tr>`).join("") || `<tr><td colspan="5" class="empty-table">${balances.itemNeedsReview ? "Item quantities are under review." : "No verified item quantities recorded."}</td></tr>`;
  setText("donorCount", computeStats(verifiedDonations).uniqueDonors);
  setText("pendingVerificationCount", pendingCount);
  setText("recentActivityCount", activities.length);
  renderAdminNotifications();

  const recentDonationsBody = document.getElementById("recentDonationsBody");
  if (recentDonationsBody) {
    const recentDonations = [...list]
      .sort(
        (a, b) =>
          String(b.date || "").localeCompare(String(a.date || "")) || Number(b.id) - Number(a.id),
      )
      .slice(0, 5);
    setText(
      "dashboardDonationCount",
      `${list.length} total donation ${list.length === 1 ? "record" : "records"}`,
    );
    recentDonationsBody.innerHTML =
      recentDonations
        .map((donation) => {
          const status = normalizeDonationStatus(donation.status);
          const statusLabel =
            status === "received" ? "Pending" : status.charAt(0).toUpperCase() + status.slice(1);
          const badgeClass =
            status === "received"
              ? "badge-pending"
              : status === "rejected"
                ? "badge-rejected"
                : "badge-success";
          const amountOrItem =
            donation.type === "cash"
              ? peso(donation.amount)
              : escapeHtml(formatInKindDonation(donation));
          return `<tr>
                <td>${donationReference(donation.id)}</td>
                <td>${escapeHtml(getDonationDonorName(donation))}</td>
                <td>${donation.type === "cash" ? "Cash" : "In-kind"}</td>
                <td>${amountOrItem}</td>
                <td><span class="badge ${badgeClass}">${statusLabel}</span></td>
            </tr>`;
        })
        .join("") ||
      '<tr><td colspan="5" class="empty-table">No donation records have been added.</td></tr>';
  }

  const activityList = document.getElementById("recentActivityList");
  if (activityList) {
    activityList.innerHTML =
      recent
        .map(
          (activity) => `
            <li>
                <div class="activity-meta">
                    <span class="activity-tag">Admin</span>
                    <div class="activity-text">
                        <strong>${escapeHtml(activity.action)}</strong>
                        <small>By ${escapeHtml(activity.user)}</small>
                    </div>
                </div>
                <time>${escapeHtml(new Date(activity.date).toLocaleString("en-PH"))}</time>
            </li>
        `,
        )
        .join("") ||
      '<li><span class="activity-text"><strong>No recent activities</strong><small>Updates will appear here.</small></span></li>';
  }

  renderAllocationTable(list);
}

function renderAdminTable(list) {
  const tbody = document.getElementById("adminTableBody");
  if (!tbody) return;

  if (list.length === 0) {
    const statusFilter = document.getElementById("donationStatusFilter")?.value || "all";
    const emptyMessage =
      statusFilter === "received"
        ? "No donations are awaiting verification."
        : statusFilter !== "all"
          ? `No donations currently have the ${escapeHtml(capitalize(statusFilter))} status.`
          : getUserRole() === "staff"
            ? "No donations available yet."
            : 'No donations yet. Click "Add Donation" to create one.';
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:2rem; color: var(--gray);">${emptyMessage}</td></tr>`;
    return;
  }

  const isStaff = getUserRole() === "staff";
  const sorted = [...list].sort((a, b) => new Date(b.date) - new Date(a.date));

  tbody.innerHTML = sorted
    .map((d) => {
      const status = normalizeDonationStatus(d.status);
      const receipt = isStaff
        ? "—"
        : `<div class="action-group donation-proof-actions"><button type="button" class="btn btn-outline btn-xs" data-donation-acknowledgement="${Number(d.id)}">Create KBK receipt</button></div>`;
      const statusControl = d.voidRecord
        ? `<details><summary>Voided</summary><p>${escapeHtml(d.voidRecord.reason)}</p><small>${escapeHtml(d.voidRecord.by)} · ${escapeHtml(formatDate(d.voidRecord.date))}</small><ul>${d.voidRecord.allocations.map((item) => `<li>${escapeHtml(item.purpose)} · ${peso(item.amount)}</li>`).join("")}</ul></details>`
        : isStaff
        ? `<span class="badge badge-${status === "received" ? "pending" : status === "rejected" ? "rejected" : "success"}">${status === "received" ? "Pending" : capitalize(status)}</span>${status === "rejected" && d.rejectionReason ? `<small class="rejection-reason">${escapeHtml(d.rejectionReason)}</small>` : ""}`
        : `<select class="form-control status-select" data-donation-status="${escapeHtml(d.id)}" aria-label="Status for ${donationReference(d.id)}">${DONATION_STATUSES.map((stage) => `<option value="${stage}" ${stage === status ? "selected" : ""}>${stage === "received" ? "Pending" : capitalize(stage)}</option>`).join("")}</select>${status === "rejected" && d.rejectionReason ? `<small class="rejection-reason">${escapeHtml(d.rejectionReason)}</small>` : ""}`;
      const canAllocate = !["received", "rejected"].includes(status);
      const actions = isStaff || d.voidRecord
        ? '<span class="badge badge-pending">View Only</span>'
        : `<div class="action-group donation-record-actions"><button class="btn btn-outline btn-sm" data-donation-action="allocate" data-donation-id="${escapeHtml(d.id)}" ${d.type !== "cash" ? 'disabled title="Cash donations only"' : !canAllocate ? 'disabled title="Verify the donation before allocating funds"' : ""}>Allocate</button><button class="btn btn-outline btn-sm" data-donation-action="edit" data-donation-id="${escapeHtml(d.id)}">Edit</button><button class="btn btn-danger btn-sm" data-donation-action="delete" data-donation-id="${escapeHtml(d.id)}">${d.allocations?.length ? "Void" : "Delete"}</button></div>`;
      return `
        <tr>
            <td><strong>${donationReference(d.id)}</strong></td>
            <td><strong>${escapeHtml(getDonationDonorName(d))}</strong></td>
            <td><span class="badge ${d.type === "cash" ? "badge-cash" : "badge-inkind"}">${d.type === "cash" ? "Cash" : "In-Kind"}</span></td>
            <td>${d.type === "cash" ? peso(d.amount) : escapeHtml(formatInKindDonation(d))}</td>
            <td>${formatDate(d.date)}</td>
            <td>${escapeHtml(d.category || "—")}</td>
            <td>${statusControl}</td>
            <td>${receipt}</td>
            <td>${actions}</td>
        </tr>
    `;
    })
    .join("");

  tbody.querySelectorAll("[data-donation-action]").forEach((button) => {
    button.addEventListener("click", () => {
      const id = Number(button.dataset.donationId);
      if (button.dataset.donationAction === "allocate") openAllocationModal(id);
      if (button.dataset.donationAction === "edit") openEditModal(id);
      if (button.dataset.donationAction === "delete") deleteDonation(id);
    });
  });
  tbody.querySelectorAll("[data-donation-acknowledgement]").forEach((button) => {
    button.addEventListener("click", () => {
      const donation = getDonations().find(
        (item) => Number(item.id) === Number(button.dataset.donationAcknowledgement),
      );
      if (!donation) {
        window.alert(
          "This donation record is no longer available. Refresh the page and try again.",
        );
        return;
      }
      createDonationAcknowledgement(donation);
    });
  });
  tbody.querySelectorAll("[data-donation-status]").forEach((select) => {
    select.addEventListener("change", () => {
      const previousStatus = list.find(
        (donation) => donation.id === Number(select.dataset.donationStatus),
      )?.status;
      if (select.value === "rejected") {
        const reason = window.prompt("Enter the reason for rejecting this donation:");
        if (!reason?.trim()) {
          select.value = previousStatus || "received";
          if (reason !== null) window.alert("A rejection reason is required.");
          return;
        }
        updateDonationStatus(Number(select.dataset.donationStatus), select.value, reason.trim());
        return;
      }
      updateDonationStatus(Number(select.dataset.donationStatus), select.value);
    });
  });
}

function renderAllocationTable(donations) {
  const tbody = document.getElementById("allocationTableBody");
  if (!tbody) return;
  const cashDonations = donations
    .filter((d) => d.type === "cash" && !d.voidRecord)
    .sort((a, b) => b.date.localeCompare(a.date));
  const isStaff = getUserRole() === "staff";
  tbody.innerHTML =
    cashDonations
      .map((donation) => {
        const allocations = Array.isArray(donation.allocations) ? donation.allocations : [];
        const allocated = allocations.reduce(
          (sum, allocation) => sum + Number(allocation.amount || 0),
          0,
        );
        const remaining = Math.max(0, Number(donation.amount || 0) - allocated);
        const breakdown = allocations.length
          ? `<ul class="allocation-breakdown">${allocations.map((allocation, index) => `<li><span>${escapeHtml(allocation.purpose)}</span><strong>${peso(allocation.amount)}</strong>${isStaff ? "" : `<div class="action-group"><button type="button" class="btn btn-outline btn-xs" data-allocation-edit="${escapeHtml(donation.id)}" data-allocation-index="${index}">Edit</button><button type="button" class="btn btn-danger btn-xs" data-allocation-delete="${escapeHtml(donation.id)}" data-allocation-index="${index}">Delete</button></div>`}</li>`).join("")}</ul>`
          : '<span class="muted-text">No allocations recorded</span>';
        return `<tr>
            <td><strong>${donationReference(donation.id)}</strong></td>
            <td>${escapeHtml(getDonationDonorName(donation))}</td>
            <td>${peso(donation.amount)}</td>
            <td>${peso(allocated)}</td>
            <td>${peso(remaining)}</td>
            <td>${breakdown}</td>
            <td>${isStaff ? '<span class="badge badge-pending">View Only</span>' : `<div class="action-group allocation-actions"><button type="button" class="btn btn-outline btn-sm" data-allocation-id="${escapeHtml(donation.id)}" ${remaining <= 0 || ["received", "rejected"].includes(normalizeDonationStatus(donation.status)) ? 'disabled title="Verify the donation before allocating funds"' : ""}>Add Allocation</button></div>`}</td>
        </tr>`;
      })
      .join("") ||
    '<tr><td colspan="7" class="empty-table">No cash donations available for allocation.</td></tr>';
  tbody.querySelectorAll("[data-allocation-id]").forEach((button) => {
    button.addEventListener("click", () =>
      openAllocationModal(Number(button.dataset.allocationId)),
    );
  });
  tbody.querySelectorAll("[data-allocation-edit]").forEach((button) =>
    button.addEventListener("click", async () => {
      if (getUserRole() === "staff") return;
      const records = getDonations();
      const donation = records.find((item) => item.id === Number(button.dataset.allocationEdit));
      const index = Number(button.dataset.allocationIndex);
      const allocation = donation?.allocations?.[index];
      if (!donation || !allocation) return;
      const updated = promptRecordUpdate(allocation, [
        { key: "purpose", label: "Allocation purpose", required: true },
        { key: "amount", label: "Amount", type: "number", required: true },
      ]);
      if (!updated || updated.amount <= 0) {
        if (updated) window.alert("Allocation amount must be greater than zero.");
        return;
      }
      const otherAllocations = donation.allocations.reduce(
        (sum, item, allocationIndex) =>
          sum + (allocationIndex === index ? 0 : Number(item.amount || 0)),
        0,
      );
      if (otherAllocations + updated.amount > Number(donation.amount || 0) + 0.000001) {
        window.alert(
          `Allocation exceeds the remaining balance of ${peso(Math.max(0, Number(donation.amount || 0) - otherAllocations))}.`,
        );
        return;
      }
      donation.allocations[index] = updated;
      try {
        button.disabled = true;
        button.textContent = "Saving…";
        await saveDonations(records);
      } catch (error) {
        console.error("Unable to update donation allocation.", error);
        showSystemStatus(donationSaveError(error), true);
        renderDashboard();
        return;
      }
      logActivity(`Updated allocation for ${donationReference(donation.id)}: ${updated.purpose}`);
      renderDashboard();
      renderPublicPage();
    }),
  );
  tbody.querySelectorAll("[data-allocation-delete]").forEach((button) =>
    button.addEventListener("click", async () => {
      if (getUserRole() === "staff") return;
      const records = getDonations();
      const donation = records.find((item) => item.id === Number(button.dataset.allocationDelete));
      const index = Number(button.dataset.allocationIndex);
      const allocation = donation?.allocations?.[index];
      if (
        !donation ||
        !allocation ||
        !window.confirm(
          `Delete allocation "${allocation.purpose}" from ${donationReference(donation.id)}?`,
        )
      )
        return;
      donation.allocations.splice(index, 1);
      try {
        button.disabled = true;
        button.textContent = "Saving…";
        await saveDonations(records);
      } catch (error) {
        console.error("Unable to delete donation allocation.", error);
        showSystemStatus(donationSaveError(error), true);
        renderDashboard();
        return;
      }
      logActivity(
        `Deleted allocation from ${donationReference(donation.id)}: ${allocation.purpose}`,
      );
      renderDashboard();
      renderPublicPage();
    }),
  );
}

function allocatedCents(donation) {
  return (donation.allocations || []).reduce(
    (sum, allocation) => sum + Math.round(Number(allocation.amount || 0) * 100),
    0,
  );
}

function allocationEditError(donation, changes) {
  if (!donation) return "";
  if (donation.voidRecord) return "This donation has been voided.";
  if (!donation.allocations?.length) return "";
  const cents = allocatedCents(donation);
  const message = `${peso(cents / 100)} is already allocated.`;
  if (changes.type !== "cash") return `${message} Review the allocations before changing the donation type.`;
  if (Math.round(changes.amount * 100) < cents) return `${message} Enter an amount that covers these allocations.`;
  if (["received", "rejected"].includes(changes.status)) return `${message} Review the allocations before changing this status.`;
  return "";
}

function remainingAllocationCents(donation) {
  return Math.max(0, Math.round(Number(donation.amount || 0) * 100) - allocatedCents(donation));
}

function donationSaveError(error) {
  return pendingSharedWrites.has(STORAGE_KEY)
    ? `Saved in this browser only. Use the sync notice before continuing. ${error.message}`
    : `Could not save this change. ${error.message}`;
}

async function updateDonationStatus(id, status, rejectionReason = "") {
  if (getUserRole() === "staff" || !DONATION_STATUSES.includes(status)) return;
  const donations = getDonations();
  const donation = donations.find((item) => item.id === id);
  if (!donation) return;
  const message = allocationEditError(donation, { ...donation, status });
  if (message) {
    window.alert(message);
    renderDashboard();
    return;
  }
  donation.status = status;
  donation.rejectionReason = status === "rejected" ? rejectionReason : "";
  const control = document.querySelector(`[data-donation-status="${id}"]`);
  if (control) control.disabled = true;
  showSystemStatus("Saving donation status…");
  try {
    await saveDonations(donations);
    logActivity(`Updated donation ${donationReference(id)} status to ${status}`);
  } catch (error) {
    showSystemStatus(donationSaveError(error), true);
  } finally {
    renderDashboard();
    renderPublicPage();
  }
}

function openAllocationModal(id) {
  if (getUserRole() === "staff") return;
  const donation = getDonations().find((item) => item.id === id && item.type === "cash");
  if (!donation) return;
  if (["received", "rejected"].includes(normalizeDonationStatus(donation.status))) {
    window.alert("Verify this donation before allocating its funds.");
    return;
  }
  const remaining = remainingAllocationCents(donation) / 100;
  if (remaining <= 0) {
    window.alert("This donation has no unallocated balance remaining.");
    return;
  }
  const form = document.getElementById("allocationForm");
  form.reset();
  delete form.dataset.awaitingSync;
  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = false;
  submit.textContent = "Save Allocation";
  document.getElementById("allocationDonationId").value = String(id);
  document.getElementById("allocationAmount").max = remaining.toFixed(2);
  setText("allocationAmountHint", `Available to allocate: ${peso(remaining)}.`);
  setText(
    "allocationDonationSummary",
    `${donationReference(id)} · ${getDonationDonorName(donation)} · ${peso(remaining)} remaining`,
  );
  setText("allocationError", "");
  document.getElementById("allocationError").style.display = "none";
  document.getElementById("allocationModalOverlay").classList.add("active");
}

let allocationSaving = false;
function closeAllocationModal() {
  if (allocationSaving) return;
  document.getElementById("allocationModalOverlay")?.classList.remove("active");
}

async function handleAllocationSubmit(event) {
  event.preventDefault();
  if (getUserRole() === "staff") return;
  const eventForm = event.currentTarget;
  const submit = eventForm.querySelector('button[type="submit"]');
  if (allocationSaving || submit.disabled) return;
  const id = Number(document.getElementById("allocationDonationId").value);
  const purpose = document.getElementById("allocationPurpose").value.trim();
  const amountInput = document.getElementById("allocationAmount");
  const amount = amountInput.valueAsNumber;
  const donations = getDonations();
  const donation = donations.find((item) => item.id === id && item.type === "cash");
  const error = document.getElementById("allocationError");
  if (donation && ["received", "rejected"].includes(normalizeDonationStatus(donation.status))) {
    error.textContent = "Verify this donation before allocating its funds.";
    error.style.display = "block";
    return;
  }
  if (!donation || !purpose || !Number.isFinite(amount) || amount <= 0) {
    error.textContent = "Enter a valid allocation purpose and amount.";
    error.style.display = "block";
    return;
  }
  const remaining = remainingAllocationCents(donation);
  if (amountInput.validity.stepMismatch || Math.round(amount * 100) > remaining) {
    error.textContent = amountInput.validity.stepMismatch
      ? "Enter a peso amount with up to two decimal places."
      : `You can allocate up to ${peso(remaining / 100)} from this donation.`;
    error.style.display = "block";
    amountInput.focus();
    return;
  }

  donation.allocations = [
    ...(donation.allocations || []),
    { purpose, amount, date: new Date().toISOString().slice(0, 10) },
  ];
  if (
    DONATION_STATUSES.indexOf(normalizeDonationStatus(donation.status)) <
    DONATION_STATUSES.indexOf("allocated")
  ) {
    donation.status = "allocated";
  }
  allocationSaving = true;
  submit.disabled = true;
  submit.textContent = "Saving…";
  try {
    await saveDonations(donations);
  } catch (saveError) {
    error.textContent = donationSaveError(saveError);
    error.style.display = "block";
    const cached = pendingSharedWrites.has(STORAGE_KEY);
    eventForm.dataset.awaitingSync = String(cached);
    submit.disabled = cached;
    submit.textContent = cached ? "Saved locally" : "Save Allocation";
    return;
  } finally {
    allocationSaving = false;
  }
  logActivity(`Allocated ${peso(amount)} from ${donationReference(id)} to ${purpose}`);
  closeAllocationModal();
  renderDashboard();
  renderPublicPage();
}

/* ---------- MODAL: ADD / EDIT ---------- */
function openAddModal() {
  if (getUserRole() === "staff") return;
  editingId = null;
  setText("modalTitle", "Add Donation");
  document.getElementById("donationForm").reset();
  populateDonationDonorOptions();
  document.getElementById("donationDate").value = new Date().toISOString().split("T")[0];
  document.getElementById("donationStatus").value = "received";
  document.getElementById("rejectionReason").value = "";
  document.getElementById("rejectionReason").required = false;
  document.getElementById("rejectionReasonGroup").hidden = true;
  document.getElementById("donationCustomUnit").hidden = true;
  document.getElementById("existingProof").textContent = "No receipt uploaded.";
  populateProjectOptions();
  document.getElementById("donationFormError").style.display = "none";
  updateTypeFields();
  toggleModal(true);
}

function openEditModal(id) {
  if (getUserRole() === "staff") return;
  const list = getDonations();
  const d = list.find((x) => x.id === id);
  if (!d) return;

  editingId = id;
  setText("modalTitle", "Edit Donation");
  const donorProfile = getDonationDonorProfile(d);
  const matchingDonors = legacyDonorMatches(d, getDonors());
  const legacyDonor = donorProfile || (matchingDonors.length === 1 ? matchingDonors[0] : null);
  const donorSelection =
    d.donorId == null && d.donor === "Anonymous Donor" && d.anonymous === true
      ? "__anonymous__"
      : legacyDonor
        ? String(legacyDonor.id)
        : matchingDonors.length > 1 ? "" : "__new__";
  document.getElementById("donationDonorSearch").value = "";
  populateDonationDonorOptions(donorSelection);
  document.getElementById("donorName").value = legacyDonor
    ? ""
    : d.donor === "Anonymous Donor"
      ? ""
      : d.donor;
  document.getElementById("donationType").value = d.type;
  document.getElementById("donationAmount").value = d.amount || "";
  const normalizedDonation = normalizeInKindDonation(d);
  document.getElementById("donationItem").value = normalizedDonation.item || "";
  document.getElementById("donationQuantity").value = normalizedDonation.quantity || "";
  const unitSelect = document.getElementById("donationUnit");
  const customUnit = document.getElementById("donationCustomUnit");
  const knownUnit = [...unitSelect.options].some(
    (option) => option.value === normalizedDonation.unit,
  );
  unitSelect.value = knownUnit ? normalizedDonation.unit : normalizedDonation.unit ? "other" : "";
  customUnit.value = knownUnit ? "" : normalizedDonation.unit || "";
  customUnit.hidden = unitSelect.value !== "other";
  document.getElementById("donationCategory").value = d.category || "";
  populateProjectOptions(d.projectId);
  document.getElementById("donationProject").value = d.projectId ? String(d.projectId) : "";
  document.getElementById("donationDate").value = d.date;
  document.getElementById("donationStatus").value = normalizeDonationStatus(d.status);
  document.getElementById("rejectionReason").value = d.rejectionReason || "";
  document.getElementById("rejectionReasonGroup").hidden =
    normalizeDonationStatus(d.status) !== "rejected";
  document.getElementById("rejectionReason").required =
    normalizeDonationStatus(d.status) === "rejected";
  document.getElementById("donorPublicRecognition").checked =
    d.publicRecognition === true && d.anonymous !== true;
  document.getElementById("donationFormError").style.display = "none";
  document.getElementById("donationProof").value = "";
  document.getElementById("existingProof").textContent = d.proof
    ? d.proof.path
      ? `Current receipt: ${d.proof.name || "stored privately"}. Choose a file to replace it.`
      : safeLegacyReceiptUrl(d.proof.dataUrl)
        ? "A previously uploaded receipt is still embedded in this record. Move it to private storage from the donation list."
        : "No receipt uploaded."
    : "No receipt uploaded.";
  updateTypeFields();
  toggleModal(true);
}

function toggleModal(show) {
  const overlay = document.getElementById("modalOverlay");
  if (overlay) overlay.classList.toggle("active", show);
}

/* ---------- FORM SUBMIT ---------- */
async function handleFormSubmit(e) {
  e.preventDefault();
  if (getUserRole() === "staff" || donationSaveInProgress) return;
  const list = getDonations();
  const error = document.getElementById("donationFormError");
  error.style.display = "none";

  const data = {
    donorId: null,
    donor: "",
    publicRecognition: document.getElementById("donorPublicRecognition").checked,
    anonymous: false,
    type: document.getElementById("donationType").value,
    amount: parseFloat(document.getElementById("donationAmount").value) || 0,
    item:
      document.getElementById("donationType").value === "in-kind"
        ? document.getElementById("donationItem").value.trim()
        : "",
    quantity:
      document.getElementById("donationType").value === "in-kind"
        ? Number(document.getElementById("donationQuantity").value)
        : null,
    unit:
      document.getElementById("donationType").value === "in-kind"
        ? document.getElementById("donationUnit").value === "other"
          ? document.getElementById("donationCustomUnit").value.trim()
          : document.getElementById("donationUnit").value
        : "",
    category: document.getElementById("donationCategory").value,
    projectId: Number(document.getElementById("donationProject")?.value) || null,
    date: document.getElementById("donationDate").value,
    status: document.getElementById("donationStatus").value,
    rejectionReason: document.getElementById("rejectionReason").value.trim(),
  };

  const editError = allocationEditError(list.find((item) => item.id === editingId), data);
  if (editError) {
    error.textContent = editError;
    error.style.display = "block";
    return;
  }

  const donorSelection = document.getElementById("donorSelection").value;
  if (!donorSelection) {
    error.textContent = "Select an existing donor, add a new donor, or choose anonymous.";
    error.style.display = "block";
    document.getElementById("donorSelection").focus();
    return;
  }
  if (donorSelection === "__new__" && !document.getElementById("donorName").value.trim()) {
    error.textContent = "Enter the new donor’s name.";
    error.style.display = "block";
    document.getElementById("donorName").focus();
    return;
  }

  if (data.status === "rejected" && !data.rejectionReason) {
    error.textContent = "Enter a reason before rejecting this donation.";
    error.style.display = "block";
    document.getElementById("rejectionReason").focus();
    return;
  }

  if (data.type === "cash" && data.amount <= 0) {
    error.textContent = "Enter a cash donation amount greater than zero.";
    error.style.display = "block";
    return;
  }
  if (data.type === "in-kind" && !data.item) {
    error.textContent = "Enter a description for the donated items.";
    error.style.display = "block";
    return;
  }
  if (
    data.type === "in-kind" &&
    (!Number.isFinite(data.quantity) || data.quantity <= 0 || !data.unit)
  ) {
    error.textContent = "Enter a quantity greater than zero and select its unit.";
    error.style.display = "block";
    return;
  }

  const proofFile = document.getElementById("donationProof").files[0];
  if (proofFile && !DONATION_RECEIPT_TYPES.has(proofFile.type)) {
    error.textContent = "Choose a PDF, JPEG, PNG, or WebP receipt.";
    error.style.display = "block";
    return;
  }
  if (proofFile && (proofFile.size <= 0 || proofFile.size > MAX_UPLOAD_BYTES)) {
    error.textContent = "Receipt files must be between 1 byte and 30 MB.";
    error.style.display = "block";
    return;
  }

  donationSaveInProgress = true;
  const submitButton = e.currentTarget.querySelector('button[type="submit"]');
  if (submitButton) submitButton.disabled = true;
  let uploadedProof = null;
  let targetId = editingId;
  try {
    Object.assign(
      data,
      await resolveDonationDonor(donorSelection, document.getElementById("donorName").value),
    );
    data.publicRecognition = data.anonymous ? false : data.publicRecognition;
    targetId = editingId || await advanceDonationReference(list, true);
    const existingDonation = list.find((donation) => donation.id === targetId);
    if (editingId && !existingDonation) {
      throw new Error("This donation record no longer exists. Close the form and try again.");
    }
    const previousProof = existingDonation?.proof;
    if (proofFile) {
      uploadedProof = await uploadDonationReceipt(proofFile, targetId);
      data.proof = uploadedProof;
    }
    const currentList = getDonations();
    const current = currentList.find((item) => item.id === targetId);
    if (JSON.stringify(current) !== JSON.stringify(existingDonation)) {
      throw new Error("This donation changed while saving. Reopen the form and review the latest record.");
    }
    const savedDonation = { ...current, id: targetId, ...data };
    const updatedList = existingDonation
      ? currentList.map((donation) => (donation.id === targetId ? savedDonation : donation))
      : [...currentList, savedDonation];
    const syncPromise = saveDonations(updatedList);
    editingId = targetId;
    if (proofFile) document.getElementById("donationProof").value = "";
    await syncPromise;

    if (uploadedProof && previousProof?.path && previousProof.path !== uploadedProof.path) {
      try {
        await deleteStoredDonationReceipt(previousProof);
      } catch (cleanupError) {
        console.error(
          "Donation was saved, but the replaced receipt could not be removed.",
          cleanupError,
        );
        showSystemStatus(
          `Donation saved, but its previous receipt could not be removed from private storage: ${cleanupError.message}`,
          true,
        );
      }
    }
    try {
      syncDonorFromDonation(savedDonation);
    } catch (donorError) {
      console.error("Donation saved, but its donor record could not be updated.", donorError);
      window.alert(
        "The donation was saved, but the donor profile could not be updated. Please update the donor record manually.",
      );
    }
    logActivity(
      `${editingId === targetId && existingDonation ? "Updated" : "Recorded"} donation ${donationReference(savedDonation.id)}`,
    );
    toggleModal(false);
    renderDashboard();
    renderDonorTable();
    renderPublicPage();
  } catch (saveError) {
    console.error("Unable to save donation.", saveError);
    if (uploadedProof) {
      const cachedDonation = getDonations().find((donation) => donation.id === targetId);
      if (cachedDonation?.proof?.path !== uploadedProof.path) {
        try {
          await deleteStoredDonationReceipt(uploadedProof);
        } catch (cleanupError) {
          console.error(
            "Unable to remove the receipt upload after the donation save failed.",
            cleanupError,
          );
          showSystemStatus(
            `Donation save failed, and the unused receipt upload could not be removed: ${cleanupError.message}`,
            true,
          );
        }
      }
    }
    error.textContent = `The donation could not be saved: ${saveError.message}. If the change was saved locally but did not sync, use Retry sync before leaving this browser.`;
    error.style.display = "block";
  } finally {
    donationSaveInProgress = false;
    if (submitButton) submitButton.disabled = false;
  }
}

/* ---------- DELETE ---------- */
async function deleteDonation(id) {
  if (getUserRole() === "staff") return;
  const records = getDonations();
  const donation = records.find((item) => item.id === id);
  if (!donation || donation.voidRecord) return;
  const reference = donationReference(id);
  const count = donation.allocations?.length || 0;
  const total = peso(allocatedCents(donation) / 100);
  if (count) {
    const reason = window.prompt(`Void ${reference}? Its ${count} allocation(s) totaling ${total} will be removed from active totals and kept in its history. Enter a reason:`);
    if (!reason?.trim()) return;
    donation.voidRecord = {
      reason: reason.trim(),
      date: new Date().toISOString(),
      by: sessionStorage.getItem(USER_KEY) || "Admin",
      previousStatus: donation.status,
      allocations: donation.allocations,
    };
    donation.allocations = [];
    donation.status = "rejected";
    donation.rejectionReason = reason.trim();
    try {
      await saveDonations(records);
      logActivity(`Voided ${reference} (${count} allocations, ${total}): ${reason.trim()}`);
    } catch (error) {
      showSystemStatus(donationSaveError(error), true);
    }
    renderDashboard();
    renderPublicPage();
    return;
  }
  if (!window.confirm(`Delete ${reference}? It has 0 allocations totaling ${total}.`)) return;
  try {
    await advanceDonationReference(records, false);
    const latest = getDonations();
    if (JSON.stringify(latest.find((item) => item.id === id)) !== JSON.stringify(donation))
      throw new Error("The donation changed. Review the latest record before deleting.");
    await saveDonations(latest.filter((item) => item.id !== id));
  } catch (error) {
    console.error("Unable to delete donation record.", error);
    showSystemStatus(`The donation record could not be synced as deleted: ${error.message}`, true);
    return;
  }
  if (donation.proof?.path) {
    try {
      await deleteStoredDonationReceipt(donation.proof);
    } catch (error) {
      console.error(
        "Donation was deleted, but its receipt could not be removed from private storage.",
        error,
      );
      showSystemStatus(
        `Donation deleted, but its receipt could not be removed from private storage: ${error.message}`,
        true,
      );
    }
  }
  logActivity(`Deleted donation ${donationReference(id)}`);
  renderDashboard();
  renderPublicPage();
}

/* ---------- TYPE FIELD TOGGLE ---------- */
function updateTypeFields() {
  const type = document.getElementById("donationType")?.value;
  const amountGroup = document.getElementById("amountGroup");
  const itemGroup = document.getElementById("itemGroup");
  if (!amountGroup || !itemGroup) return;
  if (type === "cash") {
    amountGroup.style.display = "block";
    itemGroup.style.display = "none";
    document.getElementById("donationAmount").required = true;
    document.getElementById("donationItem").required = false;
    document.getElementById("donationQuantity").required = false;
    document.getElementById("donationUnit").required = false;
    document.getElementById("donationCustomUnit").required = false;
    document.getElementById("donationCustomUnit").hidden = true;
  } else {
    amountGroup.style.display = "none";
    itemGroup.style.display = "block";
    document.getElementById("donationAmount").required = false;
    document.getElementById("donationItem").required = true;
    document.getElementById("donationQuantity").required = true;
    document.getElementById("donationUnit").required = true;
    const customUnit = document.getElementById("donationCustomUnit");
    const useCustomUnit = document.getElementById("donationUnit").value === "other";
    customUnit.hidden = !useCustomUnit;
    customUnit.required = useCustomUnit;
  }
}

/* ---------- DONOR MANAGEMENT ---------- */
function renderDonorTable() {
  renderDonorContributions();
  const tbody = document.getElementById("donorTableBody");
  if (!tbody) return;

  const searchValue = (document.getElementById("donorSearch")?.value || "").trim().toLowerCase();
  const statusValue = document.getElementById("donorStatusFilter")?.value || "all";
  const donors = getDonors()
    .filter((donor) => {
      const matchesSearch =
        !searchValue ||
        donor.name.toLowerCase().includes(searchValue) ||
        (donor.organization || "").toLowerCase().includes(searchValue);
      const matchesStatus = statusValue === "all" || donor.status === statusValue;
      return matchesSearch && matchesStatus;
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  tbody.innerHTML =
    donors
      .map(
        (donor) => `
        <tr>
            <td><strong>${escapeHtml(donor.name)}</strong><div style="font-size:0.75rem; color:var(--gray);">${escapeHtml(donor.organization || "Individual donor")}</div></td>
            <td>${escapeHtml(donor.type)}</td>
            <td>${escapeHtml(donor.email || "—")}<div style="font-size:0.75rem; color:var(--gray);">${escapeHtml(donor.phone || "—")}</div></td>
            <td>${donor.lastDonation ? formatDate(donor.lastDonation) : "—"}</td>
            <td><span class="badge-${donor.status === "active" ? "active" : "inactive"}">${capitalize(donor.status || "active")}</span></td>
            <td>
                <div class="action-group">
                    <div class="donor-action-group" aria-label="Profile actions">
                        <button type="button" class="btn btn-outline btn-xs" data-action="view" data-donor-id="${escapeHtml(String(donor.id))}" title="Show this donor’s profile and donation history">View profile</button>
                        ${getUserRole() === "staff" ? '<span class="badge badge-pending">View only</span>' : '<button type="button" class="btn btn-outline btn-xs" data-action="edit" data-donor-id="' + escapeHtml(String(donor.id)) + '" title="Load this donor’s details into the edit form">Edit details</button>'}
                    </div>
                    ${
                      getUserRole() === "staff"
                        ? ""
                        : `<div class="donor-action-group donor-action-group--manage" aria-label="Donor status and record actions">
                        <button type="button" class="btn btn-outline btn-xs" data-action="toggle" data-donor-id="${escapeHtml(String(donor.id))}">${donor.status === "active" ? "Deactivate" : "Activate"}</button>
                        <button type="button" class="btn btn-danger btn-xs" data-action="delete" data-donor-id="${escapeHtml(String(donor.id))}">Delete</button>
                    </div>`
                    }
                </div>
            </td>
        </tr>
    `,
      )
      .join("") ||
    '<tr><td colspan="6" style="text-align:center; padding:2rem; color: var(--gray);">No donors match the current filter.</td></tr>';

  if (!donors.length) {
    const profileCard = document.getElementById("donorProfileCard");
    if (profileCard)
      profileCard.textContent = "No donor selected yet. Add a donor to view their details.";
    return;
  }

  tbody.querySelectorAll("[data-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const donorId = btn.dataset.donorId;
      const donor = getDonors().find((item) => String(item.id) === donorId);
      if (!donor) return;

      const action = btn.dataset.action;
      if (action === "edit") {
        populateDonorForm(donor);
      } else if (action === "view") {
        showDonorProfile(donor.id);
        document.getElementById("donorProfileOverlay")?.classList.add("active");
        document.getElementById("donorProfileClose")?.focus();
      } else if (action === "toggle") {
        toggleDonorStatus(donor.id);
      } else if (action === "delete") {
        deleteDonor(donor.id);
      }
    });
  });
}

function renderDonorContributions() {
  const tbody = document.getElementById("donorContributionsBody");
  if (!tbody) return;

  const searchValue = (document.getElementById("donorSearch")?.value || "").trim().toLowerCase();
  const donorProfiles = getDonors();
  const contributions = new Map();
  getDonations().forEach((donation) => {
    const matches = legacyDonorMatches(donation, donorProfiles);
    const profile = donation.donorId != null
      ? donorProfiles.find((donor) => String(donor.id) === String(donation.donorId))
      : matches.length === 1 ? matches[0] : null;
    const name = profile?.name || String(donation.donor || "").trim() || "Anonymous Donor";
    const key = profile ? `id:${profile.id}` : `unlinked:${donation.id}`;
    const organization = String(profile?.organization || "").toLowerCase();
    if (
      searchValue &&
      !name.toLowerCase().includes(searchValue) &&
      !organization.includes(searchValue)
    )
      return;
    if (!contributions.has(key)) contributions.set(key, { name, donations: [] });
    contributions.get(key).donations.push(donation);
  });

  const donors = [...contributions.values()]
    .map((donor) => {
      donor.donations.sort(
        (a, b) =>
          String(b.date || "").localeCompare(String(a.date || "")) || Number(b.id) - Number(a.id),
      );
      return donor;
    })
    .sort(
      (a, b) =>
        String(b.donations[0]?.date || "").localeCompare(String(a.donations[0]?.date || "")) ||
        a.name.localeCompare(b.name),
    );

  tbody.innerHTML =
    donors
      .map(({ name, donations }) => {
        const latest = donations[0];
        const contribution =
          latest.type === "cash" ? peso(latest.amount) : formatInKindDonation(latest);
        const status = normalizeDonationStatus(latest.status);
        const statusClass =
          status === "received" ? "pending" : status === "rejected" ? "rejected" : "success";
        return `<tr>
            <td><strong>${escapeHtml(name)}</strong></td>
            <td>${donations.length}</td>
            <td>${escapeHtml(contribution)}</td>
            <td>${latest.date ? formatDate(latest.date) : "—"}</td>
            <td><span class="badge badge-${statusClass}">${escapeHtml(status === "received" ? "Pending" : donationStatusLabel(latest))}</span></td>
        </tr>`;
      })
      .join("") ||
    `<tr><td colspan="5" class="empty-table">${searchValue ? "No donors match this search." : "No donation records have been added yet."}</td></tr>`;
}

function populateDonorForm(donor) {
  const fields = {
    donorId: donor.id,
    donorFullName: donor.name,
    donorType: donor.type,
    donorEmail: donor.email || "",
    donorPhone: donor.phone || "",
    donorOrganization: donor.organization || "",
    donorStatus: donor.status || "active",
    donorLastDonation: donor.lastDonation || "",
  };

  Object.entries(fields).forEach(([id, value]) => {
    const field = document.getElementById(id);
    if (field) field.value = value;
  });

  const submitButton = document.querySelector('#donorForm button[type="submit"]');
  if (submitButton) submitButton.textContent = "Save changes";
  const formStatus = document.getElementById("donorFormStatus");
  if (formStatus)
    formStatus.textContent = `Editing ${donor.name}. Update the fields, then select Save changes.`;

  const formTitle = document.getElementById("donorForm");
  if (formTitle) formTitle.scrollIntoView({ behavior: "smooth", block: "start" });
}

function resetDonorForm() {
  document.getElementById("donorForm")?.reset();
  document.getElementById("donorId").value = "";
  const submitButton = document.querySelector('#donorForm button[type="submit"]');
  if (submitButton) submitButton.textContent = "Save donor";
  const formStatus = document.getElementById("donorFormStatus");
  if (formStatus)
    formStatus.textContent = "Add a donor or choose Edit details from the list below.";
}

function toggleDonorStatus(donorId) {
  if (getUserRole() === "staff") return;
  const donors = getDonors();
  const donor = donors.find((item) => String(item.id) === String(donorId));
  if (!donor) return;

  donor.status = donor.status === "active" ? "inactive" : "active";
  try {
    saveDonors(donors);
  } catch (error) {
    console.error("Unable to update donor status.", error);
    window.alert("Unable to save this donor status in browser storage.");
    return;
  }
  renderDonorTable();
  showDonorProfile(donorId);
}

function deleteDonor(donorId) {
  if (getUserRole() === "staff") return;
  const donors = getDonors();
  const donor = donors.find((item) => String(item.id) === String(donorId));
  if (
    !donor ||
    !window.confirm(
      `Delete donor profile for ${donor.name}? Donation records will remain with their saved donor name, but the profile link will be removed.`,
    )
  )
    return;
  try {
    const donations = getDonations();
    let changedDonations = false;
    donations.forEach((donation) => {
      if (String(donation.donorId) !== String(donorId)) return;
      delete donation.donorId;
      changedDonations = true;
    });
    if (changedDonations) saveDonations(donations);
    saveDonors(donors.filter((item) => String(item.id) !== String(donorId)));
  } catch (error) {
    console.error("Unable to delete donor.", error);
    window.alert("Unable to delete this donor in browser storage.");
    return;
  }
  logActivity(`Deleted donor profile: ${donor.name}`);
  resetDonorForm();
  renderDonorTable();
}

function showDonorProfile(donorId) {
  const donor = getDonors().find((item) => String(item.id) === String(donorId));
  const profileCard = document.getElementById("donorProfileCard");
  if (!donor || !profileCard) return;

  const donors = getDonors();
  const records = getDonations();
  const donations = records.filter((item) => {
    if (item.donorId != null) return String(item.donorId) === String(donor.id);
    const matches = legacyDonorMatches(item, donors);
    return matches.length === 1 && matches[0].id === donor.id;
  })
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const totalContribution = donations
    .filter((item) => item.type === "cash" && !item.voidRecord &&
      ["verified", "allocated", "distributed", "completed"].includes(normalizeDonationStatus(item.status)))
    .reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const donationHistory = donations
    .map((item) => {
      const contribution =
        item.type === "cash" ? peso(item.amount) : escapeHtml(formatInKindDonation(item));
      return `<li><strong>${escapeHtml(donationReference(item.id))} — ${escapeHtml(donationStatusLabel(item))}</strong><span>${contribution}</span><small>${escapeHtml(item.category || "General donation")} · ${formatDate(item.date)}</small></li>`;
    })
    .join("");

  const needsReview = getUserRole() === "admin" ? records.filter((item) => {
    const matches = legacyDonorMatches(item, donors);
    return matches.length > 1 && matches.some((match) => match.id === donor.id);
  }) : [];
  profileCard.innerHTML = `
        <div class="beneficiary-detail-name"><span>DONOR</span><h3>${escapeHtml(donor.name)}</h3><p>${escapeHtml(donor.type)}</p></div>
        <div class="beneficiary-detail-grid">
        <div class="profile-row"><strong>Type</strong><span>${escapeHtml(donor.type)}</span></div>
        <div class="profile-row"><strong>Contact</strong><span>${escapeHtml(donor.phone || "—")}</span></div>
        <div class="profile-row"><strong>Email</strong><span>${escapeHtml(donor.email || "—")}</span></div>
        <div class="profile-row"><strong>Organization</strong><span>${escapeHtml(donor.organization || "—")}</span></div>
        <div class="profile-row"><strong>Status</strong><span><span class="badge-${donor.status === "active" ? "active" : "inactive"}">${capitalize(donor.status || "active")}</span></span></div>
        <div class="profile-row"><strong>Verified Cash Given</strong><span>${peso(totalContribution)}</span></div>
        <div class="profile-row"><strong>Donation Count</strong><span>${donations.length}</span></div>
        </div>
        <h3 class="history-heading">Donation History</h3>
        ${donationHistory ? `<ul class="history-list">${donationHistory}</ul>` : '<p class="muted-text">No donations recorded for this donor yet.</p>'}
        ${needsReview.length ? `<h3 class="history-heading">Confirm donor identity</h3><p>These records match more than one donor. Link a record only after checking its details.</p><ul class="history-list">${needsReview.map((item) => `<li><strong>${escapeHtml(donationReference(item.id))}</strong><span>${item.type === "cash" ? peso(item.amount) : escapeHtml(formatInKindDonation(item))} · ${formatDate(item.date)}</span><button type="button" class="btn btn-outline btn-xs" data-link-donation="${Number(item.id)}">Link to profile #${escapeHtml(donor.id)}</button></li>`).join("")}</ul>` : ""}
    `;
  profileCard.querySelectorAll("[data-link-donation]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (getUserRole() !== "admin") return;
      const latest = getDonations();
      const item = latest.find((record) => Number(record.id) === Number(button.dataset.linkDonation));
      if (!item || !legacyDonorMatches(item, getDonors()).some((match) => match.id === donor.id)) {
        showDonorProfile(donor.id);
        return;
      }
      if (!window.confirm(`Link ${donationReference(item.id)} to ${donor.name} (profile #${donor.id})?`)) return;
      button.disabled = true;
      item.donorId = donor.id;
      try {
        await saveConfirmedList(STORAGE_KEY, latest);
        logActivity(`Linked ${donationReference(item.id)} to donor profile #${donor.id}`);
        renderDonorContributions();
      } catch (error) {
        window.alert(error.message);
      }
      showDonorProfile(donor.id);
    });
  });
}

function syncDonorFromDonation(donation) {
  const donors = getDonors();
  const donor = donors.find((item) => String(item.id) === String(donation.donorId));
  if (!donor || !donation.date) return;
  if (!donor.lastDonation || donation.date > donor.lastDonation) donor.lastDonation = donation.date;
  saveDonors(donors);
}

function handleDonorSubmit(e) {
  e.preventDefault();
  if (getUserRole() === "staff") return;
  const donorId = document.getElementById("donorId").value || "";
  const donors = getDonors();
  const donorData = {
    name: document.getElementById("donorFullName").value.trim(),
    type: document.getElementById("donorType").value,
    email: document.getElementById("donorEmail").value.trim(),
    phone: document.getElementById("donorPhone").value.trim(),
    organization: document.getElementById("donorOrganization").value.trim(),
    status: document.getElementById("donorStatus").value,
    lastDonation: document.getElementById("donorLastDonation").value || "",
  };

  if (!donorData.name) return;

  if (donorId) {
    const index = donors.findIndex((item) => String(item.id) === donorId);
    if (index >= 0) {
      donors[index] = { ...donors[index], ...donorData };
    }
  } else {
    donors.push({ id: nextId(donors), ...donorData });
  }

  saveDonors(donors);
  if (donorId) {
    const donations = getDonations();
    let changed = false;
    donations.forEach((donation) => {
      if (String(donation.donorId) !== String(donorId)) return;
      donation.donor = donorData.name;
      changed = true;
    });
    if (changed) saveDonations(donations);
  }
  logActivity(`${donorId ? "Updated" : "Added"} donor ${donorData.name}`);
  resetDonorForm();
  renderDonorTable();
  renderAdminOverview();
}

/* ---------- BENEFICIARY MANAGEMENT ---------- */
function renderBeneficiaryTable() {
  const tbody = document.getElementById("beneficiaryTableBody");
  if (!tbody) return;
  const search = (document.getElementById("beneficiarySearch")?.value || "").trim().toLowerCase();
  const beneficiaries = getBeneficiaries()
    .filter(
      (beneficiary) =>
        beneficiary.name.toLowerCase().includes(search) ||
        (beneficiary.location || "").toLowerCase().includes(search) ||
        (beneficiary.type || "").toLowerCase().includes(search),
    )
    .sort((a, b) => a.name.localeCompare(b.name));

  tbody.innerHTML =
    beneficiaries
      .map(
        (beneficiary) => `
        <tr>
            <td><strong>${escapeHtml(beneficiary.name)}</strong></td>
            <td>${escapeHtml(beneficiary.type)}</td>
            <td>${escapeHtml(beneficiary.contact || "—")}</td>
            <td>${escapeHtml(beneficiary.location || "—")}</td>
            <td>${beneficiary.assistance.length}</td>
            <td><div class="action-group">
                <button type="button" class="btn btn-outline btn-xs" data-beneficiary-action="view" data-beneficiary-id="${escapeHtml(beneficiary.id)}">View</button>
                ${getUserRole() === "staff" ? '<span class="badge badge-pending">View Only</span>' : `<button type="button" class="btn btn-primary btn-xs" data-beneficiary-action="assistance" data-beneficiary-id="${escapeHtml(beneficiary.id)}">Record Assistance</button><button type="button" class="btn btn-outline btn-xs" data-beneficiary-action="edit" data-beneficiary-id="${escapeHtml(beneficiary.id)}">Edit</button><button type="button" class="btn btn-danger btn-xs" data-beneficiary-action="delete" data-beneficiary-id="${escapeHtml(beneficiary.id)}">Delete</button>`}
            </div></td>
        </tr>
    `,
      )
      .join("") ||
    (search
      ? '<tr><td colspan="6" class="empty-table beneficiary-empty"><strong>No matching beneficiaries</strong><span>Try another name, type, or location.</span></td></tr>'
      : '<tr><td colspan="6" class="empty-table beneficiary-empty"><strong>No beneficiaries yet</strong><span>Select Add Beneficiary to create your first record.</span></td></tr>');

  tbody.querySelectorAll("[data-beneficiary-action]").forEach((button) => {
    button.addEventListener("click", () => {
      const id = Number(button.dataset.beneficiaryId);
      if (button.dataset.beneficiaryAction === "view") showBeneficiaryProfile(id);
      if (button.dataset.beneficiaryAction === "assistance") openAssistanceModal(id);
      if (button.dataset.beneficiaryAction === "edit") editBeneficiary(id);
      if (button.dataset.beneficiaryAction === "delete") deleteBeneficiary(id);
    });
  });
  setText("beneficiaryRecordCount", beneficiaries.length);
}

function showBeneficiaryProfile(id) {
  const beneficiary = getBeneficiaries().find((item) => item.id === id);
  const profile = document.getElementById("beneficiaryProfile");
  if (!beneficiary || !profile) return;
  document.getElementById("beneficiaryProfileOverlay")?.classList.add("active");
  const history = beneficiary.assistance
    .map((item, index) => ({ ...item, historyIndex: index }))
    .filter((item) => item.distributionId == null)
    .sort((a, b) => b.date.localeCompare(a.date));
  const distributions = getDistributions().filter((item) => Number(item.beneficiaryId) === Number(id))
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  profile.innerHTML = `
        <div class="beneficiary-detail-name"><span>BENEFICIARY</span><h3>${escapeHtml(beneficiary.name)}</h3><p>${escapeHtml(beneficiary.type)}</p></div>
        <div class="beneficiary-detail-grid">
        <div class="profile-row"><strong>Type</strong><span>${escapeHtml(beneficiary.type)}</span></div>
        <div class="profile-row"><strong>Contact</strong><span>${escapeHtml(beneficiary.contact || "—")}</span></div>
        <div class="profile-row"><strong>Location</strong><span>${escapeHtml(beneficiary.location || "—")}</span></div>
        <div class="profile-row"><strong>Notes</strong><span>${escapeHtml(beneficiary.notes || "—")}</span></div>
        </div>
        <h3 class="history-heading">Distribution Records</h3>
        ${distributions.length ? `<ul class="history-list">${distributions.map((item) => `<li><strong>${escapeHtml(item.itemAmount || "—")}</strong><span>${escapeHtml(item.quantity || "—")}</span><small>${formatDate(item.date)} · ${escapeHtml(item.status || "—")} · ${escapeHtml(getProjects().find((project) => Number(project.id) === Number(item.projectId))?.name || "—")}</small></li>`).join("")}</ul>` : '<p class="muted-text">No distributions recorded yet.</p>'}
        <h3 class="history-heading">Assistance History</h3>
        ${history.length ? `<ul class="history-list">${history.map((item) => `<li><strong>${escapeHtml(item.description)}</strong><span>${escapeHtml(item.value || "—")}</span><small>${formatDate(item.date)} ${escapeHtml(item.status || "")}</small>${item.distributionId != null || getUserRole() === "staff" ? "" : `<div class="action-group"><button class="btn btn-outline btn-xs" type="button" data-assistance-edit="${item.historyIndex}" data-beneficiary-id="${escapeHtml(id)}">Edit</button><button class="btn btn-danger btn-xs" type="button" data-assistance-delete="${item.historyIndex}" data-beneficiary-id="${escapeHtml(id)}">Delete</button></div>`}</li>`).join("")}</ul>` : '<p class="muted-text">No assistance recorded yet.</p>'}
    `;
  profile.querySelectorAll("[data-assistance-edit]").forEach((button) =>
    button.addEventListener("click", () => {
      if (getUserRole() === "staff") return;
      const records = getBeneficiaries();
      const target = records.find((item) => item.id === Number(button.dataset.beneficiaryId));
      const index = Number(button.dataset.assistanceEdit);
      if (!target || !target.assistance[index]) return;
      const updated = promptRecordUpdate(target.assistance[index], [
        { key: "date", label: "Assistance date (YYYY-MM-DD)", type: "date", required: true },
        { key: "description", label: "Assistance description", required: true },
        { key: "value", label: "Quantity / value", required: true },
      ]);
      if (!updated) return;
      target.assistance[index] = updated;
      try {
        saveBeneficiaries(records);
      } catch (error) {
        console.error("Unable to update assistance history.", error);
        window.alert("Unable to save this assistance history change in browser storage.");
        return;
      }
      logActivity(`Updated assistance history for ${target.name}`);
      showBeneficiaryProfile(target.id);
      renderBeneficiaryTable();
    }),
  );
  profile.querySelectorAll("[data-assistance-delete]").forEach((button) =>
    button.addEventListener("click", () => {
      if (getUserRole() === "staff") return;
      const records = getBeneficiaries();
      const target = records.find((item) => item.id === Number(button.dataset.beneficiaryId));
      const index = Number(button.dataset.assistanceDelete);
      if (
        !target ||
        !target.assistance[index] ||
        !window.confirm("Delete this assistance history entry?")
      )
        return;
      target.assistance.splice(index, 1);
      try {
        saveBeneficiaries(records);
      } catch (error) {
        console.error("Unable to delete assistance history.", error);
        window.alert("Unable to delete this assistance history entry in browser storage.");
        return;
      }
      logActivity(`Deleted assistance history for ${target.name}`);
      showBeneficiaryProfile(target.id);
      renderBeneficiaryTable();
    }),
  );
}

function handleBeneficiarySubmit(event) {
  event.preventDefault();
  if (getUserRole() === "staff") return;
  const name = document.getElementById("beneficiaryName").value.trim();
  if (!name) return;
  const beneficiaries = getBeneficiaries();
  const existing = beneficiaries.find((item) => item.id === editingBeneficiaryId);
  const beneficiary = {
    ...(existing || { id: nextId(beneficiaries), assistance: [] }),
    name,
    type: document.getElementById("beneficiaryType").value,
    contact: document.getElementById("beneficiaryContact").value.trim(),
    location: document.getElementById("beneficiaryLocation").value.trim(),
    notes: document.getElementById("beneficiaryNotes").value.trim(),
  };
  if (existing) beneficiaries[beneficiaries.indexOf(existing)] = beneficiary;
  else beneficiaries.push(beneficiary);
  try {
    saveBeneficiaries(beneficiaries);
  } catch (error) {
    window.alert("Unable to save this beneficiary in browser storage.");
    return;
  }
  logActivity(`${existing ? "Updated" : "Added"} beneficiary ${name}`);
  resetBeneficiaryForm();
  document.getElementById("beneficiaryFormOverlay")?.classList.remove("active");
  renderBeneficiaryTable();
  renderAdminOverview();
}

function resetBeneficiaryForm() {
  document.getElementById("beneficiaryForm")?.reset();
  editingBeneficiaryId = null;
  setText("beneficiaryFormTitle", "Add Beneficiary");
}

function editBeneficiary(id) {
  if (getUserRole() === "staff") return;
  const beneficiary = getBeneficiaries().find((item) => item.id === id);
  if (!beneficiary) return;
  editingBeneficiaryId = id;
  document.getElementById("beneficiaryName").value = beneficiary.name;
  document.getElementById("beneficiaryType").value = beneficiary.type;
  document.getElementById("beneficiaryContact").value = beneficiary.contact || "";
  document.getElementById("beneficiaryLocation").value = beneficiary.location || "";
  document.getElementById("beneficiaryNotes").value = beneficiary.notes || "";
  setText("beneficiaryFormTitle", "Edit Beneficiary");
  document.getElementById("beneficiaryFormOverlay").classList.add("active");
  document.getElementById("beneficiaryName").focus();
}

function deleteBeneficiary(id) {
  if (getUserRole() === "staff") return;
  const beneficiaries = getBeneficiaries();
  const beneficiary = beneficiaries.find((item) => item.id === id);
  if (!beneficiary) return;
  const distributions = getDistributions();
  const linked = distributions.filter((item) => Number(item.beneficiaryId) === id);
  const message = linked.length
    ? `Delete ${beneficiary.name}, their assistance history, and ${linked.length} linked distribution record(s)?`
    : `Delete beneficiary ${beneficiary.name} and their assistance history?`;
  if (!window.confirm(message)) return;
  try {
    saveBeneficiaries(beneficiaries.filter((item) => item.id !== id));
    if (linked.length)
      saveStoredList(
        DISTRIBUTION_KEY,
        distributions.filter((item) => Number(item.beneficiaryId) !== id),
      );
  } catch (error) {
    console.error("Unable to delete beneficiary and linked records.", error);
    window.alert("Unable to delete the beneficiary and linked records in browser storage.");
    return;
  }
  logActivity(`Deleted beneficiary and linked records: ${beneficiary.name}`);
  renderBeneficiaryTable();
  renderDistributionTable();
  renderAdminOverview();
  if (editingBeneficiaryId === id) {
    resetBeneficiaryForm();
  }
}

function openAssistanceModal(id) {
  if (getUserRole() === "staff") return;
  const beneficiary = getBeneficiaries().find((item) => item.id === id);
  if (!beneficiary) return;
  document.getElementById("assistanceForm").reset();
  document.getElementById("assistanceBeneficiaryId").value = String(id);
  document.getElementById("assistanceDate").value = new Date().toISOString().slice(0, 10);
  setText("assistanceBeneficiaryName", beneficiary.name);
  document.getElementById("assistanceModalOverlay").classList.add("active");
}

function closeAssistanceModal() {
  document.getElementById("assistanceModalOverlay")?.classList.remove("active");
}

function handleAssistanceSubmit(event) {
  event.preventDefault();
  if (getUserRole() === "staff") return;
  const id = Number(document.getElementById("assistanceBeneficiaryId").value);
  const beneficiaries = getBeneficiaries();
  const beneficiary = beneficiaries.find((item) => item.id === id);
  if (!beneficiary) return;
  beneficiary.assistance.push({
    date: document.getElementById("assistanceDate").value,
    description: document.getElementById("assistanceDescription").value.trim(),
    value: document.getElementById("assistanceValue").value.trim(),
  });
  try {
    saveBeneficiaries(beneficiaries);
  } catch (error) {
    window.alert("Unable to save this assistance record in browser storage.");
    return;
  }
  logActivity(
    `Recorded assistance for ${beneficiary.name}: ${document.getElementById("assistanceDescription").value.trim()}`,
  );
  closeAssistanceModal();
  renderBeneficiaryTable();
  showBeneficiaryProfile(id);
}

/* ---------- PROJECT / ACTIVITY MANAGEMENT ---------- */
function selectableProjects(currentId) {
  return getProjects().filter((project) => project.status !== "Archived" || String(project.id) === String(currentId));
}

function populateProjectOptions(currentDonationProject) {
  document.querySelectorAll("[data-project-select]").forEach((select) => {
    const selected = select.value;
    const projects = selectableProjects(select.id === "donationProject" ? currentDonationProject : null);
    select.innerHTML =
      `<option value="">${escapeHtml(select.dataset.placeholder || "Select project")}</option>` +
      projects
        .map(
          (project) =>
            `<option value="${escapeHtml(project.id)}">${escapeHtml(project.name)}</option>`,
        )
        .join("");
    if (projects.some((project) => String(project.id) === selected)) select.value = selected;
  });
}

function renderProjectTable() {
  const tbody = document.getElementById("projectTableBody");
  if (!tbody) return;
  const projects = getProjects();
  const donations = getDonations();
  const distributions = getDistributions();
  const expenses = getExpenses();
  tbody.innerHTML =
    projects
      .map((project) => {
        const projectDonations = donations.filter((item) => Number(item.projectId) === project.id);
        const donated = projectDonations.reduce(
          (sum, item) => sum + (item.type === "cash" ? Number(item.amount || 0) : 0),
          0,
        );
        const verifiedExpenses = expenses
          .filter((item) => Number(item.projectId) === project.id && item.verified === true)
          .reduce((sum, item) => sum + Number(item.amount || 0), 0);
        const pendingExpenses = expenses
          .filter((item) => Number(item.projectId) === project.id && item.verified !== true)
          .reduce((sum, item) => sum + Number(item.amount || 0), 0);
        const beneficiaries = new Set(
          distributions
            .filter((item) => Number(item.projectId) === project.id)
            .map((item) => item.beneficiaryId),
        ).size;
        const distributionCount = distributions.filter(
          (item) => Number(item.projectId) === project.id,
        ).length;
        const linked = projectDonations.length || distributionCount ||
          expenses.some((item) => Number(item.projectId) === project.id) || project.donationIds?.length;
        return `<tr>
            <td data-label="Project"><strong>${escapeHtml(project.name)}</strong><div class="muted-text">${escapeHtml(project.description || "")}</div></td>
            <td data-label="Budget">${peso(project.budget)}</td><td data-label="Linked cash donations">${peso(donated)}</td><td data-label="Expenses"><strong>${peso(verifiedExpenses)} verified</strong><span class="muted-text">${peso(pendingExpenses)} pending</span></td><td data-label="Beneficiaries served">${beneficiaries}</td><td data-label="Distribution records">${distributionCount}</td>
            <td data-label="Status"><span class="badge ${project.status === "Active" ? "badge-success" : "badge-pending"}">${escapeHtml(project.status)}</span></td>
            <td data-label="Actions">${getUserRole() === "staff" ? "View only" : `<div class="action-group"><button class="btn btn-outline btn-xs" data-project-toggle="${escapeHtml(project.id)}">${project.status === "Active" ? "Pause" : "Activate"}</button><button class="btn btn-outline btn-xs" data-project-edit="${escapeHtml(project.id)}">Edit</button><button class="btn btn-outline btn-xs" data-project-archive="${escapeHtml(project.id)}" ${project.status === "Archived" ? "disabled" : ""}>${linked || project.status === "Archived" ? "Archive" : "Delete"}</button></div>`}</td>
        </tr>`;
      })
      .join("") ||
    '<tr><td colspan="8" class="empty-table">No projects yet. Add a project to get started.</td></tr>';
  tbody.querySelectorAll("[data-project-toggle]").forEach((button) =>
    button.addEventListener("click", () => {
      if (getUserRole() === "staff") return;
      const list = getProjects();
      const project = list.find((item) => item.id === Number(button.dataset.projectToggle));
      if (!project) return;
      project.status = project.status === "Active" ? "Paused" : "Active";
      try {
        saveStoredList(PROJECT_KEY, list);
      } catch (error) {
        console.error("Unable to update project status.", error);
        window.alert("Unable to save this project status in browser storage.");
        return;
      }
      logActivity(
        `${project.status === "Active" ? "Activated" : "Paused"} project: ${project.name}`,
      );
      renderProjectTable();
      renderAdminOverview();
    }),
  );
  tbody.querySelectorAll("[data-project-edit]").forEach((button) =>
    button.addEventListener("click", () => {
      if (getUserRole() === "staff") return;
      const list = getProjects();
      const project = list.find((item) => item.id === Number(button.dataset.projectEdit));
      if (!project) return;
      const updated = promptRecordUpdate(project, [
        { key: "name", label: "Project name", required: true },
        { key: "description", label: "Description" },
        { key: "budget", label: "Budget", type: "number", required: true },
        { key: "imageUrl", label: "Project image URL (optional)", type: "url" },
        {
          key: "deadline",
          label: "Campaign deadline (YYYY-MM-DD; leave blank if none)",
          type: "date",
        },
      ]);
      if (!updated || updated.budget < 0) {
        if (updated) window.alert("Budget cannot be negative.");
        return;
      }
      list[list.indexOf(project)] = updated;
      try {
        saveStoredList(PROJECT_KEY, list);
      } catch (error) {
        console.error("Unable to update project.", error);
        window.alert("Unable to save this project in browser storage.");
        return;
      }
      logActivity(`Updated project: ${updated.name}`);
      renderProjectTable();
      populateProjectOptions();
      renderAdminOverview();
    }),
  );
  tbody.querySelectorAll("[data-project-archive]").forEach((button) =>
    button.addEventListener("click", async () => {
      if (getUserRole() === "staff") return;
      const projects = getProjects();
      const project = projects.find((item) => item.id === Number(button.dataset.projectArchive));
      if (!project || project.status === "Archived") return;
      const linked = project.donationIds?.length || [getDonations(), getDistributions(), getExpenses()]
        .some((records) => records.some((item) => Number(item.projectId) === project.id));
      if (!window.confirm(linked ? `Archive ${project.name}? Existing records will keep their project link.`
        : `Delete ${project.name}? It has no linked transactions.`)) return;
      button.disabled = true;
      button.textContent = "Saving…";
      if (linked) project.status = "Archived";
      try {
        await saveConfirmedList(PROJECT_KEY, linked ? projects : projects.filter((item) => item.id !== project.id));
        logActivity(`${linked ? "Archived" : "Deleted"} project: ${project.name}`);
      } catch (error) {
        window.alert(error.message);
      }
      renderProjectTable();
      populateProjectOptions();
      renderAdminOverview();
    }),
  );
}

function handleProjectSubmit(event) {
  event.preventDefault();
  if (getUserRole() === "staff") return;
  const projects = getProjects();
  const project = {
    id: nextId(projects),
    name: document.getElementById("projectName").value.trim(),
    description: document.getElementById("projectDescription").value.trim(),
    budget: Number(document.getElementById("projectBudget").value),
    status: document.getElementById("projectStatus").value,
    deadline: document.getElementById("projectDeadline").value,
    imageUrl: document.getElementById("projectImageUrl").value.trim(),
    donationIds: [],
  };
  if (!project.name || !Number.isFinite(project.budget) || project.budget < 0) return;
  projects.push(project);
  try {
    saveStoredList(PROJECT_KEY, projects);
  } catch (error) {
    window.alert("Unable to save this project in browser storage.");
    return;
  }
  logActivity(`Created project: ${project.name}`);
  document.getElementById("projectForm").reset();
  renderProjectTable();
  populateProjectOptions();
  renderAdminOverview();
}

/* ---------- DISTRIBUTION MANAGEMENT ---------- */
function populateDistributionOptions() {
  populateProjectOptions();
  const beneficiariesSelect = document.getElementById("distributionBeneficiary");
  if (beneficiariesSelect) {
    beneficiariesSelect.innerHTML =
      '<option value="">Select beneficiary</option>' +
      getBeneficiaries()
        .map(
          (beneficiary) =>
            `<option value="${escapeHtml(beneficiary.id)}">${escapeHtml(beneficiary.name)}</option>`,
        )
        .join("");
  }
  const itemSelect = document.getElementById("distributionDonatedItem");
  if (itemSelect) {
    const selected = itemSelect.value;
    const items = calculateDonationBalances(getDonations(), getDistributions()).items.filter((item) => item.received > 0);
    itemSelect.innerHTML = '<option value="">Select a verified donated item</option>' + items.map((item) =>
      `<option value="${escapeHtml(item.key)}">${escapeHtml(item.name)} (${escapeHtml(item.unit)}) — ${escapeHtml(String(item.available))} available</option>`).join("");
    itemSelect.value = selected;
  }
}

function updateDistributionKind() {
  const kind = document.getElementById("distributionKind")?.value;
  const cash = kind === "cash";
  const item = kind === "in-kind";
  const cashGroup = document.getElementById("distributionCashGroup");
  const itemGroup = document.getElementById("distributionItemGroup");
  if (!cashGroup || !itemGroup) return;
  cashGroup.hidden = !cash;
  itemGroup.hidden = !item;
  document.getElementById("distributionCashAmount").required = cash;
  document.getElementById("distributionDonatedItem").required = item;
  document.getElementById("distributionItemCount").required = item;
  const balances = calculateDonationBalances(getDonations(), getDistributions());
  const selected = item && balances.items.find((entry) => entry.key === document.getElementById("distributionDonatedItem")?.value);
  setText("distributionBalanceHint", item
    ? (selected ? `${selected.name}: ${selected.available} ${selected.unit} available. ${selected.name.includes(",") ? "This is one combined record; individual items cannot be deducted separately until the donation is corrected." : "Only completed or distributed support is deducted."}` : "Choose the specific donated item. Record each different item in a separate distribution.")
    : (balances.cashNeedsReview ? "Older distributions need review before cash balances can be confirmed." : `Available cash: ${peso(balances.cashAvailable)}. Planned support is not deducted.`));
}

function renderDistributionTable() {
  const tbody = document.getElementById("distributionTableBody");
  if (!tbody) return;
  const projects = getProjects();
  const beneficiaries = getBeneficiaries();
  const distributions = getDistributions().sort((a, b) => b.date.localeCompare(a.date));
  tbody.innerHTML =
    distributions
      .map((item) => {
        const project = projects.find((record) => record.id === Number(item.projectId));
        const beneficiary = beneficiaries.find(
          (record) => record.id === Number(item.beneficiaryId),
        );
        return `<tr>
            <td><strong>DST-${escapeHtml(String(item.id).padStart(4, "0"))}</strong></td><td>${escapeHtml(project?.name || "Unknown project")}</td>
            <td>${escapeHtml(beneficiary?.name || item.beneficiaryName || "Unknown beneficiary")}</td>
            <td>${escapeHtml(item.kind === "in-kind" && item.itemName ? item.itemName : item.itemAmount)}</td><td>${escapeHtml(item.kind === "in-kind" && Number(item.itemQuantity) > 0 ? `${item.itemQuantity} ${item.itemUnit}` : item.quantity || "—")}</td><td>${formatDate(item.date)}</td>
            <td>${item.confirmed ? "Confirmed" : "Not confirmed"}</td>
            <td>${getUserRole() === "staff" ? `<span class="badge badge-${escapeHtml(String(item.status).toLowerCase())}">${escapeHtml(item.status)}</span>` : `<div class="action-group"><select class="form-control distribution-status" data-distribution-status="${escapeHtml(item.id)}">${DISTRIBUTION_STATUSES.map((status) => `<option ${status === item.status ? "selected" : ""}>${status}</option>`).join("")}</select><button class="btn btn-outline btn-xs" type="button" data-distribution-edit="${escapeHtml(item.id)}">Edit</button><button class="btn btn-danger btn-xs" type="button" data-distribution-delete="${escapeHtml(item.id)}">Delete</button></div>`}</td>
        </tr>`;
      })
      .join("") || '<tr><td colspan="8" class="empty-table">No distributions recorded.</td></tr>';
  tbody.querySelectorAll("[data-distribution-status]").forEach((select) =>
    select.addEventListener("change", async () => {
      if (getUserRole() === "staff") return;
      const list = getDistributions();
      const item = list.find((record) => record.id === Number(select.dataset.distributionStatus));
      if (!item || !DISTRIBUTION_STATUSES.includes(select.value)) return;
      item.status = select.value;
      try {
        await saveDistributionRecords(list);
      } catch (error) {
        console.error("Unable to update distribution status.", error);
        window.alert(error.message);
        renderDistributionTable();
        return;
      }
      logActivity(
        `Updated distribution DST-${escapeHtml(String(item.id).padStart(4, "0"))} to ${item.status}`,
      );
      renderDistributionTable();
      renderAdminOverview();
      populateDistributionOptions();
      updateDistributionKind();
    }),
  );
  tbody.querySelectorAll("[data-distribution-edit]").forEach((button) =>
    button.addEventListener("click", async () => {
      if (getUserRole() === "staff") return;
      const records = getDistributions();
      const item = records.find((record) => record.id === Number(button.dataset.distributionEdit));
      if (!item) return;
      let classified = { ...item };
      if (!["cash", "in-kind"].includes(item.kind)) {
        const choice = window.prompt("Classify this older record: enter cash or in-kind.", "");
        if (choice === null) return;
        const kind = choice.trim().toLowerCase();
        if (kind === "cash") {
          const value = window.prompt("Enter the cash amount in PHP (do not guess; check the original record).", "");
          if (value === null) return;
          const amount = Number(value);
          if (!Number.isFinite(amount) || amount <= 0) { window.alert("Enter a valid cash amount."); return; }
          classified = { ...classified, kind, cashAmount: amount };
        } else if (kind === "in-kind") {
          const options = calculateDonationBalances(getDonations(), records).items.filter((entry) => entry.received > 0);
          if (!options.length) { window.alert("Add or verify the matching donated item before classifying this record."); return; }
          const choiceText = options.map((entry, index) => `${index + 1}. ${entry.name} (${entry.unit})`).join("\n");
          const selected = window.prompt(`Select the matching donated item by number:\n${choiceText}`, "");
          if (selected === null) return;
          const target = options[Number(selected) - 1];
          if (!target) { window.alert("Choose a valid item number."); return; }
          const value = window.prompt(`Enter the quantity in ${target.unit} (check the original record).`, "");
          if (value === null) return;
          const amount = Number(value);
          if (!Number.isFinite(amount) || amount <= 0) { window.alert("Enter a valid item quantity."); return; }
          classified = { ...classified, kind, itemName: target.name, itemUnit: target.unit, itemQuantity: amount };
        } else { window.alert("Enter cash or in-kind."); return; }
      }
      const updated = promptRecordUpdate(classified, [
        { key: "category", label: "Category", required: true },
        { key: "itemAmount", label: "Items / assistance provided", required: true },
        { key: "quantity", label: "Quantity" },
        ...(classified.kind === "cash" ? [{ key: "cashAmount", label: "Cash amount (PHP)", type: "number", required: true }] : []),
        ...(classified.kind === "in-kind" ? [{ key: "itemQuantity", label: `Donated ${classified.itemName} quantity (${classified.itemUnit})`, type: "number", required: true }] : []),
        { key: "date", label: "Date (YYYY-MM-DD)", type: "date", required: true },
      ]);
      if (!updated) return;
      if ((classified.kind === "cash" && (!Number.isFinite(updated.cashAmount) || updated.cashAmount <= 0 || Math.abs(updated.cashAmount * 100 - Math.round(updated.cashAmount * 100)) > 0.000001)) || (classified.kind === "in-kind" && (!Number.isFinite(updated.itemQuantity) || updated.itemQuantity <= 0 || Math.abs(updated.itemQuantity * 1000 - Math.round(updated.itemQuantity * 1000)) > 0.000001))) { window.alert("Enter a positive cash amount with up to 2 decimal places or item quantity with up to 3 decimal places."); return; }
      const projectId = promptRelatedRecordId("Project ID", item.projectId, selectableProjects(item.projectId), true);
      if (projectId === undefined) return;
      const beneficiaryId = promptRelatedRecordId(
        "Beneficiary ID",
        item.beneficiaryId,
        getBeneficiaries(),
        false,
      );
      if (beneficiaryId === undefined) return;
      updated.projectId = projectId;
      updated.beneficiaryId = beneficiaryId;
      updated.beneficiaryName =
        getBeneficiaries().find((record) => record.id === beneficiaryId)?.name ||
        item.beneficiaryName;
      const confirmed = window.prompt("Confirmed? Enter yes or no.", item.confirmed ? "yes" : "no");
      if (confirmed === null) return;
      if (!["yes", "no"].includes(confirmed.trim().toLowerCase())) {
        window.alert("Enter yes or no for confirmation.");
        return;
      }
      updated.confirmed = confirmed.trim().toLowerCase() === "yes";
      records[records.indexOf(item)] = updated;
      try {
        await saveDistributionRecords(records);
      } catch (error) {
        console.error("Unable to update distribution.", error);
        window.alert(error.message);
        return;
      }
      logActivity(`Updated distribution DST-${escapeHtml(String(item.id).padStart(4, "0"))}`);
      renderDistributionTable();
      renderBeneficiaryTable();
      renderProjectTable();
      renderAdminOverview();
      populateDistributionOptions();
      updateDistributionKind();
    }),
  );
  tbody.querySelectorAll("[data-distribution-delete]").forEach((button) =>
    button.addEventListener("click", async () => {
      if (getUserRole() === "staff") return;
      const records = getDistributions();
      const item = records.find(
        (record) => record.id === Number(button.dataset.distributionDelete),
      );
      if (
        !item ||
        !window.confirm(
          `Delete distribution DST-${escapeHtml(String(item.id).padStart(4, "0"))}? Its matching assistance-history entry will also be removed.`,
        )
      )
        return;
      try {
        await saveDistributionRecords(
          records.filter((record) => record.id !== item.id),
        );
      } catch (error) {
        console.error("Unable to delete distribution.", error);
        window.alert(error.message);
        return;
      }
      logActivity(`Deleted distribution DST-${escapeHtml(String(item.id).padStart(4, "0"))}`);
      renderDistributionTable();
      renderBeneficiaryTable();
      renderProjectTable();
      renderAdminOverview();
      populateDistributionOptions();
      updateDistributionKind();
    }),
  );
  setText("distributionRecordCount", distributions.length);
}

async function handleDistributionSubmit(event) {
  event.preventDefault();
  if (getUserRole() === "staff") return;
  const errorBox = document.getElementById("distributionFormError");
  const showError = (message) => {
    if (errorBox) {
      errorBox.textContent = message;
      errorBox.hidden = false;
    } else window.alert(message);
  };
  if (errorBox) errorBox.hidden = true;
  const projectId = Number(document.getElementById("distributionProject").value);
  const beneficiaryId = Number(document.getElementById("distributionBeneficiary").value);
  const project = getProjects().find((item) => Number(item.id) === projectId);
  const beneficiary = getBeneficiaries().find((item) => Number(item.id) === beneficiaryId);
  if (!project || project.status === "Archived" || !beneficiary) {
    showError("Select an available project and beneficiary before saving. Refresh the page if either record is no longer available.");
    return;
  }
  const list = getDistributions();
  const kind = document.getElementById("distributionKind").value;
  const cashAmount = Number(document.getElementById("distributionCashAmount").value);
  const itemCount = Number(document.getElementById("distributionItemCount").value);
  const selectedItem = calculateDonationBalances(getDonations(), list).items.find((item) => item.key === document.getElementById("distributionDonatedItem").value);
  if ((kind === "cash" && (!Number.isFinite(cashAmount) || cashAmount <= 0 || Math.abs(cashAmount * 100 - Math.round(cashAmount * 100)) > 0.000001)) ||
      (kind === "in-kind" && (!selectedItem || !Number.isFinite(itemCount) || itemCount <= 0 || Math.abs(itemCount * 1000 - Math.round(itemCount * 1000)) > 0.000001)) ||
      !["cash", "in-kind"].includes(kind)) {
    showError("Choose a support type and enter a valid cash amount or donated-item quantity.");
    return;
  }
  const record = {
    id: nextId(list),
    projectId,
    beneficiaryId,
    beneficiaryName: beneficiary.name,
    ...(document.getElementById("distributionRequest")?.value ? { assistanceRequestId: Number(document.getElementById("distributionRequest").value) } : {}),
    category: document.getElementById("distributionCategory").value,
    itemAmount: document.getElementById("distributionItemAmount").value.trim(),
    quantity: document.getElementById("distributionQuantity").value.trim(),
    date: document.getElementById("distributionDate").value,
    confirmed: document.getElementById("distributionConfirmed").checked,
    status: document.getElementById("distributionStatus").value,
    kind,
    ...(kind === "cash" ? { cashAmount } : { itemName: selectedItem.name, itemUnit: selectedItem.unit, itemQuantity: itemCount }),
  };
  if (!record.itemAmount) {
    showError("Enter the item or amount details before saving.");
    return;
  }
  if (record.assistanceRequestId && (record.status !== "Planned" || !remoteAssistanceRequests?.some((request) => request.id === record.assistanceRequestId && request.status === "Approved"))) {
    showError("For an assistance pickup, select a currently approved request and save the distribution as Planned.");
    return;
  }
  const submit = event.currentTarget.querySelector('button[type="submit"]');
  if (submit.disabled) return;
  submit.disabled = true;
  list.push(record);
  try {
    await saveDistributionRecords(list);
  } catch (error) {
    showError(`Could not save the distribution: ${error.message}`);
    return;
  } finally {
    submit.disabled = false;
  }
  logActivity(
    `Recorded distribution DST-${String(record.id).padStart(4, "0")} to ${beneficiary.name}`,
  );
  document.getElementById("distributionForm").reset();
  populateDistributionOptions();
  updateDistributionKind();
  document.getElementById("distributionDate").value = new Date().toISOString().slice(0, 10);
  renderDistributionTable();
  renderProjectTable();
  renderBeneficiaryTable();
  renderAdminOverview();
}

/* ---------- EXPENSE MANAGEMENT ---------- */
function updateExpenseFundingPreview() {
  const preview = document.getElementById("expenseFundingPreview");
  if (!preview) return;
  const projectId = Number(document.getElementById("expenseProject")?.value);
  const amount = Number(document.getElementById("expenseAmount")?.value);
  if (!projectId) {
    preview.classList.remove("is-over-budget");
    preview.textContent = "Choose a project to preview its available funds.";
    return;
  }

  const funding = getProjectFundingSummary(projectId);
  const amountToRecord = Number.isFinite(amount) && amount > 0 ? amount : 0;
  const estimatedBalance = funding.available - amountToRecord;
  const project = getProjects().find((item) => Number(item.id) === projectId);
  preview.classList.toggle("is-over-budget", estimatedBalance < 0);
  preview.innerHTML = `<strong>${escapeHtml(project?.name || "Selected project")}</strong>
        <span>Allocated funds: ${peso(funding.allocated)}</span>
        <span>Available after verified expenses: ${peso(funding.available)}</span>
        <span>Estimated balance after this expense is verified: ${peso(estimatedBalance)}</span>
        ${estimatedBalance < 0 ? '<span class="expense-funding-warning">This expense would exceed the currently available allocated funds.</span>' : ""}
        <small>Estimate only. Pending expenses are not counted until verified.</small>`;
}

async function deleteStoredExpenseReceipt(proof) {
  if (!proof?.path) return;
  const { error } = await supabaseClient.storage
    .from(DONATION_RECEIPTS_BUCKET)
    .remove([proof.path]);
  if (error) throw new Error(`Unable to remove the expense receipt: ${error.message}`);
}

async function replaceExpenseReceipt(expenseId, fileInput) {
  if (getUserRole() !== "admin") return;
  const file = fileInput.files?.[0];
  if (!file) return;
  const expenses = getExpenses();
  const expense = expenses.find((item) => Number(item.id) === Number(expenseId));
  if (!expense) {
    window.alert("This expense record no longer exists. Refresh the page and try again.");
    fileInput.value = "";
    return;
  }

  let uploadedProof = null;
  const previousProof = expense.proof;
  const originalStorage = localStorage.getItem(EXPENSE_KEY);
  try {
    uploadedProof = await uploadExpenseReceipt(file, expense.id);
    expense.proof = uploadedProof;
    await saveStoredList(EXPENSE_KEY, expenses);
  } catch (error) {
    console.error("Unable to upload or save the expense receipt.", error);
    if (originalStorage !== null) localStorage.setItem(EXPENSE_KEY, originalStorage);
    else localStorage.removeItem(EXPENSE_KEY);
    if (uploadedProof) {
      try {
        await deleteStoredExpenseReceipt(uploadedProof);
      } catch (cleanupError) {
        console.error("Unable to remove the unused expense receipt upload.", cleanupError);
        showSystemStatus(
          `Receipt upload failed, and the unused file could not be removed: ${cleanupError.message}`,
          true,
        );
      }
    }
    window.alert(`Unable to save the expense receipt: ${error.message}`);
    fileInput.value = "";
    return;
  }

  if (previousProof?.path) {
    try {
      await deleteStoredExpenseReceipt(previousProof);
    } catch (error) {
      console.error("Expense was saved, but its previous receipt could not be removed.", error);
      showSystemStatus(
        `Expense receipt was replaced, but the old private file could not be removed: ${error.message}`,
        true,
      );
    }
  }
  logActivity(`Uploaded expense receipt: ${expense.description}`);
  fileInput.value = "";
  renderExpenseTable();
}

function renderExpenseTable() {
  const tbody = document.getElementById("expenseTableBody");
  if (!tbody) return;
  const projects = getProjects();
  const expenses = getExpenses().sort((a, b) => b.date.localeCompare(a.date));
  const expenseRows = expenses
    .map((expense) => {
      const project = projects.find((item) => item.id === Number(expense.projectId));
      const receipt =
        [
          getUserRole() === "admin" && expense.proof?.path
            ? `<button class="btn btn-outline btn-xs" type="button" data-expense-receipt="${escapeHtml(expense.proof.path)}">View receipt</button>${expense.proof.name ? `<br><small>${escapeHtml(expense.proof.name)}</small>` : ""}`
            : "",
          escapeHtml(expense.reference || ""),
        ]
          .filter(Boolean)
          .join("<br>") || "—";
      const verified = expense.verified === true;
      const status = verified
        ? '<span class="badge badge-success">Verified</span>'
        : '<span class="badge badge-pending">Pending verification</span>';
      const action =
        getUserRole() === "staff"
          ? '<span class="badge badge-pending">View only</span>'
          : `<div class="action-group"><button class="btn btn-outline btn-xs" type="button" data-expense-upload="${Number(expense.id)}">${expense.proof?.path ? "Replace receipt" : "Upload receipt"}</button><button class="btn ${verified ? "btn-outline" : "btn-primary"} btn-xs" type="button" data-expense-verify="${Number(expense.id)}">${verified ? "Mark Pending" : "Verify"}</button><button class="btn btn-outline btn-xs" type="button" data-expense-edit="${Number(expense.id)}">Edit</button><button class="btn btn-danger btn-xs" type="button" data-expense-delete="${Number(expense.id)}">Delete</button></div>`;
      return `<tr><td>${escapeHtml(expense.description)}</td><td>${peso(expense.amount)}</td><td>${formatDate(expense.date)}</td><td>${escapeHtml(project?.name || "—")}</td><td>${escapeHtml(expense.category)}</td><td>${receipt}</td><td>${status}</td><td>${action}</td></tr>`;
    })
    .join("");
  tbody.innerHTML =
    expenseRows || '<tr><td colspan="8" class="empty-table">No expenses recorded.</td></tr>';
  setText("expenseRecordCount", expenses.length);
  setText("expenseTotal", peso(expenses.reduce((sum, item) => sum + Number(item.amount || 0), 0)));
  setText(
    "expenseVerifiedTotal",
    peso(
      expenses
        .filter((item) => item.verified === true)
        .reduce((sum, item) => sum + Number(item.amount || 0), 0),
    ),
  );
  updateExpenseFundingPreview();
  tbody.querySelectorAll("[data-expense-receipt]").forEach((button) =>
    button.addEventListener("click", async () => {
      try {
        await openExpenseReceipt(button.dataset.expenseReceipt);
      } catch (error) {
        console.error("Unable to open expense receipt.", error);
        window.alert(error.message);
      }
    }),
  );
  tbody.querySelectorAll("[data-expense-upload]").forEach((button) =>
    button.addEventListener("click", () => {
      const fileInput = document.getElementById("expenseReceiptReplace");
      if (!fileInput) return;
      fileInput.dataset.expenseId = button.dataset.expenseUpload;
      fileInput.click();
    }),
  );
  tbody.querySelectorAll("[data-expense-verify]").forEach((button) =>
    button.addEventListener("click", async () => {
      if (getUserRole() === "staff") return;
      const records = getExpenses();
      const expense = records.find(
        (item) => Number(item.id) === Number(button.dataset.expenseVerify),
      );
      if (!expense) return;
      button.disabled = true;
      button.textContent = "Saving…";
      expense.verified = expense.verified !== true;
      try {
        await saveConfirmedList(EXPENSE_KEY, records);
      } catch (error) {
        console.error("Unable to update expense verification.", error);
        window.alert(`Verification could not be confirmed. ${error.message}`);
        renderExpenseTable();
        return;
      }
      logActivity(`${expense.verified ? "Verified" : "Reopened"} expense: ${expense.description}`);
      renderExpenseTable();
      renderProjectTable();
      renderAdminOverview();
      renderPublicPage();
    }),
  );
  tbody.querySelectorAll("[data-expense-edit]").forEach((button) =>
    button.addEventListener("click", () => {
      if (getUserRole() === "staff") return;
      const records = getExpenses();
      const expense = records.find(
        (item) => Number(item.id) === Number(button.dataset.expenseEdit),
      );
      if (!expense) return;
      const updated = promptRecordUpdate(expense, [
        { key: "description", label: "Description", required: true },
        { key: "amount", label: "Amount", type: "number", required: true },
        { key: "date", label: "Date (YYYY-MM-DD)", type: "date", required: true },
        { key: "category", label: "Category", required: true },
        { key: "reference", label: "Receipt / reference" },
      ]);
      if (!updated || updated.amount <= 0) {
        if (updated) window.alert("Expense amount must be greater than zero.");
        return;
      }
      const projectId = promptRelatedRecordId("Project ID", expense.projectId, selectableProjects(expense.projectId), true);
      if (projectId === undefined) return;
      updated.projectId = projectId;
      updated.verified = false;
      records[records.indexOf(expense)] = updated;
      try {
        saveStoredList(EXPENSE_KEY, records);
      } catch (error) {
        console.error("Unable to update expense.", error);
        window.alert("Unable to save this expense in browser storage.");
        return;
      }
      logActivity(`Updated expense and reset verification: ${updated.description}`);
      renderExpenseTable();
      renderProjectTable();
      renderAdminOverview();
      renderPublicPage();
    }),
  );
  tbody.querySelectorAll("[data-expense-delete]").forEach((button) =>
    button.addEventListener("click", async () => {
      if (getUserRole() === "staff") return;
      const records = getExpenses();
      const expense = records.find(
        (item) => Number(item.id) === Number(button.dataset.expenseDelete),
      );
      if (!expense || !window.confirm(`Delete expense "${expense.description}"?`)) return;
      const originalStorage = localStorage.getItem(EXPENSE_KEY);
      try {
        await saveStoredList(
          EXPENSE_KEY,
          records.filter((item) => item.id !== expense.id),
        );
      } catch (error) {
        if (originalStorage !== null) localStorage.setItem(EXPENSE_KEY, originalStorage);
        else localStorage.removeItem(EXPENSE_KEY);
        console.error("Unable to delete expense.", error);
        window.alert("Unable to delete this expense in browser storage.");
        return;
      }
      if (expense.proof?.path) {
        try {
          await deleteStoredExpenseReceipt(expense.proof);
        } catch (error) {
          console.error("Expense was deleted, but its receipt could not be removed.", error);
          showSystemStatus(
            `Expense deleted, but its private receipt could not be removed: ${error.message}`,
            true,
          );
        }
      }
      logActivity(`Deleted expense: ${expense.description}`);
      renderExpenseTable();
      renderProjectTable();
      renderAdminOverview();
      renderPublicPage();
    }),
  );
}

async function handleExpenseReceiptReplace(event) {
  const input = event.currentTarget;
  const expenseId = input.dataset.expenseId;
  delete input.dataset.expenseId;
  await replaceExpenseReceipt(expenseId, input);
}

async function handleExpenseSubmit(event) {
  event.preventDefault();
  if (getUserRole() === "staff" || expenseSaveInProgress) return;
  const amount = Number(document.getElementById("expenseAmount").value);
  const description = document.getElementById("expenseDescription").value.trim();
  const date = document.getElementById("expenseDate").value;
  const category = document.getElementById("expenseCategory").value.trim();
  if (!description || !category || !Number.isFinite(amount) || amount <= 0 || !date) return;
  const receiptFile = document.getElementById("expenseReceipt").files?.[0];
  if (receiptFile && !DONATION_RECEIPT_TYPES.has(receiptFile.type)) {
    window.alert("Choose a PDF, JPEG, PNG, or WebP receipt.");
    return;
  }
  if (receiptFile && (receiptFile.size <= 0 || receiptFile.size > MAX_UPLOAD_BYTES)) {
    window.alert("Receipt files must be between 1 byte and 30 MB.");
    return;
  }
  const expenses = getExpenses();
  const expense = {
    id: nextId(expenses),
    description,
    amount,
    date,
    category,
    projectId: Number(document.getElementById("expenseProject").value) || null,
    reference: document.getElementById("expenseReference").value.trim(),
    verified: false,
  };
  let uploadedProof = null;
  const originalStorage = localStorage.getItem(EXPENSE_KEY);
  const submitButton = event.currentTarget.querySelector('button[type="submit"]');
  expenseSaveInProgress = true;
  if (submitButton) submitButton.disabled = true;
  try {
    if (receiptFile) {
      uploadedProof = await uploadExpenseReceipt(receiptFile, expense.id);
      expense.proof = uploadedProof;
    }
    expenses.push(expense);
    await saveStoredList(EXPENSE_KEY, expenses);
  } catch (error) {
    console.error("Unable to record expense.", error);
    if (originalStorage !== null) localStorage.setItem(EXPENSE_KEY, originalStorage);
    else localStorage.removeItem(EXPENSE_KEY);
    if (uploadedProof) {
      try {
        await deleteStoredExpenseReceipt(uploadedProof);
      } catch (cleanupError) {
        console.error("Unable to remove the unused expense receipt upload.", cleanupError);
        showSystemStatus(
          `Expense save failed, and its unused receipt could not be removed: ${cleanupError.message}`,
          true,
        );
      }
    }
    window.alert(`Unable to save this expense: ${error.message}`);
    return;
  } finally {
    expenseSaveInProgress = false;
    if (submitButton) submitButton.disabled = false;
  }
  logActivity(`Recorded expense: ${description} (${peso(amount)})`);
  document.getElementById("expenseForm").reset();
  document.getElementById("expenseDate").value = new Date().toISOString().slice(0, 10);
  renderExpenseTable();
  renderProjectTable();
  renderAdminOverview();
  renderPublicPage();
}

/* ---------- REPORTS ---------- */
function buildReportData(type, from, to) {
  const inRange = (date) => (!from || date >= from) && (!to || date <= to);
  if (type === "events") {
    return {
      headers: ["Title", "Date", "Location", "Status", "Description"],
      rows: kbkEvents
        .filter((item) => inRange(item.date))
        .map((item) => [item.title, item.date, item.location, item.status, item.description]),
    };
  }
  const donations = getDonations();
  const donors = getDonors();
  const beneficiaries = getBeneficiaries();
  const projects = getProjects();
  const distributions = getDistributions();
  const expenses = getExpenses();
  const projectName = (id) =>
    projects.find((project) => Number(project.id) === Number(id))?.name || "";
  const beneficiaryName = (distribution) =>
    beneficiaries.find(
      (beneficiary) => Number(beneficiary.id) === Number(distribution.beneficiaryId),
    )?.name ||
    distribution.beneficiaryName ||
    "";

  if (type === "all") {
    const headers = [
      "Record Type",
      "Record ID",
      "Name / Description",
      "Related Person",
      "Project",
      "Category",
      "Type",
      "Amount / Budget",
      "Item / Details",
      "Quantity",
      "Unit",
      "Date",
      "Status",
      "Contact",
      "Location",
      "Additional Details",
    ];
    const rows = [
      ...donations
        .filter((record) => inRange(record.date))
        .map((record) => [
          "Donation",
          donationReference(record.id),
          getDonationDonorName(record),
          "",
          projectName(record.projectId),
          record.category,
          record.type === "cash" ? "Cash" : "In-kind",
          record.type === "cash" ? record.amount : "",
          record.type === "in-kind" ? record.item : "",
          record.quantity ?? "",
          record.unit || "",
          record.date,
          donationStatusLabel(record),
          "",
          "",
          record.voidRecord
            ? `Voided on ${record.voidRecord.date || ""} · ${record.voidRecord.reason || ""}`
            : record.type === "in-kind" ? formatInKindDonation(record) : "",
        ]),
      ...donors
        .filter((record) => !record.lastDonation || inRange(record.lastDonation))
        .map((record) => [
          "Donor",
          record.id ?? "",
          record.name,
          "",
          record.organization || "",
          "",
          record.type,
          "",
          "",
          "",
          "",
          record.lastDonation || "",
          record.status,
          [record.email, record.phone].filter(Boolean).join(" | "),
          "",
          "",
        ]),
      ...beneficiaries.map((record) => [
        "Beneficiary",
        record.id ?? "",
        record.name,
        "",
        "",
        "",
        record.type,
        "",
        "",
        "",
        "",
        "",
        "",
        record.contact,
        record.location,
        `${(record.assistance || []).length} assistance record(s)`,
      ]),
      ...distributions
        .filter((record) => inRange(record.date))
        .map((record) => [
          "Distribution",
          record.id ?? "",
          record.itemAmount || "Distribution",
          beneficiaryName(record),
          projectName(record.projectId),
          "",
          record.category || "",
          record.amount ?? "",
          record.itemAmount || "",
          record.quantity ?? "",
          record.unit || "",
          record.date || "",
          record.status || "",
          "",
          "",
          `Confirmed: ${record.confirmed === true ? "Yes" : "No"}`,
        ]),
      ...expenses
        .filter((record) => inRange(record.date))
        .map((record) => [
          "Expense",
          record.id ?? "",
          record.description,
          "",
          projectName(record.projectId),
          record.category,
          "",
          record.amount,
          "",
          "",
          "",
          record.date,
          record.verified ? "Verified" : "Pending",
          "",
          "",
          record.reference || "",
        ]),
      ...projects.map((record) => {
        const projectDonations = donations.filter(
          (donation) => Number(donation.projectId) === Number(record.id) && inRange(donation.date),
        );
        const projectExpenses = expenses.filter(
          (expense) => Number(expense.projectId) === Number(record.id) && inRange(expense.date),
        );
        const cashReceived = projectDonations
          .filter(
            (donation) =>
              donation.type === "cash" &&
              ["verified", "allocated", "distributed", "completed"].includes(
                normalizeDonationStatus(donation.status),
              ),
          )
          .reduce((sum, donation) => sum + Number(donation.amount || 0), 0);
        return [
          "Project",
          record.id ?? "",
          record.name,
          "",
          "",
          "",
          "",
          record.budget ?? "",
          record.description || "",
          "",
          "",
          "",
          record.status || "",
          "",
          "",
          `Verified cash received in range: ${peso(cashReceived)}; Expense records in range: ${projectExpenses.length}`,
        ];
      }),
    ];
    return { headers, rows };
  }

  if (type === "donations") {
    return {
      headers: [
        "Donation ID",
        "Donor",
        "Type",
        "Amount",
        "Item",
        "Quantity",
        "Unit",
        "Date",
        "Purpose",
        "Project",
        "Status",
        "Void date",
        "Void reason",
      ],
      rows: donations
        .filter((record) => inRange(record.date))
        .map((record) => [
          donationReference(record.id),
          getDonationDonorName(record),
          record.type,
          record.type === "cash" ? record.amount : "",
          record.item,
          record.quantity ?? "",
          record.unit || "",
          record.date,
          record.category,
          projectName(record.projectId),
          donationStatusLabel(record),
          record.voidRecord?.date || "",
          record.voidRecord?.reason || "",
        ]),
    };
  }
  if (type === "donors") {
    return {
      headers: [
        "Donor ID",
        "Name",
        "Type",
        "Email",
        "Phone",
        "Organization",
        "Status",
        "Last Donation",
      ],
      rows: donors
        .filter((record) => !record.lastDonation || inRange(record.lastDonation))
        .map((record) => [
          record.id ?? "",
          record.name,
          record.type,
          record.email,
          record.phone,
          record.organization,
          record.status,
          record.lastDonation,
        ]),
    };
  }
  if (type === "beneficiaries") {
    return {
      headers: ["Beneficiary ID", "Name", "Type", "Contact", "Location", "Assistance Records"],
      rows: beneficiaries
        .map((record) => ({
          ...record,
          assistance: (record.assistance || []).filter((item) => {
            if (!from && !to) return true;
            return item.date && inRange(item.date);
          }),
        }))
        .filter((record) => (!from && !to) || record.assistance.length)
        .map((record) => [
          record.id ?? "",
          record.name,
          record.type,
          record.contact,
          record.location,
          record.assistance.length,
        ]),
    };
  }
  if (type === "inventory") {
    return {
      headers: ["Donation ID", "Donor", "Item", "Quantity", "Unit", "Date", "Status"],
      rows: donations
        .filter((record) => record.type === "in-kind" && inRange(record.date))
        .map((record) => [
          donationReference(record.id),
          getDonationDonorName(record),
          record.item,
          record.quantity ?? "",
          record.unit || "",
          record.date,
          donationStatusLabel(record),
        ]),
    };
  }
  if (type === "distributions") {
    return {
      headers: [
        "Distribution ID",
        "Project",
        "Beneficiary",
        "Item / Amount",
        "Quantity",
        "Date",
        "Confirmed",
        "Status",
      ],
      rows: distributions
        .filter((record) => inRange(record.date))
        .map((record) => [
          record.id,
          projectName(record.projectId),
          beneficiaryName(record),
          record.itemAmount,
          record.quantity,
          record.date,
          record.confirmed,
          record.status,
        ]),
    };
  }
  if (type === "expenses") {
    return {
      headers: [
        "Expense ID",
        "Description",
        "Amount",
        "Date",
        "Project",
        "Category",
        "Reference",
        "Status",
      ],
      rows: expenses
        .filter((record) => inRange(record.date))
        .map((record) => [
          record.id ?? "",
          record.description,
          record.amount,
          record.date,
          projectName(record.projectId),
          record.category,
          record.reference,
          record.verified ? "Verified" : "Pending",
        ]),
    };
  }
  if (type === "projects") {
    return {
      headers: [
        "Project ID",
        "Project",
        "Budget",
        "Verified Cash Received",
        "Verified Expenses",
        "Beneficiaries Helped",
        "Distributions",
        "Status",
      ],
      rows: projects.map((project) => {
        const projectDonations = donations.filter(
          (donation) => Number(donation.projectId) === Number(project.id) && inRange(donation.date),
        );
        const projectExpenses = expenses.filter(
          (expense) => Number(expense.projectId) === Number(project.id) && inRange(expense.date),
        );
        const projectDistributions = distributions.filter(
          (distribution) =>
            Number(distribution.projectId) === Number(project.id) && inRange(distribution.date),
        );
        const verifiedCash = projectDonations
          .filter(
            (donation) =>
              donation.type === "cash" &&
              ["verified", "allocated", "distributed", "completed"].includes(
                normalizeDonationStatus(donation.status),
              ),
          )
          .reduce((sum, donation) => sum + Number(donation.amount || 0), 0);
        const verifiedExpenses = projectExpenses
          .filter((expense) => expense.verified)
          .reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
        return [
          project.id ?? "",
          project.name,
          project.budget,
          verifiedCash,
          verifiedExpenses,
          new Set(
            projectDistributions
              .map((distribution) =>
                distribution.beneficiaryId != null
                  ? `id:${distribution.beneficiaryId}`
                  : distribution.beneficiaryName
                    ? `name:${String(distribution.beneficiaryName).toLocaleLowerCase()}`
                    : "",
              )
              .filter(Boolean),
          ).size,
          projectDistributions.length,
          project.status,
        ];
      }),
    };
  }
  if (type === "monthly" || type === "annual") {
    const headers = [
      type === "annual" ? "Year" : "Month",
      "Donation Records",
      "Verified Cash Donations",
      "Verified Cash Received",
      "Verified Expenses",
    ];
    const periods = new Map();
    const getPeriod = (date) => {
      const key = type === "annual" ? date.slice(0, 4) : date.slice(0, 7);
      if (!periods.has(key))
        periods.set(key, { donations: 0, verifiedCashCount: 0, cash: 0, expenses: 0 });
      return periods.get(key);
    };
    donations
      .filter((record) => record.date && inRange(record.date))
      .forEach((record) => {
        const period = getPeriod(record.date);
        period.donations += 1;
        if (
          record.type === "cash" &&
          ["verified", "allocated", "distributed", "completed"].includes(
            normalizeDonationStatus(record.status),
          )
        ) {
          period.cash += Number(record.amount || 0);
          period.verifiedCashCount += 1;
        }
      });
    expenses
      .filter((record) => record.date && inRange(record.date) && record.verified)
      .forEach((record) => {
        const period = getPeriod(record.date);
        period.expenses += Number(record.amount || 0);
      });
    return {
      headers,
      rows: [...periods.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([period, data]) => [
          period,
          data.donations,
          data.verifiedCashCount,
          data.cash,
          data.expenses,
        ]),
    };
  }
  throw new Error("Choose a valid report type and try again.");
}

function describeReportDateScope(from, to) {
  const undatedNote = "Undated project and beneficiary profiles remain included.";
  if (from && to)
    return `Time-based records dated ${formatDate(from)} through ${formatDate(to)}. ${undatedNote}`;
  if (from) return `Time-based records dated ${formatDate(from)} onward. ${undatedNote}`;
  if (to) return `Time-based records dated through ${formatDate(to)}. ${undatedNote}`;
  return "All available records; date fields are not restricted.";
}

function updateReportPreview() {
  const type = document.getElementById("reportType")?.value;
  const from = document.getElementById("reportFrom")?.value || "";
  const to = document.getElementById("reportTo")?.value || "";
  const count = document.getElementById("reportPreviewCount");
  const details = document.getElementById("reportPreviewDetails");
  const downloadButton = document.getElementById("reportGenerate");
  if (!type || !count || !details) return;
  if (from && to && from > to) {
    count.textContent = "Date range needs attention";
    details.textContent = "Choose a start date on or before the end date.";
    if (downloadButton) downloadButton.disabled = true;
    return;
  }
  try {
    const report = buildReportData(type, from, to);
    const label = report.rows.length === 1 ? "record" : "records";
    count.textContent = `${report.rows.length.toLocaleString()} ${label} ready`;
    details.textContent = `${type === "all" ? "All records" : document.getElementById("reportType").selectedOptions[0].textContent} · ${describeReportDateScope(from, to)}`;
    if (downloadButton) downloadButton.disabled = false;
  } catch (error) {
    count.textContent = "Preview unavailable";
    details.textContent = error.message;
    if (downloadButton) downloadButton.disabled = true;
  }
}

function downloadReport() {
  const type = document.getElementById("reportType").value;
  const from = document.getElementById("reportFrom").value;
  const to = document.getElementById("reportTo").value;
  if (from && to && from > to) {
    setText("reportMessage", "Choose a start date on or before the end date.");
    updateReportPreview();
    return;
  }
  let report;
  try {
    report = buildReportData(type, from, to);
  } catch (error) {
    console.error("Unable to prepare report.", error);
    setText("reportMessage", `Could not prepare the report: ${error.message}`);
    return;
  }
  if (!report.rows.length) {
    setText(
      "reportMessage",
      "No records match this report and date range. Nothing was downloaded.",
    );
    return;
  }
  const escapeCsv = (value) => {
    let text = String(value ?? "");
    if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const csv = [report.headers, ...report.rows]
    .map((row) => row.map(escapeCsv).join(","))
    .join("\r\n");
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `kbk-${type}-report${from ? `-${from}` : ""}${to ? `-to-${to}` : ""}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  setText(
    "reportMessage",
    `Downloaded a CSV report with ${report.rows.length.toLocaleString()} ${report.rows.length === 1 ? "record" : "records"}.`,
  );
  logActivity(`Downloaded ${type} report (${report.rows.length} records)`);
}

/* ---------- USER & ACCOUNT MANAGEMENT ---------- */
let accountsPage = 1;
async function renderAccounts() {
  const tbody = document.getElementById("accountTableBody");
  if (!tbody) return;
  const status = document.getElementById("accountListStatus");
  if (!supabaseClient || getUserRole() !== "admin") { status.textContent = "Only an administrator can view accounts."; return; }
  status.textContent = "Loading accounts…";
  try {
    const { data, error } = await supabaseClient.functions.invoke("manage-users", { body: { action: "list", page: accountsPage } });
    if (error || data?.error) throw new Error(data?.error || "User management is unavailable. Check the secure setup.");
    tbody.replaceChildren();
    for (const user of data.users) {
      const row = document.createElement("tr");
      for (const value of [user.name || "—", user.email || "—", user.phone || "—", user.role, user.active ? "Active" : "Inactive", user.email_confirmed ? "Confirmed" : "Not confirmed"]) {
        const cell = document.createElement("td"); cell.textContent = value; row.append(cell);
      }
      const cell = document.createElement("td");
      if (user.role === "donor") {
        for (const action of ["Edit", ...(!user.email_confirmed ? ["Resend confirmation"] : []), "Delete"]) {
          const button = document.createElement("button"); button.type = "button"; button.className = "btn btn-outline btn-xs"; button.textContent = action;
          button.addEventListener("click", () => manageDonorAccount(user, action)); cell.append(button, document.createTextNode(" "));
        }
      } else cell.textContent = "Managed separately";
      row.append(cell); tbody.append(row);
    }
    status.textContent = data.users.length ? `${data.users.length} account(s) on this page.` : "No accounts on this page.";
    document.getElementById("accountPage").textContent = `Page ${accountsPage}`;
    document.getElementById("accountPrevious").disabled = accountsPage === 1;
    document.getElementById("accountNext").disabled = !data.hasMore;
  } catch (error) { status.textContent = error.message || "Unable to load accounts."; }
}

async function manageDonorAccount(user, action) {
  const status = document.getElementById("accountListStatus");
  let body = { id: user.id, action: action === "Resend confirmation" ? "resend" : action.toLowerCase() };
  if (action === "Delete") {
    if (!window.confirm(`Delete the account for ${user.email}? Linked records may prevent deletion. Existing access tokens can remain valid until they expire.`)) return;
  } else if (action === "Edit") {
    const name = window.prompt("Full name:", user.name || ""); if (name === null) return;
    const phone = window.prompt("Contact number:", user.phone || ""); if (phone === null) return;
    const email = window.prompt("Email address:", user.email || ""); if (email === null) return;
    if (email.trim().toLowerCase() !== user.email.toLowerCase() && !window.confirm("Changing the email updates the login address directly. Confirm you have checked the new address with the user.")) return;
    body = { ...body, name, phone, email };
  }
  status.textContent = "Saving…";
  const { data, error } = await supabaseClient.functions.invoke("manage-users", { body });
  if (error || data?.error) { status.textContent = data?.error || "Could not update the account."; return; }
  await renderAccounts(); status.textContent = action === "Delete" ? "Account deleted." : action === "Resend confirmation" ? "Confirmation email requested. Ask the user to check their inbox." : "Account updated.";
}

async function createAdminAccount(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const status = document.getElementById("createAdminAccountStatus");
  if (!supabaseClient || !supabaseUser || getUserRole() !== "admin") {
    status.textContent = "Only a signed-in administrator can add an account.";
    return;
  }
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  status.textContent = "Creating account…";
  try {
    const { data, error } = await supabaseClient.functions.invoke("create-admin-account", {
      body: { username: document.getElementById("newAdminName").value.trim(), email: document.getElementById("newAdminEmail").value.trim(), password: document.getElementById("newAdminPassword").value },
    });
    if (error || data?.error) throw new Error(data?.error || "Unable to create account. Check the details or contact the system administrator.");
    form.reset();
    status.textContent = "Administrator account created. Share the temporary password securely.";
    logActivity("Created an administrator account");
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function createDonorAccount(event) {
  event.preventDefault();
  const form = event.currentTarget, status = document.getElementById("createDonorAccountStatus"), button = form.querySelector('button[type="submit"]');
  if (!supabaseClient || !supabaseUser || getUserRole() !== "admin") { status.textContent = "Only an administrator can create a public account."; return; }
  if (!form.reportValidity()) return;
  button.disabled = true; status.textContent = "Creating account…";
  try {
    const { data, error } = await supabaseClient.functions.invoke("manage-users", { body: { action: "create", name: document.getElementById("newDonorName").value.trim(), phone: document.getElementById("newDonorPhone").value.trim(), email: document.getElementById("newDonorEmail").value.trim(), password: document.getElementById("newDonorPassword").value, consent: document.getElementById("newDonorConsent").checked } });
    if (error || data?.error) throw new Error(await getPublicSubmissionError(error, data?.error || "Unable to create the account. Check the details and try again."));
    form.reset(); await renderAccounts();
    status.textContent = data.confirmation_sent ? "Account created. Ask the user to check their email and confirm it before signing in." : "Account created, but the confirmation email could not be sent. Check the email service setup before the user signs in.";
  } catch (error) { status.textContent = error.message || "Unable to create the account."; }
  finally { document.getElementById("newDonorPassword").value = ""; button.disabled = false; }
}

async function importLegacyBrowserData() {
  if (getUserRole() !== "admin" || !supabaseClient || !supabaseUser) {
    window.alert("Only a signed-in Supabase administrator can import browser data.");
    return;
  }
  if (
    !window.confirm(
      "Import this browser’s saved records into the shared Supabase database? This will replace the matching shared lists. Review the local data first; sample/demo records may also be present. A backup copy will remain in this browser.",
    )
  )
    return;

  const button = document.getElementById("importLegacyData");
  const status = document.getElementById("legacyImportStatus");
  button.disabled = true;
  try {
    let importedCount = 0;
    for (const key of SHARED_DATA_KEYS) {
      const backup = localStorage.getItem(`kbk_legacy_backup_${key}`);
      if (!backup) continue;
      let records;
      try {
        records = JSON.parse(backup);
      } catch (error) {
        throw new Error(`The saved ${key} backup is not valid JSON: ${error.message}`);
      }
      if (!Array.isArray(records)) throw new Error(`The saved ${key} backup is not a record list.`);
      localStorage.setItem(key, JSON.stringify(records));
      const pendingWrite = persistSharedData(key, records);
      if (!pendingWrite) throw new Error(`Unable to schedule ${key} for import.`);
      await pendingWrite;
      importedCount += 1;
    }
    status.textContent = importedCount
      ? `Imported ${importedCount} saved record list(s). Backup copies remain in this browser.`
      : "No saved browser records were found to import.";
  } catch (error) {
    console.error("Legacy browser data import failed.", error);
    status.textContent = `Import stopped: ${error.message}. Some earlier lists may already have been imported.`;
    showSystemStatus(status.textContent, true);
  } finally {
    button.disabled = false;
  }
}

function renderActivityLog() {
  const tbody = document.getElementById("activityLogBody");
  if (!tbody) return;
  tbody.innerHTML =
    getActivityLog()
      .map(
        (item) =>
          `<tr><td>${escapeHtml(item.user)}</td><td>${escapeHtml(item.action)}</td><td>${new Date(item.date).toLocaleString()}</td></tr>`,
      )
      .join("") || '<tr><td colspan="3" class="empty-table">No activity recorded yet.</td></tr>';
}

/* ---------- LOGIN ---------- */
async function handleLogin(e) {
  e.preventDefault();
  const usernameInput = document.getElementById("username");
  const passwordInput = document.getElementById("password");
  const email = usernameInput.value.trim();
  const pass = passwordInput.value;
  const errorMessage = document.getElementById("loginError");
  if (!supabaseClient) {
    errorMessage.textContent =
      supabaseInitializationError?.message ||
      "Supabase is not available. Check the project configuration and try again.";
    errorMessage.style.display = "block";
    return;
  }

  const submit = document.getElementById("loginSubmit");
  if (submit.disabled) return;
  const originalSubmitText = submit.innerHTML;
  submit.disabled = true;
  submit.setAttribute("aria-busy", "true");
  submit.textContent = "Signing in…";
  try {
    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password: pass });
    if (error) throw error;
    const { data: profile, error: profileError } = await supabaseClient
      .from("kbk_profiles")
      .select("username,role,active")
      .eq("user_id", data.user.id)
      .maybeSingle();
    if (profileError) throw new Error(`Unable to verify your KBK account: ${profileError.message}`);
    if (!profile || !profile.active || String(profile.role).toLowerCase() !== "admin") {
      await supabaseClient.auth.signOut();
      throw new Error("This account is not active for the KBK system. Contact an administrator.");
    }
    supabaseUser = data.user;
    sessionStorage.setItem(AUTH_KEY, "true");
    sessionStorage.setItem(ROLE_KEY, String(profile.role).toLowerCase());
    sessionStorage.setItem(USER_KEY, profile.username);
    window.location.replace("dashboard.html");
  } catch (error) {
    console.error("KBK sign-in failed.", error);
    passwordInput.value = "";
    errorMessage.textContent = error.message;
    errorMessage.style.display = "block";
    passwordInput.focus();
  } finally {
    submit.disabled = false;
    submit.removeAttribute("aria-busy");
    submit.innerHTML = originalSubmitText;
  }
}

function toggleLoginPassword() {
  const input = document.getElementById("password");
  const toggle = document.getElementById("togglePassword");
  if (!input || !toggle) return;
  const isVisible = input.type === "text";
  input.type = isVisible ? "password" : "text";
  toggle.textContent = isVisible ? "Show" : "Hide";
  toggle.setAttribute("aria-pressed", String(!isVisible));
}

function initializeLoginPage() {
  if (isLoggedIn() && getUserRole() === "admin") {
    window.location.replace("dashboard.html");
    return;
  }

  if (new URLSearchParams(location.search).get("loggedOut") === "1") {
    const message = document.getElementById("loginSuccess");
    message.textContent = "You have been signed out successfully.";
    message.hidden = false;
    history.replaceState(null, "", location.pathname);
  }

  const form = document.getElementById("loginForm");
  const errorMessage = document.getElementById("loginError");
  document.getElementById("loginSubmit").disabled = false;
  form?.addEventListener("submit", handleLogin);
  document.getElementById("togglePassword")?.addEventListener("click", toggleLoginPassword);
  form?.querySelectorAll("input").forEach((input) =>
    input.addEventListener("input", () => {
      errorMessage.style.display = "none";
    }),
  );
  if (supabaseInitializationError) {
    errorMessage.textContent = supabaseInitializationError.message;
    errorMessage.style.display = "block";
  }
}

/* ---------- UTILS ---------- */
function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function safeLegacyReceiptUrl(value) {
  // Legacy receipts may only contain the same passive file types as new uploads.
  return typeof value === "string" &&
    /^data:(application\/pdf|image\/(jpeg|png|webp));base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
    ? value
    : "";
}

function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function promptRecordUpdate(record, fields) {
  const updates = {};
  for (const field of fields) {
    const current =
      field.type === "boolean"
        ? record[field.key] === true
          ? "yes"
          : "no"
        : record[field.key] == null
          ? ""
          : String(record[field.key]);
    const entered = window.prompt(field.label, current);
    if (entered === null) return null;
    if (field.required && !entered.trim()) {
      window.alert(`${field.label} is required.`);
      return null;
    }
    const value =
      field.type === "number"
        ? Number(entered)
        : field.type === "boolean"
          ? entered.trim().toLowerCase() === "yes"
          : entered.trim();
    if (field.type === "number" && !Number.isFinite(value)) {
      window.alert(`${field.label} must be a valid number.`);
      return null;
    }
    if (field.type === "boolean" && !["yes", "no"].includes(entered.trim().toLowerCase())) {
      window.alert(`${field.label} must be answered yes or no.`);
      return null;
    }
    if (field.type === "date" && value) {
      const date = new Date(`${value}T00:00:00Z`);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0, 10) !== value
      ) {
        window.alert(`${field.label} must be a valid date in YYYY-MM-DD format.`);
        return null;
      }
    }
    updates[field.key] = value;
  }
  return { ...record, ...updates };
}

function promptRelatedRecordId(label, currentId, records, allowNone) {
  const options = records.map((record) => `${record.id}: ${record.name}`).join("\n");
  const entered = window.prompt(
    `${label} — enter an ID${allowNone ? " or leave blank for none" : ""}.\n${options}`,
    currentId == null ? "" : String(currentId),
  );
  if (entered === null) return undefined;
  const value = entered.trim();
  if (!value && allowNone) return null;
  const id = Number(value);
  if (!Number.isInteger(id) || !records.some((record) => record.id === id)) {
    window.alert(`Choose a valid ${label.toLowerCase()} from the list.`);
    return undefined;
  }
  return id;
}

/* ---------- INIT PER PAGE ---------- */
function toggleSidebar(forceOpen) {
  const sidebar = document.querySelector(".sidebar");
  const toggle = document.getElementById("sidebarToggle");
  if (!sidebar || !toggle) return;

  const shouldOpen =
    typeof forceOpen === "boolean" ? forceOpen : !sidebar.classList.contains("open");
  sidebar.classList.toggle("open", shouldOpen);
  document.body.classList.toggle("sidebar-open", shouldOpen);
  toggle.setAttribute("aria-expanded", String(shouldOpen));
}

function saveSidebarScrollPosition(selector = ".sidebar", storageKey = SIDEBAR_SCROLL_KEY) {
  const sidebar = document.querySelector(selector);
  if (!sidebar) return;
  try {
    sessionStorage.setItem(storageKey, String(sidebar.scrollTop));
  } catch (_) {
    // The menu remains usable when browser storage is unavailable.
  }
}

function restoreSidebarScrollPosition(selector = ".sidebar", storageKey = SIDEBAR_SCROLL_KEY) {
  const sidebar = document.querySelector(selector);
  if (!sidebar) return;
  try {
    const savedPosition = Number(sessionStorage.getItem(storageKey));
    if (!Number.isFinite(savedPosition) || savedPosition < 0) return;
    requestAnimationFrame(() => {
      sidebar.scrollTop = savedPosition;
    });
  } catch (_) {
    // The menu starts at the top when browser storage is unavailable.
  }
}

function initializeSidebarScrollPersistence(
  selector = ".sidebar",
  storageKey = SIDEBAR_SCROLL_KEY,
) {
  restoreSidebarScrollPosition(selector, storageKey);
  const savePosition = () => saveSidebarScrollPosition(selector, storageKey);
  document.querySelector(selector)?.addEventListener("click", savePosition, true);
  window.addEventListener("pagehide", savePosition);
}

function initializeDashboardClocks() {
  const clocks = document.querySelectorAll("[data-dashboard-clock]");
  if (!clocks.length) return;

  const updateClocks = () => {
    const now = new Date();
    const date = now.toLocaleDateString("en-PH", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    });
    const time = now.toLocaleTimeString("en-PH", {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
    });
    const isoDate = now.toISOString();

    clocks.forEach((clock) => {
      const dateElement = clock.querySelector(".dashboard-clock-date");
      dateElement.textContent = date;
      dateElement.dateTime = now.toISOString().slice(0, 10);
      const timeElement = clock.querySelector(".dashboard-clock-time");
      timeElement.textContent = time;
      timeElement.dateTime = isoDate;
      clock.setAttribute("aria-label", `Current date and time: ${date}, ${time}`);
    });
  };

  updateClocks();
  window.setInterval(updateClocks, 1000);
}

function initializeHomeClock() {
  const clock = document.getElementById("homeLocalClock");
  if (!clock) return;

  const time = clock.querySelector(".home-local-clock-time");
  const date = clock.querySelector(".home-local-clock-date");
  const timeZone = "Asia/Manila";
  const timeFormatter = new Intl.DateTimeFormat("en-PH", {
    timeZone, hour: "numeric", minute: "2-digit", hour12: true,
  });
  const dateFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone, month: "2-digit", day: "2-digit", year: "numeric",
  });

  const update = () => {
    const now = new Date();
    time.dateTime = now.toISOString();
    time.textContent = timeFormatter.format(now);
    date.textContent = dateFormatter.format(now);
    const [month, day, year] = date.textContent.split("/");
    date.dateTime = `${year}-${month}-${day}`;
  };

  update();
  clock.hidden = false;
  window.setInterval(update, 1000);
}

document.addEventListener("DOMContentLoaded", async () => {
  const page = document.body.dataset.page;
  renderSiteNavigation();
  if (page === "public") {
    document.querySelectorAll(".category-card").forEach((card) => {
      card.addEventListener("click", () => selectCategory(card.dataset.category));
    });
  }
  document.getElementById("publicAssistanceForm")?.addEventListener("submit", handlePublicAssistanceSubmit);
  const requestType = document.getElementById("requestType");
  if (document.getElementById("publicAssistanceForm") && !document.getElementById("categoryAssistancePanel")) {
    requestType?.addEventListener("change", () => updateStandaloneAssistanceItems(requestType.value));
    updateStandaloneAssistanceItems(requestType?.value || "");
  }
  document.getElementById("feedbackSubject")?.addEventListener("change", (event) => {
    const other = document.getElementById("feedbackOtherSubject");
    const group = document.getElementById("feedbackOtherSubjectGroup");
    const show = event.currentTarget.value === "__other__";
    if (group) group.hidden = !show;
    if (other) { other.required = show; other.setCustomValidity(""); if (!show) other.value = ""; }
  });
  document.querySelectorAll("#publicAssistanceForm input, #publicAssistanceForm textarea, #publicFeedbackForm input, #publicFeedbackForm textarea").forEach((field) => field.addEventListener("input", () => field.setCustomValidity("")));
  document.getElementById("requestItemChoice")?.addEventListener("change", (event) => {
    const other = document.getElementById("requestSpecificItem");
    const group = document.getElementById("requestOtherItemGroup");
    const show = event.currentTarget.value === "__other__";
    if (group) group.hidden = !show;
    if (other) { other.required = show; if (!show) other.value = ""; }
  });
  initializeDashboardClocks();
  initializeHomeClock();
  if (page === "dashboard") initializeSidebarScrollPersistence();
  if (page === "public")
    initializeSidebarScrollPersistence(".public-sidebar", PUBLIC_SIDEBAR_SCROLL_KEY);
  await initializeSupabaseForPage(page);
  if (page === "dashboard" && supabaseUser && document.getElementById("onlineDonationsBody")) {
    try {
      await loadScript("../javascript/online-donation-review.js");
      initializeOnlineDonationReview();
    } catch (error) { console.error("Online donation review unavailable.", error); }
  }
  if (page === "public" && window.supabase?.createClient && window.KBK_SUPABASE_CONFIG?.url) {
    try {
      await loadScript("../javascript/public-donor-session.js");
      initializePublicDonorSession();
    } catch (error) {
      console.error("Donor sign-in display unavailable.", error);
    }
  }
  if (
    (page === "public" || (page === "dashboard" && supabaseUser)) &&
    !supabaseInitializationError
  ) {
    try {
      await loadScript("../javascript/content-management.js");
      await initializeContentManagement(page);
    } catch (error) {
      console.error("Content management unavailable", error);
      const editor = document.getElementById("contentEditor");
      if (editor) editor.textContent = "Unable to load content management. Check your connection and confirm the content-management database setup is applied, then refresh this page.";
      showSystemStatus(
        "Events and homepage content could not load. Confirm content-management.sql is applied.",
        true,
      );
    }
  }

  if (page === "public") {
    await loadPublicTransparencyEvidence();
    renderPublicPage();
    window.addEventListener("storage", (event) => {
      const publicDataKeys = [
        STORAGE_KEY,
        PROJECT_KEY,
        DISTRIBUTION_KEY,
        EXPENSE_KEY,
        BENEFICIARY_KEY,
        INVENTORY_KEY,
      ].map(publicSnapshotCacheKey);
      if (event.key !== null && !publicDataKeys.includes(event.key)) return;
      renderPublicPage();
    });
    document
      .getElementById("publicFeedbackForm")
      ?.addEventListener("submit", handlePublicFeedbackSubmit);
    void initializePublicSubmissionProtection();
  }

  if (page === "dashboard") {
    if (supabaseInitializationError) {
      clearAuthSession();
      window.location.replace("login.html");
      return;
    }
    if (!requireAuth()) return;
    const role = getUserRole();
    const section = document.body.dataset.section || "Dashboard";
    const pageHeadingIcons = {
      Dashboard: "layout-dashboard",
      "Donation Request Management": "clipboard-list",
      "Beneficiary Management": "hand-heart",
      "Donor Management": "users-round",
      "Allocation & Distribution": "workflow",
      "Project/Activity Management": "panels-top-left",
      "Expense Management": "wallet",
      "Inventory Management": "package",
      Reports: "chart-no-axes-column-increasing",
      "Administrator Account": "user-round-cog",
      Settings: "settings",
      Transparency: "globe",
    };
    insertAdminPageChrome(section);
    insertAdminPageGuide();
    if (role === "admin") migrateDonationDonorLinks();
    const welcome = document.querySelector(".page-header h1");
    if (welcome) {
      welcome.textContent = section;
      const iconName = pageHeadingIcons[section];
      if (iconName) {
        welcome.classList.add("admin-page-title");
        const icon = document.createElement("span");
        icon.className = "admin-page-title-icon";
        icon.setAttribute("aria-hidden", "true");
        icon.innerHTML = `<i data-lucide="${iconName}"></i>`;
        welcome.prepend(icon);
      }
    }
    void renderLucideIcons().catch((error) =>
      console.error("Unable to render Lucide admin page icons.", error),
    );

    const sidebarToggle = document.getElementById("sidebarToggle");
    const sidebarBackdrop = document.getElementById("sidebarBackdrop");
    sidebarToggle?.addEventListener("click", () => toggleSidebar());
    sidebarBackdrop?.addEventListener("click", () => toggleSidebar(false));
    document.querySelectorAll(".sidebar-menu a").forEach((link) => {
      link.addEventListener("click", () => {
        if (window.innerWidth <= 768) toggleSidebar(false);
      });
    });

    renderDashboard();
    document.getElementById("donationStatusFilter")?.addEventListener("change", renderDashboard);
    if (section === "Transparency") {
      renderPublicPage();
      document
        .getElementById("transparencyEvidenceForm")
        ?.addEventListener("submit", handleTransparencyEvidenceSubmit);
      try {
        await loadAdminTransparencyEvidence();
      } catch (error) {
        console.error("Unable to load transparency documents for administration.", error);
        const tbody = document.getElementById("transparencyEvidenceTableBody");
        if (tbody)
          tbody.innerHTML = `<tr><td colspan="4" class="empty-table">Unable to load published documents: ${escapeHtml(error.message)}</td></tr>`;
      }
    }
    document.getElementById("logoutBtn")?.addEventListener("click", (e) => {
      e.preventDefault();
      logout();
    });
    document.getElementById("donorForm")?.addEventListener("submit", handleDonorSubmit);
    const donorProfileOverlay = document.getElementById("donorProfileOverlay");
    const closeDonorProfile = () => donorProfileOverlay?.classList.remove("active");
    document.getElementById("donorProfileClose")?.addEventListener("click", closeDonorProfile);
    donorProfileOverlay?.addEventListener("click", (event) => { if (event.target === donorProfileOverlay) closeDonorProfile(); });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape" && donorProfileOverlay?.classList.contains("active")) closeDonorProfile(); });
    document.getElementById("donorSearch")?.addEventListener("input", renderDonorTable);
    document.getElementById("donorStatusFilter")?.addEventListener("change", renderDonorTable);
    document.getElementById("resetDonorForm")?.addEventListener("click", resetDonorForm);
    document.getElementById("addDonorBtn")?.addEventListener("click", () => {
      resetDonorForm();
      document.getElementById("donorFullName")?.focus();
    });
    document.getElementById("beneficiaryForm")?.addEventListener("submit", handleBeneficiarySubmit);
    const beneficiaryFormOverlay = document.getElementById("beneficiaryFormOverlay");
    const beneficiaryProfileOverlay = document.getElementById("beneficiaryProfileOverlay");
    const closeBeneficiaryForm = () => { beneficiaryFormOverlay?.classList.remove("active"); resetBeneficiaryForm(); };
    const closeBeneficiaryProfile = () => beneficiaryProfileOverlay?.classList.remove("active");
    const addBeneficiary = document.getElementById("addBeneficiary");
    if (addBeneficiary && getUserRole() === "staff") addBeneficiary.hidden = true;
    addBeneficiary?.addEventListener("click", () => {
      resetBeneficiaryForm();
      beneficiaryFormOverlay?.classList.add("active");
      document.getElementById("beneficiaryName")?.focus();
    });
    document.getElementById("beneficiaryFormClose")?.addEventListener("click", closeBeneficiaryForm);
    document.getElementById("beneficiaryProfileClose")?.addEventListener("click", closeBeneficiaryProfile);
    beneficiaryFormOverlay?.addEventListener("click", (event) => { if (event.target === beneficiaryFormOverlay) closeBeneficiaryForm(); });
    beneficiaryProfileOverlay?.addEventListener("click", (event) => { if (event.target === beneficiaryProfileOverlay) closeBeneficiaryProfile(); });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      if (beneficiaryFormOverlay?.classList.contains("active")) closeBeneficiaryForm();
      else if (beneficiaryProfileOverlay?.classList.contains("active")) closeBeneficiaryProfile();
    });
    document
      .getElementById("cancelBeneficiaryEdit")
      ?.addEventListener("click", closeBeneficiaryForm);
    document.getElementById("beneficiarySearch")?.addEventListener("input", renderBeneficiaryTable);
    document.getElementById("assistanceForm")?.addEventListener("submit", handleAssistanceSubmit);
    document
      .getElementById("assistanceModalClose")
      ?.addEventListener("click", closeAssistanceModal);
    document.getElementById("assistanceCancel")?.addEventListener("click", closeAssistanceModal);
    document.getElementById("assistanceModalOverlay")?.addEventListener("click", (event) => {
      if (event.target.id === "assistanceModalOverlay") closeAssistanceModal();
    });
    document.getElementById("projectForm")?.addEventListener("submit", handleProjectSubmit);
    document.getElementById("inventoryForm")?.addEventListener("submit", handleInventorySubmit);
    document
      .getElementById("distributionForm")
      ?.addEventListener("submit", handleDistributionSubmit);
    document.getElementById("distributionKind")?.addEventListener("change", updateDistributionKind);
    document.getElementById("distributionDonatedItem")?.addEventListener("change", updateDistributionKind);
    document.getElementById("expenseForm")?.addEventListener("submit", handleExpenseSubmit);
    document
      .getElementById("expenseProject")
      ?.addEventListener("change", updateExpenseFundingPreview);
    document
      .getElementById("expenseAmount")
      ?.addEventListener("input", updateExpenseFundingPreview);
    document
      .getElementById("expenseReceiptReplace")
      ?.addEventListener("change", handleExpenseReceiptReplace);
    document.getElementById("importLegacyData")?.addEventListener("click", importLegacyBrowserData);
    if (role !== "admin") {
      const importButton = document.getElementById("importLegacyData");
      if (importButton) importButton.disabled = true;
    }
    document.getElementById("reportGenerate")?.addEventListener("click", downloadReport);
    ["reportType", "reportFrom", "reportTo"].forEach((id) => {
      document.getElementById(id)?.addEventListener("change", updateReportPreview);
    });
    updateReportPreview();
    renderBeneficiaryTable();
    const assistanceRequestStatus = document.getElementById("assistanceRequestStatus");
    const publicFeedbackStatus = document.getElementById("publicFeedbackStatus");
    if (document.getElementById("assistanceRequestTableBody")) {
      if (role === "admin") {
        try {
          await loadAdminAssistanceRequests();
          if (assistanceRequestStatus) {
            assistanceRequestStatus.dataset.error = "false";
            assistanceRequestStatus.textContent = `${remoteAssistanceRequests.length} request${remoteAssistanceRequests.length === 1 ? "" : "s"} in the shared inbox.`;
          }
        } catch (error) {
          console.error("Unable to load the shared assistance request inbox.", error);
          remoteAssistanceRequests = null;
          if (assistanceRequestStatus) {
            assistanceRequestStatus.dataset.error = "true";
            assistanceRequestStatus.textContent = `The shared inbox could not be loaded: ${error.message}. Confirm the latest setup SQL has been run and try again.`;
          }
        }
      } else {
        remoteAssistanceRequests = [];
        if (assistanceRequestStatus)
          assistanceRequestStatus.textContent =
            "Request details are restricted to active administrators.";
      }
    }
    const distributionRequest = document.getElementById("distributionRequest");
    if (distributionRequest && role === "admin") {
      try {
        await loadAdminAssistanceRequests();
        for (const request of remoteAssistanceRequests.filter((entry) => entry.status === "Approved")) {
          const option = document.createElement("option");
          option.value = String(request.id);
          option.textContent = `#${request.id} — ${request.name} — ${request.type} — ${request.quantity || "quantity not specified"}`;
          distributionRequest.appendChild(option);
        }
      } catch (error) {
        distributionRequest.disabled = true;
        distributionRequest.options[0].textContent = "Requests unavailable — refresh to retry";
      }
    }
    if (document.getElementById("publicFeedbackTableBody")) {
      if (role === "admin") {
        try {
          await loadAdminFeedbackMessages();
          if (publicFeedbackStatus) {
            publicFeedbackStatus.dataset.error = "false";
            publicFeedbackStatus.textContent = `${remoteFeedbackMessages.length} message${remoteFeedbackMessages.length === 1 ? "" : "s"} in the shared inbox.`;
          }
        } catch (error) {
          console.error("Unable to load the shared contact inbox.", error);
          remoteFeedbackMessages = null;
          if (publicFeedbackStatus) {
            publicFeedbackStatus.dataset.error = "true";
            publicFeedbackStatus.textContent = `The contact inbox could not be loaded: ${error.message}. Confirm the latest database setup has been applied and try again.`;
          }
        }
      } else {
        remoteFeedbackMessages = [];
        if (publicFeedbackStatus)
          publicFeedbackStatus.textContent =
            "Contact message details are restricted to active administrators.";
      }
    }
    document
      .getElementById("assistanceRequestSearch")
      ?.addEventListener("input", renderAssistanceRequests);
    document
      .getElementById("assistanceRequestFilter")
      ?.addEventListener("change", renderAssistanceRequests);
    document
      .getElementById("publicFeedbackSearch")
      ?.addEventListener("input", renderPublicFeedback);
    document
      .getElementById("publicFeedbackFilter")
      ?.addEventListener("change", renderPublicFeedback);
    renderAssistanceRequests();
    renderPublicFeedback();
    if (role === "admin" && document.getElementById("adminPendingBadge")) {
      const loads = [];
      if (remoteAssistanceRequests === null && !document.getElementById("assistanceRequestTableBody"))
        loads.push(loadAdminAssistanceRequests());
      if (remoteFeedbackMessages === null && !document.getElementById("publicFeedbackTableBody"))
        loads.push(loadAdminFeedbackMessages());
      void Promise.allSettled(loads).then(() => {
        renderAdminNotifications();
        const unavailable = remoteAssistanceRequests === null || remoteFeedbackMessages === null;
        setText("adminNotificationStatus", unavailable ? "Some inbox counts are unavailable." : "");
      });
    }
    renderInventory();
    renderSystemSettings();
    renderProjectTable();
    populateProjectOptions();
    populateDistributionOptions();
    renderDistributionTable();
    renderExpenseTable();
    renderAccounts();
    renderActivityLog();
    ["distributionDate", "expenseDate"].forEach((id) => {
      const dateInput = document.getElementById(id);
      if (dateInput && !dateInput.value) dateInput.value = new Date().toISOString().slice(0, 10);
    });
  }

  document.getElementById("createAdminAccountForm")?.addEventListener("submit", createAdminAccount);
  document.getElementById("createDonorAccountForm")?.addEventListener("submit", createDonorAccount);
  document.getElementById("accountPrevious")?.addEventListener("click", () => { if (accountsPage > 1) { accountsPage--; void renderAccounts(); } });
  document.getElementById("accountNext")?.addEventListener("click", () => { accountsPage++; void renderAccounts(); });
  document.getElementById("donationForm")?.addEventListener("submit", handleFormSubmit);
  document
    .getElementById("migrateLegacyReceiptsBtn")
    ?.addEventListener("click", migrateLegacyDonationReceipts);
  document.getElementById("donorSelection")?.addEventListener("change", handleDonationDonorSelection);
  document.getElementById("donationDonorSearch")?.addEventListener("input", (event) => {
    populateDonationDonorOptions(
      document.getElementById("donorSelection").value,
      event.target.value,
    );
  });
  document.getElementById("donationType")?.addEventListener("change", updateTypeFields);
  document.getElementById("donationUnit")?.addEventListener("change", () => {
    if (document.getElementById("donationType").value === "in-kind") updateTypeFields();
  });
  document.getElementById("donationStatus")?.addEventListener("change", (event) => {
    const reasonGroup = document.getElementById("rejectionReasonGroup");
    const reasonInput = document.getElementById("rejectionReason");
    const rejected = event.target.value === "rejected";
    reasonGroup.hidden = !rejected;
    reasonInput.required = rejected;
    if (rejected) reasonInput.focus();
  });
  document.getElementById("openAddModal")?.addEventListener("click", (e) => {
    e.preventDefault();
    openAddModal();
  });
  document.getElementById("openAddModalBtn")?.addEventListener("click", openAddModal);
  document.getElementById("modalClose")?.addEventListener("click", () => toggleModal(false));
  document.getElementById("modalCancel")?.addEventListener("click", () => toggleModal(false));
  document.getElementById("allocationForm")?.addEventListener("submit", handleAllocationSubmit);
  document.getElementById("allocationModalClose")?.addEventListener("click", closeAllocationModal);
  document.getElementById("allocationCancel")?.addEventListener("click", closeAllocationModal);
  document.getElementById("allocationModalOverlay")?.addEventListener("click", (event) => {
    if (event.target.id === "allocationModalOverlay") closeAllocationModal();
  });
  updateTypeFields();

  if (page === "login") initializeLoginPage();
  void initializeMotionEnhancements(page);
});
