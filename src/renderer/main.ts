import { Editor } from './editor';
import { Furniture, Material, Part } from '../domain/furniture';
import { FINISHES, FINISH_CATEGORIES } from './finishes';
import { cutList, partThickness } from '../domain/cutlist';
import type { Api } from '../preload';

declare global {
  interface Window { api: Api; }
}

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

// ── Refs de la UI ───────────────────────────────────────────────────────
const cutBody = document.querySelector('#cutlist tbody') as HTMLTableSectionElement;

const selFloat = $<HTMLElement>('sel-float');
const selFloatName = $<HTMLElement>('sel-float-name');
const selLabel = $<HTMLInputElement>('sel-label');
const selW = $<HTMLInputElement>('sel-w');
const selH = $<HTMLInputElement>('sel-h');
const selFinishes = $<HTMLElement>('sel-finishes');
const selFinishName = $<HTMLElement>('sel-finish-name');
const selThick = $<HTMLInputElement>('sel-thick');
const selThickVal = $<HTMLElement>('sel-thick-val');
const selRadius = $<HTMLInputElement>('sel-radius');
const selRadiusVal = $<HTMLElement>('sel-radius-val');
const selBend = $<HTMLInputElement>('sel-bend');
const selBendVal = $<HTMLElement>('sel-bend-val');
const selGd = $<HTMLInputElement>('sel-gd');
const selGw = $<HTMLInputElement>('sel-gw');
const selGp = $<HTMLInputElement>('sel-gp');
const selGpVal = $<HTMLElement>('sel-gp-val');
const selVisible = $<HTMLInputElement>('sel-visible');
const btnShowHidden = $<HTMLButtonElement>('btn-show-hidden');
const selGrain = $<HTMLSelectElement>('sel-grain');
const bandTop = $<HTMLInputElement>('band-top');
const bandBottom = $<HTMLInputElement>('band-bottom');
const bandLeft = $<HTMLInputElement>('band-left');
const bandRight = $<HTMLInputElement>('band-right');
const optModelDims = $<HTMLInputElement>('opt-model-dims');
const pieceName = $<HTMLElement>('piece-name');
const outliner = $<HTMLElement>('outliner');
const btnGroup = $<HTMLButtonElement>('btn-group');
const toolbar = $<HTMLElement>('toolbar');
const modeMove = $<HTMLButtonElement>('mode-move');
const modeScale = $<HTMLButtonElement>('mode-scale');
const modeRotate = $<HTMLButtonElement>('mode-rotate');
const modeFinish = $<HTMLButtonElement>('mode-finish');
const finishFloat = $<HTMLElement>('finish-float');
const ffClose = $<HTMLButtonElement>('ff-close');
const optSelDims = $<HTMLInputElement>('opt-sel-dims');
const optSnap = $<HTMLInputElement>('opt-snap');
const optAlign = $<HTMLInputElement>('opt-align');
const optMoveDims = $<HTMLInputElement>('opt-move-dims');
const optCollision = $<HTMLInputElement>('opt-collision');

// Radio resultante de curvar un tablero de ancho `width` un ángulo `angleDeg`.
const bendRadiusText = (width: number, angleDeg: number): string =>
  angleDeg < 0.5 ? 'recta' : `R ${Math.round(width / (angleDeg * Math.PI / 180))} mm`;

// ── Editor 3D ───────────────────────────────────────────────────────────
const editor = new Editor($<HTMLCanvasElement>('view'), $<HTMLElement>('labels'));

const defaultMaterial = (): Material => FINISHES[0];

// Reemplaza el material de cada pieza por el del catálogo actual (mismo id),
// para que las texturas resuelvan aunque el JSON traiga URLs de otra build.
function normalizeFinishes(f: Furniture): Furniture {
  for (const p of f.parts) {
    const m = FINISHES.find((x) => x.id === p.material.id);
    if (m) p.material = m;
  }
  return f;
}

// ── #3 Galería de acabados por categoría + buscador ─────────────────────
const ffTabs = $<HTMLElement>('ff-tabs');
const ffSearch = $<HTMLInputElement>('ff-search');
let activeCat = FINISH_CATEGORIES[0];
let finishQuery = '';

