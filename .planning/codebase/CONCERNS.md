# Codebase Concerns

**Analysis Date:** 2026-06-30

---

## Security

**`sandbox: false` on both windows:**
- Files: `src/main/index.ts:16`, `src/main/index.ts:157`
- The main `BrowserWindow` and the hidden PDF-export window both set `webPreferences: { sandbox: false }`. The hidden window loads user-generated HTML via a `data:` URL. With sandbox disabled, a malicious project file could craft HTML that exploits the renderer process. Set `sandbox: true` and audit what Node access is actually needed.

**No input validation on IPC handlers:**
- Files: `src/main/index.ts:118` (`project:save`), `src/main/index.ts:143` (`project:open`)
- `project:save` accepts any string and writes it to any path returned by the dialog without content checks. `project:open` reads a file and forwards the raw string to the renderer, where it is immediately `JSON.parse`d and cast with `as Furniture` (no schema validation). A corrupted or hand-crafted file can crash the renderer or silently produce undefined behavior.

**IPC listener accumulation in preload:**
- Files: `src/preload/index.ts:14`, `src/preload/index.ts:18`
- `onLoadProject` and `onMenu` call `ipcRenderer.on(...)` every time they are invoked. If a caller registers multiple times (e.g., during hot-reload in dev), listeners pile up and fire multiple times per event. Use `ipcRenderer.removeAllListeners` before re-registering, or switch to `ipcRenderer.once` where appropriate.

---

## Missing Error Handling

**Uncaught `JSON.parse` throws on project load:**
- Files: `src/renderer/main.ts:464`, `src/renderer/main.ts:479`
- Both `openProject()` and the `onLoadProject` callback do `JSON.parse(res.json) as Furniture` with no try/catch. A malformed `.json` file throws an unhandled exception, crashing the renderer silently from the user's perspective. Wrap in try/catch and show a user-facing error.

**PDF export via `data:` URL is length-limited:**
- Files: `src/main/index.ts:159`
- `hidden.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))` is subject to OS/Chromium URL length limits (typically 2 MB). A project with many parts and verbose inline CSS will silently truncate. Use `loadURL` with a `FileProtocol` or write a temp file instead.

---

## Data Loss Risk

**No unsaved-changes guard:**
- Files: `src/renderer/main.ts:448-451`
- `newProject()` resets `currentPath = null` and loads an empty furniture model immediately. There is no dirty-state flag and no confirmation dialog. Pressing Ctrl+N or clicking Archivo → Nuevo while working destroys unsaved work without warning.

**Quit with no save prompt:**
- Files: `src/main/index.ts:181-183`
- The `window-all-closed` handler calls `app.quit()` directly. There is no `before-quit` or `close` event listener that checks for unsaved changes and prompts the user.

---

## Architecture / Code Quality

**`Editor` class is 1918 lines — God class:**
- Files: `src/renderer/editor.ts`
- One class handles: Three.js scene setup, lighting, shadows, geometry construction (5 different geometry builders), texture loading, snap logic, collision detection, undo history, contour editing, measure tool, label rendering, group management, and UI callbacks. This makes the file extremely difficult to navigate, test, or extend. Natural split points: a `SceneSetup` module, a `GeometryBuilder`, a `SnapController`, an `UndoStack`, and a `MeasureTool`.

**`viewport.ts` is a dead re-export:**
- Files: `src/renderer/viewport.ts`
- The entire file is `export { Editor } from './editor'`. The comment says "El viewport evolucionó a un editor interactivo completo." This file adds no value and misleads the reader into thinking there is a separate viewport abstraction. Either delete it or turn it into a real module boundary.

**`MATERIALS` catalog in `furniture.ts` is dead code:**
- Files: `src/domain/furniture.ts:84-88`
- The exported `MATERIALS` array (3 entries with real `pricePerM2` values) is never imported anywhere. The actual finish catalog is `FINISHES` in `src/renderer/finishes.ts`, where every `pricePerM2` is hardcoded to `0`. The domain model has a `pricePerM2` field that is structurally present but functionally inert.

**`cabinet.ts` generators are unused:**
- Files: `src/domain/cabinet.ts`
- `makeCabinet`, `makeShelf`, and `makeFurniture` are exported but never imported in any renderer or entry point. This is either a feature placeholder or leftover from a previous prototype. If placeholder, mark clearly; if dead, remove to reduce confusion.

**`cutList` uses first-occurrence label for grouped items:**
- Files: `src/domain/cutlist.ts:43`
- When multiple parts share the same dimensions, material, and banding, they are grouped into one `CutItem`. The label shown in the report is the label of the first occurrence only — subsequent matches are silently merged under it. A user with "Lateral izq." and "Lateral der." of identical size will see one row labeled "Lateral izq." with qty 2. This is likely unintentional and confusing.

