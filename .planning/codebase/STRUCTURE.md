# Codebase Structure

**Analysis Date:** 2026-06-30

## Directory Layout

```
Moblo West/
├── src/
│   ├── main/
│   │   └── index.ts          # Electron main process entry point
│   ├── preload/
│   │   └── index.ts          # contextBridge IPC bridge + Api type export
│   ├── renderer/
│   │   ├── index.html        # Shell HTML — single-page app container
│   │   ├── main.ts           # Renderer entry: DOM wiring, project I/O, UI shell
│   │   ├── editor.ts         # Editor class — THREE.js scene + all 3D logic (~1900 lines)
│   │   ├── viewport.ts       # Shim: re-exports Editor (legacy name, not used by main.ts)
│   │   ├── finishes.ts       # Material/texture catalogue + FINISH_CATEGORIES constant
│   │   ├── style.css         # Global stylesheet
│   │   ├── env.d.ts          # Ambient type declarations for the renderer environment
│   │   └── textures/         # Diffuse + normal map JPEGs for all finish materials
│   └── domain/
│       ├── furniture.ts      # Entity types (Furniture, Part, Material, …) + factory helpers
│       ├── cabinet.ts        # Parametric cabinet/shelf generator (makeCabinet, makeShelf)
│       └── cutlist.ts        # Cut-list derivation (cutList, partThickness, partCount)
├── out/                      # Build output (electron-vite); not committed
├── electron.vite.config.ts   # Build config: main / preload / renderer entry points
├── package.json
├── tsconfig.json
└── README.md
```

## Directory Purposes

**`src/main/`:**
- Purpose: Electron main process — OS integration only
- Contains: `BrowserWindow` creation, `ipcMain` handlers, native dialogs, file I/O, PDF export, app menu, recent-files persistence
- Key files: `src/main/index.ts`

**`src/preload/`:**
- Purpose: Sandboxed bridge between main and renderer
- Contains: `contextBridge` API definition; `Api` type exported for renderer consumption
- Key files: `src/preload/index.ts`

**`src/renderer/`:**
- Purpose: All UI and 3D rendering logic running in the Chromium renderer process
- Contains: HTML shell, DOM event wiring, THREE.js editor, finish catalogue, styles, textures
- Key files: `src/renderer/main.ts`, `src/renderer/editor.ts`

**`src/renderer/textures/`:**
- Purpose: Static texture assets bundled with the app
- Contains: Pairs of `*_diff.jpg` (color/albedo) and `*_nor.jpg` (normal map) for each finish material
- Generated: No — hand-curated assets

**`src/domain/`:**
- Purpose: Pure TypeScript domain model — no Electron, no THREE.js dependencies
- Contains: Entity type definitions, parametric generators, cut-list algorithm
- Key files: `src/domain/furniture.ts`

**`out/`:**
- Purpose: Compiled output produced by `electron-vite build`
- Generated: Yes
- Committed: No

## Key File Locations

**Entry Points:**
- `src/main/index.ts`: Electron main process; `app.whenReady()` bootstraps the window
- `src/renderer/index.html`: HTML shell; loads `./main.ts` as `<script type="module">`
- `src/renderer/main.ts`: Renderer logic entry; instantiates `Editor`, wires DOM, calls `newProject()`
- `src/preload/index.ts`: Bridge script; run in preload context before renderer

**Configuration:**
- `electron.vite.config.ts`: Build configuration for all three Electron contexts
- `tsconfig.json`: TypeScript compiler options
- `package.json`: Dependencies and npm scripts

**Core Logic:**
- `src/renderer/editor.ts`: All 3D state — THREE.js scene, mesh lifecycle, gizmos, undo, snap, contour editor, measurement tool
- `src/domain/furniture.ts`: Canonical entity types; all serializable project data is expressed in these types
- `src/domain/cutlist.ts`: `cutList(furniture)` — the only function that derives the cut-list report

**Finishes:**
- `src/renderer/finishes.ts`: `FINISHES: Material[]` array and `FINISH_CATEGORIES: string[]` — source of truth for all selectable materials

## Naming Conventions

**Files:**
- Entry points: `index.ts` / `index.html`
- Named modules: camelCase (e.g., `editor.ts`, `finishes.ts`, `cutlist.ts`, `cabinet.ts`)
- Texture assets: `<name>_diff.jpg` / `<name>_nor.jpg`

**Directories:**
- Process directories match Electron convention: `main/`, `preload/`, `renderer/`
- Domain logic isolated in `domain/`

## Module Boundaries

| From | May import | Must NOT import |
|------|-----------|----------------|
| `src/domain/*` | Other `domain/` modules, TypeScript stdlib | THREE.js, Electron, renderer, DOM |
| `src/preload/index.ts` | Electron (`contextBridge`, `ipcRenderer`) | THREE.js, domain, renderer |
| `src/renderer/*` | `domain/`, THREE.js, other renderer modules, `window.api` | Electron directly, Node.js |
| `src/main/index.ts` | Electron, Node.js `fs`/`path` | THREE.js, renderer, domain |

## Where to Add New Code

**New domain entity or type:**
- Definition: `src/domain/furniture.ts` — add the type alongside existing types
- Factory: add a `make*` function in the same file or in `src/domain/cabinet.ts` if it generates a multi-part assembly

**New cut-list derived field:**
- Logic: `src/domain/cutlist.ts` — extend `CutItem` type and update the `cutList()` function
- UI: update the `<table id="cutlist">` in `src/renderer/index.html` and `refreshCutList()` in `src/renderer/main.ts`

**New Editor interaction / tool:**
- Implementation: `src/renderer/editor.ts` — add private state fields and public methods; expose a callback (`on*`) if the UI needs to react
- UI wiring: `src/renderer/main.ts` — subscribe to the callback and wire DOM events

**New finish material:**
- Asset: add `*_diff.jpg` + `*_nor.jpg` to `src/renderer/textures/`
- Catalogue entry: add a `Material` object to the `FINISHES` array in `src/renderer/finishes.ts`

**New IPC channel:**
- Main handler: add `ipcMain.handle('channel:name', ...)` in `src/main/index.ts`
- Preload: add the wrapper function to the `api` object in `src/preload/index.ts` and update the `Api` type
- Renderer: call `window.api.newFunction()` from `src/renderer/main.ts`

**New parametric furniture template:**
- Add an exported function to `src/domain/cabinet.ts` following the `makeCabinet` / `makeShelf` pattern
- Wire a UI trigger in `src/renderer/main.ts`

## Special Directories

**`out/`:**
- Purpose: Electron-vite build artifacts (compiled JS for main, preload, renderer)
- Generated: Yes — by `npm run build`
- Committed: No

**`src/renderer/textures/`:**
- Purpose: Bundled texture assets referenced by URL strings in `finishes.ts`
- Generated: No
- Committed: Yes

---

*Structure analysis: 2026-06-30*
