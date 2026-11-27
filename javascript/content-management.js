/* Events, approved media, and editable public home content. Database RLS is authoritative. */
let kbkEvents = [];
let kbkMedia = [];
let kbkHome = null;

async function initializeContentManagement(page) {
  const results = await Promise.all([
    supabaseClient.from("kbk_events").select("*").order("date", { ascending: false }),
    supabaseClient.from("kbk_media").select("*").order("created_at", { ascending: false }),
    supabaseClient.from("kbk_home_content").select("*").eq("id", 1).maybeSingle(),
  ]);
  for (const result of results) if (result.error) throw result.error;
  [kbkEvents, kbkMedia, kbkHome] = results.map((result) => result.data);
  if (page === "public") return renderPublishedContent();
  if (!supabaseUser || getUserRole() !== "admin") return;
  renderContentEditor();
  const type = document.getElementById("reportType");
  if (type && !type.querySelector('[value="events"]'))
    type.add(new Option("Events Report", "events"));
  if (document.body.dataset.section === "Dashboard") await renderContentDashboard();
}

async function mediaImage(id) {
  const media = kbkMedia.find((item) => item.id === id && item.approved);
  if (!media) return "";
  const { data, error } = await supabaseClient.storage
    .from("kbk-media")
    .createSignedUrl(media.storage_path, 3600);
  if (error) return "";
  return `<img class="content-photo" src="${escapeHtml(data.signedUrl)}" alt="${escapeHtml(media.title)}" loading="lazy">`;
}

async function renderPublishedContent() {
  let host = document.getElementById("publishedEvents");
  const home = location.pathname.endsWith("/") || location.pathname.endsWith("index.html");
  if (home) {
    const main = document.querySelector("main");
    const section = document.createElement("section");
    section.className = "public-campaigns";
    section.innerHTML =
      '<h2 class="section-title">Community Events</h2><div id="publishedEvents" class="impact-grid"></div><a href="events.html">View all events</a>';
    main?.append(section);
    host = section.querySelector("#publishedEvents");
    if (kbkHome) {
      const hero = document.querySelector(".hero-inner");
      if (hero) {
        hero.querySelector("h1").textContent = kbkHome.heading;
        hero.querySelector("p").textContent = kbkHome.introduction;
        const announcement = document.createElement("p");
        announcement.className = "home-announcement";
        announcement.textContent = kbkHome.announcement;
        hero.append(announcement);
        const image = await mediaImage(kbkHome.featured_media);
        if (image) {
          const preview = document.createElement("div");
          preview.innerHTML = image;
          const imageUrl = preview.querySelector("img")?.src;
          if (imageUrl) hero.closest(".public-home-hero")?.style.setProperty("--page-hero-image", `url(${JSON.stringify(imageUrl)})`);
        }
      }
      applyHomeExperienceContent(kbkHome);
    }
  }
  if (!host) return;
  let events = kbkEvents.filter((item) => item.status === "Published");
  const featuredEvent = home
    ? events.find((event) => String(event.id) === String(kbkHome?.featured_event ?? ""))
    : undefined;
  if (home)
    events = events
      .sort(
        (a, b) =>
          Number(b === featuredEvent) - Number(a === featuredEvent),
      )
      .slice(0, 3);
  const cards = await Promise.all(
    events.map(
      async (item) => {
        const image =
          (await mediaImage(item.media_id)) ||
          '<img class="content-photo" src="/photo.png/community-gathering.jpg" alt="KBK community activity" loading="lazy">';
        const featuredLabel = item === featuredEvent ? '<span class="badge badge-success">Featured event</span>' : "";
        return `<article class="impact-card">${image}${featuredLabel}<h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.date)} · ${escapeHtml(item.location)}</p><p>${escapeHtml(item.description)}</p></article>`;
      },
    ),
  );
  host.innerHTML =
    cards.join("") ||
    `<div class="empty-table public-empty-state">
      <strong>No confirmed events have been posted yet</strong>
      <p>See what KBK is planning, including feeding, planting, Zumba, and gentle yoga.</p>
      <a class="btn btn-outline" href="${home ? "events.html" : ""}#proposed-events-heading">View Proposed Events</a>
      <a class="public-text-link" href="contact.html">Contact KBK</a>
    </div>`;
}

