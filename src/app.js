import { nightCat, bottle, scarfCommand } from './samples.js';
import { installViewport, installPalette, installTools, highlightTool, updateColor, pixelColor, thumbnail, importPNG, scaledPNG } from './workspace.js';
import { LIMITS, check } from './core.js';
import { createAgent, executeJob, newId, rasterCanvas } from './agent.js';
import { createToolRouter } from './tool-router.js';
const $ = id => document.getElementById(id), canvas = $('canvas'), ctx = canvas.getContext('2d');
const viewport = installViewport();
const STORAGE = 'aipaint-project-v0.1';
let activeLayer = null, tool = 'brush', gesture = null, saveTimer, frame, dirty = false;
function message(text, error = false) { $('status').textContent = text; $('status').classList.toggle('error', error); }
function failure(e) {
  message(`${e.code || 'ERROR'}: ${e.message}`, true);
  if ($('file-panel').open) $('file-error').textContent = e.message;
}
function guard(fn) { return async (...args) => { try { await fn(...args); } catch (e) { failure(e); } }; }
const agent = createAgent(() => { dirty = true; render(); scheduleSave(); });
window.paintAgent = agent;
const toolRouter = createToolRouter({
  adapters: [
    { id: 'pixel', execute: payload => agent.runJob(payload) },
    { id: 'blockout-3d', execute: payload => ({ workspace: './modeler.html', payload }) }
  ]
});
function makeOption(value, label) {
  const option = document.createElement('option'); option.value = value; option.textContent = label; return option;
}
function syncRoutingControls(rebuildTools = false) {
  const purposeId = $('production-purpose').value || toolRouter.getState().activePurpose;
  toolRouter.selectPurpose(purposeId);
  const plan = toolRouter.plan(purposeId);
  if (rebuildTools) {
    const previous = $('production-tool').value || 'auto';
    const allowed = new Set(plan.steps.map(step => step.toolId));
    const toolOptions = [makeOption('auto', '自動（推奨ツール）')];
    for (const tool of toolRouter.listTools().filter(item => allowed.has(item.id))) {
      toolOptions.push(makeOption(tool.id, `${tool.label}${tool.available ? '' : '（未接続）'}`));
    }
    $('production-tool').replaceChildren(...toolOptions);
    $('production-tool').value = previous === 'auto' || allowed.has(previous) ? previous : 'auto';
  }
  toolRouter.selectTool($('production-tool').value || 'auto');
  const route = toolRouter.route(), currentPlan = toolRouter.plan();
  const routeNames = currentPlan.steps.map(step => `${step.label}${step.available ? '' : '（未接続）'}`).join(' → ');
  $('route-summary').textContent = route.available
    ? `${routeNames}。現在の環境で実行できます。`
    : `${routeNames}。外部アダプタ接続が必要です。Pixel Coreへ代替しません。`;
  $('route-summary').classList.toggle('warning', !route.available);
  $('engine-badge').textContent = route.available ? route.toolLabel : `${route.toolLabel} / HANDOFF`;
  $('open-routed-tool').hidden = route.toolId !== 'blockout-3d';
}
for (const purpose of toolRouter.listPurposes()) $('production-purpose').append(makeOption(purpose.id, purpose.label));
$('production-purpose').value = toolRouter.getState().activePurpose;
$('production-purpose').onchange = () => syncRoutingControls(true);
$('production-tool').onchange = () => syncRoutingControls(false);
$('open-routed-tool').onclick = () => { location.href = './modeler.html'; };
syncRoutingControls(true);
window.aipaintToolRouter = Object.freeze({
  getState: () => toolRouter.getState(),
  listTools: () => toolRouter.listTools(),
  listPurposes: () => toolRouter.listPurposes(),
  plan: purpose => toolRouter.plan(purpose),
  route: input => toolRouter.route(input),
  registerAdapter: adapter => { const id = toolRouter.registerAdapter(adapter); syncRoutingControls(true); return id; },
  selectPurpose: purpose => { const result = toolRouter.selectPurpose(purpose); $('production-purpose').value = purpose; syncRoutingControls(true); return result; },
  selectTool: toolId => { const result = toolRouter.selectTool(toolId); $('production-tool').value = toolId; syncRoutingControls(false); return result; },
  execute: input => toolRouter.execute(input)
});
const context = () => { const s = agent.getState(); return { documentId: s.documentId, expectedRevision: s.revision }; };
const exportContext = () => { const s = agent.getState(); return { documentId: s.documentId, revision: s.revision }; };
const replaceContext = () => { const s = agent.getState(); return { replace: true, expectedDocumentId: s.documentId, expectedRevision: s.revision }; };
let lastDrawing;
function batch(commands, input = context()) {
  const result = agent.applyBatch({ ...input, batchId: newId('ui'), commands });
  if (commands.every(c => !c.type.startsWith('layer.'))) {
    lastDrawing = { documentId: input.documentId, commands: structuredClone(commands) };
    $('last-command').disabled = false;
  }
  return result;
}
function drawRaster(raster) {
  if (canvas.width !== raster.width || canvas.height !== raster.height) { canvas.width = raster.width; canvas.height = raster.height; }
  ctx.putImageData(new ImageData(raster.data, raster.width, raster.height), 0, 0);
  viewport.fit();
}
function render() {
  const s = agent.getState();
  if (lastDrawing?.documentId !== s.documentId) lastDrawing = null;
  $('last-command').disabled = !lastDrawing || lastDrawing.commands.some(c => !s.layers.some(l => l.id === c.layerId));
  if (!s.layers.some(l => l.id === activeLayer)) activeLayer = s.layers.at(-1)?.id || null;
  drawRaster(agent.composite());
  $('dimensions').textContent = `${s.width} × ${s.height} px`;
  $('document-state').textContent = `編集 ${s.revision}`;
  for (const option of $('scale').options) option.disabled = Number(option.value) * Math.max(s.width, s.height) > 4096;
  if ($('scale').selectedOptions[0].disabled) $('scale').value = '1';
  updateExportSize();
  $('undo').disabled = !s.canUndo; $('redo').disabled = !s.canRedo;
  const selected = s.layers.find(l => l.id === activeLayer);
  $('layer-opacity').disabled = !selected; $('layer-opacity').value = (selected?.opacity ?? 1) * 100;
  $('active-name').textContent = selected ? selected.name + (!selected.visible ? '（非表示）' : selected.locked ? '（固定）' : '') : 'レイヤーなし';
  $('layer-id').textContent = activeLayer || '未選択';
  $('opacity-label').textContent = $('layer-opacity').value + '%';
  const index = s.layers.indexOf(selected);
  $('layer-up').disabled = !selected || selected.locked || index === s.layers.length - 1;
  $('layer-down').disabled = !selected || selected.locked || index < 1;
  $('remove-layer').disabled = !selected || selected.locked;
  $('rename').disabled = !selected;
  $('add-layer').disabled = s.layers.length >= LIMITS.layers || (s.layers.length + 1) * s.width * s.height > LIMITS.pixels;
  const scrollTop = $('layers').scrollTop;
  $('layers').replaceChildren(...[...s.layers].reverse().map(l => {
    const row = document.createElement('div'); row.className = `layer${l.id === activeLayer ? ' active' : ''}`;
    const b = document.createElement('button'); b.className = 'select-layer'; b.title = l.id;
    const name = document.createElement('span');
    name.textContent = l.name;
    b.append(thumbnail(agent.readLayer(l.id)), name);
    b.setAttribute('aria-pressed', String(activeLayer === l.id));
    b.onclick = () => { activeLayer = l.id; render(); message(l.name + 'を選択しました。'); }; row.append(b);
    for (const [key, label] of [['visible', '表示'], ['locked', '固定']]) {
      const holder = document.createElement('label'), cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = l[key]; cb.setAttribute('aria-label', `${l.name} ${label}`);
      cb.onchange = guard(() => batch([{ type: 'layer.setProperties', layerId: l.id, properties: { [key]: cb.checked } }]));
      holder.append(cb, document.createTextNode(label)); row.append(holder);
    } return row;
  }));
  $('layers').scrollTop = scrollTop;
  $('agent-state').textContent = JSON.stringify({ state: s, capabilities: agent.getCapabilities(), routing: toolRouter.getState() }, null, 2);
}
function scheduleSave() {
  clearTimeout(saveTimer);
  $('recovery').hidden = true;
  $('autosave').textContent = '変更を保存中…';
  saveTimer = setTimeout(writeSave, 350);
}
function writeSave() {
  saveTimer = null;
  try {
    const data = JSON.stringify(agent.exportProject(exportContext()));
    check(data.length <= 3000000, 'AUTOSAVE_LIMIT', 'この原稿は自動保存の上限を超えました。原稿JSONを保存してください。');
    localStorage.setItem(STORAGE, data);
    $('restore').disabled = false;
    $('autosave').textContent = `ブラウザに自動保存しました（編集 ${agent.getState().revision}）`;
  } catch (e) {
    $('autosave').textContent = `自動保存失敗：${e.message} 原稿JSONを保存してください。`;
    message($('autosave').textContent, true);
  }
}
window.addEventListener('pagehide', () => {
  if (saveTimer) { clearTimeout(saveTimer); writeSave(); }
});
const color = () => `${$('color').value}${Math.round(Number($('alpha').value) * 255 / 100).toString(16).padStart(2, '0')}`;
function commandsFor(g) {
  const a = g.points[0], b = g.points.at(-1), base = { layerId: g.layerId };
  if (g.tool === 'brush' || g.tool === 'eraser') return [{ ...base, type: g.tool === 'brush' ? 'brush.stroke' : 'eraser.stroke', points: g.points, size: g.size, ...(g.tool === 'brush' ? { color: g.color } : {}) }];
  if (g.tool === 'line') return [{ ...base, type: 'shape.line', x: a.x, y: a.y, x2: b.x, y2: b.y, size: g.size, color: g.color }];
  return [{ ...base, type: `shape.${g.tool}`, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x) + 1, height: Math.abs(b.y - a.y) + 1, fill: g.color }];
}
function position(e) {
  const r = canvas.getBoundingClientRect();
  return { x: Math.max(0, Math.min(canvas.width - 1, Math.floor((e.clientX - r.left) * canvas.width / r.width))), y: Math.max(0, Math.min(canvas.height - 1, Math.floor((e.clientY - r.top) * canvas.height / r.height))) };
}
function preview() {
  frame = null; if (!gesture) return;
  try {
    drawRaster(agent.previewBatch({ ...gesture.context, commands: commandsFor(gesture) }));
  } catch (e) { failure(e); }
}
canvas.addEventListener('pointerdown', guard(e => {
  if (e.button !== 0 || gesture || $('area').classList.contains('panning')) return;
  const p = position(e);
  canvas.focus({ preventScroll: true });
  if (tool === 'pick') {
    const value = pixelColor(agent.composite(), p);
    check(value.slice(-2) !== '00', 'TRANSPARENT', '色のついた部分を選んでください。');
    $('color').value = value.slice(0, 7);
    $('alpha').value = Math.max(1, Math.round(parseInt(value.slice(-2), 16) * 100 / 255));
    $('alpha').oninput();
    updateColor();
    selectTool(previousTool);
    message('描画色に ' + $('hex').textContent + ' を取り込みました。');
    return;
  }
  const layer = agent.getState().layers.find(l => l.id === activeLayer);
  check(layer, 'LAYER_NOT_FOUND', 'レイヤーを追加してください。');
  check(!layer.locked, 'LAYER_LOCKED', '「固定」を外してから描いてください。');
  check(layer.visible && layer.opacity > 0, 'HIDDEN_LAYER', '選択したレイヤーを表示してから描いてください。');
  if (tool === 'replace') {
    const from = pixelColor(agent.readLayer(activeLayer), p);
    check(from.slice(-2) !== '00', 'TRANSPARENT', layer.name + 'の色のある部分を押してください。');
    if (from === color()) return message('別の描画色を選んでください。');
    batch([{type:'color.replace', layerId:activeLayer, from, to:color()}]);
    return message(layer.name + 'の同じ色をまとめて変えました。');
  }
  if (tool === 'fill') {
    batch([{ type: 'fill.bucket', layerId: activeLayer, ...p, color: color() }]);
    return message('塗りつぶしました。');
  }
  gesture = { pointerId: e.pointerId, context: context(), layerId: activeLayer, tool, size: Number($('size').value), color: color(), points: [p] };
  canvas.setPointerCapture(e.pointerId); preview();
}));
canvas.addEventListener('pointermove', e => {
  const p = position(e); $('coordinates').textContent = `x ${p.x} / y ${p.y}`;
  if (!gesture || e.pointerId !== gesture.pointerId) return;
  const last = gesture.points.at(-1); if (p.x === last.x && p.y === last.y) return;
  if (gesture.tool === 'brush' || gesture.tool === 'eraser') {
    if (gesture.points.length >= LIMITS.points) return;
    gesture.points.push(p);
  } else gesture.points[1] = p;
  if (!frame) frame = requestAnimationFrame(preview);
});
function cancelGesture() { gesture = null; if (frame) cancelAnimationFrame(frame); frame = null; render(); }
canvas.addEventListener('pointerup', guard(e => {
  if (!gesture || e.pointerId !== gesture.pointerId) return;
  const g = gesture, p = position(e), last = g.points.at(-1);
  if (g.tool === 'brush' || g.tool === 'eraser') {
    if (g.points.length < LIMITS.points && (p.x !== last.x || p.y !== last.y)) g.points.push(p);
  } else g.points[1] = p;
  gesture = null;
  if (frame) cancelAnimationFrame(frame);
  frame = null;
  try { batch(commandsFor(g), g.context); message('描画を確定しました。'); }
  catch (error) { render(); throw error; }
}));
canvas.addEventListener('pointercancel', cancelGesture);
canvas.addEventListener('lostpointercapture', () => { if (gesture) cancelGesture(); });
let previousTool = 'brush';
function selectTool(value) {
  viewport.endPan();
  if (value === 'pick' && tool !== 'pick') previousTool = tool;
  tool = value;
  message(highlightTool(tool));
}
const shortcuts = installTools(selectTool);
highlightTool(tool);
installPalette();
$('size').oninput = () => { $('size-label').textContent = `${$('size').value} px`; };
$('alpha').oninput = () => { $('alpha-label').textContent = `${$('alpha').value}%`; };
$('layer-opacity').oninput = () => { $('opacity-label').textContent = $('layer-opacity').value + '%'; };
$('rename').onclick = guard(() => {
  const current = agent.getState().layers.find(l => l.id === activeLayer);
  const name = prompt('レイヤー名（100文字以内）', current.name)?.trim();
  if (name && name !== current.name) batch([{type:'layer.setProperties', layerId:activeLayer, properties:{name}}]);
});
$('undo').onclick = guard(() => { agent.undo(context()); message('元に戻しました。'); });
$('redo').onclick = guard(() => { agent.redo(context()); message('やり直しました。'); });
$('add-layer').onclick = guard(() => { const id = newId('layer'); batch([{ type: 'layer.add', id, name: `レイヤー ${agent.getState().layers.length + 1}` }]); activeLayer = id; render(); $('layers').scrollTop = 0; });
$('remove-layer').onclick = guard(() => { if (!activeLayer || !confirm('選択レイヤーを削除しますか？ Undoで戻せます。')) return; batch([{ type: 'layer.remove', layerId: activeLayer }]); });
for (const [id, delta] of [['layer-up', 1], ['layer-down', -1]]) $(id).onclick = guard(() => {
  const s = agent.getState(), index = s.layers.findIndex(l => l.id === activeLayer) + delta;
  check(activeLayer && index >= 0 && index < s.layers.length, 'INVALID_INPUT', 'これ以上移動できません。');
  batch([{ type: 'layer.reorder', layerId: activeLayer, index }]);
});
$('layer-opacity').onchange = guard(() => batch([{ type: 'layer.setProperties', layerId: activeLayer, properties: { opacity: Number($('layer-opacity').value) / 100 } }]));;

