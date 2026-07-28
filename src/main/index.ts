import { app, BrowserWindow, ipcMain, dialog, shell, Menu } from 'electron';
import { writeFile, readFile } from 'fs/promises';
import { join } from 'path';

let mainWindow: BrowserWindow | null = null;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 940,
    minHeight: 600,
    backgroundColor: '#1e2024',
    title: 'Moblo West',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
    },
  });

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL']);
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }
  mainWindow.on('closed', () => { mainWindow = null; });
}

// ── Archivos recientes ─────────────────────────────────────────────────────
const recentsFile = (): string => join(app.getPath('userData'), 'recent-projects.json');

async function getRecents(): Promise<string[]> {
  try { return JSON.parse(await readFile(recentsFile(), 'utf-8')) as string[]; }
  catch { return []; }
}

async function addRecent(file: string): Promise<void> {
  const list = await getRecents();
  const next = [file, ...list.filter((f) => f !== file)].slice(0, 8);
  await writeFile(recentsFile(), JSON.stringify(next), 'utf-8');
  await buildMenu();
}

// ── Abrir proyecto (desde menú / recientes) ────────────────────────────────
async function openPath(file: string): Promise<void> {
  try {
    const json = await readFile(file, 'utf-8');
    mainWindow?.webContents.send('project:loaded', { json, path: file });
    await addRecent(file);
  } catch (e) {
    if (mainWindow) dialog.showErrorBox('No se pudo abrir el proyecto', String(e));
  }
}

async function openFromDialog(): Promise<void> {
  if (!mainWindow) return;
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Abrir proyecto',
    properties: ['openFile'],
    filters: [{ name: 'Proyecto Moblo West', extensions: ['json'] }],
  });
  if (canceled || !filePaths[0]) return;
  await openPath(filePaths[0]);
}

// ── Menú de aplicación ──────────────────────────────────────────────────────
async function buildMenu(): Promise<void> {
  const recents = await getRecents();
  const send = (action: string) => () => mainWindow?.webContents.send('menu', action);

  const recentSubmenu: Electron.MenuItemConstructorOptions[] = recents.length
    ? recents.map((f) => ({ label: f, click: () => openPath(f) }))
    : [{ label: '(sin proyectos recientes)', enabled: false }];

  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'Archivo',
      submenu: [
        { label: 'Nuevo', accelerator: 'CmdOrCtrl+N', click: send('new') },
        { label: 'Abrir…', accelerator: 'CmdOrCtrl+O', click: () => openFromDialog() },
        { label: 'Abrir reciente', submenu: recentSubmenu },
        { type: 'separator' },
        { label: 'Guardar', accelerator: 'CmdOrCtrl+S', click: send('save') },
        { label: 'Guardar como…', accelerator: 'CmdOrCtrl+Shift+S', click: send('save-as') },
        { label: 'Exportar despiece a PDF', accelerator: 'CmdOrCtrl+P', click: send('export-pdf') },
        { type: 'separator' },
        { role: 'quit', label: 'Salir' },
      ],
    },
    {
      label: 'Ver',
      submenu: [
        { role: 'reload', label: 'Recargar' },
        { role: 'toggleDevTools', label: 'Herramientas de desarrollo' },
        { type: 'separator' },
        { role: 'resetZoom', label: 'Zoom normal' },
        { role: 'zoomIn', label: 'Acercar' },
        { role: 'zoomOut', label: 'Alejar' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Pantalla completa' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ── IPC ─────────────────────────────────────────────────────────────────────
async function saveDialog(): Promise<string | null> {
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'Guardar proyecto',
    defaultPath: 'mueble.moblo.json',
    filters: [{ name: 'Proyecto Moblo West', extensions: ['json'] }],
  });
  return canceled || !filePath ? null : filePath;
}

// Guardar: escribe directo si ya hay ruta; si no, pide una (como "guardar como").
ipcMain.handle('project:save', async (_evt, json: string, path?: string) => {
  const target = path || (await saveDialog());
  if (!target) return { ok: false };
  await writeFile(target, json, 'utf-8');
  await addRecent(target);
  return { ok: true, filePath: target };
});

// Guardar como: siempre pide ruta nueva.
ipcMain.handle('project:saveAs', async (_evt, json: string) => {
  const target = await saveDialog();
  if (!target) return { ok: false };
  await writeFile(target, json, 'utf-8');
  await addRecent(target);
  return { ok: true, filePath: target };
});

ipcMain.handle('project:open', async () => {
  if (!mainWindow) return { ok: false };
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Abrir proyecto',
    properties: ['openFile'],
    filters: [{ name: 'Proyecto Moblo West', extensions: ['json'] }],
  });
  if (canceled || filePaths.length === 0) return { ok: false };
  const json = await readFile(filePaths[0], 'utf-8');
  await addRecent(filePaths[0]);
  return { ok: true, json, filePath: filePaths[0] };
});

// Renderiza el HTML del reporte en una ventana oculta y lo exporta a PDF.
ipcMain.handle('report:pdf', async (_evt, html: string) => {
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'Exportar despiece',
    defaultPath: 'despiece.pdf',
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (canceled || !filePath) return { ok: false };

  const hidden = new BrowserWindow({ show: false, webPreferences: { sandbox: false } });
  try {
    await hidden.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    const pdf = await hidden.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 },
    });
    await writeFile(filePath, pdf);
  } finally {
    hidden.destroy();
  }
  shell.openPath(filePath);
  return { ok: true, filePath };
});

app.whenReady().then(async () => {
  createWindow();
  await buildMenu();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