function applyHomeExperienceContent(home) {
  const value = (key, fallback) => String(home[key] ?? fallback);
  const set = (selector, text) => {
    const element = document.querySelector(selector);
    if (element) element.textContent = text;
  };
  const show = (selector, enabled) => {
    const element = document.querySelector(selector);
    if (element) element.hidden = enabled === false;
  };
  show(".home-quick-actions", home.show_quick_actions);
  show(".home-how-it-works", home.show_how_it_works);
  show(".home-need-progress", home.show_need_progress);
  show(".home-latest-update", home.show_latest_update);
  show(".home-trust-section", home.show_trust_section);
  set("#how-it-works-heading", value("how_it_works_heading", "How it works"));
  set(".home-how-it-works > div > p", value("how_it_works_intro", "Simple steps for giving help or requesting support through KBK."));
  [1, 2, 3].forEach((number) => {
    set(`.home-steps li:nth-child(${number}) h3`, value(`step_${number}_title`, ["Choose a need", "Coordinate with KBK", "See verified impact"][number - 1]));
    set(`.home-steps li:nth-child(${number}) p`, value(`step_${number}_copy`, ["Browse current needs or tell us how you would like to help.", "Confirm the right item, amount, place, and safe hand-off.", "Follow approved donations, projects, and community progress."][number - 1]));
    set(`.home-quick-actions a:nth-child(${number}) strong`, value(`quick_action_${number}_label`, ["Donate", "Current needs", "Request assistance"][number - 1]));
    set(`.home-quick-actions a:nth-child(${number}) small`, value(`quick_action_${number}_copy`, ["Choose a way to give", "See what is needed now", "Ask KBK for support"][number - 1]));
    set(`.home-trust-grid article:nth-child(${number}) h3`, value(`trust_${number}_title`, ["Verified records", "Privacy protected", "Transparent reporting"][number - 1]));
    set(`.home-trust-grid article:nth-child(${number}) p`, value(`trust_${number}_copy`, ["Public totals reflect contributions reviewed by KBK.", "Personal contact details and recipient identities are never shown publicly.", "See verified donations, allocations, expenses, and published documents."][number - 1]));
  });
  set(".home-quick-actions a:nth-child(4) strong", value("quick_action_4_label", "Transparency report"));
  set(".home-quick-actions a:nth-child(4) small", value("quick_action_4_copy", "View verified records"));
  set("#trust-heading", value("trust_heading", "Built for trust"));
  document.querySelectorAll(".hero-trust-list li").forEach((item, index) => {
    const title = value(`trust_${index + 1}_title`, ["Verified records", "Privacy protected", "Transparent reporting"][index]);
    const icon = item.querySelector("span")?.outerHTML || "";
    item.innerHTML = `${icon}${escapeHtml(title)}`;
  });
}

function contentField(label, name, type = "text", max = 240) {
  return `<label class="form-group">${label}<input class="form-control" name="${name}" type="${type}" maxlength="${max}" required></label>`;
}

