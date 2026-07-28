# Technology Stack

**Analysis Date:** 2026-06-30

## Languages

**Primary:**
- TypeScript 5.6.3 — all source code in `src/`

**Target:**
- ES2022 — `tsconfig.json` compiler target
- DOM + DOM.Iterable libs included for renderer process

## Runtime

**Environment:**
- Electron 33.2.0 — desktop application host (Chromium renderer + Node.js main)

**Package Manager:**
- npm (lockfile: `package-lock.json` expected; no alternative manager config found)

## Frameworks

**Core:**
- Electron 33.2.0 — multi-process desktop shell (`src/main/`, `src/preload/`, `src/renderer/`)
- Three.js 0.170.0 — 3D rendering in the renderer process (`src/renderer/`)

**Build/Dev:**
- electron-vite 2.3.0 — unified Vite-based build for all three Electron processes
- Vite 5.4.11 — underlying bundler (via electron-vite)
- Rollup — bundler used internally by Vite; entry points configured in `electron.vite.config.ts`

## Type System

- Strict TypeScript (`"strict": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`)
- Module resolution: `"bundler"` mode
- `@types/three` 0.170.0 for Three.js type definitions

## Key Dependencies

**Runtime:**
- `three` ^0.170.0 — 3D scene, geometry, materials, camera, renderer

**Dev / Build:**
- `electron` ^33.2.0 — desktop shell
- `electron-builder` ^25.1.8 — packaging and NSIS installer for Windows
- `electron-vite` ^2.3.0 — dev server + build pipeline
- `vite` ^5.4.11 — asset bundling
- `typescript` ^5.6.3 — compiler

## Build Configuration

- Config file: `electron.vite.config.ts`
- Main entry: `src/main/index.ts` → `out/main/index.js`
- Preload entry: `src/preload/index.ts` → `out/preload/index.js`
- Renderer root: `src/renderer/` with `index.html` as entry
- Distribution output: `release/` directory
- Windows packaging: NSIS installer via `electron-builder`

## Scripts

```bash
npm run dev        # electron-vite dev server with hot reload
npm run build      # electron-vite production build
npm run typecheck  # tsc --noEmit type check
npm run dist       # build + electron-builder package
npm run dist:win   # build + electron-builder --win (NSIS installer)
```

## Platform Requirements

**Development:** Node.js (version not pinned; no `.nvmrc` or `.node-version` detected)

**Production target:** Windows (NSIS installer); app ID `com.moblowest.app`

---

*Stack analysis: 2026-06-30*
