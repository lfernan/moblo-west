# External Integrations

**Analysis Date:** 2026-06-30

## npm Packages

| Package | Version | Purpose |
|---------|---------|---------|
| `three` | ^0.170.0 | 3D scene graph, WebGL rendering, geometry, materials, cameras |
| `electron` | ^33.2.0 | Desktop shell — BrowserWindow, IPC, dialog, shell, Menu APIs |
| `electron-builder` | ^25.1.8 | Application packaging and Windows NSIS installer generation |
| `electron-vite` | ^2.3.0 | Unified dev/build pipeline for Electron's three processes |
| `vite` | ^5.4.11 | Asset bundling (transitive, used via electron-vite) |
| `typescript` | ^5.6.3 | Type checking and compilation |
| `@types/three` | ^0.170.0 | TypeScript type definitions for Three.js |

## External APIs or Services

None. This is a fully offline desktop application. No network requests, no cloud services, no analytics SDKs are referenced in the source code.

## IPC Channels (Electron Main ↔ Renderer)

Defined in `src/preload/index.ts` and handled in `src/main/index.ts`.

### Renderer → Main (invoke/handle)

| Channel | Direction | Description |
|---------|-----------|-------------|
| `project:save` | invoke | Save JSON to a path; shows save dialog if no path provided. Returns `{ ok, filePath }` |
| `project:saveAs` | invoke | Always shows save dialog, writes JSON. Returns `{ ok, filePath }` |
| `project:open` | invoke | Shows open dialog, reads `.moblo.json` file. Returns `{ ok, json, filePath }` |
| `report:pdf` | invoke | Renders HTML in hidden BrowserWindow, exports A4 PDF via `printToPDF`. Returns `{ ok, filePath }` |

### Main → Renderer (send/on)

| Channel | Direction | Description |
|---------|-----------|-------------|
| `project:loaded` | push | Fired when user opens a file from the native menu or recent list. Payload: `{ json, path }` |
| `menu` | push | Fired for menu actions: `'new'`, `'save'`, `'save-as'`, `'export-pdf'` |

### Context Bridge API (`window.api`)

Exposed at `src/preload/index.ts` via `contextBridge.exposeInMainWorld('api', ...)`.

```typescript
window.api.saveProject(json, path?)   → Promise<{ ok, filePath? }>
window.api.saveProjectAs(json)        → Promise<{ ok, filePath? }>
window.api.openProject()              → Promise<{ ok, json?, filePath? }>
window.api.exportPdf(html)            → Promise<{ ok, filePath? }>
window.api.onLoadProject(cb)          → void  // registers push listener
window.api.onMenu(cb)                 → void  // registers push listener
```

## File System Access

All file I/O is performed in the main process (`src/main/index.ts`) using Node.js `fs/promises`.

| Operation | API | File type |
|-----------|-----|-----------|
| Read project | `readFile(path, 'utf-8')` | `.moblo.json` (furniture JSON) |
| Write project | `writeFile(path, json, 'utf-8')` | `.moblo.json` |
| Write PDF | `writeFile(path, Buffer)` | `.pdf` (from `printToPDF`) |
| Read/write recents | `readFile` / `writeFile` | `recent-projects.json` in `app.getPath('userData')` |

**Recent projects persistence:** stored at `{userData}/recent-projects.json`; keeps up to 8 paths.

## PDF Export

Uses Electron's built-in `BrowserWindow.webContents.printToPDF`:
- Creates a hidden `BrowserWindow`, loads HTML via `data:` URL
- Exports A4, portrait, 0.4-inch margins, background printing enabled
- Opens the saved PDF file with the OS default viewer via `shell.openPath`

## Three.js Usage

Three.js is the sole rendering dependency (`src/renderer/`):
- Used for 3D parametric furniture modeling (`src/renderer/editor.ts`)
- No additional Three.js add-ons or loaders detected beyond the core package
- Textures/maps referenced via local URLs defined in finish catalog (`src/renderer/finishes.ts`)

## Electron Native APIs Used

| API | Usage |
|-----|-------|
| `BrowserWindow` | Main app window + hidden PDF render window |
| `ipcMain` / `ipcRenderer` / `contextBridge` | Secure renderer↔main communication |
| `dialog` | Native open/save file dialogs |
| `shell.openPath` | Open exported PDF with OS default app |
| `Menu` / `MenuItemConstructorOptions` | Native application menu with recent files submenu |
| `app.getPath('userData')` | Persistent storage for recent projects list |
| `fs/promises` (`readFile`, `writeFile`) | Project and recents file I/O |

---

*Integration audit: 2026-06-30*
