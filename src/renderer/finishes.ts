import { Material } from '../domain/furniture';

// Texturas CC0 de Poly Haven (descargadas en src/renderer/textures).
// Vite las importa y devuelve la URL final (sirve en dev y en el build).
import fineDiff from './textures/fine_grained_wood_diff.jpg';
import fineNor from './textures/fine_grained_wood_nor.jpg';
import oakDiff from './textures/oak_veneer_01_diff.jpg';
import oakNor from './textures/oak_veneer_01_nor.jpg';
import darkDiff from './textures/dark_wood_diff.jpg';
import darkNor from './textures/dark_wood_nor.jpg';
import roseDiff from './textures/rosewood_veneer1_diff.jpg';
import roseNor from './textures/rosewood_veneer1_nor.jpg';
import natDiff from './textures/wood_table_001_diff.jpg';
import natNor from './textures/wood_table_001_nor.jpg';
import plyDiff from './textures/plywood_diff.jpg';
import plyNor from './textures/plywood_nor.jpg';
import osbDiff from './textures/oriented_strand_board_diff.jpg';
import osbNor from './textures/oriented_strand_board_nor.jpg';
import synDiff from './textures/synthetic_wood_diff.jpg';
import synNor from './textures/synthetic_wood_nor.jpg';
import kitDiff from './textures/kitchen_wood_diff.jpg';
import kitNor from './textures/kitchen_wood_nor.jpg';
import lamDiff from './textures/laminate_floor_02_diff.jpg';
import lamNor from './textures/laminate_floor_02_nor.jpg';
import plkDiff from './textures/plank_flooring_03_diff.jpg';
import plkNor from './textures/plank_flooring_03_nor.jpg';
import cabDiff from './textures/wood_cabinet_worn_long_diff.jpg';
import cabNor from './textures/wood_cabinet_worn_long_nor.jpg';
import marbleDiff from './textures/marble_01_diff.jpg';
import marbleNor from './textures/marble_01_nor.jpg';
import graniteDiff from './textures/granite_tile_diff.jpg';
import graniteNor from './textures/granite_tile_nor.jpg';
import concDiff from './textures/concrete_floor_02_diff.jpg';
import concNor from './textures/concrete_floor_02_nor.jpg';
import concBrDiff from './textures/brushed_concrete_diff.jpg';
import concBrNor from './textures/brushed_concrete_nor.jpg';

// Categorías al estilo de las melamineras (Egger, Masisa): Maderas,
// Piedra y materiales, Colores lisos (unicolores).
export const FINISH_CATEGORIES = ['Maderas', 'Piedra y materiales', 'Colores lisos'];

// tileMm = cuántos mm reales abarca un mosaico de la textura (escala de la veta).
const tex = (
  id: string, name: string, category: string, color: string,
  map: string, normal: string, tileMm: number,
): Material => ({ id, name, category, thickness: 18, pricePerM2: 0, color, map, normal, tileMm });

const plain = (id: string, name: string, color: string): Material =>
  ({ id, name, category: 'Colores lisos', thickness: 18, pricePerM2: 0, color });

// ── Acabados disponibles ──────────────────────────────────────────────────
export const FINISHES: Material[] = [
  // Maderas
  tex('fine-wood', 'Madera clara', 'Maderas', '#d8b88a', fineDiff, fineNor, 600),
  tex('oak', 'Roble veneer', 'Maderas', '#c79a5e', oakDiff, oakNor, 500),
  tex('natural', 'Madera natural', 'Maderas', '#b8895a', natDiff, natNor, 700),
  tex('kitchen', 'Roble cocina', 'Maderas', '#b98f5c', kitDiff, kitNor, 600),
  tex('cabinet', 'Roble cálido', 'Maderas', '#a9763f', cabDiff, cabNor, 700),
  tex('plank', 'Tablón natural', 'Maderas', '#bb9266', plkDiff, plkNor, 800),
  tex('laminate', 'Símil madera', 'Maderas', '#bfa178', synDiff, synNor, 500),
  tex('laminate2', 'Piso laminado', 'Maderas', '#c2a274', lamDiff, lamNor, 700),
  tex('dark-wood', 'Nogal oscuro', 'Maderas', '#5b3d28', darkDiff, darkNor, 500),
  tex('rosewood', 'Palo de rosa', 'Maderas', '#7a3b2e', roseDiff, roseNor, 500),
  tex('plywood', 'Multilaminado', 'Maderas', '#c9a878', plyDiff, plyNor, 450),
  tex('osb', 'Aglomerado OSB', 'Maderas', '#c9a673', osbDiff, osbNor, 600),
  // Piedra y materiales
  tex('marble', 'Mármol blanco', 'Piedra y materiales', '#e9e7e2', marbleDiff, marbleNor, 900),
  tex('granite', 'Granito', 'Piedra y materiales', '#8a8a86', graniteDiff, graniteNor, 600),
  tex('concrete', 'Cemento', 'Piedra y materiales', '#9a9893', concDiff, concNor, 1000),
  tex('concrete-brushed', 'Cemento alisado', 'Piedra y materiales', '#a6a49e', concBrDiff, concBrNor, 1200),
  // Colores lisos (unicolores)
  plain('white', 'Blanco', '#f2efe9'),
  plain('cream', 'Blanco hueso', '#e8e1d2'),
  plain('sand', 'Arena', '#cbb68f'),
  plain('beige', 'Beige', '#bda886'),
  plain('taupe', 'Topo', '#8f8475'),
  plain('grey-l', 'Gris claro', '#b7bcc2'),
  plain('grey', 'Gris grafito', '#6f747b'),
  plain('anthracite', 'Antracita', '#3b3f45'),
  plain('black', 'Negro', '#23262b'),
  plain('petrol', 'Azul petróleo', '#2f5d63'),
  plain('navy', 'Azul noche', '#2a3a55'),
  plain('green', 'Verde inglés', '#3d5444'),
  plain('bordo', 'Bordó', '#5e2b2f'),
  plain('terracotta', 'Terracota', '#a5613f'),
];
