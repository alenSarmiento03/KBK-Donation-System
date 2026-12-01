// Generate the QR locally: the pickup secret is never sent to an image service.
window.KBKPickupQr = async function createPickupQr(token) {
  if (!/^[0-9a-f]{64}$/.test(token)) throw new Error('Invalid pickup code.');
  const qr = qrcode(0, 'H'); qr.addData(token); qr.make();
  const plain = qr.createDataURL(6, 24);
  const load = src => new Promise((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = reject; image.src = src; });
  try {
    const [code, logo] = await Promise.all([load(plain), load('../photo.png/kbk-receipt-logo.png')]);
    const canvas = document.createElement('canvas'); canvas.width = code.width; canvas.height = code.height;
    const context = canvas.getContext('2d');
    if (!context) return plain;
    context.drawImage(code, 0, 0);
    const size = Math.floor(canvas.width * 0.14), padding = Math.max(3, Math.floor(size * 0.12));
    const x = Math.floor((canvas.width - size) / 2), y = x;
    context.fillStyle = '#fff'; context.fillRect(x - padding, y - padding, size + 2 * padding, size + 2 * padding);
    context.drawImage(logo, x, y, size, size);
    return canvas.toDataURL('image/png');
  } catch { return plain; }
};
