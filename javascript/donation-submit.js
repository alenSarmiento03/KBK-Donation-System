(() => {
  const $ = (id) => document.getElementById(id);
  const config = window.KBK_SUPABASE_CONFIG;
  const access = $("submissionAccess");
  const form = $("onlineDonationForm");
  let cameraStream = null;
  let capturedSelfie = null;
  let cameraRequest = 0;
  function stopCamera() {
    cameraRequest++;
    cameraStream?.getTracks().forEach((track) => track.stop());
    cameraStream = null;
    $("selfieCameraPreview").srcObject = null;
    $("selfieCameraPreview").hidden = true;
    $("captureSelfie").hidden = true;
    $("stopSelfieCamera").hidden = true;
    $("openSelfieCamera").disabled = false;
  }
  // Explicit release gate: never collect documents before the secure backend,
  // admin review and retention cleanup have been deployed and verified.
  const enabled = config?.onlineDonationEnabled === true;
  if (!config?.url || !config?.anonKey || !window.supabase?.createClient) {
    access.textContent = "The donation form is unavailable. Please try again later.";
    return;
  }
  const client = window.supabase.createClient(config.url, config.anonKey, { auth: { storageKey: "kbk-donor-auth", detectSessionInUrl: false } });
  function show(session) {
    if (!session?.user) { stopCamera(); capturedSelfie = null; form.hidden = true; access.textContent = "Please sign in to your donor account to submit a donation."; return; }
    if (!enabled) { form.hidden = true; access.textContent = "Online donation submissions are not available yet. Please contact KBK to arrange your donation."; return; }
    form.hidden = false;
    $("onlineDonationFields").disabled = false;
    access.textContent = "Signed in. Your submission will be reviewed by an administrator.";
    if (!$("submissionName").value) $("submissionName").value = session.user.user_metadata?.full_name || "";
  }
  client.auth.onAuthStateChange((_event, session) => show(session));
  client.auth.getSession().then(({ data, error }) => { if (error) throw error; show(data.session); }).catch(() => { access.textContent = "Unable to check your account. Please sign in again."; });
  $("openSelfieCamera").addEventListener("click", async () => {
    const status = $("selfieCameraStatus");
    if (!navigator.mediaDevices?.getUserMedia) { status.textContent = "Camera is unavailable here. Use HTTPS or choose an existing selfie."; return; }
    stopCamera();
    const requestId = cameraRequest;
    $("openSelfieCamera").disabled = true;
    status.textContent = "Waiting for camera permission…";
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
      if (requestId !== cameraRequest || form.hidden) { stream.getTracks().forEach((track) => track.stop()); return; }
      cameraStream = stream;
      const preview = $("selfieCameraPreview");
      preview.srcObject = stream;
      preview.hidden = false;
      $("captureSelfie").hidden = false;
      $("stopSelfieCamera").hidden = false;
      status.textContent = "Face the camera, then select Take selfie.";
    } catch { status.textContent = "Could not open the camera. Check permission or choose an existing selfie."; stopCamera(); }
  });
  $("captureSelfie").addEventListener("click", () => {
    const preview = $("selfieCameraPreview");
    const status = $("selfieCameraStatus");
    if (!cameraStream || !preview.videoWidth || !preview.videoHeight) { status.textContent = "Camera is not ready yet. Try again."; return; }
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1600 / Math.max(preview.videoWidth, preview.videoHeight));
    canvas.width = Math.round(preview.videoWidth * scale); canvas.height = Math.round(preview.videoHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) { status.textContent = "Unable to access the camera picture. Please try again."; return; }
    context.drawImage(preview, 0, 0, canvas.width, canvas.height);
    try {
      const sample = document.createElement("canvas"); sample.width = 32; sample.height = 32;
      const sampleContext = sample.getContext("2d", { willReadFrequently: true });
      if (!sampleContext) throw new Error("Camera picture unavailable");
      sampleContext.drawImage(canvas, 0, 0, 32, 32);
      const pixels = sampleContext.getImageData(0, 0, 32, 32).data;
      let sum = 0, sumSquares = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const brightness = (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3;
        sum += brightness; sumSquares += brightness * brightness;
      }
      const count = pixels.length / 4, mean = sum / count;
      const deviation = Math.sqrt(Math.max(0, sumSquares / count - mean * mean));
      if (mean < 80 && deviation < 3) {
        status.textContent = "The camera image appears blank. Check the lens cover or lighting, then try again.";
        return;
      }
    } catch { status.textContent = "Unable to check the camera picture. Please try again or choose a selfie image."; return; }
    const captureRequest = cameraRequest;
    canvas.toBlob((blob) => {
      if (captureRequest !== cameraRequest) return;
      if (!blob || !cameraStream) { status.textContent = "Unable to take a selfie. Please try again."; return; }
      capturedSelfie = new File([blob], "selfie.jpg", { type: "image/jpeg" });
      $("submissionSelfie").value = "";
      stopCamera();
      status.textContent = "Selfie captured. You can retake it or choose another image.";
    }, "image/jpeg", 0.88);
  });
  $("stopSelfieCamera").addEventListener("click", stopCamera);
  $("submissionSelfie").addEventListener("change", () => { capturedSelfie = null; stopCamera(); $("selfieCameraStatus").textContent = ""; });
  window.addEventListener?.("pagehide", stopCamera);
  $("submissionType").addEventListener("change", (event) => {
    const cash = event.target.value === "cash";
    const items = event.target.value === "in-kind";
    $("submissionCash").hidden = !cash;
    $("submissionItems").hidden = !items;
    $("submissionProofGroup").hidden = !cash;
    $("submissionAmount").required = cash;
    $("submissionProof").required = cash;
    $("submissionItemChoice").required = items;
    $("submissionItemQuantity").required = items;
    $("submissionOtherItem").required = items && $("submissionItemChoice").value === "__other__";
    if (!items) $("submissionOtherItemGroup").hidden = true;
  });
  $("submissionItemChoice").addEventListener("change", (event) => {
    const other = event.target.value === "__other__";
    $("submissionOtherItemGroup").hidden = !other;
    $("submissionOtherItem").required = other && $("submissionType").value === "in-kind";
    if (!other) $("submissionOtherItem").value = "";
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!enabled) return;
    const status = $("submissionMessage");
    const donorName = $("submissionName").value.trim();
    if (donorName.length < 2) { status.dataset.error = "true"; status.textContent = "Enter your full name using at least 2 characters."; $("submissionName").focus(); return; }
    if ($("submissionType").value === "in-kind") {
      const quantity = $("submissionItemQuantity").value.trim();
      const match = quantity.match(/^(\d+(?:\.\d{1,3})?)\s+\S/);
      if (!match || Number(match[1]) <= 0) { status.dataset.error = "true"; status.textContent = "Enter a quantity and unit, for example 20 packs or 10 kg."; $("submissionItemQuantity").focus(); return; }
    }
    const files = [$("submissionId").files[0], capturedSelfie || $("submissionSelfie").files[0], ...($("submissionType").value === "cash" ? [$("submissionProof").files[0]] : [])];
    if (files.some((file) => !file || !["image/jpeg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024)) {
      status.dataset.error = "true"; status.textContent = "Choose JPEG, PNG or WebP files up to 5 MB each."; return;
    }
    const button = $("submissionButton"); button.disabled = true; button.textContent = "Submitting…"; status.dataset.error = "false"; status.textContent = "Submitting securely…";
    try {
      const data = new FormData();
      data.set("donor_name", donorName);
      data.set("donation_type", $("submissionType").value);
      data.set("consent", $("submissionConsent").checked ? "yes" : "no");
      if ($("submissionType").value === "cash") data.set("amount", $("submissionAmount").value);
      else {
        const choice = $("submissionItemChoice").value;
        const item = choice === "__other__" ? $("submissionOtherItem").value.trim() : choice;
        const quantity = $("submissionItemQuantity").value.trim();
        if (!item || !quantity) throw new Error("Choose an item and enter its quantity and unit.");
        data.set("item_description", `${item} — ${quantity}`);
      }
      data.set("id_image", files[0]); data.set("selfie", files[1]);
      if (files[2]) data.set("proof", files[2]);
      const { data: result, error } = await client.functions.invoke("online-donation-submit", { body: data });
      if (error || !result?.ok) throw new Error("Your submission could not be saved. Please try again or contact KBK.");
      form.reset(); $("submissionType").dispatchEvent(new Event("change"));
      capturedSelfie = null; stopCamera(); $("selfieCameraStatus").textContent = "";
      status.textContent = "Your donation was submitted for admin review. It is not yet verified.";
    } catch (error) { status.dataset.error = "true"; status.textContent = error.message || "Unable to submit. Please try again."; }
    finally { button.disabled = false; button.textContent = "Submit for review"; }
  });
})();