function buildFinishTabs(): void {
  ffTabs.innerHTML = '';
  for (const c of FINISH_CATEGORIES) {
    const b = document.createElement('button');
    b.className = 'ff-tab' + (c === activeCat ? ' active' : '');
    b.textContent = c;
    b.addEventListener('click', () => { activeCat = c; buildFinishTabs(); renderFinishes(); });
    ffTabs.appendChild(b);
  }
}

function renderFinishes(): void {
  selFinishes.innerHTML = '';
  const sel = editor.selectedPart?.material.id;
  const q = finishQuery.trim().toLowerCase();
  // Con búsqueda: filtra por nombre en todas las categorías. Sin búsqueda: la categoría activa.
  const list = FINISHES.filter((f) =>
    q ? f.name.toLowerCase().includes(q) : (f.category ?? '') === activeCat);
  for (const f of list) {
    const sw = document.createElement('div');
    sw.className = 'swatch' + (f.id === sel ? ' active' : '');
    sw.dataset.id = f.id;
    sw.title = f.name;
    if (f.map) sw.style.backgroundImage = `url(${f.map})`;
    else sw.style.background = f.color;
    sw.addEventListener('click', () => {
      editor.setSelectedMaterial(f);
      selFinishName.textContent = f.name;
      renderFinishes();
    });
    selFinishes.appendChild(sw);
  }
}

ffSearch.addEventListener('input', () => { finishQuery = ffSearch.value; renderFinishes(); });
buildFinishTabs();
renderFinishes();

// ── Despiece ────────────────────────────────────────────────────────────
function refreshCutList(): void {
  const f: Furniture = editor.getFurniture();
  cutBody.innerHTML = '';
  for (const item of cutList(f)) {
    const tr = document.createElement('tr');
    tr.innerHTML =
      `<td>${item.label}</td>` +
      `<td>${item.width}×${item.height}</td>` +
      `<td>${item.thickness} mm</td>` +
      `<td>${item.qty}</td>`;
    cutBody.appendChild(tr);
  }
}

// ── Panel "Pieza seleccionada" ──────────────────────────────────────────
function showSelection(part: Part | null): void {
  const has = part !== null;
  selFloat.hidden = !has;
  pieceName.hidden = !has;
  toolbar.hidden = !has;
  if (!has) finishFloat.hidden = true; // #3 no se abre solo; se abre con el botón 🎨
  if (has) syncModeButtons();
  if (!part) return;
  pieceName.textContent = part.label;
  selFloatName.textContent = part.label;
  selLabel.value = part.label;
  selW.value = String(part.width);
  selH.value = String(part.height);
  selFinishName.textContent = part.material.name;
  const cat = FINISHES.find((f) => f.id === part.material.id)?.category;
  if (cat && !finishQuery) { activeCat = cat; buildFinishTabs(); }
  renderFinishes();
  const t = partThickness(part);
  selThick.value = String(t);
  selThickVal.textContent = `${t} mm`;
  const r = part.cornerRadius ?? 0;
  selRadius.value = String(r);
  selRadiusVal.textContent = `${r} mm`;
  const b = part.bend ?? 0;
  selBend.value = String(b);
  selBendVal.textContent = bendRadiusText(part.width, b);
  const g = part.groove;
  selGd.value = String(g?.depth ?? 0);
  selGw.value = String(g?.width ?? 0);
  const gp = g?.position ?? 0.5;
  selGp.value = String(Math.round(gp * 100));
  selGpVal.textContent = gp === 0.5 ? 'centro' : `${Math.round(gp * 100)}%`;
  selVisible.checked = !part.hidden;
  updateGrainLabels(part.width, part.height);
  selGrain.value = part.grain ?? 'h';
  const bd = part.banding;
  bandTop.checked = !!bd?.top;
  bandBottom.checked = !!bd?.bottom;
  bandLeft.checked = !!bd?.left;
  bandRight.checked = !!bd?.right;
  const autoB = editor.isAutoBanding();
  for (const c of [bandTop, bandBottom, bandLeft, bandRight]) c.disabled = autoB;
}