function renderContentEditor() {
  const host = document.getElementById("contentEditor");
  if (!host) return;
  const mode = document.body.dataset.content;
  const mediaOptions =
    '<option value="">No image</option>' +
    kbkMedia
      .filter((m) => m.approved)
      .map((m) => `<option value="${m.id}">${escapeHtml(m.title)}</option>`)
      .join("");
  if (mode === "events") {
    host.innerHTML = `<form id="contentForm" class="admin-form-grid"><input type="hidden" name="id">${contentField("Title", "title", "text", 120)}${contentField("Description", "description", "text", 2000)}${contentField("Date", "date", "date")}${contentField("Location", "location")}<label>Approved image<select class="form-control" name="media_id">${mediaOptions}</select></label><label>Status<select class="form-control" name="status"><option>Draft</option><option>Published</option><option>Completed</option></select></label><button class="btn btn-primary">Save event</button><button class="btn btn-outline" type="reset">New event</button></form><div class="table-wrapper"><table><thead><tr><th>Event</th><th>Date / location</th><th>Status</th><th>Actions</th></tr></thead><tbody>${kbkEvents.map((e) => `<tr><td>${escapeHtml(e.title)}</td><td>${escapeHtml(e.date)} / ${escapeHtml(e.location)}</td><td>${e.status}</td><td><button class="btn btn-outline" data-edit="${e.id}">Edit</button><button class="btn btn-danger" data-delete="${e.id}">Delete</button></td></tr>`).join("")}</tbody></table></div>`;
    host.querySelectorAll("[data-edit]").forEach(
      (button) =>
        (button.onclick = () => {
          const item = kbkEvents.find((e) => e.id === button.dataset.edit);
          for (const [key, value] of Object.entries(item))
            if (host.querySelector("form").elements[key])
              host.querySelector("form").elements[key].value = value ?? "";
          host.querySelector("input[name=title]").focus();
        }),
    );
    host.querySelectorAll("[data-delete]").forEach(
      (button) =>
        (button.onclick = async () => {
          if (!confirm("Delete this event?")) return;
          await contentMutation(
            supabaseClient.from("kbk_events").delete().eq("id", button.dataset.delete),
            "Deleted event",
          );
        }),
    );
  } else if (mode === "landing") {
    const landingText = (label, name, max = 160) => contentField(label, name, "text", max);
    const landingToggle = (label, name) =>
      `<label class="content-toggle"><input name="${name}" type="checkbox" value="true"><span>${label}</span></label>`;
    const landingPair = (title, key, titleKey, titleLimit, copyLimit) => `
      <div class="landing-field-pair" role="group" aria-label="${title}">
        <strong>${title}</strong>
        ${landingText(titleKey === "label" ? "Button label" : "Title", `${key}_${titleKey}`, titleLimit)}
        ${landingText("Description", `${key}_copy`, copyLimit)}
      </div>`;
    const eventOptions = kbkEvents
      .filter((event) => event.status === "Published")
      .map((event) => `<option value="${event.id}">${escapeHtml(event.title)}</option>`)
      .join("");
    host.innerHTML = `<form id="contentForm" class="admin-form-grid content-editor-form">
      <fieldset><legend>Hero content</legend>
        ${landingText("Homepage heading", "heading")}
        ${landingText("Introduction", "introduction", 1000)}
        <label>Announcement<textarea class="form-control" name="announcement" maxlength="1000"></textarea></label>
        <label>Featured event
          <select class="form-control" name="featured_event" aria-describedby="featured-event-help">
            <option value="">None</option>${eventOptions}
          </select>
        </label>
        <p class="form-help" id="featured-event-help">${eventOptions ? "The selected event appears first in Community Events on the homepage." : 'Publish an event in <a href="admin-events.html">Event Management</a> to feature it here.'}</p>
        <label>Featured image
          <select class="form-control" name="featured_media" aria-describedby="featured-media-help">
            ${mediaOptions.replace("No image", "Default homepage image")}
          </select>
        </label>
        <p class="form-help" id="featured-media-help">Choose an approved image for the homepage banner. Upload and approve images in <a href="media-management.html">Media Management</a>.</p>
      </fieldset>
      <fieldset><legend>Section visibility</legend>
        <p class="form-help">Checked sections appear on the public homepage after saving.</p>
        <div class="content-toggle-grid">
          ${landingToggle("Quick actions", "show_quick_actions")}
          ${landingToggle("How it works", "show_how_it_works")}
          ${landingToggle("Donation need progress", "show_need_progress")}
          ${landingToggle("Latest KBK update", "show_latest_update")}
          ${landingToggle("Trust messages", "show_trust_section")}
        </div>
      </fieldset>
      <fieldset><legend>Quick actions</legend>
        ${["Donate", "Current Needs", "Request Assistance", "Transparency Report"]
          .map((title, index) => landingPair(title, `quick_action_${index + 1}`, "label", 80, 160)).join("")}
      </fieldset>
      <fieldset><legend>How it works</legend>
        ${landingText("Section heading", "how_it_works_heading", 120)}
        ${landingText("Section introduction", "how_it_works_intro", 500)}
        ${[1, 2, 3].map((number) => landingPair(`Step ${number}`, `step_${number}`, "title", 100, 500)).join("")}
      </fieldset>
      <fieldset><legend>Trust messages</legend>
        ${landingText("Section heading", "trust_heading", 120)}
        ${[1, 2, 3].map((number) => landingPair(`Trust message ${number}`, `trust_${number}`, "title", 100, 500)).join("")}
      </fieldset>
      <button class="btn btn-primary">Save homepage</button>
    </form>`;
    const values = {
      heading: "Every donation, tracked with care.",
      introduction: "Supporting communities through transparent giving in San Jose, Alitagtag, Batangas.",
      announcement: "",
      show_quick_actions: true,
      show_how_it_works: true,
      show_need_progress: true,
      show_latest_update: true,
      show_trust_section: true,
      how_it_works_heading: "How it works",
      how_it_works_intro: "Simple steps for giving help or requesting support through KBK.",
      step_1_title: "Choose a need",
      step_1_copy: "Browse current needs or tell us how you would like to help.",
      step_2_title: "Coordinate with KBK",
      step_2_copy: "Confirm the right item, amount, place, and safe hand-off.",
      step_3_title: "See verified impact",
      step_3_copy: "Follow approved donations, projects, and community progress.",
      quick_action_1_label: "Donate",
      quick_action_1_copy: "Choose a way to give",
      quick_action_2_label: "Current needs",
      quick_action_2_copy: "See what is needed now",
      quick_action_3_label: "Request assistance",
      quick_action_3_copy: "Ask KBK for support",
      quick_action_4_label: "Transparency report",
      quick_action_4_copy: "View verified records",
      trust_heading: "Built for trust",
      trust_1_title: "Verified records",
      trust_1_copy: "Public totals reflect contributions reviewed by KBK.",
      trust_2_title: "Privacy protected",
      trust_2_copy: "Personal contact details and recipient identities are never shown publicly.",
      trust_3_title: "Transparent reporting",
      trust_3_copy: "See verified donations, allocations, expenses, and published documents.",
      ...(kbkHome || {}),
    };
    for (const [key, value] of Object.entries(values)) {
      const field = host.querySelector("form").elements[key];
      if (!field) continue;
      if (field.type === "checkbox") field.checked = value !== false;
      else field.value = value ?? "";
    }
    const form = host.querySelector("form");
    const save = form.querySelector('button[type="submit"], button:not([type])');
    save.type = "submit";
    const actions = document.createElement("div");
    actions.className = "landing-editor-actions";
    const status = document.createElement("p");
    status.id = "landingSaveStatus";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    save.before(actions);
    actions.append(save, status);
    form.addEventListener("input", () => { status.textContent = "You have unsaved changes."; });
    form.addEventListener("change", () => { status.textContent = "You have unsaved changes."; });
  } else {
    host.innerHTML = `<p>Upload reviewed community photographs only. Private receipts belong in Donations or Expenses. Unapproved files remain private; approving an image permits public access.</p><form id="contentForm" class="admin-form-grid">${contentField("Image title / alternative text", "title", "text", 120)}<label>JPEG, PNG, or WebP (maximum 30 MB)<input name="image" type="file" accept="image/jpeg,image/png,image/webp" required></label><button class="btn btn-primary">Upload private draft</button></form><div class="impact-grid">${kbkMedia.map((m) => `<article class="impact-card"><h3>${escapeHtml(m.title)}</h3><p>${m.approved ? "Approved for public display" : "Private draft"}</p><button class="btn btn-outline" data-approve="${m.id}">${m.approved ? "Unapprove" : "Approve"}</button><button class="btn btn-danger" data-delete="${m.id}">Delete</button></article>`).join("")}</div>`;
    host.querySelectorAll("[data-approve]").forEach(
      (button) =>
        (button.onclick = async () => {
          const item = kbkMedia.find((m) => m.id === button.dataset.approve);
          await contentMutation(
            supabaseClient.from("kbk_media").update({ approved: !item.approved }).eq("id", item.id),
            "Changed media approval",
          );
        }),
    );
    host.querySelectorAll("[data-delete]").forEach(
      (button) =>
        (button.onclick = async () => {
          if (!confirm("Delete this picture? It will be removed from linked content.")) return;
          const item = kbkMedia.find((m) => m.id === button.dataset.delete);
          const result = await supabaseClient.storage.from("kbk-media").remove([item.storage_path]);
          if (result.error) return alert(result.error.message);
          await contentMutation(
            supabaseClient.from("kbk_media").delete().eq("id", item.id),
            "Deleted media",
          );
        }),
    );
  }
  host.querySelector("form").onsubmit = saveContentForm;
}

