(() => {
  const el = (id) => document.getElementById(id);
  if (!el('pickupPanel')) return;
  const status = el('pickupStatus');
  let stream = null, scanTimer = null, reviewedToken = '', cameraRequest = 0;
  const stopCamera = () => { cameraRequest++; clearInterval(scanTimer); scanTimer = null; stream?.getTracks().forEach(track => track.stop()); stream = null; el('pickupVideo').srcObject = null; el('pickupVideo').hidden = true; el('pickupStopCamera').hidden = true; el('pickupCamera').disabled = false; };
  const setStatus = (message, error = false) => { status.textContent = message; status.hidden = !message; status.dataset.error = String(error); };
  const fieldError = (id, message) => { el(`${id}Error`).textContent = message; el(id).setAttribute('aria-invalid', String(Boolean(message))); };
  async function invoke(body) {
    if (!supabaseClient || !supabaseUser || getUserRole() !== 'admin') throw new Error('An active administrator must sign in.');
    const { data, error } = await supabaseClient.functions.invoke('pickup-claims', { body });
    if (error) {
      let details = '';
      try { details = (await error.context?.json())?.error || ''; } catch {}
      throw new Error(details || 'Pickup service unavailable. Please contact your system administrator.');
    }
    if (data?.error) throw new Error(data.error);
    return data;
  }
  function populateDistributions() {
    const select = el('pickupDistribution');
    const id = Number(el('pickupRequest').value);
    select.replaceChildren(new Option(id ? 'Select a planned distribution' : 'Select a request first', ''));
    const matches = id ? getDistributions().filter(d => Number(d.assistanceRequestId) === id && String(d.status).toLowerCase() === 'planned') : [];
    select.disabled = !id || matches.length === 0;
    el('pickupDistributionHint').textContent = id && !matches.length ? 'No linked planned distribution found. Add one on the Distributions page.' : 'Only planned distributions linked to this request are shown.';
    fieldError('pickupDistribution', '');
    for (const item of matches) {
      const support = item.kind === 'cash' ? `PHP ${item.cashAmount}` : `${item.itemQuantity} ${item.itemUnit} ${item.itemName}`;
      select.add(new Option(`#${item.id} — ${item.beneficiaryName || 'Beneficiary'} — ${support}`, String(item.id)));
    }
  }
  el('pickupRequest').addEventListener('change', () => { fieldError('pickupRequest', ''); populateDistributions(); });
  el('pickupDistribution').addEventListener('change', () => fieldError('pickupDistribution', ''));
  el('pickupRefresh').addEventListener('click', async (event) => {
    const button = event.currentTarget; button.disabled = true; setStatus('Loading approved requests…');
    try {
      if (!supabaseClient || !supabaseUser || getUserRole() !== 'admin') throw new Error('An active administrator must sign in.');
      await loadAdminAssistanceRequests();
      const select = el('pickupRequest');
      select.replaceChildren(new Option('Select an approved request', ''));
      for (const request of remoteAssistanceRequests.filter(item => item.status === 'Approved')) select.add(new Option(`#${request.id} — ${request.name} — ${request.type} — ${request.quantity}`, String(request.id)));
      fieldError('pickupRequest', ''); populateDistributions(); setStatus(select.options.length > 1 ? 'Choose the request and its planned distribution.' : 'No approved requests found. Approve a request before creating a pickup code.');
    } catch (error) { setStatus(error.message, true); } finally { button.disabled = false; }
  });
  el('pickupIssue').addEventListener('click', async (event) => {
    const requestId = Number(el('pickupRequest').value), distributionId = Number(el('pickupDistribution').value);
    fieldError('pickupRequest', requestId ? '' : 'Select an approved request.');
    fieldError('pickupDistribution', distributionId ? '' : 'Select a linked planned distribution.');
    if (!requestId || !distributionId) { (requestId && !el('pickupDistribution').disabled ? el('pickupDistribution') : el('pickupRequest')).focus(); return setStatus('Complete the highlighted fields before creating a code.', true); }
    const description = el('pickupDistribution').selectedOptions[0].textContent;
    if (!window.confirm(`Issue a pickup code for ${description}? Check that this distribution belongs to the selected requester.`)) return;
    const button = event.currentTarget; button.disabled = true;
    try {
      const result = await invoke({ action: 'issue', requestId, distributionId });
      el('pickupToken').textContent = result.token;
      el('pickupIssued').hidden = false;
      const qrUrl = await window.KBKPickupQr(result.token);
      const image = document.createElement('img'); image.src = qrUrl; image.alt = 'Pickup QR code'; image.width = 260; image.height = 260;
      el('pickupQr').replaceChildren(image);
      el('pickupDownload').href = qrUrl;
      el('pickupDownload').download = qrUrl.startsWith('data:image/png') ? 'kbk-pickup.png' : 'kbk-pickup.gif';
      setStatus(`Code created. Expires ${new Date(result.expiresAt).toLocaleString()}. Save or print it now.`);
    } catch (error) { setStatus(error.message, true); } finally { button.disabled = false; }
  });
  el('pickupScanCode').addEventListener('input', () => { reviewedToken = ''; el('pickupDetails').hidden = true; fieldError('pickupScanCode', ''); });
  el('pickupCamera').addEventListener('click', async () => {
    try {
      if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) throw new Error('Camera QR scanning is unavailable in this browser. Enter the code instead.');
      stopCamera();
      const currentRequest = cameraRequest;
      el('pickupCamera').disabled = true; el('pickupStopCamera').hidden = false; setStatus('Waiting for camera permission…');
      const openedStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      if (currentRequest !== cameraRequest) { openedStream.getTracks().forEach(track => track.stop()); return; }
      stream = openedStream;
      const video = el('pickupVideo'); video.srcObject = stream; video.hidden = false; await video.play(); el('pickupCamera').disabled = true; el('pickupStopCamera').hidden = false; setStatus('Point the camera at the pickup QR code.');
      const detector = new BarcodeDetector({ formats: ['qr_code'] });
      scanTimer = setInterval(async () => {
        try {
          const results = await detector.detect(video);
          const token = results.find(result => /^[0-9a-f]{64}$/.test(result.rawValue))?.rawValue;
          if (token) { el('pickupScanCode').value = token; reviewedToken = ''; el('pickupDetails').hidden = true; stopCamera(); setStatus('Code scanned. Select Review pickup.'); }
        } catch { /* Retry the next frame. */ }
      }, 500);
    } catch (error) { stopCamera(); setStatus(error.message || 'Camera could not be opened.', true); }
  });
  el('pickupStopCamera').addEventListener('click', stopCamera);
  window.addEventListener('pagehide', stopCamera);
  el('pickupInspect').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const token = el('pickupScanCode').value.trim(); reviewedToken = ''; el('pickupDetails').hidden = true;
    if (!/^[0-9a-f]{64}$/.test(token)) { fieldError('pickupScanCode', token ? 'Enter the 64-character pickup code exactly as provided.' : 'Enter or scan a pickup code.'); el('pickupScanCode').focus(); return setStatus('Check the pickup code and try again.', true); }
    fieldError('pickupScanCode', ''); setStatus('Checking pickup details…');
    button.disabled = true;
    try {
      const data = await invoke({ action: 'inspect', token });
      const support = data.kind === 'cash' ? `PHP ${data.cashAmount}` : `${data.itemQuantity} ${data.itemUnit} ${data.itemName}`;
      el('pickupDescription').textContent = `Requester: ${data.requester || 'Unavailable'} | Support: ${support} | Expires: ${new Date(data.expiresAt).toLocaleString()}`;
      reviewedToken = token; el('pickupDetails').hidden = false; setStatus('Check the recipient and support before confirming.');
    } catch (error) { setStatus(error.message, true); } finally { button.disabled = false; }
  });
  el('pickupConfirm').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const token = el('pickupScanCode').value.trim();
    if (!reviewedToken || token !== reviewedToken) return setStatus('Review this pickup first.');
    if (!window.confirm('Confirm the recipient has received this exact support? This will deduct the available balance.')) return;
    button.disabled = true;
    try { await invoke({ action: 'confirm', token }); reviewedToken = ''; el('pickupDetails').hidden = true; el('pickupScanCode').value = ''; setStatus('Handover confirmed. The pickup code has been used.'); }
    catch (error) { setStatus(error.message, true); } finally { button.disabled = false; }
  });
})();