editor.onChange = () => { refreshCutList(); refreshHiddenButton(); renderOutliner(); };
editor.onSelect = (part) => { showSelection(part); renderOutliner(); };

// ── Eventos: edición ────────────────────────────────────────────────────
$<HTMLButtonElement>('btn-add').addEventListener('click', () => editor.addPart(defaultMaterial()));
const btnMeasure = $<HTMLButtonElement>('btn-measure');
const measureOpts = $<HTMLElement>('measure-opts');
const optMeasureStraight = $<HTMLInputElement>('opt-measure-straight');
btnMeasure.addEventListener('click', () => editor.setMeasuring(!editor.isMeasuring()));
editor.onMeasureChange = (active) => {
  btnMeasure.classList.toggle('active-tool', active);
  measureOpts.hidden = !active;
};
optMeasureStraight.addEventListener('change', () => editor.setMeasureStraight(optMeasureStraight.checked));


// #3 Captura el estado antes de editar con los controles continuos (Ctrl+Z)
for (const el of [selLabel, selW, selH, selThick, selRadius, selBend, selGd, selGw, selGp]) {
  el.addEventListener('pointerdown', () => editor.snapshot());
  el.addEventListener('focus', () => editor.snapshot());
}
$<HTMLButtonElement>('btn-del').addEventListener('click', () => editor.removeSelected());
$<HTMLButtonElement>('btn-dup').addEventListener('click', () => editor.duplicateSelected());

selLabel.addEventListener('input', () => {
  editor.setSelectedLabel(selLabel.value);
  pieceName.textContent = selLabel.value;
  selFloatName.textContent = selLabel.value;
});
$<HTMLButtonElement>('sel-close').addEventListener('click', () => editor.selectPart(null));
optModelDims.addEventListener('change', () => editor.setShowModelDims(optModelDims.checked));
const applySize = () => {
  const w = Number(selW.value) || 20;
  const h = Number(selH.value) || 20;
  editor.setSelectedSize(w, h);
  selBendVal.textContent = bendRadiusText(w, Number(selBend.value) || 0); // el radio depende del ancho
  updateGrainLabels(w, h);
};
selW.addEventListener('input', applySize);
selH.addEventListener('input', applySize);
selThick.addEventListener('input', () => {
  const t = Number(selThick.value) || 3;
  selThickVal.textContent = `${t} mm`;
  editor.setSelectedThickness(t);
});
selRadius.addEventListener('input', () => {
  const r = Number(selRadius.value) || 0;
  selRadiusVal.textContent = `${r} mm`;
  editor.setSelectedCornerRadius(r);
});
selBend.addEventListener('input', () => {
  const a = Number(selBend.value) || 0;
  const w = editor.selectedPart?.width ?? 0;
  selBendVal.textContent = bendRadiusText(w, a);
  editor.setSelectedBend(a);
});

// Ranura (hendidura): profundidad + grosor + posición
const applyGroove = (): void => {
  const gd = Number(selGd.value) || 0;
  const gw = Number(selGw.value) || 0;
  const gp = (Number(selGp.value) || 50) / 100;
  selGpVal.textContent = gp === 0.5 ? 'centro' : `${Math.round(gp * 100)}%`;
  editor.setSelectedGroove(gd, gw, gp);
};
selGd.addEventListener('input', applyGroove);
selGw.addEventListener('input', applyGroove);
selGp.addEventListener('input', applyGroove);

// Veta y cantos
function updateGrainLabels(w: number, h: number): void {
  selGrain.options[0].text = `el ancho (${w} mm)`;
  selGrain.options[1].text = `el alto (${h} mm)`;
}
selGrain.addEventListener('change', () => editor.setSelectedGrain(selGrain.value as 'h' | 'v'));
const applyBanding = (): void => editor.setSelectedBanding({
  top: bandTop.checked, bottom: bandBottom.checked, left: bandLeft.checked, right: bandRight.checked,
});
for (const c of [bandTop, bandBottom, bandLeft, bandRight]) c.addEventListener('change', applyBanding);

