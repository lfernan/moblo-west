# Architecture

**Analysis Date:** 2026-06-30

## System Overview

```text
┌──────────────────────────────────────────────────────────────────┐
│                        Main Process                              │
│  `src/main/index.ts`                                             │
│  - BrowserWindow lifecycle                                       │
│  - Native file I/O (fs/promises)                                 │
│  - Application menu + recent projects                            │
│  - PDF export via hidden BrowserWindow + printToPDF              │
└──────────────┬───────────────────────────────────────────────────┘
               │  IPC (ipcMain.handle / webContents.send)
               │  Channels: project:save, project:saveAs,
               │            project:open, report:pdf,
               │            project:loaded (push), menu (push)
               ▼
┌──────────────────────────────────────────────────────────────────┐
│                       Preload Script                             │
│  `src/preload/index.ts`                                          │
│  - contextBridge.exposeInMainWorld('api', ...)                   │
│  - Wraps ipcRenderer.invoke calls as typed async functions       │
│  - Exports Api type consumed by renderer                         │
└──────────────┬───────────────────────────────────────────────────┘
               │  window.api (typed bridge)
               ▼
┌──────────────────────────────────────────────────────────────────┐
│                      Renderer Process                            │
│  `src/renderer/index.html` → `src/renderer/main.ts`             │
│                                                                  │
│  ┌─────────────────────┐   ┌───────────────────────────────┐    │
│  │  UI Shell (main.ts) │   │  Editor (editor.ts)           │    │
│  │  - DOM event wiring │──▶│  - THREE.js scene             │    │
│  │  - Panel controls   │◀──│  - Part mesh management       │    │
│  │  - Outliner/cutlist │   │  - Gizmo / interaction        │    │
│  │  - Project I/O      │   │  - Undo stack                 │    │
│  └─────────────────────┘   └───────────────────────────────┘    │
│            │                           │                         │
│            ▼                           ▼                         │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │                 Domain Layer                            │    │
│  │  `src/domain/furniture.ts`  – entity types + factories  │    │
│  │  `src/domain/cabinet.ts`    – parametric cabinet gen.   │    │
│  │  `src/domain/cutlist.ts`    – cut-list derivation       │    │
│  └─────────────────────────────────────────────────────────┘    │
└──────────────────────────────────────────────────────────────────┘
```

## Component Responsibilities

| Component | Responsibility | File |
|-----------|----------------|------|
| Main process | Window creation, file I/O, native dialogs, PDF export, app menu | `src/main/index.ts` |
| Preload | Typed IPC bridge exposed as `window.api` | `src/preload/index.ts` |
| UI shell | DOM wiring, panel controls, project load/save dispatch, cut-list refresh | `src/renderer/main.ts` |
| Editor | THREE.js scene, mesh lifecycle, selection, gizmos, undo, auto-banding, snap | `src/renderer/editor.ts` |
| Viewport re-export | Thin re-export shim (historical artifact) | `src/renderer/viewport.ts` |
| Finishes catalogue | Material/texture catalogue + category list | `src/renderer/finishes.ts` |
| Furniture types | Domain entity definitions (`Furniture`, `Part`, `Material`, etc.) | `src/domain/furniture.ts` |
| Cabinet generator | Parametric box (5 boards) + shelf factory functions | `src/domain/cabinet.ts` |
| Cut-list engine | Groups parts by material/thickness/size/grain/banding, sorts output | `src/domain/cutlist.ts` |

## Pattern Overview

**Overall:** Layered Electron app with a thin preload bridge, a flat-DOM renderer shell, and a domain-pure model.

**Key Characteristics:**
- Domain types (`Furniture`, `Part`, `Material`) are plain TypeScript objects — no ORM, no observables.
- `Editor` holds all mutable renderer state; the UI shell calls methods on it and reacts to callbacks (`onChange`, `onSelect`, `onMeasureChange`, `onContourChange`).
- Undo is implemented via JSON snapshots of `Furniture` stored in `Editor.undoStack` (max 60 entries).
- The domain layer has zero dependencies on THREE.js or Electron — it can be unit-tested in Node.

## Layers

**Main process:**
- Purpose: OS integration — file system, native dialogs, PDF rendering, app menu, recent-files list
- Location: `src/main/index.ts`
- Contains: Electron API calls, `ipcMain.handle` handlers, `app` lifecycle hooks
- Depends on: Node.js `fs/promises`, Electron
- Used by: Preload (IPC channel names)

**Preload:**
- Purpose: Expose a safe, typed API surface to the renderer without granting it Node access
- Location: `src/preload/index.ts`
- Contains: `contextBridge.exposeInMainWorld` call, `Api` type export
- Depends on: Electron `contextBridge`, `ipcRenderer`
- Used by: `src/renderer/main.ts` via `window.api`

**Renderer — UI shell:**
- Purpose: Wire DOM events to `Editor` methods; handle project I/O via `window.api`; refresh cut-list and outliner
- Location: `src/renderer/main.ts`
- Contains: DOM element refs, event listeners, `reportHtml()` PDF generator, project state (`currentPath`)
- Depends on: `Editor`, domain types, `cutList()`, `window.api`
- Used by: nothing (top of the renderer call graph)

**Renderer — Editor:**
- Purpose: Manage the THREE.js 3D scene; own the parts array and mesh Map; expose an imperative API for every mutation
- Location: `src/renderer/editor.ts`
- Contains: `Editor` class (~1900 lines), geometry builders, gizmo, snap/align, contour editor, measurement tool
- Depends on: THREE.js, domain types (`furniture.ts`), `makePanel`, `uid`
- Used by: `src/renderer/main.ts`