**`main.ts` renderer is 493 lines of inline DOM glue:**
- Files: `src/renderer/main.ts`
- All UI event wiring, outliner rendering, finish gallery, PDF report generation, and project serialization live in a single flat module with no abstraction layer. The `reportHtml()` function (lines 381-443) inlines a full HTML document as a template string, which is fragile and untestable.

---

## Performance

**`recomputeAllBanding` is O(n²) on every change:**
- Files: `src/renderer/editor.ts:1449-1451`, `src/renderer/editor.ts:1866-1867`
- `notifyChange()` calls `recomputeAllBanding()` which iterates every part and for each part calls `computeBanding()`, which iterates every other mesh (4 edge probes × n meshes). This fires on every drag frame, label edit, visibility toggle, and snap event. With 30+ parts the synchronous cost accumulates on the render thread.

**Undo stack serializes the entire scene to JSON on every snapshot:**
- Files: `src/renderer/editor.ts:285-290`
- `snapshot()` does `JSON.stringify(getFurniture())` synchronously. With a large furniture model (many contour points, many parts), this blocks the main thread. The stack is capped at 60 entries but each entry can be large. Consider structural sharing or diff-based undo.

**Collision detection reruns on every highlight:**
- Files: `src/renderer/editor.ts:601`, `src/renderer/editor.ts:631-638`
- `applyHighlight()` calls `this.intersects(mesh)`, which iterates all meshes with `localBox` (which triggers `updateMatrix` and `computeBoundingBox` if needed) on every call. `applyHighlight` is called during every drag frame. Cache the collision result per drag frame.

**`drawModelDims` rebuilds Three.js objects on every `notifyChange`:**
- Files: `src/renderer/editor.ts:1838-1859`
- `notifyChange` calls `drawModelDims()` which clears and recreates Line objects and CSS2DObject labels every time any property changes. Prefer updating existing objects or throttling redraws.

---

## Missing Functionality / Stubs

**`pricePerM2` is always 0 — cost estimation is non-functional:**
- Files: `src/renderer/finishes.ts:46`, `src/domain/furniture.ts:85-88`
- The `Material` type has a `pricePerM2` field and `CutItem` computes `areaEach`/`areaTotal`, but the PDF report does not include cost totals. The `MATERIALS` catalog has real prices but is unused. Cost estimation is structurally scaffolded but not wired.

**`makeCabinet` / parametric cabinet generator is not exposed in the UI:**
- Files: `src/domain/cabinet.ts`
- The generator exists and produces a valid 5-panel cabinet, but there is no menu item, button, or dialog to invoke it from the editor. Users must build cabinets manually piece by piece.

**Cut editor (`addCut` / `updateLastCut` / `clearCuts`) has no UI panel:**
- Files: `src/renderer/editor.ts:1284-1311`
- The `Editor` class exposes `addCut()`, `updateLastCut()`, and `clearCuts()` as public methods, but `src/renderer/main.ts` has no event listeners wired to them and no corresponding HTML controls. Edge cuts exist as a domain feature but are inaccessible from the UI.

---

## Dependency Risks

**Electron 33 + three.js 0.170 are both recent but unpinned (caret ranges):**
- Files: `package.json:16-26`
- All dependencies use `^` (semver caret). A minor version bump in `three` (which has broken changes between minor versions historically) or `electron` could silently break the build. Pin exact versions in production builds or use a lockfile check in CI.

**No CI configuration:**
- Files: project root
- There is no `.github/workflows/`, no `Makefile`, and no test runner config. The only quality check is `npm run typecheck` (tsc --noEmit). Regressions are only caught manually.

**No tests:**
- The domain modules (`cabinet.ts`, `cutlist.ts`, `furniture.ts`) contain pure functions that are straightforward to unit test (e.g., `cutList`, `makeCabinet`, `partThickness`). There are zero test files in the project. Any refactor of geometry or grouping logic is unguarded.

---

## Scalability Limits

**Scene size is unbounded:**
- The `parts` array in `Editor` grows without limit. Each additional part adds a `THREE.Mesh`, an `EdgesGeometry` child, and participates in O(n) snap, O(n) collision, and O(n) banding scans. Informal testing suggests noticeable slowdowns above 60-80 parts (single-room fit-out scenarios).

**Undo stack memory with contour-heavy projects:**
- Each `snapshot()` serializes `Part.contour.pts` arrays, which can have many vertices after subdivisions. A project with 20 contoured parts taking 60 snapshots could hold 1200 serialized contour arrays in memory simultaneously.

**Recent projects list grows without pruning old paths:**
- Files: `src/main/index.ts:37-42`
- `addRecent` caps the list at 8 entries, which is fine. However, there is no check that stored paths still exist when building the recent menu. Clicking a stale entry silently calls `openPath` which will `dialog.showErrorBox` — not catastrophic, but the menu shows dead entries.

---

*Concerns audit: 2026-06-30*
