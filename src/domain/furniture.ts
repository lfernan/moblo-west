// ── Modelo de dominio: la única fuente de verdad ──────────────────────────
// Tanto el render 3D como el despiece se derivan de estas estructuras.

export type Material = {
  id: string;
  name: string;        // "Roble", "Melamina blanca"…
  thickness: number;   // mm
  pricePerM2: number;  // $/m²
  color: string;       // hex (fallback / acabados lisos)
  map?: string;        // URL de la textura difusa (color)
  normal?: string;     // URL del normal map (relieve)
  tileMm?: number;     // tamaño real que representa un mosaico de la textura (mm)
  category?: string;   // categoría del acabado (Maderas, Piedra…, Colores)
};

export type Vec3 = [number, number, number];

export type Part = {
  id: string;
  label: string;       // "Lateral izquierdo"
  width: number;       // mm  (dimensión X local del tablero)
  height: number;      // mm  (dimensión Y local del tablero)
  material: Material;
  position: Vec3;      // centro de la pieza en el espacio del mueble (mm)
  rotation: Vec3;      // radianes
  cornerRadius?: number; // mm de redondeo de bordes (0 = aristas vivas)
  thickness?: number;    // mm: espesor propio (si falta, usa el del material)
  bend?: number;         // grados de curvatura a lo ancho (0 = recta)
  groove?: Groove;       // ranura/hendidura (vertical, sobre la cara)
  cuts?: EdgeCut[];      // (heredado) recortes cóncavos en los bordes
  contour?: Contour;     // contorno editable (esquinas + curvatura de bordes)
  grain?: 'h' | 'v';     // sentido de la veta: a lo ancho (h) o a lo alto (v)
  banding?: EdgeBanding; // cantos (lados con tapacanto, expuestos a la vista)
  hidden?: boolean;      // pieza oculta del render
  groupId?: string;      // grupo al que pertenece (para ocultar de a varias)
};

// Lados con canto (tapacanto) — expuestos a la vista.
export type EdgeBanding = { top: boolean; bottom: boolean; left: boolean; right: boolean };

// Contorno 2D editable de un tablero (en el plano ancho × alto).
// `pts` son los vértices (esquinas); `bulge[i]` es el desplazamiento perpendicular
// del punto medio del borde i (0 = recto, + hacia afuera, − hacia adentro).
export type Contour = {
  pts: { x: number; y: number }[];
  bulge: number[];
};

// Recorte curvo (cóncavo) sobre un borde de la pieza.
export type EdgeCut = {
  edge: 'top' | 'bottom' | 'left' | 'right';
  pos: number;    // 0..1 a lo largo del borde
  width: number;  // mm de ancho del recorte
  depth: number;  // mm de profundidad hacia adentro
};

// Grupo de piezas (carpeta del outliner) que se puede ocultar en bloque.
export type PartGroup = {
  id: string;
  name: string;
  hidden?: boolean;
};

// Ranura vertical en la cara de un tablero.
export type Groove = {
  depth: number;     // mm de profundidad
  width: number;     // mm de ancho del canal
  position: number;  // 0..1 a lo ancho de la pieza (0.5 = centrada)
};

// Espesores estándar de tableros (mm) para el control de la UI.
export const THICKNESSES = [3, 6, 9, 12, 15, 18, 25, 30];

export type Furniture = {
  name: string;
  width: number;       // medidas externas (mm)
  height: number;
  depth: number;
  parts: Part[];
  groups?: PartGroup[];
};

// ── Catálogo de materiales de ejemplo ─────────────────────────────────────
export const MATERIALS: Material[] = [
  { id: 'mel-blanca-18', name: 'Melamina blanca 18mm', thickness: 18, pricePerM2: 12000, color: '#f5f3ee' },
  { id: 'mel-roble-18',  name: 'Melamina roble 18mm',  thickness: 18, pricePerM2: 15000, color: '#c9a06a' },
  { id: 'mdf-15',        name: 'MDF crudo 15mm',        thickness: 15, pricePerM2: 9000,  color: '#d8b78a' },
];

let _idCounter = 0;
export const uid = (): string =>
  (globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${_idCounter++}`);

// Crea un tablero suelto (para "Agregar pieza" en el editor).
export function makePanel(width: number, height: number, mat: Material, position: Vec3): Part {
  return {
    id: uid(), label: 'Pieza', width, height, material: mat,
    position, rotation: [0, 0, 0], cornerRadius: 0,
  };
}
