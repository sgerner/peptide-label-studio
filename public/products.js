// Renders a full 2" x 4" product label at the printer's 300 dpi (600 x 1200
// dots), thresholds it to pure black and white, and shows that exact bitmap as
// the preview. The same bits are sent to the server for printing.
const W = 600;
const H = 1200;
const FIELDS = ['name', 'subtitle', 'size', 'lot', 'shelfLifeMonths', 'usage', 'tips', 'ingredients', 'storage'];

const $ = (id) => document.getElementById(id);
const form = $('productForm');
const canvas = $('labelCanvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });
const emblem = new Image();
emblem.src = '/elada-emblem.png';

const state = { products: [], id: null, printer: null, bits: null, fits: true, printing: false };

async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { 'content-type': 'application/json' } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}

function toast(message, kind = '') {
  const el = $('toast');
  el.textContent = message;
  el.className = `toast visible ${kind}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.className = 'toast'; }, 4500);
}

function draft() {
  const data = Object.fromEntries(FIELDS.map((key) => [key, form.elements[key].value.trim()]));
  data.shelfLifeMonths = Number(data.shelfLifeMonths) || 3;
  return data;
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addMonths(iso, months) {
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(y, m - 1 + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d, lastDay));
  return target;
}

function fmt(date) {
  return `${String(date.getMonth() + 1).padStart(2, '0')} · ${String(date.getDate()).padStart(2, '0')} · ${date.getFullYear()}`;
}

// ---- drawing helpers -------------------------------------------------------

function font(spec, spacing = 0) {
  ctx.font = spec;
  ctx.letterSpacing = `${spacing}px`;
}

function centered(text, y) {
  // letterSpacing adds trailing space after the last glyph; compensate.
  const spacing = parseFloat(ctx.letterSpacing) || 0;
  ctx.fillText(text, W / 2 + spacing / 2, y);
}

function wrap(text, maxWidth) {
  const lines = [];
  for (const paragraph of text.split(/\n+/)) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const test = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(test).width > maxWidth) {
        lines.push(line);
        line = word;
      } else line = test;
    }
    if (line) lines.push(line);
  }
  return lines;
}

function rule(x1, x2, y, weight = 2) {
  ctx.fillRect(x1, y - weight / 2, x2 - x1, weight);
}

function diamond(x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y);
  ctx.closePath();
  ctx.fill();
}

function ornament(y, halfWidth = 120) {
  rule(W / 2 - halfWidth, W / 2 - 14, y, 2);
  rule(W / 2 + 14, W / 2 + halfWidth, y, 2);
  diamond(W / 2, y, 6);
  diamond(W / 2 - halfWidth - 8, y, 3);
  diamond(W / 2 + halfWidth + 8, y, 3);
}

// Sections of fine print. Returns the y after the block.
function sections(blocks, top, bodySize, draw) {
  const left = 62;
  const width = W - left * 2;
  let y = top;
  blocks.forEach(({ title, text, small }, index) => {
    if (!text) return;
    if (index && y !== top) y += Math.round(bodySize * 0.55);
    font('700 17px Cinzel', 3.2);
    if (draw) centered(title, y + 15);
    y += 25;
    const size = small ? Math.round(bodySize * 0.9) : bodySize;
    font(`600 ${size}px Cormorant`, 0);
    const lead = Math.round(size * 1.08);
    for (const line of wrap(text, width)) {
      y += lead;
      if (draw) centered(line, y - Math.round(size * 0.24));
    }
  });
  return y;
}

function render(product, printIso) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';

  // Double-rule frame with notched corners.
  const o = 22;
  const i = 31;
  ctx.lineWidth = 4;
  ctx.strokeRect(o, o, W - o * 2, H - o * 2);
  ctx.lineWidth = 1.6;
  ctx.strokeRect(i, i, W - i * 2, H - i * 2);
  for (const [x, y] of [[o, o], [W - o, o], [o, H - o], [W - o, H - o]]) diamond(x, y, 7);

  // Emblem
  let y = 54;
  if (emblem.complete && emblem.naturalWidth) {
    const eh = 218;
    const ew = eh * emblem.naturalWidth / emblem.naturalHeight;
    ctx.drawImage(emblem, (W - ew) / 2, y, ew, eh);
    y += eh;
  }

  // Wordmark
  font('500 92px Cinzel', 22);
  centered('ELADA', y + 92);
  y += 120;
  font('600 19px Cinzel', 6.5);
  const tagline = 'RADIANT WELLNESS';
  const tw = ctx.measureText(tagline).width;
  centered(tagline, y + 12);
  rule(W / 2 - tw / 2 - 52, W / 2 - tw / 2 - 14, y + 5, 2);
  rule(W / 2 + tw / 2 + 14, W / 2 + tw / 2 + 52, y + 5, 2);
  y += 52;

  // Product name
  font('600 50px Cormorant', 0.5);
  for (const line of wrap(product.name || 'Product name', W - 110)) {
    y += 46;
    centered(line, y);
  }
  if (product.subtitle) {
    font('italic 500 31px Cormorant', 0.3);
    y += 36;
    centered(product.subtitle, y);
  }
  if (product.size) {
    font('600 16px Cinzel', 4);
    y += 32;
    centered(product.size.toUpperCase(), y);
  }
  y += 26;
  ornament(y);
  y += 18;

  // Footer band (fixed at the bottom).
  const bandH = 92;
  const bandTop = H - i - 8 - bandH;
  const blocks = [
    { title: 'DIRECTIONS', text: product.usage },
    { title: 'NOTES', text: product.tips },
    { title: 'INGREDIENTS', text: product.ingredients, small: true },
    { title: 'STORAGE', text: product.storage },
  ];
  // Largest body size that fits between the ornament and footer.
  let bodySize = 27;
  while (bodySize > 17 && sections(blocks, y, bodySize, false) > bandTop - 14) bodySize -= 1;
  const end = sections(blocks, y, bodySize, false);
  const fits = end <= bandTop - 14;
  // Center the block vertically in the free space.
  const offset = Math.max(0, Math.floor((bandTop - 14 - end) / 2));
  sections(blocks, y + offset, bodySize, true);

  ctx.fillRect(i + 8, bandTop, W - (i + 8) * 2, bandH);
  ctx.fillStyle = '#fff';
  const best = addMonths(printIso, product.shelfLifeMonths || 3);
  font('700 25px Cinzel', 4);
  centered(`BEST BY  ${fmt(best)}`, bandTop + 40);
  font('700 15px Cinzel', 3);
  const made = addMonths(printIso, 0);
  centered([`MADE ${fmt(made)}`, product.lot && `LOT ${product.lot.toUpperCase()}`].filter(Boolean).join('   ◆   '), bandTop + 70);
  ctx.fillStyle = '#000';

  return { fits, bodySize };
}

// Threshold to 1-bit; returns packed rows (MSB first, 1 = black).
function toBits() {
  const image = ctx.getImageData(0, 0, W, H);
  const px = image.data;
  const bits = new Uint8Array((W / 8) * H);
  for (let p = 0, n = 0; p < px.length; p += 4, n += 1) {
    const black = (px[p] * 0.3 + px[p + 1] * 0.59 + px[p + 2] * 0.11) < 150;
    const v = black ? 0 : 255;
    px[p] = px[p + 1] = px[p + 2] = v;
    px[p + 3] = 255;
    if (black) bits[n >> 3] |= 0x80 >> (n & 7);
  }
  ctx.putImageData(image, 0, 0);
  return bits;
}

function redraw() {
  const { fits, bodySize } = render(draft(), $('printDate').value || todayIso());
  state.bits = toBits();
  state.fits = fits;
  const note = $('fitNote');
  note.textContent = fits ? `Fine print at ${bodySize} dots (~${(bodySize * 72 / 300).toFixed(1)} pt).` : 'Text does not fit. Shorten the directions, notes, ingredients, or storage.';
  note.className = `fit-note${fits ? '' : ' warn'}`;
  updatePrint();
}

// ---- data & controls -------------------------------------------------------

function fill(product) {
  state.id = product?.id ?? null;
  for (const key of FIELDS) form.elements[key].value = product?.[key] ?? (key === 'shelfLifeMonths' ? 3 : '');
  $('productSelect').value = state.id ?? '';
  $('deleteProduct').hidden = !state.id;
  $('formMessage').textContent = '';
  redraw();
}

function renderSelect() {
  const select = $('productSelect');
  select.replaceChildren(...state.products.map((p) => new Option(p.name, p.id)));
  if (!state.id) select.append(new Option('New product', ''));
  select.value = state.id ?? '';
}

function saved() {
  const product = state.products.find((p) => p.id === state.id);
  return product && FIELDS.every((key) => String(product[key]) === String(draft()[key]));
}

function updatePrint() {
  const p = state.printer;
  const ready = p?.connected && p.ready && p.mediaReady;
  $('printerChip').textContent = ready ? `Printer ready · ${p.host}` : p?.error || (p?.connected ? 'Printer not ready' : 'Checking printer…');
  const ok = ready && state.fits && saved() && !state.printing;
  $('printButton').disabled = !ok;
  $('printHelp').textContent = !saved() ? 'Save the product to enable printing.'
    : !state.fits ? 'Shorten the text so it fits the label.'
      : !ready ? 'Select a ready printer on the Vial labels page.'
        : `Prints on the selected Zebra (${p.printWidthDots} × ${p.labelLengthDots} dots); the design rotates to match.`;
}

async function load(selectId) {
  state.products = (await api('/api/products')).products;
  state.id = selectId ?? state.products[0]?.id ?? null;
  renderSelect();
  fill(state.products.find((p) => p.id === state.id));
}

form.addEventListener('input', () => { $('formMessage').textContent = ''; redraw(); });
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const { product } = await api(state.id ? `/api/products/${state.id}` : '/api/products', {
      method: state.id ? 'PUT' : 'POST', body: JSON.stringify(draft()),
    });
    await load(product.id);
    $('formMessage').textContent = 'Saved.';
  } catch (error) {
    $('formMessage').textContent = error.message;
  }
});
$('productSelect').addEventListener('change', (e) => fill(state.products.find((p) => p.id === Number(e.target.value))));
$('newProduct').addEventListener('click', () => { state.id = null; renderSelect(); fill(null); });
$('deleteProduct').addEventListener('click', async () => {
  if (!state.id || !confirm('Delete this product?')) return;
  await api(`/api/products/${state.id}`, { method: 'DELETE' });
  await load();
});
$('printDate').addEventListener('input', redraw);
$('printButton').addEventListener('click', async () => {
  state.printing = true;
  updatePrint();
  try {
    let binary = '';
    for (const byte of state.bits) binary += String.fromCharCode(byte);
    const { message } = await api('/api/products/print', {
      method: 'POST',
      body: JSON.stringify({
        productId: state.id,
        quantity: Number($('quantity').value),
        printDate: $('printDate').value,
        bitmap: btoa(binary),
      }),
    });
    toast(message, 'success');
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    state.printing = false;
    updatePrint();
  }
});

$('printDate').value = todayIso();
Promise.all([document.fonts.load('20px Cinzel'), document.fonts.load('20px Cormorant'), document.fonts.load('italic 20px Cormorant'),
  emblem.decode().catch(() => {})])
  .then(() => load())
  .catch((error) => toast(error.message, 'error'));
api('/api/status').then(({ printer }) => { state.printer = printer; updatePrint(); }).catch(() => {});