// Editor de contorno (cortes/curvas con manijas sobre la pieza)
const btnEditContour = $<HTMLButtonElement>('btn-edit-contour');
btnEditContour.addEventListener('click', () => editor.setEditContour(!editor.isEditingContour()));
editor.onContourChange = (active) => btnEditContour.classList.toggle('active-tool', active);
$<HTMLButtonElement>('btn-subdiv').addEventListener('click', () => editor.subdivideContour());
$<HTMLButtonElement>('btn-reset-contour').addEventListener('click', () => editor.resetContour());

// Visibilidad de la pieza
selVisible.addEventListener('change', () => {
  editor.setSelectedVisible(selVisible.checked);
  refreshHiddenButton();
});
btnShowHidden.addEventListener('click', () => {
  editor.showAllHidden();
  if (editor.selectedPart) selVisible.checked = true;
  refreshHiddenButton();
});
function refreshHiddenButton(): void {
  const n = editor.hiddenCount();
  btnShowHidden.hidden = n === 0;
  btnShowHidden.textContent = `Mostrar ocultas (${n})`;
}

// ── #2 Outliner: lista de piezas y grupos ───────────────────────────────
function eyeButton(hidden: boolean, onToggle: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = 'ol-eye';
  b.textContent = hidden ? '⊘' : '👁';
  b.title = hidden ? 'Mostrar' : 'Ocultar';
  b.addEventListener('click', (e) => { e.stopPropagation(); onToggle(); });
  return b;
}

function pieceRow(p: { id: string; label: string; hidden: boolean }, child: boolean): HTMLElement {
  const sel = editor.getSelectedId();
  const row = document.createElement('div');
  row.className = 'ol-row' + (child ? ' child' : '') +
    (p.id === sel ? ' active' : '') + (p.hidden ? ' is-hidden' : '');
  const chk = document.createElement('input');
  chk.type = 'checkbox'; chk.className = 'ol-check'; chk.dataset.id = p.id;
  chk.addEventListener('click', (e) => e.stopPropagation());
  const name = document.createElement('span');
  name.className = 'ol-name'; name.textContent = p.label;
  row.append(chk, name, eyeButton(p.hidden, () => {
    editor.setPartVisible(p.id, p.hidden); renderOutliner(); refreshHiddenButton();
  }));
  row.addEventListener('click', () => editor.selectPart(p.id));
  return row;
}

function renderOutliner(): void {
  outliner.innerHTML = '';
  const parts = editor.listParts();
  for (const g of editor.listGroups()) {
    const head = document.createElement('div');
    head.className = 'ol-group';
    head.appendChild(eyeButton(!!g.hidden, () => {
      editor.setGroupHidden(g.id, !g.hidden); renderOutliner(); refreshHiddenButton();
    }));
    const nameIn = document.createElement('input');
    nameIn.className = 'gname'; nameIn.value = g.name;
    nameIn.addEventListener('change', () => editor.renameGroup(g.id, nameIn.value));
    head.appendChild(nameIn);
    const x = document.createElement('button');
    x.className = 'ol-x'; x.textContent = '✕'; x.title = 'Desagrupar';
    x.addEventListener('click', () => { editor.ungroup(g.id); renderOutliner(); });
    head.appendChild(x);
    outliner.appendChild(head);
    for (const p of parts.filter((x) => x.groupId === g.id)) outliner.appendChild(pieceRow(p, true));
  }
  for (const p of parts.filter((x) => !x.groupId)) outliner.appendChild(pieceRow(p, false));
}

btnGroup.addEventListener('click', () => {
  const ids = [...outliner.querySelectorAll<HTMLInputElement>('.ol-check:checked')]
    .map((c) => c.dataset.id!).filter(Boolean);
  if (ids.length === 0) return;
  editor.createGroup(ids);
  renderOutliner();
});
// #2 Seleccionar todo (también con Ctrl+A) para mover en bloque
$<HTMLButtonElement>('btn-select-all').addEventListener('click', () => editor.selectAll());