async function contentMutation(operation, action) {
  const { error } = await operation;
  if (error) {
    alert(error.message);
    return;
  }
  logActivity(action);
  await initializeContentManagement("dashboard");
}

async function saveContentForm(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    const mode = document.body.dataset.content;
    const values = Object.fromEntries(new FormData(form));
    if (mode === "events") {
      const id = values.id;
      delete values.id;
      values.media_id ||= null;
      await contentMutation(
        id
          ? supabaseClient.from("kbk_events").update(values).eq("id", id)
          : supabaseClient.from("kbk_events").insert(values),
        "Saved event",
      );
    } else if (mode === "landing") {
      values.featured_event ||= null;
      values.featured_media ||= null;
      ["show_quick_actions", "show_how_it_works", "show_need_progress", "show_latest_update", "show_trust_section"].forEach((key) => {
        values[key] = form.elements[key].checked;
      });
      const status = document.getElementById("landingSaveStatus");
      status.textContent = "Saving changes…";
      const { error } = await supabaseClient.from("kbk_home_content").upsert({ id: 1, ...values });
      if (error) throw error;
      kbkHome = { id: 1, ...values };
      logActivity("Updated homepage");
      status.textContent = "Homepage saved. Open the public homepage to review your changes.";
    } else {
      const file = values.image;
      const types = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
      if (!types[file.type] || file.size < 1 || file.size > MAX_UPLOAD_BYTES)
        throw new Error("Select a JPEG, PNG, or WebP image up to 30 MB.");
      // Decode before accepting: MIME metadata alone cannot prove this is an image.
      const decoded = await createImageBitmap(file);
      decoded.close();
      const storage_path = `${crypto.randomUUID()}.${types[file.type]}`;
      const upload = await supabaseClient.storage
        .from("kbk-media")
        .upload(storage_path, file, { contentType: file.type });
      if (upload.error) throw upload.error;
      const result = await supabaseClient
        .from("kbk_media")
        .insert({ title: String(values.title).trim(), storage_path, approved: false });
      if (result.error) {
        await supabaseClient.storage.from("kbk-media").remove([storage_path]);
        throw result.error;
      }
      logActivity("Uploaded media draft");
      await initializeContentManagement("dashboard");
    }
  } catch (error) {
    const status = document.getElementById("landingSaveStatus");
    if (status) status.textContent = `Could not save changes: ${error.message}`;
    else alert(error.message);
  } finally {
    button.disabled = false;
  }
}