const confirmReplace = () => !dirty || confirm('原稿を入れ替えます。未保存の変更が失われます。続けますか？');
const filePanel = $('file-panel');
$('active-name').onclick = () => $('sheets').scrollIntoView({block:'start'});
$('to-canvas').onclick = () => window.scrollTo(0, 0);
$('files').onclick = () => {
  $('file-error').textContent = '';
  filePanel.showModal();
};
$('close-files').onclick = () => filePanel.close();
for (const b of document.querySelectorAll('[data-side]')) {
  b.onclick = () => { $('width').value = $('height').value = b.dataset.side; };
}
function opened(note) {
  // A preview, import or a fresh page is not a user edit. Keep the previous
  // recovery file intact until the first intentional edit of this document.
  clearTimeout(saveTimer);
  saveTimer = null;
  dirty = false;
  filePanel.close();
  window.scrollTo(0, 0);
  viewport.reset();
  $('layers').scrollTop = 0;
  $('autosave').textContent = '編集した原稿をこのブラウザに1件、自動保存します。';
  updateRecovery();
  $('command-result').textContent = '';
  selectTool('brush');
  sampleCommands();
  message(note);
}
$('create').onsubmit = guard(e => {
  e.preventDefault();
  if (!confirmReplace()) return;
  cancelGesture();
  agent.createDocument({ documentId: newId('doc'), width: Number($('width').value), height: Number($('height').value), ...replaceContext() });
  batch([{ type: 'layer.add', id: 'ink', name: 'レイヤー 1' }]);
  opened('透明な原稿を作成しました。');
});
function download(blob, name) {
  const a = document.createElement('a'), url = URL.createObjectURL(blob);
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function updateExportSize() {
  const scale = Number($('scale').value);
  $('save-png').title = `PNGを ${canvas.width * scale} × ${canvas.height * scale} px で書き出す`;
}
$('scale').onchange = updateExportSize;
$('save-png').onclick = guard(async () => {
  const scale = Number($('scale').value), raster = agent.composite(), revision = agent.getState().revision;
  const blob = await scaledPNG(raster, scale);
  download(blob, `aipaint-r${revision}-${scale}x.png`);
  message(`PNGを書き出しました（${raster.width * scale} × ${raster.height * scale} px）。`);
});
$('save-project').onclick = guard(() => {
  const project = agent.exportProject(exportContext());
  download(new Blob([JSON.stringify(project)], { type: 'application/json' }), 'project.paint.json');
  dirty = false;
  message('レイヤー付きの原稿JSONを書き出しました。');
});
$('open-project').onchange = guard(async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  check(file.size <= 24000000, 'RESOURCE_LIMIT', 'ファイルは24 MB以下にしてください。');
  const expected = replaceContext();
  const png = file.type === 'image/png' || /\.png$/i.test(file.name);
  const source = png ? await importPNG(file) : JSON.parse(await file.text());
  if (!confirmReplace()) return;
  cancelGesture();
  if (png) agent.openRaster({ raster:source, ...expected });
  else agent.openProject({ bundle:source, ...expected });
  opened(png ? 'PNGを1枚のレイヤーとして開きました。' : '原稿を開きました。');
});
function updateRecovery() {
  let exists = false;
  try { exists = !!localStorage.getItem(STORAGE); } catch { /* The editor also works without storage. */ }
  $('restore').disabled = !exists;
  $('recovery').hidden = !exists;
}
$('dismiss').onclick = () => { $('recovery').hidden = true; };
$('resume').onclick = $('restore').onclick = guard(() => {
  const data = localStorage.getItem(STORAGE);
  check(data, 'NO_AUTOSAVE', '自動保存がありません。');
  if (!confirmReplace()) return;
  cancelGesture();
  agent.openProject({ bundle: JSON.parse(data), ...replaceContext() });
  opened('前回の原稿を復元しました。');
  $('recovery').hidden = true;
});
function sampleCommands() {
  const {width, height} = agent.getState(), side = Math.max(1, Math.floor(Math.min(width, height) / 3));
  $('commands').value = JSON.stringify([{ type: 'shape.ellipse', layerId: activeLayer || 'ink',
    x: Math.floor((width-side)/2), y: Math.floor((height-side)/2), width:side, height:side, fill: color() }], null, 2);
}
$('sample-commands').onclick = sampleCommands;
$('last-command').onclick = () => {
  $('commands').value = JSON.stringify(lastDrawing.commands, null, 2);
  $('command-result').textContent = '直前の描画を読み込みました。数値や色を変更してから「操作を適用」を押してください。';
  $('command-result').classList.remove('error');
};
$('apply-json').onclick = () => {
  try {
    check($('commands').value.length <= 2000000, 'RESOURCE_LIMIT', 'JSONが大きすぎます。');
    batch(JSON.parse($('commands').value));
    message('JSON操作を一括適用しました。元に戻すと一括で取り消せます。');
  } catch (error) { failure(error); }
  $('command-result').textContent = $('status').textContent;
  $('command-result').classList.toggle('error', $('status').classList.contains('error'));
};