**Domain:**
- Purpose: Define entities and derive data (cut list, parametric geometry)
- Location: `src/domain/`
- Contains: Type definitions, factory functions, cut-list algorithm
- Depends on: nothing (pure TypeScript)
- Used by: `Editor`, `main.ts`, `cutlist.ts`

## Data Flow

### Save project

1. User clicks "Guardar" → `main.ts` calls `editor.getFurniture()` → returns plain `Furniture` object
2. `JSON.stringify(furniture)` → `window.api.saveProject(json, currentPath)` (`src/renderer/main.ts:453`)
3. Preload forwards to `ipcMain.handle('project:save')` (`src/main/index.ts:118`)
4. Main process writes file with `fs/promises.writeFile`, updates recent list, rebuilds menu

### Open project (from menu / recent)

1. Main process reads file → `mainWindow.webContents.send('project:loaded', { json, path })` (`src/main/index.ts:49`)
2. Preload `onLoadProject` listener fires → `main.ts` handler parses JSON, calls `normalizeFinishes()`, then `editor.load(furniture)` (`src/renderer/main.ts:478`)
3. `Editor.load()` disposes existing meshes, rebuilds all `THREE.Mesh` objects from parts array

### PDF export

1. `reportHtml()` in `main.ts` derives HTML from `editor.getFurniture()` + `cutList()`
2. `window.api.exportPdf(html)` → IPC → `src/main/index.ts:149`
3. Main spawns hidden `BrowserWindow`, loads HTML as data URL, calls `printToPDF`, writes file, opens it with `shell.openPath`

### Part mutation cycle

1. UI control fires DOM event → calls `editor.setSelected*()` method
2. Editor updates `Part` in `this.parts[]`, calls `rebuildMesh(p)` (disposes old geometry, builds new)
3. Editor fires `this.onChange?.()` → `main.ts` calls `refreshCutList()` and `renderOutliner()`

## Key Abstractions

**`Furniture`:**
- Purpose: Root serialization unit; the single source of truth persisted to JSON
- Examples: `src/domain/furniture.ts:74`
- Pattern: Plain data object; `Editor.getFurniture()` constructs it on demand from internal arrays

**`Part`:**
- Purpose: One board with position/rotation/material/shape properties
- Examples: `src/domain/furniture.ts:18`
- Pattern: Value object; mutated in place inside `Editor.parts[]`; THREE.js `Mesh` is a derived representation keyed by `Part.id`

**`Editor` class:**
- Purpose: Façade over all 3D state; all mutations go through its public methods
- Examples: `src/renderer/editor.ts:35`
- Pattern: Single large class with private THREE.js state; public API is ~30 methods consumed by `main.ts`

**`CutItem`:**
- Purpose: A deduplicated cut-list line (groups identical parts)
- Examples: `src/domain/cutlist.ts:4`
- Pattern: Derived read-only value; never stored — recomputed from `Furniture` on every `onChange`

## Entry Points

**Electron main:**
- Location: `src/main/index.ts`
- Triggers: `app.whenReady()` → `createWindow()` → `buildMenu()`

**Renderer HTML:**
- Location: `src/renderer/index.html`
- Triggers: loads `./main.ts` as ES module entry point

**Renderer logic:**
- Location: `src/renderer/main.ts`
- Responsibilities: instantiates `Editor`, wires all DOM events, subscribes to `window.api` push events, calls `newProject()` on startup

## Architectural Constraints

- **Threading:** Single renderer process; THREE.js runs on the main thread in the renderer. No web workers.
- **Global state:** `currentPath` in `main.ts` (module-level `let`); `mainWindow` in `src/main/index.ts`; `Editor` instance in `main.ts` (module-level `const`)
- **Circular imports:** None detected. Domain ← Editor ← main.ts is strictly one-directional.
- **Sandbox:** `webPreferences.sandbox = false` required so the preload can use `ipcRenderer`

## Anti-Patterns

### `viewport.ts` is a dead shim
**What happens:** `src/renderer/viewport.ts` re-exports `Editor` from `editor.ts` with a comment saying the viewport evolved into the full editor.
**Why it's wrong:** It adds an indirection layer with no purpose; any import via `viewport.ts` obscures the real source.
**Do this instead:** Import `Editor` directly from `src/renderer/editor.ts`.

### `Editor` class is a 1900-line monolith
**What happens:** `src/renderer/editor.ts` contains geometry builders, gizmo logic, snap/align, contour editor, measurement tool, undo, and outliner helpers all in one class.
**Why it's wrong:** High cognitive load; hard to test individual subsystems.
**Do this instead:** Extract subsystems into collaborator classes (e.g., `GizmoController`, `ContourEditor`, `MeasureTool`) injected into `Editor`.

## Error Handling

**Strategy:** Minimal. Main process catches file-read errors in `openPath()` and shows `dialog.showErrorBox`. Renderer has no global error boundary.

**Patterns:**
- `try/catch` around `readFile` in main process (`src/main/index.ts:32`, `src/main/index.ts:46`)
- IPC handlers return `{ ok: boolean; filePath?: string }` — callers in `main.ts` check `res.ok` before acting
- Renderer-side errors silently fall through (no `window.onerror` handler observed)

## Cross-Cutting Concerns

**Logging:** `console.log` only (e.g., `main.ts:470` logs PDF export path). No structured logger.
**Validation:** None at domain level. UI inputs use HTML `min`/`step` attributes; `Editor` clamps geometry values inline (e.g., groove width clamped to `W - 1`).
**Authentication:** Not applicable — local desktop app, no network auth.

---

*Architecture analysis: 2026-06-30*
