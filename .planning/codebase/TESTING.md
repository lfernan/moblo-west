# Testing Patterns

**Analysis Date:** 2026-06-30

## Test Framework

**Runner:** None configured.

**Assertion Library:** None.

**Config files:** No `jest.config.*`, `vitest.config.*`, or equivalent found.

**Run Commands:**
```bash
# No test script defined in package.json
```

`package.json` scripts:
```json
"dev":       "electron-vite dev",
"build":     "electron-vite build",
"preview":   "electron-vite preview",
"typecheck": "tsc --noEmit -p tsconfig.json",
"dist":      "electron-vite build && electron-builder",
"dist:win":  "electron-vite build && electron-builder --win"
```

The only static verification available is `typecheck` (TypeScript compiler in no-emit mode).

## Test Files Found

None. A recursive search for `*.test.ts`, `*.spec.ts`, `*.test.js`, `*.spec.js` returned no results.

## Coverage

**Unit tests:** 0% — no test files exist.

**Integration tests:** None.

**E2E tests:** None.

## What Is NOT Tested

Every part of the codebase is untested at runtime. High-value areas with no coverage:

- `src/domain/furniture.ts` — `uid()`, `makePanel()`, `MATERIALS` catalogue.
- `src/domain/cabinet.ts` — `makeCabinet()`, `makeShelf()`, `makeFurniture()` (parametric geometry logic).
- `src/domain/cutlist.ts` — `cutList()` grouping/deduplication logic, `partThickness()`, `bandingSig()` key generation.
- `src/renderer/editor.ts` — `Editor` class (Three.js renderer; harder to unit-test but snap/collision logic is pure enough to extract).
- `src/renderer/finishes.ts` — material catalogue construction.

## Risk Assessment

The domain layer (`src/domain/`) contains pure functions with no I/O or DOM dependencies. These are ideal candidates for unit tests:

| Function | Risk Without Tests |
|---|---|
| `cutList()` in `src/domain/cutlist.ts` | Grouping key bugs silently produce wrong cut quantities |
| `makeCabinet()` in `src/domain/cabinet.ts` | Geometry offsets could be wrong for any non-standard thickness |
| `partThickness()` in `src/domain/cutlist.ts` | Override logic could regress |
| `uid()` in `src/domain/furniture.ts` | Fallback branch never verified |

## Recommendations

To add testing with minimal configuration overhead:

1. Add `vitest` as a dev dependency (compatible with the existing Vite/electron-vite setup).
2. Create test files co-located with domain modules: `src/domain/cutlist.test.ts`, `src/domain/cabinet.test.ts`.
3. Add a `"test": "vitest run"` script to `package.json`.

No mocking infrastructure is needed for the domain layer — all functions are pure or accept injected dependencies.
