// main.js : fenetre de l'application. Elle demarre le moteur integre (helper.js) puis affiche la page.
const { app, BrowserWindow, shell, dialog, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { demarrer, PORT, DOSSIER, DOSS_3D, DOSS_LASER } = require('./helper');

const webDir = path.join(__dirname, 'web');
let fenetre = null;

function arreterAncienne() {
  return new Promise((ok) => {
    const r = http.get({ host: '127.0.0.1', port: PORT, path: '/stop', timeout: 1500 }, () => setTimeout(ok, 900));
    r.on('error', ok);
    r.on('timeout', () => { r.destroy(); ok(); });
  });
}

async function lancerServeur() {
  try {
    await demarrer({ webDir });
  } catch (e) {
    if (e && e.code === 'EADDRINUSE') {
      await arreterAncienne();
      await demarrer({ webDir });
    } else {
      throw e;
    }
  }
}

/* Tout fichier telecharge depuis la page est range tout seul, sans fenetre de choix :
   Telechargements / Maquettes / Decoupe laser (DXF, SVG, G-code laser) ou Impression 3D (le reste). */
function classerLesTelechargements(win) {
  win.webContents.session.on('will-download', (event, item) => {
    const nom = path.basename(item.getFilename());
    const laser = /[.](dxf|svg)$/i.test(nom) || /^(laser_|decoupe_laser)/i.test(nom);
    const dossier = laser ? DOSS_LASER : DOSS_3D;
    fs.mkdirSync(dossier, { recursive: true });
    item.setSavePath(path.join(dossier, nom));
  });
}

function creerFenetre() {
  fenetre = new BrowserWindow({
    width: 1360, height: 920, minWidth: 900, minHeight: 600,
    title: 'Maquettes de site',
    backgroundColor: '#ffffff',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  classerLesTelechargements(fenetre);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { role: 'editMenu' },
    { label: 'Affichage', submenu: [{ role: 'reload' }, { role: 'togglefullscreen' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { role: 'toggleDevTools' }] },
    { label: 'Dossiers', submenu: [
      { label: 'Ouvrir le dossier Maquettes', click: () => shell.openPath(DOSSIER) },
      { label: 'Ouvrir le dossier Impression 3D', click: () => shell.openPath(DOSS_3D) },
      { label: 'Ouvrir le dossier Découpe laser', click: () => shell.openPath(DOSS_LASER) },
    ] },
  ]));
  fenetre.loadURL('http://127.0.0.1:' + PORT + '/');
  fenetre.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  fenetre.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('http://127.0.0.1:' + PORT)) {
      e.preventDefault();
      if (/^https?:/.test(url)) shell.openExternal(url);
    }
  });
  fenetre.on('closed', () => { fenetre = null; });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (fenetre) { if (fenetre.isMinimized()) fenetre.restore(); fenetre.focus(); }
  });
  app.whenReady().then(async () => {
    try {
      await lancerServeur();
      creerFenetre();
    } catch (e) {
      dialog.showErrorBox('Maquettes de site', `Impossible de demarrer le moteur integre : ${e && e.message ? e.message : e}`);
      app.quit();
    }
  });
  app.on('window-all-closed', () => app.quit());
  app.on('activate', () => { if (!fenetre) creerFenetre(); });
}
