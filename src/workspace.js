import { check, LIMITS } from './core.js';
import { rasterCanvas } from './agent.js';

const $ = id => document.getElementById(id);
const tools = [
  ['brush', 'ペン', 'B', 'M4 16 16 4l4 4L8 20H4zm10-10 4 4M4 16l4 4', 'ドラッグして描きます。一筆ずつ取り消せます。'],
  ['eraser', '消す', 'E', 'M10 20 3 13 14 2l7 7-11 11h11M8 8l7 7', 'なぞったところを透明にします。'],
  ['line', '直線', 'L', 'M6 18 18 6M3 17h4v4H3zm14-14h4v4h-4z', '始点から終点へドラッグします。'],
  ['rect', '四角', 'R', 'M3 5h18v14H3z', '対角の2点をドラッグして長方形を塗ります。'],
  ['ellipse', '楕円', 'O', 'M21 12a9 7 0 1 1-18 0 9 7 0 1 1 18 0', 'ドラッグした範囲に楕円を描きます。'],
  ['fill', 'バケツ', 'F', 'm2 12 9-9 9 9-9 9zM5 2l7 7M4 13h14M21 16l-2 4a2 2 0 0 0 4 0z', '同じ色で上下左右につながった部分を塗ります。'],
  ['replace', '色替え', 'S', 'M3 8h17l-5-5M21 16H4l5 5', '描画色を決めてから絵を押すと、選択レイヤーの同じ色が全部変わります。'],
  ['pick', '採色', 'I', 'M14 6 18 2l4 4-4 4m-6-6 8 8M14 6 4 16v4h4L18 10M4 20l-2 2', '絵から色を拾って、直前の道具に戻ります。']
];
export function installTools(onSelect) {
  const keys = new Map();
  for (const [name, label, key, path, help] of tools) {
    const button = document.createElement('button');
    button.dataset.tool = name;
    button.title = label + ' (' + key + ')　' + help;
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>${label}`;
    button.onclick = () => onSelect(name);
    $('tools').append(button);
    keys.set(key.toLowerCase(), name);
  }
  return keys;
}
export function highlightTool(name) {
  for (const b of $('tools').children) b.setAttribute('aria-pressed', String(b.dataset.tool === name));
  const help = tools.find(([id]) => id === name)[4];
  $('tool-help').textContent = help;
  return help;
}

export function pixelColor({ width, data }, { x, y }) {
  const offset = (y * width + x) * 4;
  return '#' + Array.from(data.subarray(offset, offset + 4), byte => byte.toString(16).padStart(2, '0')).join('');
}
const swatches = [
  '#171f34','#344561','#54799d','#82afcc','#bddced','#edf9f6','#ffffff','#20262a',
  '#245749','#4dbb83','#88e0a0','#d9f7c7','#ffda73','#f0693f','#c44037','#82364a',
  '#392c64','#7058a1','#b289ce','#f49ca6','#fcd4a1','#c47d51','#703f33','#472c35'
];
export function updateColor() {
  $('hex').textContent = $('color').value.toUpperCase();
  for (const b of $('palette').children) b.setAttribute('aria-pressed', String(b.dataset.color === $('color').value));
}
export function installPalette() {
  for (const value of swatches) {
    const b = document.createElement('button');
    b.style.backgroundColor = value;
    b.dataset.color = value;
    b.title = value;
    b.setAttribute('aria-label', '色 ' + value);
    b.onclick = () => { $('color').value = value; updateColor(); };
    $('palette').append(b);
  }
  $('color').oninput = updateColor;
  updateColor();
}

export function thumbnail(raster) {
  const c = document.createElement('canvas');
  const scale = Math.min(1, 64 / Math.max(raster.width, raster.height));
  c.width = Math.max(1, Math.round(raster.width * scale));
  c.height = Math.max(1, Math.round(raster.height * scale));
  c.className = 'thumbnail';
  c.setAttribute('aria-hidden', 'true');
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(rasterCanvas(raster), 0, 0, c.width, c.height);
  return c;
}

export function installViewport() {
  const area = $('area'), paper = $('paper'), canvas = $('canvas'), zoom = $('zoom');
  let drag;
  function fit() {
    const { paddingLeft, paddingTop } = getComputedStyle(area);
    const available = Math.min((area.clientWidth - 2 * parseFloat(paddingLeft)) / canvas.width,
      (area.clientHeight - 2 * parseFloat(paddingTop)) / canvas.height);
    const cell = zoom.value === 'fit' ? Math.max(0.01, available < 1 ? available : Math.floor(available)) : Number(zoom.value);
    canvas.style.width = Math.max(1, Math.floor(cell * canvas.width)) + 'px';
    canvas.style.height = Math.max(1, Math.floor(cell * canvas.height)) + 'px';
    paper.style.setProperty('--cell', cell + 'px');
    paper.classList.toggle('grid', cell >= 4 && $('grid').getAttribute('aria-pressed') === 'true');
    $('grid').disabled = cell < 4;
    $('grid').title = cell < 4 ? '4倍以上に拡大すると格子を表示できます' : '1ピクセルずつの格子を表示';
    if (zoom.value === 'fit') {
      area.scrollLeft = area.scrollTop = 0;
      setPan(false);
    }
    $('pan').disabled = area.scrollWidth <= area.clientWidth && area.scrollHeight <= area.clientHeight;
    if ($('pan').disabled) setPan(false);
  }
  function setPan(value) {
    area.classList.toggle('panning', value);
    $('pan').setAttribute('aria-pressed', String(value));
    drag = null;
  }
  $('pan').onclick = () => setPan(!area.classList.contains('panning'));
  $('grid').onclick = () => {
    $('grid').setAttribute('aria-pressed', String($('grid').getAttribute('aria-pressed') !== 'true'));
    fit();
  };
  area.addEventListener('pointerdown', e => {
    if (!area.classList.contains('panning') || drag) return;
    area.setPointerCapture(e.pointerId);
    drag = { id:e.pointerId, x:e.clientX + area.scrollLeft, y:e.clientY + area.scrollTop };
  }, true);
  area.addEventListener('pointermove', e => {
    if (drag?.id === e.pointerId) {
      area.scrollLeft = drag.x - e.clientX;
      area.scrollTop = drag.y - e.clientY;
    }
  });
  area.addEventListener('lostpointercapture', e => { if (drag?.id === e.pointerId) drag = null; });
  zoom.onchange = () => {
    const a = area.getBoundingClientRect(), b = canvas.getBoundingClientRect();
    const x = (a.left + a.width / 2 - b.left) / b.width, y = (a.top + a.height / 2 - b.top) / b.height;
    fit();
    if (zoom.value !== 'fit') {
      const c = canvas.getBoundingClientRect();
      area.scrollLeft += c.left + c.width * x - a.left - a.width / 2;
      area.scrollTop += c.top + c.height * y - a.top - a.height / 2;
    }
  };
  new ResizeObserver(fit).observe(area);
  return { fit, reset() { zoom.value = 'fit'; fit(); }, endPan: () => setPan(false) };
}

export async function importPNG(file) {
  const view = new DataView(await file.slice(0, 24).arrayBuffer());
  check(view.byteLength === 24 && view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a &&
    view.getUint32(12) === 0x49484452, 'INVALID_PNG', 'PNGファイルを選んでください。');
  const width = view.getUint32(16), height = view.getUint32(20);
  check(Math.max(width, height) <= LIMITS.dimension && Math.min(width, height) > 0,
    'IMAGE_SIZE', '縦横1〜1024pxのPNGを選んでください。');
  const bitmap = await createImageBitmap(file, { imageOrientation:'none' });
  try {
    const c = document.createElement('canvas');
    c.width = width; c.height = height;
    const ctx = c.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height);
  } finally { bitmap.close(); }
}
export function scaledPNG(raster, scale) {
  const c = document.createElement('canvas');
  check(Math.max(raster.width, raster.height) * scale <= 4096, 'EXPORT_SIZE', '4096px以下になる倍率を選んでください。');
  c.width = raster.width * scale; c.height = raster.height * scale;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(rasterCanvas(raster), 0, 0, c.width, c.height);
  return new Promise((resolve, reject) => c.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNGの生成に失敗しました。')), 'image/png'));
}