const samples = new Map([['cat', nightCat()], ['bottle', bottle()]]);
function showSample(key) {
  const job = structuredClone(samples.get(key));
  if (!job || !confirmReplace()) return;
  cancelGesture();
  job.source.documentId = newId('sample');
  agent.runJob({ job, ...replaceContext() });
  activeLayer = agent.getState().layers.at(-1).id;
  render();
  const hint = {
    cat:'マフラーを色替えできます。夜空と屋根を非表示にすると猫だけを取り出せます。',
    bottle:'「薬液」レイヤーを選ぶと、びんの中だけを描き直せます。',
    demo:'本体と顔を別々に描き直せます。'
  };
  opened(hint[key]);
}
function addSample(key, job) {
  const button = $(key);
  button.prepend(rasterCanvas(executeJob(job).core.composite()));
  button.onclick = guard(() => showSample(key));
  button.disabled = false;
}
document.addEventListener('keydown', e => {
  if (filePanel.open || e.target.closest('input,textarea,select') || e.target.isContentEditable) return;
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && key === 'z') {
    e.preventDefault();
    if (gesture) cancelGesture();
    else (e.shiftKey ? $('redo') : $('undo')).click();
    return;
  }
  if (key === 'Escape') { cancelGesture(); viewport.endPan(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || gesture) return;
  if (shortcuts.has(key)) selectTool(shortcuts.get(key));
});
window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

batch([{ type: 'layer.add', id: 'ink', name: 'レイヤー 1' }]);
opened('ペンで描くか、「見本から描く」で絵を選びましょう。');
for (const [key, job] of samples) addSample(key, job);
const params = new URLSearchParams(location.search);
const requested = params.get('sample');
if (samples.has(requested)) showSample(requested);
if (requested === 'cat') {
  const command = scarfCommand(params);
  if (command) {
    batch([command]);
    $('color').value = (command.to ?? command.color).slice(0, 7);
    updateColor();
    opened('比較した色を反映しました。「元に戻す」で元のマフラーに戻せます。');
  }
}
$('demo').disabled = true;
fetch('./examples/slime.json').then(response => {
  check(response.ok, 'LOAD_FAILED', 'スライムを取得できません。');
  return response.json();
}).then(job => {
  samples.set('demo', job);
  addSample('demo', job);
}).catch(() => { $('demo').textContent = '読込失敗'; });
