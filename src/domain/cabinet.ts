import { Material, Part, Furniture, Vec3, uid } from './furniture';

const HALF_PI = Math.PI / 2;

function part(
  label: string, width: number, height: number,
  material: Material, position: Vec3, rotation: Vec3
): Part {
  return { id: uid(), label, width, height, material, position, rotation };
}

// ── Generador paramétrico de un módulo-caja básico ────────────────────────
// Convención de ejes: X = ancho, Y = alto, Z = profundidad. Origen en una
// esquina inferior; el render centra el mueble después.
//
// Genera 5 tableros: 2 laterales, piso, techo y fondo.
export function makeCabinet(w: number, h: number, d: number, mat: Material): Part[] {
  const t = mat.thickness;
  return [
    // Laterales: ocupan todo el alto y profundidad; rotados para quedar verticales sobre el plano YZ.
    part('Lateral izq.', d, h, mat, [t / 2, h / 2, d / 2], [0, HALF_PI, 0]),
    part('Lateral der.', d, h, mat, [w - t / 2, h / 2, d / 2], [0, HALF_PI, 0]),
    // Piso y techo: horizontales (plano XZ), entre los laterales.
    part('Piso',  w - 2 * t, d, mat, [w / 2, t / 2, d / 2], [HALF_PI, 0, 0]),
    part('Techo', w - 2 * t, d, mat, [w / 2, h - t / 2, d / 2], [HALF_PI, 0, 0]),
    // Fondo: vertical contra la cara trasera (plano XY).
    part('Fondo', w - 2 * t, h - 2 * t, mat, [w / 2, h / 2, t / 2], [0, 0, 0]),
  ];
}

// Agrega una repisa interna a una altura dada (mm desde el piso).
export function makeShelf(w: number, d: number, atHeight: number, mat: Material): Part {
  const t = mat.thickness;
  return part('Repisa', w - 2 * t, d - t, mat, [w / 2, atHeight, (d) / 2], [HALF_PI, 0, 0]);
}

export function makeFurniture(name: string, w: number, h: number, d: number, mat: Material): Furniture {
  return { name, width: w, height: h, depth: d, parts: makeCabinet(w, h, d, mat) };
}
