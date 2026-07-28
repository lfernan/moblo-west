# Coding Conventions

**Analysis Date:** 2026-06-30

## TypeScript Usage

**Strict Mode:** Enabled via `tsconfig.json` — `strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true`.

**Target:** ES2022, module resolution: `bundler` (electron-vite).

**Type Definitions:**
- Domain types use `type` (not `interface`): `Material`, `Part`, `Furniture`, `Vec3`, `CutItem`, `Groove`, `EdgeCut`, `EdgeBanding`, `Contour`, `PartGroup`.
- Tuple types used for 3D vectors: `type Vec3 = [number, number, number]`.
- Optional fields on types use `?` suffix with inline JSDoc comments on the same line.
- Union literal types used for constrained strings: `grain?: 'h' | 'v'`, `edge: 'top' | 'bottom' | 'left' | 'right'`.
- `export const` for constants and `export function` for named functions — no default exports in domain layer.
- Classes used only in the renderer layer (`Editor` class in `src/renderer/editor.ts`).

**Enums:** Not used. String literal unions preferred instead.

## Naming Conventions

**Files:** `kebab-case` (e.g., `cabinet.ts`, `cutlist.ts`, `finishes.ts`).

**Types/Interfaces:** `PascalCase` (`Material`, `Part`, `CutItem`, `EdgeBanding`).

**Functions:** `camelCase` (`makeCabinet`, `makeShelf`, `makeFurniture`, `cutList`, `partThickness`, `bandingSig`).

**Factory functions:** Prefixed with `make` (`makeCabinet`, `makeShelf`, `makeFurniture`, `makePanel`).

**Constants:** `SCREAMING_SNAKE_CASE` for module-level constants (`HALF_PI`, `SNAP`, `MEASURE_RANGE`, `THICKNESSES`, `MATERIALS`, `FINISH_CATEGORIES`).

**Private class fields:** `camelCase` without underscore prefix (TypeScript `private` keyword used instead).

**Local variables:** `camelCase`, short names acceptable in tight scopes (`t` for thickness, `w/h/d` for dimensions, `p` for part).

## Module Organization

**Import order:** External packages first (`three`), then internal domain imports (`../domain/furniture`).

**Exports:** Named exports only — no default exports observed. All public API is exported inline at declaration.

**Barrel files:** Not used; consumers import directly from specific module files.

**Path aliases:** None configured — relative paths used (`../domain/furniture`).

## Code Style

**Formatting:** No Prettier or ESLint config present. Style is manually consistent.

**Indentation:** 2 spaces.

**Semicolons:** Used throughout.

**Trailing commas:** Used in multi-line object/array literals.

**String quotes:** Single quotes for string literals.

**Arrow functions:** Used for simple helpers and factory wrappers (`const uid`, `const tex`, `const plain`).

**Section dividers:** ASCII art dividers used to separate logical sections within files:
```typescript
// ── Section Title ─────────────────────────────────────────────────────────
```

**Inline comments:** Used heavily on type fields to annotate units (mm, $/m², radianes) and semantics.

## Error Handling

No try/catch or error boundary patterns observed in domain or renderer source files reviewed. The `uid()` function uses a nullish-coalescing fallback for environments without `crypto.randomUUID`:
```typescript
export const uid = (): string =>
  (globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${_idCounter++}`);
```

## Comment Patterns

- Spanish-language comments throughout (project language is Spanish).
- Section header dividers with `// ──` prefix for visual grouping.
- Inline field comments after type declarations with units and examples.
- Block comments explain coordinate conventions and parametric intent (e.g., axis conventions in `cabinet.ts`).
- No JSDoc/TSDoc annotations — plain `//` comments only.

## Constants and Magic Values

- Domain magic numbers extracted to named constants at module top (`HALF_PI`, `SNAP`, `THICKNESSES`).
- Units always in millimetres (mm) at domain layer; conversion to m² done explicitly in `cutlist.ts` with comment.

## Class Design (Renderer Layer)

`Editor` class in `src/renderer/editor.ts`:
- All fields declared as `private`.
- Uses `!` non-null assertion for fields initialized in setup methods rather than constructor.
- Settings collected in a single `private settings` object literal for grouped feature flags.
- Three.js objects stored as class fields; Maps used for id-to-mesh lookup (`meshes: Map<string, THREE.Mesh>`).
