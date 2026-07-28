import { Furniture, Part, EdgeBanding } from './furniture';

export type CutItem = {
  label: string;
  width: number;       // mm
  height: number;      // mm
  thickness: number;   // mm
  material: string;
  textured: boolean;   // el material tiene veta
  grain: 'h' | 'v';    // sentido de la veta (h = a lo ancho, v = a lo alto)
  banding: EdgeBanding | null; // cantos (lados expuestos)
  qty: number;
  areaEach: number;    // m² por pieza
  areaTotal: number;   // m² acumulado
};

// Espesor efectivo de una pieza (override propio o el del material).
export function partThickness(p: Part): number {
  return p.thickness ?? p.material.thickness;
}

function bandingSig(b: EdgeBanding | undefined): string {
  return b ? `${+b.top}${+b.bottom}${+b.left}${+b.right}` : '0000';
}

// ── Despiece: agrupa por material + espesor + medidas + veta + cantos ─────
// Ordenado por espesor (asc) y luego por cantidad (desc).
export function cutList(f: Furniture): CutItem[] {
  const map = new Map<string, CutItem>();
  for (const p of f.parts) {
    const t = partThickness(p);
    const textured = !!p.material.map;
    const grain: 'h' | 'v' = p.grain ?? 'h';
    const grainKey = textured ? grain : '-';
    const key = `${p.material.id}|${t}|${p.width}x${p.height}|${grainKey}|${bandingSig(p.banding)}`;
    const areaEach = (p.width * p.height) / 1_000_000; // mm² → m²
    const existing = map.get(key);
    if (existing) {
      existing.qty += 1;
      existing.areaTotal += areaEach;
    } else {
      map.set(key, {
        label: p.label,
        width: p.width,
        height: p.height,
        thickness: t,
        material: p.material.name,
        textured,
        grain,
        banding: p.banding ?? null,
        qty: 1,
        areaEach,
        areaTotal: areaEach,
      });
    }
  }
  return [...map.values()].sort((a, b) => a.thickness - b.thickness || b.qty - a.qty);
}

// Cantidad total de tableros (piezas individuales).
export function partCount(parts: Part[]): number {
  return parts.length;
}
