# Moblo West

Diseñador paramétrico de muebles 3D con despiece automático y cálculo de costos.
App de escritorio (Windows) hecha con **Electron + Vite + TypeScript + Three.js**.

> Proyecto propio. No deriva de código, assets ni marca de Moblo 3D.

## Arquitectura

```
src/
  domain/        Modelo de dominio puro (sin 3D, testeable)
    furniture.ts   Tipos: Material, Part, Furniture + catálogo de materiales
    cabinet.ts     Generador paramétrico (makeCabinet → 5 tableros)
    cutlist.ts     Despiece agrupado + costo de material
  main/          Proceso principal de Electron (ventana, guardar/abrir)
  preload/       Puente seguro IPC (contextBridge)
  renderer/      UI
    viewport.ts    Modelo de dominio → escena Three.js
    main.ts        Conecta inputs ↔ modelo ↔ render ↔ despiece
    index.html / style.css
```

La idea central: **el modelo de dominio es la única fuente de verdad**. El
render 3D y la lista de cortes son derivaciones. Cambiás una medida → ambos se
recalculan.

## Desarrollo

```bash
npm install
npm run dev          # arranca con hot-reload
npm run typecheck    # chequeo de tipos
npm run dist:win     # genera instalador .exe (NSIS)
```

## Próximos pasos sugeridos

- [ ] Repisas y divisiones internas (ya hay `makeShelf` en cabinet.ts)
- [ ] Puertas y cajones
- [ ] Optimizador de corte (bin-packing sobre placas de 2.60×1.83 m)
- [ ] Exportar despiece a PDF / planos 2D acotados
- [ ] Editar costo y stock de materiales desde la UI