async function renderContentDashboard() {
  if (document.getElementById("contentDashboard")) return;
  await Promise.all([loadAdminAssistanceRequests(), loadAdminFeedbackMessages()]);
  const section = document.createElement("section");
  section.id = "contentDashboard";
  section.className = "section-block";
  section.setAttribute("aria-labelledby", "community-inbox-heading");
  section.innerHTML = `<h2 id="community-inbox-heading">Community Inbox and Current Needs</h2>
  <nav class="dashboard-inbox-actions" aria-label="Community management">
    <a class="btn btn-outline" href="requests.html">Open inbox</a>
    <a class="btn btn-outline" href="inventory.html">Manage current needs</a>
    <a class="btn btn-outline" href="admin-events.html">Manage events</a>
  </nav>
  <div class="dashboard-inbox-grid">
  <div><h3>Recent assistance requests</h3><ul>${
    (remoteAssistanceRequests || [])
      .slice(0, 5)
      .map((r) => `<li><span>${escapeHtml(r.name || "Assistance request")}</span><strong>${escapeHtml(r.status)}</strong></li>`)
      .join("") || "<li>No requests</li>"
  }</ul></div><div><h3>Recent contact messages</h3><ul>${
    (remoteFeedbackMessages || [])
      .slice(0, 5)
      .map((r) => `<li><span>${escapeHtml(r.subject || "Contact message")}</span><strong>${escapeHtml(r.status)}</strong></li>`)
      .join("") || "<li>No messages</li>"
  }</ul></div><div><h3>Published needs</h3><ul>${
    getInventory()
      .filter((i) => i.showPublicNeed)
      .slice(0, 5)
      .map(
        (i) =>
          `<li><span>${escapeHtml(i.name)}</span><strong>${Number(i.quantity)} / ${Number(i.targetQuantity)} ${escapeHtml(i.unit)}</strong></li>`,
      )
      .join("") || "<li>No published needs</li>"
  }</ul></div></div>`;
  document.querySelector("main")?.append(section);
}
