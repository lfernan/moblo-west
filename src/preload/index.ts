import { contextBridge, ipcRenderer } from 'electron';

// Puente seguro renderer ↔ main. El renderer no toca Node directamente.
const api = {
  saveProject: (json: string, path?: string | null): Promise<{ ok: boolean; filePath?: string }> =>
    ipcRenderer.invoke('project:save', json, path ?? undefined),
  saveProjectAs: (json: string): Promise<{ ok: boolean; filePath?: string }> =>
    ipcRenderer.invoke('project:saveAs', json),
  openProject: (): Promise<{ ok: boolean; json?: string; filePath?: string }> =>
    ipcRenderer.invoke('project:open'),
  exportPdf: (html: string): Promise<{ ok: boolean; filePath?: string }> =>
    ipcRenderer.invoke('report:pdf', html),
  // Proyecto abierto desde el menú / recientes (lo empuja el proceso principal).
  onLoadProject: (cb: (json: string, path: string) => void): void => {
    ipcRenderer.on('project:loaded', (_e, p: { json: string; path: string }) => cb(p.json, p.path));
  },
  // Acciones del menú: 'new' | 'save' | 'export-pdf'.
  onMenu: (cb: (action: string) => void): void => {
    ipcRenderer.on('menu', (_e, action: string) => cb(action));
  },
};

contextBridge.exposeInMainWorld('api', api);

export type Api = typeof api;