// ── #4/#5 Barra inferior de modos ───────────────────────────────────────
function syncModeButtons(): void {
  const m = editor.getMode();
  modeMove.classList.toggle('active', m === 'translate');
  modeScale.classList.toggle('active', m === 'scale');
  modeRotate.classList.toggle('active', m === 'rotate');
}
function setMode(m: 'translate' | 'scale' | 'rotate'): void {
  editor.setMode(m);
  syncModeButtons();
}
modeMove.addEventListener('click', () => setMode('translate'));
modeScale.addEventListener('click', () => setMode('scale'));
modeRotate.addEventListener('click', () => setMode('rotate'));
modeFinish.addEventListener('click', () => { finishFloat.hidden = !finishFloat.hidden; });
ffClose.addEventListener('click', () => { finishFloat.hidden = true; });

// #7 toggles de funciones
optSelDims.addEventListener('change', () => editor.setSetting('selectionDims', optSelDims.checked));
optSnap.addEventListener('change', () => editor.setSetting('snap', optSnap.checked));
optAlign.addEventListener('change', () => editor.setSetting('alignGuides', optAlign.checked));
optMoveDims.addEventListener('change', () => editor.setSetting('moveDims', optMoveDims.checked));
optCollision.addEventListener('change', () => editor.setSetting('collision', optCollision.checked));
const optAutoBanding = $<HTMLInputElement>('opt-auto-banding');
optAutoBanding.addEventListener('change', () => {
  editor.setSetting('autoBanding', optAutoBanding.checked);
  if (editor.selectedPart) showSelection(editor.selectedPart); // refresca habilitado de canto
});

$<HTMLButtonElement>('btn-rot-x').addEventListener('click', () => editor.rotateSelected(0));
$<HTMLButtonElement>('btn-rot-y').addEventListener('click', () => editor.rotateSelected(1));
$<HTMLButtonElement>('btn-rot-z').addEventListener('click', () => editor.rotateSelected(2));
$<HTMLButtonElement>('btn-level').addEventListener('click', () => editor.levelSelected());

// ── Exportar despiece a PDF ─────────────────────────────────────────────
const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

