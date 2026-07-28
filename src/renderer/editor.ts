import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Furniture, Part, Material, Groove, EdgeCut, EdgeBanding, Contour, PartGroup, makePanel, uid } from '../domain/furniture';

THREE.Cache.enabled = true; // reusa la descarga de cada textura entre piezas

const HALF_PI = Math.PI / 2;
const SNAP = 18;          // mm: umbral de auto-alineación de caras (piezas rectas)
const SNAP_ANCHOR = 36;   // mm: umbral de imantado por puntos (involucra curvas)
const MEASURE_RANGE = 1600; // mm: distancia máx. para dibujar una cota

// AABB de un mesh en el espacio local del grupo (sirve aunque esté rotado 90°).
function localBox(mesh: THREE.Mesh): THREE.Box3 {
  mesh.updateMatrix();
  const geo = mesh.geometry;
  if (!geo.boundingBox) geo.computeBoundingBox();
  return new THREE.Box3().copy(geo.boundingBox as THREE.Box3).applyMatrix4(mesh.matrix);
}

// ¿Se solapan los rangos [aMin,aMax] y [bMin,bMax]? (con tolerancia)
function overlaps(aMin: number, aMax: number, bMin: number, bMax: number): boolean {
  return aMin < bMax - 1 && bMin < aMax - 1;
}