function reportHtml(): string {
  const f = editor.getFurniture();
  const items = cutList(f);
  const size = editor.overallSize();
  const fecha = new Date().toLocaleDateString('es-AR');

  // La medida paralela a la veta lleva el tag (veta) — la otra no.
  const medida = (it: { width: number; height: number; textured: boolean; grain: 'h' | 'v' }): string => {
    if (!it.textured) return `${it.width} × ${it.height}`;
    return it.grain === 'h'
      ? `<b>${it.width} (veta)</b> × ${it.height}`   // veta paralela al ancho
      : `${it.width} × <b>${it.height} (veta)</b>`;  // veta paralela al alto
  };
  // Cantos: lados expuestos. Arriba/Abajo = bordes del ancho; Izq/Der = bordes del alto.
  const cantos = (b: { top: boolean; bottom: boolean; left: boolean; right: boolean } | null): string => {
    if (!b) return '—';
    const s = [b.top && 'Sup.', b.bottom && 'Inf.', b.left && 'Izq.', b.right && 'Der.'].filter(Boolean);
    return s.length ? s.join(', ') : '—';
  };

  let total = 0;
  const bandByMat = new Map<string, number>(); // mm de tapacanto por material
  const rows = items.map((it) => {
    total += it.qty;
    const bd = it.banding;
    if (bd) {
      const perPiece = (bd.top ? it.width : 0) + (bd.bottom ? it.width : 0) +
        (bd.left ? it.height : 0) + (bd.right ? it.height : 0);
      bandByMat.set(it.material, (bandByMat.get(it.material) ?? 0) + perPiece * it.qty);
    }
    return `<tr><td>${esc(it.label)}</td><td class="r">${it.qty}</td>` +
      `<td class="r">${it.thickness} mm</td><td>${medida(it)}</td>` +
      `<td>${cantos(it.banding)}</td></tr>`;
  }).join('');
  const bandTotalMm = [...bandByMat.values()].reduce((a, b) => a + b, 0);
  const bandRows = [...bandByMat.entries()]
    .map(([mat, mm]) => `<tr><td>${esc(mat)}</td><td class="r">${(mm / 1000).toFixed(2)} m</td></tr>`)
    .join('');

  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
    body{font-family:'Segoe UI',system-ui,sans-serif;color:#000;padding:8px}
    h1{font-size:22px;margin:0 0 4px}
    .meta{font-size:12px;color:#555;margin:0 0 16px}
    table{width:100%;border-collapse:collapse;font-size:13px}
    th,td{border:1px solid #999;padding:6px 8px;text-align:left}
    th{background:#eee} .r{text-align:right}
    .total{margin-top:14px;font-weight:700;font-size:13px}
    .leg{margin-top:8px;font-size:11px;color:#555}
  </style></head><body>
    <h1>Despiece</h1>
    <p class="meta">Medidas generales: ${size.width} × ${size.height} × ${size.depth} mm · ${fecha}</p>
    <table><thead><tr>
      <th>Pieza</th><th class="r">Cant.</th><th class="r">Espesor</th>
      <th>Medida (con veta)</th><th>Cantos (lados a la vista)</th>
    </tr></thead><tbody>${rows}</tbody></table>
    <p class="total">Total: ${items.length} tipos de pieza · ${total} tableros</p>
    <h2 style="font-size:15px;margin:18px 0 6px">Tapacanto necesario (por material)</h2>
    <table><thead><tr><th>Material</th><th class="r">Metros lineales</th></tr></thead>
    <tbody>${bandRows || '<tr><td colspan="2">Sin cantos</td></tr>'}</tbody></table>
    <p class="total">Tapacanto total: ${(bandTotalMm / 1000).toFixed(2)} m</p>
    <p class="leg">La medida marcada con <b>(veta)</b> es la paralela al sentido de la veta. Ordenado por espesor y cantidad.</p>
  </body></html>`;
}

// ── Acciones de proyecto (compartidas por botones y menú) ───────────────
let currentPath: string | null = null; // archivo abierto/guardado actual

function newProject(): void {
  currentPath = null;
  editor.load({ name: 'Proyecto', width: 0, height: 0, depth: 0, parts: [] });
  editor.addPart(defaultMaterial());
}
async function saveProject(): Promise<void> {
  const res = await window.api.saveProject(JSON.stringify(editor.getFurniture(), null, 2), currentPath);
  if (res.ok && res.filePath) currentPath = res.filePath;
}
async function saveProjectAs(): Promise<void> {
  const res = await window.api.saveProjectAs(JSON.stringify(editor.getFurniture(), null, 2));
  if (res.ok && res.filePath) currentPath = res.filePath;
}
async function openProject(): Promise<void> {
  const res = await window.api.openProject();
  if (res.ok && res.json) {
    editor.load(normalizeFinishes(JSON.parse(res.json) as Furniture));
    currentPath = res.filePath ?? null;
  }
}
async function exportPdf(): Promise<void> {
  const res = await window.api.exportPdf(reportHtml());
  if (res.ok) console.log('PDF exportado en', res.filePath);
}

$<HTMLButtonElement>('btn-pdf').addEventListener('click', exportPdf);
$<HTMLButtonElement>('btn-save').addEventListener('click', saveProject);
$<HTMLButtonElement>('btn-open').addEventListener('click', openProject);

// Proyecto abierto desde el menú "Abrir…" / "Abrir reciente".
window.api.onLoadProject((json, path) => {
  editor.load(normalizeFinishes(JSON.parse(json) as Furniture));
  currentPath = path;
});

// Acciones del menú de aplicación (Archivo).
window.api.onMenu((action) => {
  if (action === 'new') newProject();
  else if (action === 'save') void saveProject();
  else if (action === 'save-as') void saveProjectAs();
  else if (action === 'export-pdf') void exportPdf();
});

// ── Arranque: lienzo vacío con una pieza inicial ────────────────────────
newProject();