// ¿El foco está en un campo de texto? (para no capturar teclas de edición)
function isTyping(): boolean {
  const el = document.activeElement as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

export class Editor {
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private labelRenderer: CSS2DRenderer;
  private orbit: OrbitControls;
  private transform: TransformControls;

  private furnitureGroup = new THREE.Group();
  private guideGroup = new THREE.Group();   // cotas/guías efímeras al arrastrar
  private infoGroup = new THREE.Group();    // cotas de la pieza seleccionada
  private modelDimsGroup = new THREE.Group(); // cotas generales del mueble (#3)
  private collisionGroup = new THREE.Group(); // aristas rojas de superposición
  private showModelDims = true;
  private scaleStart: { box: THREE.Box3; axis: string } | null = null; // escala anclada (#6)

  private parts: Part[] = [];
  private groups: PartGroup[] = [];
  private meshes = new Map<string, THREE.Mesh>();
  private meta = { name: 'Mueble', width: 800, height: 720, depth: 350 };
  private selectedId: string | null = null;
  private baseMode: 'translate' | 'scale' | 'rotate' = 'translate';
  // #7 ajustes activables desde el menú
  private settings = {
    snap: true,          // imantar piezas
    alignGuides: true,   // guías de alineación de bordes
    moveDims: true,      // cotas de distancia al mover
    collision: true,     // aviso de superposición (rojo)
    selectionDims: true, // cotas de la pieza seleccionada
    autoBanding: true,   // calcular cantos automáticamente (#2)
  };
  private anchorPoint: THREE.Vector3 | null = null; // último punto de unión imantado

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private loader = new THREE.TextureLoader();
  private downX = 0;
  private downY = 0;

  // #1 Gizmo propio de líneas finas (modo mover)
  private gizmo!: THREE.Group;
  private gizmoPickers: THREE.Mesh[] = [];
  private gizmoDragging = false;
  private ctrlRotate = false;
  private allSelected = false; // #2 "seleccionar todo" para mover en bloque
  private measuring = false;    // herramienta metro activa
  private measureStraight = false; // modo línea recta (eje X/Y/Z dominante)
  private measurePts: { point: THREE.Vector3; edges: [THREE.Vector3, THREE.Vector3][] }[] = [];
  private measureGroup = new THREE.Group();      // medición fijada
  private measureHoverGroup = new THREE.Group(); // resaltado de borde/cara bajo el cursor
  private measureHover!: CSS2DObject;            // anillo magnético que sigue al cursor
  private undoStack: string[] = [];              // #3 historial para Ctrl+Z
  private editingContour = false;                 // editor de contorno activo
  private handlesGroup = new THREE.Group();       // manijas de esquinas/bordes
  private selectedHandle: { kind: 'corner' | 'edge'; index: number } | null = null;
  private contourDrag: { part: Part; mesh: THREE.Mesh; plane: THREE.Plane; kind: 'corner' | 'edge'; index: number } | null = null;
  private readonly GIZMO_K = 0.12; // tamaño en pantalla (constante con el zoom)
  private dragState: {
    axis: THREE.Vector3 | null;   // null = mover en el plano de la cámara
    startT: number;               // referencia para arrastre por eje
    plane: THREE.Plane | null;    // plano de arrastre
    startHit: THREE.Vector3;      // punto inicial sobre el plano
    origin: THREE.Vector3;        // origen del gizmo al iniciar
    targets: { mesh: THREE.Mesh; start: THREE.Vector3 }[];
  } | null = null;

  // Callbacks que conecta la UI (main.ts)
  onChange: (() => void) | null = null;            // cambió el set de piezas (recalcular despiece)
  onSelect: ((part: Part | null) => void) | null = null;
  onMeasureChange: ((active: boolean) => void) | null = null; // metro activado/desactivado
  onContourChange: ((active: boolean) => void) | null = null; // editor de contorno on/off

  constructor(private canvas: HTMLCanvasElement, labelLayer: HTMLElement) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    this.scene.background = new THREE.Color('#2a2d33');

    this.camera = new THREE.PerspectiveCamera(50, w / h, 1, 30000);
    this.camera.position.set(1400, 1300, 1800);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setSize(w, h, false);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    // Calidad: tone mapping cinematográfico + sombras suaves
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Iluminación basada en imagen (reflejos realistas en los materiales)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    // Renderer de etiquetas HTML (las cotas) superpuesto al canvas.
    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.setSize(w, h);
    this.labelRenderer.domElement.style.position = 'absolute';
    this.labelRenderer.domElement.style.top = '0';
    this.labelRenderer.domElement.style.left = '0';
    this.labelRenderer.domElement.style.pointerEvents = 'none';
    labelLayer.appendChild(this.labelRenderer.domElement);

    this.orbit = new OrbitControls(this.camera, canvas);
    this.orbit.enableDamping = true;
    this.orbit.target.set(0, 360, 0);
    // #1 izquierdo = órbita libre · #2 rueda/derecho = paneo · scroll = zoom
    this.orbit.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: THREE.MOUSE.PAN,
    };

    // Gizmo de arrastre/rotación (mantené Ctrl para rotar)
    this.transform = new TransformControls(this.camera, canvas);
    this.transform.setTranslationSnap(null);
    this.transform.setRotationSnap(THREE.MathUtils.degToRad(15));
    this.transform.setSize(0.62); // #3 gizmo más discreto
    this.transform.addEventListener('dragging-changed', (e: any) => {
      this.orbit.enabled = !e.value;
      this.infoGroup.visible = !e.value; // ocultar cotas fijas mientras se arrastra
      if (!e.value) { this.onDrop(); this.scaleStart = null; }
      else {
        this.snapshot(); // #3 estado previo para deshacer
        if (this.transform.getMode() === 'scale' && this.selectedId) {
          const mesh = this.meshes.get(this.selectedId)!;
          this.scaleStart = { box: localBox(mesh), axis: String(this.transform.axis ?? '') };
        }
      }
    });
    this.transform.addEventListener('objectChange', () => this.onDrag());
    this.scene.add(this.transform.getHelper());

    // Luces (el environment ya aporta ambiente; sumamos una direccional con sombra)
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x404040, 0.45));
    const dir = new THREE.DirectionalLight(0xffffff, 2.2);
    dir.position.set(1600, 2600, 1200);
    dir.castShadow = true;
    dir.shadow.mapSize.set(2048, 2048);
    dir.shadow.bias = -0.0004;
    const sc = dir.shadow.camera;
    sc.left = -2600; sc.right = 2600; sc.top = 2600; sc.bottom = -2600;
    sc.near = 100; sc.far = 8000;
    this.scene.add(dir);

    // Plano que recibe la sombra (invisible salvo por la sombra proyectada)
    const shadowCatcher = new THREE.Mesh(
      new THREE.PlaneGeometry(9000, 9000),
      new THREE.ShadowMaterial({ opacity: 0.28 })
    );
    shadowCatcher.rotation.x = -HALF_PI;
    shadowCatcher.position.y = 0.4;
    shadowCatcher.receiveShadow = true;
    this.scene.add(shadowCatcher);

    // Piso de referencia (cada cuadro = 100 mm) + plano translúcido.
    // El plano deja ver cuándo una pieza queda por debajo del nivel del piso.
    this.scene.add(new THREE.GridHelper(4000, 40, 0x6b7280, 0x3a3e45));
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(4000, 4000),
      new THREE.MeshBasicMaterial({ color: 0x2f3b4a, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false })
    );
    floor.rotation.x = -HALF_PI;
    floor.renderOrder = -1;
    this.scene.add(floor);

    this.furnitureGroup.add(this.guideGroup);
    this.furnitureGroup.add(this.infoGroup);
    this.furnitureGroup.add(this.modelDimsGroup);
    this.furnitureGroup.add(this.collisionGroup);
    this.scene.add(this.furnitureGroup);

    this.buildGizmo();
    this.scene.add(this.measureGroup);
    this.scene.add(this.measureHoverGroup);
    const hoverEl = document.createElement('div');
    hoverEl.className = 'snap-marker';
    this.measureHover = new CSS2DObject(hoverEl);
    this.measureHover.visible = false;
    this.scene.add(this.measureHover);

    this.canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    this.canvas.addEventListener('pointerup', (e) => this.onPointerUp(e));
    this.canvas.addEventListener('pointermove', (e) => this.onMeasureMove(e));
    // Captura (corre antes que OrbitControls) para arrastrar el gizmo propio
    this.canvas.addEventListener('pointerdown', (e) => this.onGizmoDown(e), true);
    window.addEventListener('pointermove', (e) => this.onGizmoMove(e));
    window.addEventListener('pointerup', () => this.onGizmoUp());
    // Editor de contorno (manijas) — captura antes que la órbita
    this.canvas.addEventListener('pointerdown', (e) => this.onContourDown(e), true);
    window.addEventListener('pointermove', (e) => this.onContourMove(e));
    window.addEventListener('pointerup', () => this.onContourUp());
    this.canvas.addEventListener('dblclick', (e) => this.onContourDblClick(e));
    this.scene.add(this.handlesGroup);
    window.addEventListener('keydown', (e) => {
      if (isTyping()) return; // #1 no borrar piezas mientras se escribe en un campo
      if (this.editingContour) { // en edición de contorno
        if (e.key === 'Escape') { this.setEditContour(false); return; }
        if (e.key === 'Delete' || e.key === 'Backspace') { this.removeContourVertex(); return; }
      }
      if (this.measuring) {   // Escape/Delete borran la medición
        if (e.key === 'Escape') { this.setMeasuring(false); return; }
        if (e.key === 'Delete' || e.key === 'Backspace') { this.clearMeasure(); return; }
      }
      if (e.key === 'Escape') { this.select(null); return; }
      if (e.ctrlKey && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); this.undo(); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') this.removeSelected();
      if (e.ctrlKey && (e.key === 'a' || e.key === 'A')) { e.preventDefault(); this.selectAll(); return; }
      if (e.key === 'Control' && !this.transform.dragging) {
        if (this.baseMode === 'translate' && this.selectedId) {
          this.ctrlRotate = true;                      // rotar manteniendo Ctrl
          this.transform.setMode('rotate');
          this.transform.attach(this.meshes.get(this.selectedId)!);
        } else if (this.baseMode !== 'translate') {
          this.transform.setMode('rotate');
        }
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.key === 'Control' && !this.transform.dragging) {
        if (this.ctrlRotate) { this.ctrlRotate = false; this.transform.detach(); }
        else if (this.baseMode !== 'translate') this.transform.setMode(this.baseMode);
      }
    });
    window.addEventListener('resize', () => this.onResize());
    this.animate();
  }

  // ── Carga / reconstrucción ──────────────────────────────────────────────
  load(f: Furniture): void {
    this.select(null);
    for (const m of this.meshes.values()) this.disposeMesh(m);
    this.meshes.clear();
    this.clearGuides();
    this.clearInfo();

    this.meta = { name: f.name, width: f.width, height: f.height, depth: f.depth };
    this.groups = (f.groups ?? []).map((g) => ({ ...g }));
    this.parts = f.parts.map((p) => ({ ...p, position: [...p.position], rotation: [...p.rotation] }));
    for (const p of this.parts) this.buildMesh(p);

    // Centra el mueble sobre el origen, apoyado en el piso.
    this.furnitureGroup.position.set(-f.width / 2, 0, -f.depth / 2);
    this.orbit.target.set(0, f.height / 2, 0);
    this.notifyChange();
  }

  getFurniture(): Furniture {
    return { ...this.meta, parts: this.parts, groups: this.groups };
  }

  // #3 Guarda el estado actual (antes de un cambio) para poder deshacerlo.
  snapshot(): void {
    const s = JSON.stringify(this.getFurniture());
    if (this.undoStack[this.undoStack.length - 1] === s) return; // evita duplicados
    this.undoStack.push(s);
    if (this.undoStack.length > 60) this.undoStack.shift();
  }

  undo(): void {
    const s = this.undoStack.pop();
    if (s) this.load(JSON.parse(s) as Furniture);
  }

  // Medidas generales (caja que envuelve a todas las piezas), para el despiece.
  overallSize(): { width: number; height: number; depth: number } {
    if (this.meshes.size === 0) return { width: 0, height: 0, depth: 0 };
    const box = new THREE.Box3();
    for (const m of this.meshes.values()) box.union(localBox(m));
    const s = new THREE.Vector3();
    box.getSize(s);
    return { width: Math.round(s.x), height: Math.round(s.y), depth: Math.round(s.z) };
  }

  // ── Construcción de geometría ───────────────────────────────────────────
  private hasGroove(p: Part): boolean {
    return !!p.groove && p.groove.depth > 0 && p.groove.width > 0;
  }

  private hasCuts(p: Part): boolean {
    return !!p.cuts && p.cuts.length > 0;
  }

  private hasContour(p: Part): boolean {
    return !!p.contour && p.contour.pts.length >= 3;
  }

  // Tablero con contorno libre: arma el perfil (vértices + bordes curvos) y lo extruye.
  private profileGeometry(p: Part, T: number): THREE.BufferGeometry {
    const ct = p.contour!;
    const P = ct.pts, n = P.length;
    const shape = new THREE.Shape();
    shape.moveTo(P[0].x, P[0].y);
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[(i + 1) % n];
      const h = ct.bulge[i] ?? 0;
      if (Math.abs(h) < 0.5) { shape.lineTo(b.x, b.y); continue; }
      let dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
      const px = -dy, py = dx;                       // perpendicular al borde
      const midx = (a.x + b.x) / 2 + px * h, midy = (a.y + b.y) / 2 + py * h;
      const cx = 2 * midx - (a.x + b.x) / 2, cy = 2 * midy - (a.y + b.y) / 2; // control Bézier
      shape.quadraticCurveTo(cx, cy, b.x, b.y);
    }
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false, steps: 1, curveSegments: 24 });
    geo.translate(0, 0, -T / 2);
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    // ExtrudeGeometry genera UVs en mm → las normalizo 0..1 sobre la cara
    // para que la textura de madera se vea igual que en un tablero recto.
    const bb = geo.boundingBox!;
    const w = (bb.max.x - bb.min.x) || 1, h = (bb.max.y - bb.min.y) || 1;
    const pos = geo.attributes.position, uvAttr = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uvAttr.setXY(i, (pos.getX(i) - bb.min.x) / w, (pos.getY(i) - bb.min.y) / h);
    }
    uvAttr.needsUpdate = true;
    return geo;
  }

  private geometryFor(p: Part): THREE.BufferGeometry {
    const t = p.thickness ?? p.material.thickness;
    if (this.hasContour(p)) return this.profileGeometry(p, t);
    if (this.hasCuts(p)) return this.cutGeometry(p.width, p.height, t, p.cuts!);
    if (this.hasGroove(p)) return this.groovedBox(p.width, p.height, t, p.groove!);

    const bend = p.bend ?? 0;
    if (bend > 0.5) return this.bentBox(p.width, p.height, t, bend);

    const r = p.cornerRadius ?? 0;
    if (r > 0) {
      const maxR = Math.min(p.width, p.height, t) / 2 - 0.5;
      const radius = Math.max(0.001, Math.min(r, maxR));
      return new RoundedBoxGeometry(p.width, p.height, t, 4, radius);
    }
    return new THREE.BoxGeometry(p.width, p.height, t);
  }

  // Dobla un tablero en un arco de cilindro, conservando la longitud
  // desarrollada (W) — así el corte sigue siendo width × height.
  // El ángulo barrido es `angleDeg`; el radio resultante es R = W / θ.
  private bentBox(W: number, H: number, T: number, angleDeg: number): THREE.BufferGeometry {
    const seg = Math.min(120, Math.max(8, Math.ceil(angleDeg / 2)));
    const geo = new THREE.BoxGeometry(W, H, T, seg, 1, 1);
    const theta = THREE.MathUtils.degToRad(angleDeg);
    const R = W / theta;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const phi = v.x / R;        // x ∈ [-W/2, W/2] → φ ∈ [-θ/2, θ/2]
      const radial = R + v.z;     // mantiene el espesor a lo largo de la normal
      pos.setXYZ(i, radial * Math.sin(phi), v.y, radial * Math.cos(phi) - R);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    return geo;
  }

  // Tablero con una ranura vertical: extruye el perfil (rectángulo con una
  // mordida rectangular) a lo largo de la altura. No altera el corte (W × H).
  private groovedBox(W: number, H: number, T: number, g: Groove): THREE.BufferGeometry {
    const gw = Math.min(g.width, W - 1);
    const gd = Math.min(g.depth, T - 0.5);
    const cx = (g.position - 0.5) * (W - gw); // centro del canal en X
    const left = cx - gw / 2, right = cx + gw / 2;

    const shape = new THREE.Shape();
    shape.moveTo(-W / 2, -T / 2);
    shape.lineTo(W / 2, -T / 2);
    shape.lineTo(W / 2, T / 2);
    shape.lineTo(right, T / 2);
    shape.lineTo(right, T / 2 - gd);
    shape.lineTo(left, T / 2 - gd);
    shape.lineTo(left, T / 2);
    shape.lineTo(-W / 2, T / 2);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { depth: H, bevelEnabled: false, steps: 1 });
    geo.translate(0, 0, -H / 2); // centra en altura
    geo.rotateX(-HALF_PI);        // eje de extrusión (Z) → altura (Y)
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    return geo;
  }

  // Tablero recto con recortes curvos cóncavos en los bordes.
  // El perfil (rectángulo con escalopes) se extruye por el espesor.
  private cutGeometry(W: number, H: number, T: number, cuts: EdgeCut[]): THREE.BufferGeometry {
    const hw = W / 2, hh = H / 2;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, -hh);
    const v = (x: number, y: number) => new THREE.Vector2(x, y);
    // Recorre el perímetro CCW insertando los escalopes de cada borde.
    this.edgePath(shape, v(-hw, -hh), v(hw, -hh), v(0, 1), cuts.filter((c) => c.edge === 'bottom'), W);
    this.edgePath(shape, v(hw, -hh), v(hw, hh), v(-1, 0), cuts.filter((c) => c.edge === 'right'), H);
    this.edgePath(shape, v(hw, hh), v(-hw, hh), v(0, -1), cuts.filter((c) => c.edge === 'top'), W);
    this.edgePath(shape, v(-hw, hh), v(-hw, -hh), v(1, 0), cuts.filter((c) => c.edge === 'left'), H);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false, steps: 1, curveSegments: 28 });
    geo.translate(0, 0, -T / 2);
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    return geo;
  }

  // Dibuja un borde de S a E insertando escalopes cóncavos (curva suave) en sus cortes.
  private edgePath(shape: THREE.Shape, S: THREE.Vector2, E: THREE.Vector2, inward: THREE.Vector2, cuts: EdgeCut[], edgeLen: number): void {
    const dir = E.clone().sub(S);
    for (const c of cuts.slice().sort((a, b) => a.pos - b.pos)) {
      const w = Math.min(c.width, edgeLen * 0.95);
      const half = (w / 2) / edgeLen;
      const t0 = Math.max(0, c.pos - half), t1 = Math.min(1, c.pos + half);
      const P0 = S.clone().addScaledVector(dir, t0);
      const P1 = S.clone().addScaledVector(dir, t1);
      const mid = S.clone().addScaledVector(dir, c.pos).addScaledVector(inward, 2 * c.depth);
      shape.lineTo(P0.x, P0.y);
      shape.quadraticCurveTo(mid.x, mid.y, P1.x, P1.y); // escalope cóncavo
    }
    shape.lineTo(E.x, E.y);
  }

  // ¿Lleva aristas marcadas? Solo tableros rectos de cara plana.
  private wantsEdges(p: Part): boolean {
    return !p.cornerRadius && !p.bend && !this.hasGroove(p) && !this.hasCuts(p) && !this.hasContour(p);
  }

  private buildMesh(p: Part): THREE.Mesh {
    const geo = this.geometryFor(p);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.0 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(...p.position);
    mesh.rotation.set(...p.rotation);
    mesh.userData.partId = p.id;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.applyFinish(mesh, p);
    mesh.visible = this.effectiveVisible(p);

    // Aristas marcadas solo en tableros rectos (en curvos/redondeados quedan feas).
    if (this.wantsEdges(p)) {
      mesh.add(new THREE.LineSegments(
        new THREE.EdgesGeometry(geo),
        new THREE.LineBasicMaterial({ color: 0x222222 })
      ));
    }
    this.furnitureGroup.add(mesh);
    this.meshes.set(p.id, mesh);
    return mesh;
  }

  private rebuildMesh(p: Part): void {
    const mesh = this.meshes.get(p.id);
    if (!mesh) return;
    this.disposeMesh(mesh, true); // conserva el objeto, descarta geo/edges
    mesh.geometry = this.geometryFor(p);
    this.applyFinish(mesh, p); // color/textura + escala de veta según el nuevo tamaño
    if (this.wantsEdges(p)) {
      mesh.add(new THREE.LineSegments(
        new THREE.EdgesGeometry(mesh.geometry),
        new THREE.LineBasicMaterial({ color: 0x222222 })
      ));
    }
    this.applyHighlight(mesh, this.selectedId === p.id);
  }

  private disposeMesh(mesh: THREE.Mesh, keepObject = false): void {
    for (const child of [...mesh.children]) {
      if (child instanceof THREE.LineSegments) {
        child.geometry.dispose();
        mesh.remove(child);
      }
    }
    mesh.geometry.dispose();
    if (!keepObject) {
      const m = mesh.material as THREE.MeshStandardMaterial;
      m.map?.dispose();
      m.normalMap?.dispose();
      m.dispose();
      this.furnitureGroup.remove(mesh);
    }
  }

  // Aplica color liso o textura (con normal map y escala de veta realista).
  private applyFinish(mesh: THREE.Mesh, p: Part): void {
    const m = mesh.material as THREE.MeshStandardMaterial;
    m.map?.dispose();
    m.normalMap?.dispose();
    const mat = p.material;
    if (mat.map) {
      const tile = mat.tileMm ?? 500;
      const vertical = p.grain === 'v';
      m.color.set('#ffffff');
      m.map = this.loadTex(mat.map, p.width, p.height, tile, true, vertical);
      m.normalMap = mat.normal ? this.loadTex(mat.normal, p.width, p.height, tile, false, vertical) : null;
      m.roughness = 0.75;
    } else {
      m.color.set(mat.color);
      m.map = null;
      m.normalMap = null;
      m.roughness = 0.6;
    }
    m.needsUpdate = true;
  }

  private loadTex(url: string, w: number, h: number, tileMm: number, color: boolean, vertical = false): THREE.Texture {
    const tex = this.loader.load(url);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    if (vertical) {
      // Veta vertical: roto la textura 90° E intercambio el repeat para
      // conservar la proporción del mosaico (si no, queda estirada/rara).
      tex.center.set(0.5, 0.5);
      tex.rotation = HALF_PI;
      tex.repeat.set(Math.max(0.2, h / tileMm), Math.max(0.2, w / tileMm));
    } else {
      tex.repeat.set(Math.max(0.2, w / tileMm), Math.max(0.2, h / tileMm));
    }
    tex.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = 8;
    return tex;
  }

  setSelectedGrain(grain: 'h' | 'v'): void {
    const p = this.selectedPart; if (!p) return;
    this.snapshot();
    p.grain = grain;
    this.rebuildMesh(p);
    this.notifyChange();
  }

  setSelectedBanding(banding: { top: boolean; bottom: boolean; left: boolean; right: boolean }): void {
    const p = this.selectedPart; if (!p) return;
    this.snapshot();
    p.banding = banding;
    this.notifyChange();
  }

  // ── Selección ───────────────────────────────────────────────────────────
  private select(id: string | null): void {
    this.allSelected = false;
    if (this.selectedId) {
      const prev = this.meshes.get(this.selectedId);
      if (prev) this.applyHighlight(prev, false);
    }
    this.selectedId = id;
    this.clearGuides();
    if (id) {
      const mesh = this.meshes.get(id)!;
      this.applyHighlight(mesh, true);
      // en modo mover usamos el gizmo propio (líneas finas); TransformControls solo escala/rota
      if (this.baseMode === 'translate') this.transform.detach();
      else this.transform.attach(mesh);
      this.modelDimsGroup.visible = false;       // cotas del mueble ↔ cotas de pieza
    } else {
      this.transform.detach();
      this.modelDimsGroup.visible = this.showModelDims;
    }
    this.drawSelectionInfo();
    this.onSelect?.(this.selectedPart);
  }

  // Resalta la pieza: rojo si está encimada (metida dentro de otra),
  // azul si está seleccionada, sin tinte en caso normal.
  private applyHighlight(mesh: THREE.Mesh, on: boolean): void {
    const m = mesh.material as THREE.MeshStandardMaterial;
    const overlapped = on && this.settings.collision && this.intersects(mesh);
    m.emissive.setHex(overlapped ? 0x8c2b2b : on ? 0x2b5d8c : 0x000000);
    this.updateCollisionMarks(this.selectedId ? this.meshes.get(this.selectedId) ?? null : null);
  }

  // #2 Marca en rojo la región (aristas) donde la pieza se mete dentro de otra.
  private updateCollisionMarks(mesh: THREE.Mesh | null): void {
    this.clearGroup(this.collisionGroup);
    if (!mesh || !this.settings.collision) return;
    const a = localBox(mesh).expandByScalar(-0.8);
    for (const m of this.meshes.values()) {
      if (m === mesh || !m.visible) continue;
      const inter = a.clone().intersect(localBox(m).expandByScalar(-0.8));
      if (!inter.isEmpty()) this.drawBoxEdges(inter, 0xff4d4d);
    }
  }

  private drawBoxEdges(box: THREE.Box3, color: number): void {
    const { min, max } = box;
    const c = [
      new THREE.Vector3(min.x, min.y, min.z), new THREE.Vector3(max.x, min.y, min.z),
      new THREE.Vector3(max.x, max.y, min.z), new THREE.Vector3(min.x, max.y, min.z),
      new THREE.Vector3(min.x, min.y, max.z), new THREE.Vector3(max.x, min.y, max.z),
      new THREE.Vector3(max.x, max.y, max.z), new THREE.Vector3(min.x, max.y, max.z),
    ];
    const E = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
    for (const [i, j] of E) this.addLine(this.collisionGroup, c[i], c[j], color);
  }

  // ¿La pieza penetra el volumen de otra? (tocarse cara con cara no cuenta).
  private intersects(mesh: THREE.Mesh): boolean {
    const a = localBox(mesh).expandByScalar(-0.8);
    for (const m of this.meshes.values()) {
      if (m === mesh || !m.visible) continue;
      if (a.intersectsBox(localBox(m).expandByScalar(-0.8))) return true;
    }
    return false;
  }

  get selectedPart(): Part | null {
    return this.parts.find((p) => p.id === this.selectedId) ?? null;
  }

  private onPointerDown(e: PointerEvent): void {
    this.downX = e.clientX;
    this.downY = e.clientY;
  }

  // La selección ocurre al soltar y solo si NO hubo arrastre (para no
  // seleccionar al orbitar con el botón izquierdo).
  private onPointerUp(e: PointerEvent): void {
    if (this.gizmoDragging) return; // se estaba arrastrando el gizmo, no seleccionar
    if (e.button !== 0 || this.transform.dragging || this.transform.axis) return;
    if (Math.hypot(e.clientX - this.downX, e.clientY - this.downY) > 5) return;
    if (this.editingContour) return; // en modo contorno no se selecciona
    if (this.measuring) { this.measureClick(e); return; } // herramienta metro
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const visible = [...this.meshes.values()].filter((m) => m.visible);
    const hits = this.raycaster.intersectObjects(visible, false);
    this.select(hits.length ? (hits[0].object.userData.partId as string) : null);
  }

  // ── #1 Gizmo propio de líneas finas (mover en X/Y/Z y en el plano) ──────
  private buildGizmo(): void {
    this.gizmo = new THREE.Group();
    this.gizmo.visible = false;
    const axes: [THREE.Vector3, number][] = [
      [new THREE.Vector3(1, 0, 0), 0xff5a5a],
      [new THREE.Vector3(0, 1, 0), 0x5ae05a],
      [new THREE.Vector3(0, 0, 1), 0x6aa8ff],
    ];
    const up = new THREE.Vector3(0, 1, 0);
    for (const [d, color] of axes) {
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([d.clone().multiplyScalar(0.16), d.clone()]),
        new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true }),
      );
      line.renderOrder = 10001;
      this.gizmo.add(line);

      const q = new THREE.Quaternion().setFromUnitVectors(up, d);
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.045, 0.16, 14),
        new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true }),
      );
      cone.quaternion.copy(q);
      cone.position.copy(d.clone().multiplyScalar(1.06));
      cone.renderOrder = 10001;
      this.gizmo.add(cone);

      const picker = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 1.0, 6),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
      );
      picker.quaternion.copy(q);
      picker.position.copy(d.clone().multiplyScalar(0.56));
      picker.userData.axis = d.clone();
      this.gizmo.add(picker);
      this.gizmoPickers.push(picker);
    }
    // Centro: mover libre en el plano de la cámara
    const center = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xdfe3e8, depthTest: false, transparent: true }),
    );
    center.renderOrder = 10001;
    this.gizmo.add(center);
    const centerPicker = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 12, 8),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    );
    centerPicker.userData.axis = null;
    this.gizmo.add(centerPicker);
    this.gizmoPickers.push(centerPicker);

    this.scene.add(this.gizmo);
  }

  private updateGizmo(): void {
    const targets = this.gizmoTargets();
    const show = this.baseMode === 'translate' && !this.ctrlRotate && !this.measuring && !this.editingContour && targets.length > 0;
    this.gizmo.visible = show;
    if (!show) return;
    const box = new THREE.Box3();
    for (const m of targets) box.expandByObject(m);
    box.getCenter(this.gizmo.position);
    this.gizmo.scale.setScalar(this.camera.position.distanceTo(this.gizmo.position) * this.GIZMO_K);
  }

  // Parámetro t sobre la recta (origin + t·d) más cercano al rayo del mouse.
  private axisParam(origin: THREE.Vector3, d: THREE.Vector3): number {
    const ro = this.raycaster.ray.origin, rd = this.raycaster.ray.direction;
    const w = new THREE.Vector3().subVectors(ro, origin); // ro - origin (sentido correcto)
    const b = rd.dot(d), dd = rd.dot(w), e = d.dot(w);
    const denom = 1 - b * b;
    return Math.abs(denom) < 1e-6 ? e : (e - b * dd) / denom;
  }

  private setPointer(e: MouseEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  // Meshes que mueve el gizmo: la pieza seleccionada o todas (modo "todo").
  private gizmoTargets(): THREE.Mesh[] {
    if (this.allSelected) return [...this.meshes.values()].filter((m) => m.visible);
    if (this.selectedId) {
      const m = this.meshes.get(this.selectedId);
      return m && m.visible ? [m] : [];
    }
    return [];
  }

  private onGizmoDown(e: PointerEvent): void {
    if (e.button !== 0 || !this.gizmo.visible) return;
    this.setPointer(e);
    const hits = this.raycaster.intersectObjects(this.gizmoPickers, false);
    if (hits.length === 0) return;
    const targets = this.gizmoTargets();
    if (targets.length === 0) return;
    e.stopPropagation();
    e.preventDefault();
    this.snapshot(); // #3 estado previo para deshacer el movimiento

    const axis = hits[0].object.userData.axis as THREE.Vector3 | null;
    const origin = this.gizmo.position.clone();
    let startT = 0, plane: THREE.Plane | null = null;
    const startHit = new THREE.Vector3();
    if (axis) {
      startT = this.axisParam(origin, axis);
    } else {
      const normal = this.camera.getWorldDirection(new THREE.Vector3());
      plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, origin);
      this.raycaster.ray.intersectPlane(plane, startHit);
    }
    this.dragState = {
      axis: axis ? axis.clone() : null, startT, plane, startHit, origin,
      targets: targets.map((m) => ({ mesh: m, start: m.position.clone() })),
    };
    this.orbit.enabled = false;
    this.gizmoDragging = true;
    this.infoGroup.visible = false;
  }

  private onGizmoMove(e: PointerEvent): void {
    if (!this.dragState) return;
    this.setPointer(e);
    let delta: THREE.Vector3;
    if (this.dragState.axis) {
      const t = this.axisParam(this.dragState.origin, this.dragState.axis);
      delta = this.dragState.axis.clone().multiplyScalar(t - this.dragState.startT);
    } else {
      const hit = this.raycaster.ray.intersectPlane(this.dragState.plane!, new THREE.Vector3());
      if (!hit) return;
      delta = hit.sub(this.dragState.startHit);
    }
    // furnitureGroup sin rotación/escala → delta mundo == delta local
    for (const t of this.dragState.targets) {
      t.mesh.position.copy(t.start).add(delta);
      t.mesh.updateMatrix();
    }
    if (this.dragState.targets.length === 1) {
      const mesh = this.dragState.targets[0].mesh;
      const anchored = this.snap(mesh);
      this.clampToFloor(mesh);
      this.writeBackMesh(mesh);
      this.updateGuides(mesh, anchored);
      this.applyHighlight(mesh, true);
    } else {
      this.clampGroupToFloor(this.dragState.targets.map((x) => x.mesh));
      for (const t of this.dragState.targets) this.writeBackMesh(t.mesh);
    }
  }

  private onGizmoUp(): void {
    if (!this.dragState) return;
    this.dragState = null;
    this.gizmoDragging = false;
    this.orbit.enabled = true;
    this.clearGuides();
    this.drawSelectionInfo();
    this.notifyChange(); // recalcula cantos/despiece tras mover
  }

  private writeBackMesh(mesh: THREE.Mesh): void {
    const id = mesh.userData.partId as string;
    const p = this.parts.find((x) => x.id === id);
    if (!p) return;
    p.position = [mesh.position.x, mesh.position.y, mesh.position.z];
    p.rotation = [mesh.rotation.x, mesh.rotation.y, mesh.rotation.z];
  }

  // Tope de piso del conjunto: si la pieza más baja cruza el piso, sube todas.
  private clampGroupToFloor(meshes: THREE.Mesh[]): void {
    let minY = Infinity;
    for (const m of meshes) minY = Math.min(minY, localBox(m).min.y);
    if (minY < 0) for (const m of meshes) { m.position.y -= minY; m.updateMatrix(); }
  }

  selectAll(): void {
    if (this.meshes.size === 0) return;
    this.select(null);          // limpia selección individual (pone allSelected=false)
    this.allSelected = true;
    this.baseMode = 'translate';
    this.transform.detach();
    this.modelDimsGroup.visible = false;
    this.onSelect?.(null);
  }

  // ── Herramienta metro: medir distancia entre dos puntos ─────────────────
  setMeasuring(on: boolean): void {
    this.measuring = on;
    this.measurePts = [];
    this.clearGroup(this.measureGroup);
    this.clearGroup(this.measureHoverGroup);
    if (on) this.select(null); // sale de la selección para medir
    else this.measureHover.visible = false;
    this.onMeasureChange?.(on);
  }

  isMeasuring(): boolean { return this.measuring; }

  setMeasureStraight(on: boolean): void { this.measureStraight = on; }

  private clearMeasure(): void {
    this.measurePts = [];
    this.clearGroup(this.measureGroup);
  }

  private toScreen(world: THREE.Vector3, rect: DOMRect): { x: number; y: number } {
    const v = world.clone().project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * rect.width, y: (-v.y * 0.5 + 0.5) * rect.height };
  }

  // Esquinas de una pieza-caja en MUNDO (índice por bits sx,sy,sz).
  private boxCornersWorld(p: Part, mesh: THREE.Mesh): THREE.Vector3[] {
    mesh.updateWorldMatrix(true, false);
    const W = p.width, H = p.height, T = p.thickness ?? p.material.thickness;
    const c: THREE.Vector3[] = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1])
      c.push(new THREE.Vector3((sx * W) / 2, (sy * H) / 2, (sz * T) / 2).applyMatrix4(mesh.matrixWorld));
    return c;
  }

  private segDist(px: number, py: number, a: { x: number; y: number }, b: { x: number; y: number }): number {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy || 1;
    let t = ((px - a.x) * dx + (py - a.y) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
  }

  private closestOnSegment(A: THREE.Vector3, B: THREE.Vector3): THREE.Vector3 {
    const d = new THREE.Vector3().subVectors(B, A);
    const len = d.length() || 1;
    d.multiplyScalar(1 / len);
    let t = this.axisParam(A, d);
    t = Math.max(0, Math.min(len, t));
    return A.clone().add(d.multiplyScalar(t));
  }

  // Imán de medición: devuelve el punto y las aristas a resaltar.
  private measureSnap(e: PointerEvent): { point: THREE.Vector3; edges: [THREE.Vector3, THREE.Vector3][] } | null {
    this.setPointer(e);
    const rect = this.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    const meshes = [...this.meshes.values()].filter((m) => m.visible);
    const hits = this.raycaster.intersectObjects(meshes, false);
    if (!hits.length) {
      const p = new THREE.Vector3();
      const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      return this.raycaster.ray.intersectPlane(floor, p) ? { point: p, edges: [] } : null;
    }
    const mesh = hits[0].object as THREE.Mesh;
    const part = this.parts.find((x) => x.id === (mesh.userData.partId as string));
    const surface = hits[0].point.clone();
    if (!part || this.hasGroove(part) || (part.bend ?? 0) > 0.5) return { point: surface, edges: [] };

    const c = this.boxCornersWorld(part, mesh);
    const scr = c.map((v) => this.toScreen(v, rect));
    // 1) esquina cercana (prioridad)
    let ci = -1, cd = 16;
    for (let i = 0; i < 8; i++) {
      const d = Math.hypot(scr[i].x - mx, scr[i].y - my);
      if (d < cd) { cd = d; ci = i; }
    }
    if (ci >= 0) {
      return { point: c[ci].clone(), edges: [[c[ci], c[ci ^ 4]], [c[ci], c[ci ^ 2]], [c[ci], c[ci ^ 1]]] };
    }
    // 2) arista cercana
    const EDGES = [[0,1],[2,3],[4,5],[6,7],[0,2],[1,3],[4,6],[5,7],[0,4],[1,5],[2,6],[3,7]];
    let be: [THREE.Vector3, THREE.Vector3] | null = null, bed = 22, bpt: THREE.Vector3 | null = null;
    for (const [i, j] of EDGES) {
      const d = this.segDist(mx, my, scr[i], scr[j]);
      if (d < bed) { bed = d; be = [c[i], c[j]]; bpt = this.closestOnSegment(c[i], c[j]); }
    }
    if (be && bpt) return { point: bpt, edges: [be] };
    return { point: surface, edges: [] };
  }

  private orthoConstrain(a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3 {
    const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y), dz = Math.abs(b.z - a.z);
    const r = a.clone();
    if (dx >= dy && dx >= dz) r.x = b.x;
    else if (dy >= dx && dy >= dz) r.y = b.y;
    else r.z = b.z;
    return r;
  }

  // Desviación (grados) del segmento respecto del eje X/Y/Z más cercano.
  private axisDeviation(a: THREE.Vector3, b: THREE.Vector3): number {
    const n = b.clone().sub(a);
    if (n.length() < 0.001) return 0;
    n.normalize();
    const best = Math.max(Math.abs(n.x), Math.abs(n.y), Math.abs(n.z));
    return (Math.acos(Math.min(1, best)) * 180) / Math.PI;
  }

  // Imán a 90°: si el segundo punto queda casi alineado a un eje, lo endereza.
  private resolveSecond(a: THREE.Vector3, rawB: THREE.Vector3): { point: THREE.Vector3; snapped: boolean } {
    if (this.measureStraight || this.axisDeviation(a, rawB) < 6) {
      return { point: this.orthoConstrain(a, rawB), snapped: true };
    }
    return { point: rawB, snapped: false };
  }

  private measureClick(e: PointerEvent): void {
    const snap = this.measureSnap(e);
    if (!snap) return;
    if (this.measurePts.length >= 2) this.measurePts = [];
    if (this.measurePts.length === 1) {
      const r = this.resolveSecond(this.measurePts[0].point, snap.point);
      this.measurePts.push({ point: r.point, edges: r.snapped ? [] : snap.edges });
    } else {
      this.measurePts.push({ point: snap.point, edges: snap.edges });
    }
    this.redrawMeasure();
  }

  private onMeasureMove(e: PointerEvent): void {
    if (!this.measuring) return;
    const snap = this.measureSnap(e);
    this.clearGroup(this.measureHoverGroup);
    if (!snap) { this.measureHover.visible = false; return; }
    this.measureHover.visible = true;
    this.measureHover.position.copy(snap.point);
    this.drawEdges(this.measureHoverGroup, snap.edges, 0x4fc3f7); // resalta borde/cara bajo el cursor
    if (this.measurePts.length === 1) {
      this.redrawMeasure(this.resolveSecond(this.measurePts[0].point, snap.point).point);
    }
  }

  private measureDot(p: THREE.Vector3): void {
    const el = document.createElement('div');
    el.className = 'measure-dot';
    const o = new CSS2DObject(el);
    o.position.copy(p);
    this.measureGroup.add(o);
  }

  private drawEdges(group: THREE.Group, edges: [THREE.Vector3, THREE.Vector3][], color: number): void {
    for (const [a, b] of edges) this.addLine(group, a, b, color);
  }

  private redrawMeasure(liveB?: THREE.Vector3): void {
    this.clearGroup(this.measureGroup);
    if (this.measurePts.length === 0) return;
    const a = this.measurePts[0];
    this.measureDot(a.point);
    this.drawEdges(this.measureGroup, a.edges, 0xffd24a);
    let bPoint: THREE.Vector3 | null = null;
    if (this.measurePts.length === 2) {
      bPoint = this.measurePts[1].point;
      this.measureDot(bPoint);
      this.drawEdges(this.measureGroup, this.measurePts[1].edges, 0xffd24a);
    } else if (liveB) {
      bPoint = liveB;
      this.measureDot(liveB);
    }
    if (bPoint && a.point.distanceTo(bPoint) > 0.001) {
      const dist = a.point.distanceTo(bPoint);
      const dev = this.axisDeviation(a.point, bPoint);
      const aligned = dev < 0.5;
      this.addLine(this.measureGroup, a.point, bPoint, aligned ? 0x57e389 : 0xffd24a);
      this.addLabel(this.measureGroup, a.point.clone().lerp(bPoint, 0.5),
        `${Math.round(dist)} mm · ${dev.toFixed(1)}°`, aligned ? 'measure-label aligned' : 'measure-label tape');
    }
  }

  // ── Editor de contorno: manijas para esquinas y bordes ──────────────────
  isEditingContour(): boolean { return this.editingContour; }

  setEditContour(on: boolean): void {
    const p = this.selectedPart;
    if (on && !p) { this.onContourChange?.(false); return; } // hace falta una pieza
    this.editingContour = on;
    if (on && p) {
      if (this.measuring) this.setMeasuring(false);
      this.initContour(p);
      this.buildHandles();
    } else {
      this.clearGroup(this.handlesGroup);
      this.selectedHandle = null;
    }
    this.onContourChange?.(this.editingContour);
  }

  resetContour(): void {
    const p = this.selectedPart; if (!p) return;
    this.snapshot();
    p.contour = undefined;
    this.rebuildMesh(p);
    if (this.editingContour) { this.initContour(p); this.buildHandles(); }
    this.notifyChange();
  }

  // #1 Duplica los puntos: inserta un vértice en el medio de cada borde
  // (más manijas para curvar/redondear con precisión en piezas largas).
  subdivideContour(): void {
    const p = this.selectedPart; if (!p) return;
    this.snapshot();
    this.initContour(p);
    const ct = p.contour!;
    const pts: { x: number; y: number }[] = [];
    const bulge: number[] = [];
    for (let i = 0; i < ct.pts.length; i++) {
      const mid = this.edgeMidLocal(ct, i);
      pts.push(ct.pts[i], { x: mid.x, y: mid.y });
      bulge.push(0, 0);
    }
    ct.pts = pts;
    ct.bulge = bulge;
    this.rebuildMesh(p);
    if (this.editingContour) this.buildHandles();
    this.notifyChange();
  }

  // Crea el contorno rectangular inicial si la pieza no tiene uno.
  private initContour(p: Part): void {
    if (p.contour && p.contour.pts.length >= 3) return;
    const w = p.width / 2, h = p.height / 2;
    p.contour = {
      pts: [{ x: -w, y: -h }, { x: w, y: -h }, { x: w, y: h }, { x: -w, y: h }],
      bulge: [0, 0, 0, 0],
    };
  }

  private panelPlane(mesh: THREE.Mesh): THREE.Plane {
    mesh.updateWorldMatrix(true, false);
    const normal = new THREE.Vector3(0, 0, 1).transformDirection(mesh.matrixWorld).normalize();
    const center = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld);
    return new THREE.Plane().setFromNormalAndCoplanarPoint(normal, center);
  }

  // Punto medio (sobre la curva) del borde i, en coordenadas locales.
  private edgeMidLocal(ct: Contour, i: number): { x: number; y: number } {
    const a = ct.pts[i], b = ct.pts[(i + 1) % ct.pts.length], h = ct.bulge[i] ?? 0;
    let dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
    return { x: (a.x + b.x) / 2 - dy * h, y: (a.y + b.y) / 2 + dx * h };
  }

  private buildHandles(): void {
    this.clearGroup(this.handlesGroup);
    const p = this.selectedPart; if (!p || !p.contour) return;
    const mesh = this.meshes.get(p.id); if (!mesh) return;
    mesh.updateWorldMatrix(true, false);
    const r = Math.max(14, Math.min(40, Math.min(p.width, p.height) * 0.05));
    const make = (lx: number, ly: number, kind: 'corner' | 'edge', index: number, color: number): void => {
      const s = new THREE.Mesh(
        new THREE.SphereGeometry(r, 16, 12),
        new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95 }),
      );
      s.position.copy(mesh.localToWorld(new THREE.Vector3(lx, ly, 0)));
      s.renderOrder = 10000;
      s.userData = { kind, index };
      this.handlesGroup.add(s);
    };
    const ct = p.contour;
    ct.pts.forEach((v, i) => make(v.x, v.y, 'corner', i, 0x4fc3f7));   // esquinas (celeste)
    ct.bulge.forEach((_b, i) => { const m = this.edgeMidLocal(ct, i); make(m.x, m.y, 'edge', i, 0xffd24a); }); // bordes (ámbar)
  }

  private onContourDown(e: PointerEvent): void {
    if (!this.editingContour || e.button !== 0) return;
    this.setPointer(e);
    const hits = this.raycaster.intersectObjects(this.handlesGroup.children, false);
    if (!hits.length) return;
    const p = this.selectedPart; const mesh = p ? this.meshes.get(p.id) : null;
    if (!p || !mesh) return;
    e.stopPropagation();
    e.preventDefault();
    this.snapshot();
    const ud = hits[0].object.userData as { kind: 'corner' | 'edge'; index: number };
    this.selectedHandle = { kind: ud.kind, index: ud.index };
    this.contourDrag = { part: p, mesh, plane: this.panelPlane(mesh), kind: ud.kind, index: ud.index };
    this.orbit.enabled = false;
  }

  private onContourMove(e: PointerEvent): void {
    if (!this.contourDrag) return;
    const { part, mesh, plane, kind, index } = this.contourDrag;
    const ct = part.contour; if (!ct) return;
    this.setPointer(e);
    const wp = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(plane, wp)) return;
    const local = mesh.worldToLocal(wp.clone());
    if (kind === 'corner') {
      ct.pts[index] = { x: local.x, y: local.y };
    } else {
      const a = ct.pts[index], b = ct.pts[(index + 1) % ct.pts.length];
      let dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
      const px = -dy, py = dx;
      ct.bulge[index] = (local.x - (a.x + b.x) / 2) * px + (local.y - (a.y + b.y) / 2) * py;
    }
    this.rebuildMesh(part);
    this.buildHandles();
  }

  private onContourUp(): void {
    if (!this.contourDrag) return;
    this.contourDrag = null;
    this.orbit.enabled = true;
    this.notifyChange();
  }

  // Doble clic en una manija de borde: inserta un vértice ahí (para chaflanes/muescas).
  private onContourDblClick(e: MouseEvent): void {
    if (!this.editingContour) return;
    this.setPointer(e);
    const hits = this.raycaster.intersectObjects(this.handlesGroup.children, false);
    if (!hits.length) return;
    const ud = hits[0].object.userData as { kind: 'corner' | 'edge'; index: number };
    const p = this.selectedPart; const ct = p?.contour;
    if (!p || !ct || ud.kind !== 'edge') return;
    this.snapshot();
    const mid = this.edgeMidLocal(ct, ud.index);
    ct.pts.splice(ud.index + 1, 0, { x: mid.x, y: mid.y });
    ct.bulge.splice(ud.index, 1, 0, 0); // el borde se parte en dos rectos
    this.rebuildMesh(p);
    this.buildHandles();
    this.notifyChange();
  }

  // Elimina el vértice de la manija seleccionada (mín. 3).
  private removeContourVertex(): void {
    const p = this.selectedPart; const ct = p?.contour;
    if (!p || !ct || !this.selectedHandle || this.selectedHandle.kind !== 'corner') return;
    if (ct.pts.length <= 3) return;
    this.snapshot();
    ct.pts.splice(this.selectedHandle.index, 1);
    ct.bulge.splice(this.selectedHandle.index, 1);
    this.selectedHandle = null;
    this.rebuildMesh(p);
    this.buildHandles();
    this.notifyChange();
  }

  // ── Edición de la pieza seleccionada (la usa la UI) ─────────────────────
  addPart(mat: Material): void {
    this.snapshot();
    // Escalona cada pieza nueva para que no se apilen en el mismo lugar.
    const n = this.parts.length;
    const part = makePanel(400, 300, mat, [-300 + (n % 5) * 160, 150, -250 + Math.floor(n / 5) * 160]);
    part.label = `Pieza ${n + 1}`; // #4 nombre por defecto (editable)
    this.parts.push(part);
    this.buildMesh(part);
    this.select(part.id);
    this.notifyChange();
  }

  removeSelected(): void {
    const p = this.selectedPart;
    if (!p) return;
    this.snapshot();
    const mesh = this.meshes.get(p.id);
    if (mesh) this.disposeMesh(mesh);
    this.meshes.delete(p.id);
    this.parts = this.parts.filter((x) => x.id !== p.id);
    this.transform.detach();
    this.selectedId = null;
    this.clearGuides();
    this.onSelect?.(null);
    this.notifyChange();
  }

  setSelectedSize(width: number, height: number): void {
    const p = this.selectedPart; if (!p) return;
    p.width = width; p.height = height;
    this.rebuildMesh(p);
    this.drawSelectionInfo();
    this.notifyChange();
  }

  setSelectedMaterial(mat: Material): void {
    const p = this.selectedPart; if (!p) return;
    this.snapshot();
    p.material = mat;
    this.rebuildMesh(p);
    this.notifyChange();
  }

  setSelectedCornerRadius(r: number): void {
    const p = this.selectedPart; if (!p) return;
    p.cornerRadius = r;
    this.rebuildMesh(p);
  }

  setSelectedThickness(t: number): void {
    const p = this.selectedPart; if (!p) return;
    p.thickness = t;
    this.rebuildMesh(p);
    this.drawSelectionInfo();
    this.notifyChange();
  }

  // Curvatura en grados (0 = recta). No afecta el despiece (corte = W × H).
  setSelectedBend(angleDeg: number): void {
    const p = this.selectedPart; if (!p) return;
    p.bend = angleDeg;
    this.rebuildMesh(p);
    this.drawSelectionInfo();
  }

  // Ranura: profundidad y ancho en mm, posición 0..1 a lo ancho.
  setSelectedGroove(depth: number, width: number, position: number): void {
    const p = this.selectedPart; if (!p) return;
    p.groove = { depth, width, position };
    this.rebuildMesh(p);
    this.drawSelectionInfo();
  }

  // ── Cortes curvos en los bordes ─────────────────────────────────────────
  addCut(): void {
    const p = this.selectedPart; if (!p) return;
    this.snapshot();
    p.cuts = p.cuts ?? [];
    p.cuts.push({ edge: 'top', pos: 0.5, width: Math.round(p.width * 0.4), depth: 60 });
    this.rebuildMesh(p);
    this.drawSelectionInfo();
  }

  updateLastCut(props: Partial<EdgeCut>): void {
    const p = this.selectedPart; if (!p || !p.cuts || p.cuts.length === 0) return;
    Object.assign(p.cuts[p.cuts.length - 1], props);
    this.rebuildMesh(p);
    this.drawSelectionInfo();
  }

  clearCuts(): void {
    const p = this.selectedPart; if (!p || !p.cuts || p.cuts.length === 0) return;
    this.snapshot();
    p.cuts = [];
    this.rebuildMesh(p);
    this.drawSelectionInfo();
  }

  lastCut(): EdgeCut | null {
    const p = this.selectedPart;
    return p?.cuts && p.cuts.length ? p.cuts[p.cuts.length - 1] : null;
  }

  private effectiveVisible(p: Part): boolean {
    const g = this.groups.find((x) => x.id === p.groupId);
    return !p.hidden && !(g && g.hidden);
  }

  private applyVisibility(p: Part): void {
    const mesh = this.meshes.get(p.id);
    if (mesh) mesh.visible = this.effectiveVisible(p);
  }

  setSelectedVisible(visible: boolean): void {
    const p = this.selectedPart; if (!p) return;
    this.setPartVisible(p.id, visible);
  }

  setPartVisible(id: string, visible: boolean): void {
    const p = this.parts.find((x) => x.id === id); if (!p) return;
    this.snapshot();
    p.hidden = !visible;
    this.applyVisibility(p);
    if (id === this.selectedId) this.drawSelectionInfo();
  }

  showAllHidden(): void {
    for (const g of this.groups) g.hidden = false;
    for (const p of this.parts) { p.hidden = false; this.applyVisibility(p); }
  }

  hiddenCount(): number {
    return this.parts.filter((p) => !this.effectiveVisible(p)).length;
  }

  // ── Outliner: lista de piezas y grupos ──────────────────────────────────
  listParts(): { id: string; label: string; hidden: boolean; groupId?: string }[] {
    return this.parts.map((p) => ({ id: p.id, label: p.label, hidden: !!p.hidden, groupId: p.groupId }));
  }

  listGroups(): PartGroup[] {
    return this.groups.map((g) => ({ ...g }));
  }

  getSelectedId(): string | null {
    return this.selectedId;
  }

  selectPart(id: string | null): void {
    this.select(id);
  }

  createGroup(partIds: string[]): string {
    this.snapshot();
    const id = uid();
    this.groups.push({ id, name: `Grupo ${this.groups.length + 1}`, hidden: false });
    for (const pid of partIds) {
      const p = this.parts.find((x) => x.id === pid);
      if (p) p.groupId = id;
    }
    return id;
  }

  setGroupHidden(id: string, hidden: boolean): void {
    const g = this.groups.find((x) => x.id === id); if (!g) return;
    this.snapshot();
    g.hidden = hidden;
    for (const p of this.parts) if (p.groupId === id) this.applyVisibility(p);
  }

  renameGroup(id: string, name: string): void {
    const g = this.groups.find((x) => x.id === id); if (g) g.name = name;
  }

  ungroup(id: string): void {
    this.snapshot();
    this.groups = this.groups.filter((g) => g.id !== id);
    for (const p of this.parts) {
      if (p.groupId === id) { p.groupId = undefined; this.applyVisibility(p); }
    }
  }

  // ── Modo del gizmo (barra inferior) ─────────────────────────────────────
  setMode(mode: 'translate' | 'scale' | 'rotate'): void {
    this.baseMode = mode;
    this.allSelected = false;
    const mesh = this.selectedId ? this.meshes.get(this.selectedId) ?? null : null;
    if (mode === 'translate') {
      this.transform.detach();           // gizmo propio
    } else {
      this.transform.setMode(mode);
      if (mesh) this.transform.attach(mesh);
    }
  }

  getMode(): 'translate' | 'scale' | 'rotate' {
    return this.baseMode;
  }

  setSetting(key: 'snap' | 'alignGuides' | 'moveDims' | 'collision' | 'selectionDims' | 'autoBanding', on: boolean): void {
    this.settings[key] = on;
    if (key === 'autoBanding' && on) this.recomputeAllBanding();
    if (key === 'autoBanding') this.notifyChange();
    if (this.selectedId) {
      this.applyHighlight(this.meshes.get(this.selectedId)!, true);
      this.drawSelectionInfo();
    }
  }

  isAutoBanding(): boolean { return this.settings.autoBanding; }

  // #2 Calcula los cantos: un borde lleva tapacanto si está expuesto
  // (no colisiona con otra pieza ni con el piso).
  private computeBanding(part: Part): EdgeBanding {
    const mesh = this.meshes.get(part.id);
    const result: EdgeBanding = { top: false, bottom: false, left: false, right: false };
    if (!mesh) return result;
    mesh.updateMatrix();
    const W = part.width, H = part.height;
    const others = [...this.meshes.values()]
      .filter((m) => m !== mesh && m.visible)
      .map((m) => localBox(m).expandByScalar(1));
    const edges: Record<'top' | 'bottom' | 'left' | 'right', [THREE.Vector3, THREE.Vector3]> = {
      top: [new THREE.Vector3(0, H / 2, 0), new THREE.Vector3(0, 1, 0)],
      bottom: [new THREE.Vector3(0, -H / 2, 0), new THREE.Vector3(0, -1, 0)],
      left: [new THREE.Vector3(-W / 2, 0, 0), new THREE.Vector3(-1, 0, 0)],
      right: [new THREE.Vector3(W / 2, 0, 0), new THREE.Vector3(1, 0, 0)],
    };
    for (const k of ['top', 'bottom', 'left', 'right'] as const) {
      const [c, n] = edges[k];
      const probe = c.clone().applyMatrix4(mesh.matrix)
        .add(n.clone().transformDirection(mesh.matrix).normalize().multiplyScalar(8));
      let covered = probe.y < 3; // apoyado en el piso
      if (!covered) covered = others.some((b) => b.containsPoint(probe));
      result[k] = !covered; // expuesto → canto
    }
    return result;
  }

  private recomputeAllBanding(): void {
    for (const p of this.parts) p.banding = this.computeBanding(p);
  }

  setSelectedLabel(label: string): void {
    const p = this.selectedPart; if (!p) return;
    p.label = label;
    this.notifyChange();
  }

  // Gira la pieza seleccionada 90° alrededor del eje dado (0=X,1=Y,2=Z).
  rotateSelected(axis: 0 | 1 | 2): void {
    const p = this.selectedPart; if (!p) return;
    const mesh = this.meshes.get(p.id); if (!mesh) return;
    this.snapshot();
    const e = mesh.rotation;
    const arr = [e.x, e.y, e.z];
    arr[axis] = (arr[axis] + HALF_PI) % (Math.PI * 2);
    e.set(arr[0], arr[1], arr[2]);
    mesh.updateMatrix();
    this.writeBack(mesh);
    this.applyHighlight(mesh, true);
    this.drawSelectionInfo();
  }

  // Nivela la pieza: alinea su rotación al múltiplo de 90° más cercano
  // (queda recta sobre los ejes) y la apoya sobre el piso (y = 0).
  levelSelected(): void {
    const p = this.selectedPart; if (!p) return;
    const mesh = this.meshes.get(p.id); if (!mesh) return;
    this.snapshot();
    const q = HALF_PI;
    mesh.rotation.set(
      Math.round(mesh.rotation.x / q) * q,
      Math.round(mesh.rotation.y / q) * q,
      Math.round(mesh.rotation.z / q) * q,
    );
    mesh.updateMatrix();
    const box = localBox(mesh);
    mesh.position.y -= box.min.y;   // baja/sube hasta apoyar en el piso
    mesh.updateMatrix();
    this.writeBack(mesh);
    this.applyHighlight(mesh, true);
    this.drawSelectionInfo();
  }

  duplicateSelected(): void {
    const p = this.selectedPart; if (!p) return;
    this.snapshot();
    const copy: Part = {
      ...p, id: uid(),
      position: [p.position[0] + 150, p.position[1], p.position[2] + 150],
      rotation: [...p.rotation],
    };
    this.parts.push(copy);
    this.buildMesh(copy);
    this.select(copy.id);
    this.notifyChange();
  }

  // ── Arrastre: snapping + cotas en vivo ──────────────────────────────────
  private onDrag(): void {
    const mesh = this.selectedId ? this.meshes.get(this.selectedId) : null;
    if (!mesh) return;
    const mode = this.transform.getMode();
    if (mode === 'translate') {
      const anchored = this.snap(mesh); // imantado + cotas solo al mover
      this.clampToFloor(mesh);          // #6 la pieza no baja del piso
      this.updateGuides(mesh, anchored);
    } else if (mode === 'scale') {
      this.anchorScale(mesh);           // #6 fija el lado opuesto al que se arrastra
      this.clampToFloor(mesh);          // no atravesar el piso al redimensionar
      this.showScaleDims(mesh);         // medida en vivo al redimensionar
    }
    this.writeBack(mesh);     // guarda posición y rotación
    this.applyHighlight(mesh, true); // tinte rojo si se metió dentro de otra
  }

  // #6 Mantiene fijo el lado opuesto al handle de escala (no crece desde el centro).
  private anchorScale(mesh: THREE.Mesh): void {
    if (!this.scaleStart) return;
    const ai = ({ X: 0, Y: 1, Z: 2 } as Record<string, number>)[this.scaleStart.axis];
    if (ai === undefined) return; // escala uniforme → desde el centro
    const box = localBox(mesh);
    const delta = this.scaleStart.box.min.getComponent(ai) - box.min.getComponent(ai);
    mesh.position.setComponent(ai, mesh.position.getComponent(ai) + delta);
    mesh.updateMatrix();
  }

  // #5 Etiqueta de medidas en vivo mientras se escala.
  private showScaleDims(mesh: THREE.Mesh): void {
    this.clearGuides();
    const p = this.selectedPart; if (!p) return;
    const s = mesh.scale;
    const w = Math.round(p.width * s.x);
    const h = Math.round(p.height * s.y);
    const t = Math.round((p.thickness ?? p.material.thickness) * s.z);
    const c = new THREE.Vector3();
    localBox(mesh).getCenter(c);
    this.addLabel(this.guideGroup, c, `${w} × ${h} × ${t} mm`, 'measure-label');
  }

  // Al soltar en modo escala, hornea la escala en las dimensiones reales.
  private bakeScale(mesh: THREE.Mesh): void {
    const p = this.selectedPart; if (!p) return;
    const s = mesh.scale;
    p.width = Math.max(20, Math.round(p.width * s.x));
    p.height = Math.max(20, Math.round(p.height * s.y));
    p.thickness = Math.max(2, Math.round((p.thickness ?? p.material.thickness) * s.z));
    mesh.scale.set(1, 1, 1);
    this.rebuildMesh(p);
    this.clampToFloor(mesh);
    this.notifyChange();
    this.onSelect?.(this.selectedPart); // refresca el panel con las medidas nuevas
  }

  private clampToFloor(mesh: THREE.Mesh): void {
    const box = localBox(mesh);
    if (box.min.y < 0) { mesh.position.y -= box.min.y; mesh.updateMatrix(); }
  }

  private onDrop(): void {
    const mesh = this.selectedId ? this.meshes.get(this.selectedId) : null;
    if (mesh && this.transform.getMode() === 'scale') this.bakeScale(mesh);
    this.clearGuides();
    this.drawSelectionInfo();   // recalcula cotas/piso en la nueva posición
    this.notifyChange();        // recalcula cantos/despiece tras mover/rotar/escalar
  }

  private writeBack(mesh: THREE.Mesh): void {
    const p = this.selectedPart; if (!p) return;
    p.position = [mesh.position.x, mesh.position.y, mesh.position.z];
    p.rotation = [mesh.rotation.x, mesh.rotation.y, mesh.rotation.z];
  }

  // Snap: primero por puntos de anclaje (sirve para curvas), si no por caras.
  private snap(mesh: THREE.Mesh): boolean {
    if (!this.settings.snap) return false;
    if (this.snapAnchors(mesh)) return true;
    this.snapAABB(mesh);
    return false;
  }

  // Puntos de anclaje de una pieza (esquinas/bordes reales) en espacio del grupo.
  private localAnchors(p: Part): THREE.Vector3[] {
    const W = p.width, H = p.height, T = p.thickness ?? p.material.thickness;
    const pts: THREE.Vector3[] = [];
    const bend = p.bend ?? 0;
    if (bend > 0.5) {
      const theta = THREE.MathUtils.degToRad(bend);
      const R = W / theta;
      for (const e of [-1, 1]) {
        const phi = (e * theta) / 2;
        const s = Math.sin(phi), c = Math.cos(phi);
        // a lo largo del borde del extremo: arriba, medio y abajo
        for (const sy of [-1, 0, 1]) {
          pts.push(new THREE.Vector3(R * s, (sy * H) / 2, R * c - R)); // media espesor
          for (const sz of [-1, 1]) {
            const radial = R + (sz * T) / 2;
            pts.push(new THREE.Vector3(radial * s, (sy * H) / 2, radial * c - R)); // caras
          }
        }
      }
    } else {
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1])
        pts.push(new THREE.Vector3((sx * W) / 2, (sy * H) / 2, (sz * T) / 2)); // 8 esquinas
      // centros de cara
      pts.push(
        new THREE.Vector3(W / 2, 0, 0), new THREE.Vector3(-W / 2, 0, 0),
        new THREE.Vector3(0, H / 2, 0), new THREE.Vector3(0, -H / 2, 0),
        new THREE.Vector3(0, 0, T / 2), new THREE.Vector3(0, 0, -T / 2),
      );
      // bordes del perímetro a media espesor (para casar con extremos curvos)
      for (const sx of [-1, 1]) for (const sy of [-1, 1])
        pts.push(new THREE.Vector3((sx * W) / 2, (sy * H) / 2, 0));
      for (const sx of [-1, 1]) pts.push(new THREE.Vector3((sx * W) / 2, 0, 0));
    }
    return pts;
  }

  private anchorsWorld(p: Part, mesh: THREE.Mesh): THREE.Vector3[] {
    mesh.updateMatrix();
    return this.localAnchors(p).map((v) => v.applyMatrix4(mesh.matrix));
  }

  // Imanta el punto de la pieza activa más cercano a un punto de otra pieza.
  // Solo se activa si alguna de las dos es curva (para no molestar a las rectas).
  private snapAnchors(mesh: THREE.Mesh): boolean {
    const p = this.selectedPart;
    if (!p) return false;
    const movingBent = (p.bend ?? 0) > 0.5;
    const moving = this.anchorsWorld(p, mesh);

    let bestDelta: THREE.Vector3 | null = null;
    let bestTarget: THREE.Vector3 | null = null;
    let bestDist = SNAP_ANCHOR;

    for (const [id, m] of this.meshes) {
      if (m === mesh) continue;
      const op = this.parts.find((x) => x.id === id);
      if (!op) continue;
      if (!movingBent && !(op.bend ?? 0)) continue; // recta-recta → lo maneja snapAABB
      const targets = this.anchorsWorld(op, m);
      for (const a of moving) for (const b of targets) {
        const d = a.distanceTo(b);
        if (d < bestDist) { bestDist = d; bestDelta = b.clone().sub(a); bestTarget = b.clone(); }
      }
    }

    if (bestDelta) {
      mesh.position.add(bestDelta);
      mesh.updateMatrix();
      this.anchorPoint = bestTarget;
      return true;
    }
    this.anchorPoint = null;
    return false;
  }

  // Alinea cara-con-cara y centro-con-centro contra las demás piezas y el piso.
  private snapAABB(mesh: THREE.Mesh): void {
    const others = [...this.meshes.values()].filter((m) => m !== mesh).map(localBox);
    for (let axis = 0; axis < 3; axis++) {
      const a = localBox(mesh);
      const aMin = a.min.getComponent(axis), aMax = a.max.getComponent(axis);
      const aEdges = [aMin, (aMin + aMax) / 2, aMax];

      const targets: number[] = [];
      for (const b of others) {
        const bMin = b.min.getComponent(axis), bMax = b.max.getComponent(axis);
        targets.push(bMin, (bMin + bMax) / 2, bMax);
      }
      if (axis === 1) targets.push(0); // piso: apoyar sobre y=0

      let best: number | null = null;
      for (const ae of aEdges) for (const t of targets) {
        const d = t - ae;
        if (Math.abs(d) <= SNAP && (best === null || Math.abs(d) < Math.abs(best))) best = d;
      }
      if (best !== null) {
        mesh.position.setComponent(axis, mesh.position.getComponent(axis) + best);
        mesh.updateMatrix();
      }
    }
  }

  // Dibuja la distancia a la pieza más cercana en X y Z (las cotas de Moblo).
  private updateGuides(mesh: THREE.Mesh, anchored = false): void {
    this.clearGuides();

    // Si se imantó por punto de anclaje, marcamos la unión y listo.
    if (anchored && this.anchorPoint) {
      const el = document.createElement('div');
      el.className = 'measure-label snapped';
      el.textContent = 'unido';
      const label = new CSS2DObject(el);
      label.position.copy(this.anchorPoint);
      this.guideGroup.add(label);
      return;
    }
    // Las cotas por caja no aplican a piezas curvas (su AABB es engañosa).
    if ((this.selectedPart?.bend ?? 0) > 0.5) return;

    if (this.settings.alignGuides) this.drawAlignmentGuides(mesh); // bordes alineados
    if (!this.settings.moveDims) return;       // sin cotas de distancia
    this.drawFloorRef(this.guideGroup, mesh);  // #6 distancia al piso en vivo

    const a = localBox(mesh);
    const others = [...this.meshes.values()].filter((m) => m !== mesh && m.visible).map(localBox);

    for (const axis of [0, 1, 2]) {                 // X y Z
      const j = (axis + 1) % 3, k = (axis + 2) % 3;
      const aMin = a.min.getComponent(axis), aMax = a.max.getComponent(axis);
      const facing = others.filter((b) =>
        overlaps(a.min.getComponent(j), a.max.getComponent(j), b.min.getComponent(j), b.max.getComponent(j)) &&
        overlaps(a.min.getComponent(k), a.max.getComponent(k), b.min.getComponent(k), b.max.getComponent(k))
      );
      for (const dir of [1, -1] as const) {
        let bestGap = Infinity, faceB = 0;
        for (const b of facing) {
          const gap = dir === 1
            ? b.min.getComponent(axis) - aMax
            : aMin - b.max.getComponent(axis);
          if (gap >= -1 && gap < bestGap) {
            bestGap = gap;
            faceB = dir === 1 ? b.min.getComponent(axis) : b.max.getComponent(axis);
          }
        }
        if (bestGap === Infinity || bestGap > MEASURE_RANGE) continue;
        const faceA = dir === 1 ? aMax : aMin;
        const midJ = (a.min.getComponent(j) + a.max.getComponent(j)) / 2;
        const midK = (a.min.getComponent(k) + a.max.getComponent(k)) / 2;
        const pA = new THREE.Vector3().setComponent(axis, faceA).setComponent(j, midJ).setComponent(k, midK);
        const pB = new THREE.Vector3().setComponent(axis, faceB).setComponent(j, midJ).setComponent(k, midK);
        this.drawDimension(pA, pB, Math.max(0, Math.round(bestGap)));
      }
    }
  }

  private drawDimension(a: THREE.Vector3, b: THREE.Vector3, mm: number): void {
    const snapped = mm <= 0;
    const color = snapped ? 0x57e389 : 0x4fc3f7;
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([a, b]),
      new THREE.LineBasicMaterial({ color, depthTest: false })
    );
    line.renderOrder = 999;
    this.guideGroup.add(line);

    const el = document.createElement('div');
    el.className = 'measure-label' + (snapped ? ' snapped' : '');
    el.textContent = snapped ? 'alineado' : `${mm} mm`;
    const label = new CSS2DObject(el);
    label.position.copy(a).lerp(b, 0.5);
    this.guideGroup.add(label);
  }

  private clearGroup(g: THREE.Group): void {
    for (const child of [...g.children]) {
      if (child instanceof THREE.Line) child.geometry.dispose();
      g.remove(child);
    }
  }
  private clearGuides(): void { this.clearGroup(this.guideGroup); }
  private clearInfo(): void { this.clearGroup(this.infoGroup); }

  private addLine(group: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, color: number): void {
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([a, b]),
      new THREE.LineBasicMaterial({ color, depthTest: false }),
    );
    line.renderOrder = 999;
    group.add(line);
  }

  // Línea punteada y tenue: referencia de alineación poco invasiva (#6).
  private addDashedLine(group: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, color: number): void {
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([a, b]),
      new THREE.LineDashedMaterial({ color, dashSize: 14, gapSize: 9, transparent: true, opacity: 0.6, depthTest: false }),
    );
    line.computeLineDistances();
    line.renderOrder = 998;
    group.add(line);
  }

  private addLabel(group: THREE.Group, pos: THREE.Vector3, text: string, cls: string): void {
    const el = document.createElement('div');
    el.className = cls;
    el.textContent = text;
    const label = new CSS2DObject(el);
    label.position.copy(pos);
    group.add(label);
  }

  // Cotas fijas de la pieza seleccionada: ancho, alto, espesor y altura al piso.
  private drawSelectionInfo(): void {
    this.clearInfo();
    this.infoGroup.visible = true;
    if (!this.settings.selectionDims) return;
    const p = this.selectedPart; if (!p) return;
    const mesh = this.meshes.get(p.id); if (!mesh || !mesh.visible) return;
    mesh.updateMatrix();

    const W = p.width, H = p.height, T = p.thickness ?? p.material.thickness;
    const toW = (x: number, y: number, z: number) =>
      new THREE.Vector3(x, y, z).applyMatrix4(mesh.matrix);
    const bl = toW(-W / 2, -H / 2, T / 2), br = toW(W / 2, -H / 2, T / 2), tl = toW(-W / 2, H / 2, T / 2);

    this.addLine(this.infoGroup, bl, br, 0x4fc3f7);
    this.addLabel(this.infoGroup, bl.clone().lerp(br, 0.5), `${Math.round(W)} mm`, 'measure-label');
    this.addLine(this.infoGroup, bl, tl, 0x4fc3f7);
    this.addLabel(this.infoGroup, bl.clone().lerp(tl, 0.5), `${Math.round(H)} mm`, 'measure-label');
    this.addLabel(this.infoGroup, br, `e ${Math.round(T)} mm`, 'measure-label muted');
    this.drawFloorRef(this.infoGroup, mesh);
  }

  // Cota vertical hasta el piso (y = 0). Solo si la pieza está levantada.
  private drawFloorRef(group: THREE.Group, mesh: THREE.Mesh): void {
    const box = localBox(mesh);
    if (box.min.y < 0.5) return;
    const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
    const bottom = new THREE.Vector3(cx, box.min.y, cz);
    const floor = new THREE.Vector3(cx, 0, cz);
    this.addLine(group, bottom, floor, 0x57e389);
    this.addLabel(group, bottom.clone().lerp(floor, 0.5), `${Math.round(box.min.y)} mm`, 'measure-label dist');
  }

  // #3 Cotas generales del mueble (caja envolvente) en pills oscuros.
  private drawModelDims(): void {
    this.clearGroup(this.modelDimsGroup);
    this.modelDimsGroup.visible = this.showModelDims && !this.selectedId;
    const meshes = [...this.meshes.values()].filter((m) => m.visible);
    if (meshes.length === 0) return;
    const box = new THREE.Box3();
    for (const m of meshes) box.union(localBox(m));
    const { min, max } = box;
    const W = Math.round(max.x - min.x), H = Math.round(max.y - min.y), D = Math.round(max.z - min.z);

    const w1 = new THREE.Vector3(min.x, min.y, max.z), w2 = new THREE.Vector3(max.x, min.y, max.z);
    this.addLine(this.modelDimsGroup, w1, w2, 0xcfd4da);
    this.addLabel(this.modelDimsGroup, w1.clone().lerp(w2, 0.5), `${W}`, 'dim-label');

    const d1 = new THREE.Vector3(min.x, min.y, min.z), d2 = new THREE.Vector3(min.x, min.y, max.z);
    this.addLine(this.modelDimsGroup, d1, d2, 0xcfd4da);
    this.addLabel(this.modelDimsGroup, d1.clone().lerp(d2, 0.5), `${D}`, 'dim-label');

    const h1 = new THREE.Vector3(min.x, min.y, max.z), h2 = new THREE.Vector3(min.x, max.y, max.z);
    this.addLine(this.modelDimsGroup, h1, h2, 0xcfd4da);
    this.addLabel(this.modelDimsGroup, h1.clone().lerp(h2, 0.5), `${H}`, 'dim-label');
  }

  setShowModelDims(on: boolean): void {
    this.showModelDims = on;
    this.modelDimsGroup.visible = on && !this.selectedId;
  }

  private notifyChange(): void {
    if (this.settings.autoBanding) this.recomputeAllBanding();
    this.drawModelDims();
    const cb = this.onChange;
    if (cb) cb();
  }

  // Líneas guía cuando un borde se alinea (X/Y/Z) con el de otra pieza,
  // esté enfrente, por encima o por debajo.
  private drawAlignmentGuides(mesh: THREE.Mesh): void {
    const a = localBox(mesh);
    const others = [...this.meshes.values()].filter((m) => m !== mesh && m.visible).map(localBox);
    for (let axis = 0; axis < 3; axis++) {
      const aEdges = [a.min.getComponent(axis), (a.min.getComponent(axis) + a.max.getComponent(axis)) / 2, a.max.getComponent(axis)];
      let best: { coord: number; other: THREE.Box3 } | null = null;
      let bestD = 1.5;
      for (const b of others) {
        const bEdges = [b.min.getComponent(axis), (b.min.getComponent(axis) + b.max.getComponent(axis)) / 2, b.max.getComponent(axis)];
        for (const ae of aEdges) for (const be of bEdges) {
          const d = Math.abs(ae - be);
          if (d < bestD) { bestD = d; best = { coord: be, other: b }; }
        }
      }
      if (!best) continue;
      const j = (axis + 1) % 3, k = (axis + 2) % 3;
      const lo = Math.min(a.min.getComponent(j), best.other.min.getComponent(j));
      const hi = Math.max(a.max.getComponent(j), best.other.max.getComponent(j));
      const midK = (a.min.getComponent(k) + a.max.getComponent(k)) / 2;
      const p1 = new THREE.Vector3().setComponent(axis, best.coord).setComponent(j, lo).setComponent(k, midK);
      const p2 = new THREE.Vector3().setComponent(axis, best.coord).setComponent(j, hi).setComponent(k, midK);
      this.addDashedLine(this.guideGroup, p1, p2, 0x9fc8ff); // punteada y tenue
    }
  }

  private onResize(): void {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.labelRenderer.setSize(w, h);
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);
    this.orbit.update();
    this.updateGizmo();
    this.renderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
  };
}

export { HALF_PI };
