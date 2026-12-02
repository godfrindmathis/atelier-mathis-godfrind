// helper.js : moteur integre a l'application (equivalent de aide_locale.py, sans Python).
// Il sert la page, recoit les STL, lance CuraEngine, enregistre les fichiers et ouvre les logiciels.
// Tous les fichiers sont ranges dans : Telechargements / Maquettes / (Impression 3D ou Decoupe laser).
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, spawn, execFile } = require('child_process');
const { URL } = require('url');

const VERSION = 6;
const PORT = 5005;
const GUIL = String.fromCharCode(34);
const BS = String.fromCharCode(92);
const NL = String.fromCharCode(10);

let TELECHARGEMENTS = path.join(os.homedir(), 'Downloads');
try { TELECHARGEMENTS = require('electron').app.getPath('downloads') || TELECHARGEMENTS; } catch (e) { /* hors Electron : dossier par defaut */ }
const DOSSIER = path.join(TELECHARGEMENTS, 'Maquettes');
const DOSS_3D = path.join(DOSSIER, 'Impression 3D');
const DOSS_LASER = path.join(DOSSIER, 'Découpe laser');
const SYSTEME = { darwin: 'Darwin', win32: 'Windows', linux: 'Linux' }[process.platform] || process.platform;

const APPS = {
  cura: ['UltiMaker Cura', 'Ultimaker Cura', 'Cura'],
  fusion: ['Autodesk Fusion', 'Autodesk Fusion 360', 'Fusion 360', 'Fusion'],
  falcon: ['Falcon Design Space', 'FalconDesignSpace', 'Falcon'],
  lightburn: ['LightBurn'],
  inkscape: ['Inkscape'],
  illustrator: ['Adobe Illustrator', 'Adobe Illustrator 2026', 'Adobe Illustrator 2025', 'Adobe Illustrator 2024'],
};
const WIN_APPS = {
  cura: ['C:/Program Files/*Cura*/*Cura*.exe'],
  falcon: ['C:/Program Files/Falcon Design Space/*.exe', 'C:/Program Files (x86)/Falcon Design Space/*.exe', 'C:/Program Files/Creality*/Falcon*/*.exe'],
  lightburn: ['C:/Program Files/LightBurn/LightBurn.exe'],
  inkscape: ['C:/Program Files/Inkscape/bin/inkscape.exe'],
  illustrator: ['C:/Program Files/Adobe/Adobe Illustrator*/Support Files/Contents/Windows/Illustrator.exe'],
};
const BASE = {
  roofing_layer_count: 1, flooring_layer_count: 1, top_layers: 4, bottom_layers: 4,
  wall_line_count: 2, support_z_seam_away_from_model: 1, support_z_seam_min_distance: 1.0,
  lightning_infill_support_angle: 40, scarf_joint_seam_end_height_ratio: 0, reset_flow_duration: 2.0,
};

const nomSur = (n) => (String(n || '').replace(/[^A-Za-z0-9_-]/g, '') || 'maquette');
const existe = (p) => { try { fs.accessSync(p); return true; } catch (e) { return false; } };
const creer = (d) => { fs.mkdirSync(d, { recursive: true }); return d; };

/* un segment du chemin peut contenir des * (sans majuscules ni accents a gerer) */
function correspond(motif, nom) {
  const morceaux = motif.toLowerCase().split('*');
  const n = nom.toLowerCase();
  if (morceaux.length === 1) return n === morceaux[0];
  if (!n.startsWith(morceaux[0])) return false;
  let pos = morceaux[0].length;
  for (let i = 1; i < morceaux.length - 1; i++) {
    const k = n.indexOf(morceaux[i], pos);
    if (k < 0) return false;
    pos = k + morceaux[i].length;
  }
  const fin = morceaux[morceaux.length - 1];
  return n.length - fin.length >= pos && n.endsWith(fin);
}
function glob(modele) {
  const parts = modele.split(BS).join('/').split('/');
  let bases = [parts[0] === '' ? '/' : parts[0] + '/'];
  for (let i = 1; i < parts.length; i++) {
    const seg = parts[i], next = [];
    for (const b of bases) {
      if (!seg.includes('*')) { const c = path.join(b, seg); if (existe(c)) next.push(c); continue; }
      let liste = [];
      try { liste = fs.readdirSync(b); } catch (e) { continue; }
      liste.filter((n) => correspond(seg, n)).forEach((n) => next.push(path.join(b, n)));
    }
    bases = next;
  }
  return bases;
}
function trouverFichier(dossier, nom, profondeur) {
  if (profondeur < 0) return null;
  let liste = [];
  try { liste = fs.readdirSync(dossier, { withFileTypes: true }); } catch (e) { return null; }
  for (const d of liste) if (d.isFile() && d.name === nom) return path.join(dossier, d.name);
  for (const d of liste) if (d.isDirectory()) { const r = trouverFichier(path.join(dossier, d.name), nom, profondeur - 1); if (r) return r; }
  return null;
}

/* CuraEngine : d'abord celui embarque dans l'application, puis celui de Cura installe */
function trouverCura() {
  const candidats = [];
  if (process.env.CURA_ENGINE) candidats.push(process.env.CURA_ENGINE);
  const res = process.resourcesPath;
  if (res) candidats.push(path.join(res, 'cura', process.platform === 'win32' ? 'CuraEngine.exe' : 'CuraEngine'));
  if (process.platform === 'darwin') {
    glob('/Applications/*Cura*.app').concat(glob(path.join(os.homedir(), 'Applications/*Cura*.app'))).forEach((a) => {
      candidats.push(path.join(a, 'Contents/Resources/CuraEngine'), path.join(a, 'Contents/MacOS/CuraEngine'));
    });
  } else if (process.platform === 'win32') {
    glob('C:/Program Files/*Cura*').concat(glob('C:/Program Files (x86)/*Cura*')).forEach((d) => candidats.push(path.join(d, 'CuraEngine.exe')));
  } else {
    candidats.push('/usr/bin/CuraEngine', '/usr/share/cura/CuraEngine', '/opt/cura/CuraEngine');
  }
  for (const moteur of candidats) {
    if (!existe(moteur)) continue;
    let racine = path.dirname(moteur);
    if (process.platform === 'darwin' && path.basename(racine) === 'MacOS') racine = path.join(path.dirname(racine), 'Resources');
    const defs = trouverFichier(racine, 'fdmprinter.def.json', 6), ext = trouverFichier(racine, 'fdmextruder.def.json', 6);
    if (defs && ext) return { moteur, defs: path.dirname(defs), ext: path.dirname(ext) };
  }
  return null;
}
function valeurParDefaut(dossierDefs, cle) {
  const racine = JSON.parse(fs.readFileSync(path.join(dossierDefs, 'fdmprinter.def.json'), 'utf8'));
  const pile = [racine.settings || {}];
  while (pile.length) {
    const noeud = pile.pop();
    for (const [k, v] of Object.entries(noeud)) {
      if (k === cle && v && typeof v === 'object' && 'default_value' in v) return v.default_value;
      if (v && typeof v === 'object' && v.children) pile.push(v.children);
    }
  }
  return null;
}
const texte = (v) => (typeof v === 'boolean' ? (v ? 'true' : 'false') : String(v));

function analyserGcode(chemin) {
  let xmin = 1e9, ymin = 1e9, xmax = -1e9, ymax = -1e9, duree = null, entete = null, relatif = false, prec = 0, net = 0;
  const lignes = fs.readFileSync(chemin, 'utf8').split(NL);
  for (const l of lignes) {
    if (l.startsWith(';TIME:')) { const t = parseInt(parseFloat(l.slice(6).trim())); if (!isNaN(t)) duree = t; }
    else if (l.startsWith(';Filament used:')) { const m = l.match(/([0-9.]+) *m/); if (m) entete = parseFloat(m[1]); }
    else if (l.startsWith('M83')) relatif = true;
    else if (l.startsWith('M82')) relatif = false;
    else if (l.startsWith('G92')) { const m = l.match(/ E(-?[0-9.]+)/); if (m) prec = parseFloat(m[1]); }
    else if (l.startsWith('G0') || l.startsWith('G1')) {
      const mx = l.match(/ X(-?[0-9.]+)/), my = l.match(/ Y(-?[0-9.]+)/);
      if (mx && my) { const x = parseFloat(mx[1]), y = parseFloat(my[1]); xmin = Math.min(xmin, x); xmax = Math.max(xmax, x); ymin = Math.min(ymin, y); ymax = Math.max(ymax, y); }
      const me = l.match(/ E(-?[0-9.]+)/);
      if (me) { const e = parseFloat(me[1]); const d = relatif ? e : e - prec; if (!relatif) prec = e; net += d; }
    }
  }
  const calcule = Math.max(net, 0) / 1000;
  const fil = entete !== null && entete > 0 ? entete : calcule;
  return { etendue: { xmin, xmax, ymin, ymax }, duree, filament: Math.round(fil * 1e4) / 1e4, source: entete && entete > 0 ? 'entete' : 'calcule' };
}

function trancher(nom, p) {
  return new Promise((resolve) => {
    const cura = trouverCura();
    if (!cura) return resolve({ ok: false, code: 'pas_de_cura', message: `CuraEngine introuvable. Installe UltiMaker Cura (5.x) : l'application le detecte automatiquement.` });
    creer(DOSS_3D);
    const stl = path.join(DOSS_3D, nom + '.stl'), sortie = path.join(DOSS_3D, nom + '.gcode');
    const reglages = Object.assign({}, BASE, {
      machine_width: p.bx, machine_depth: p.by, machine_height: p.bz, machine_center_is_zero: false, machine_heated_bed: true,
      machine_nozzle_size: p.buse, material_diameter: p.filament, layer_height: p.couche, infill_sparse_density: p.remplissage,
      material_print_temperature: p.t_buse, material_bed_temperature: p.t_lit, adhesion_type: p.adhesion, support_enable: false,
      center_object: true, mesh_position_x: 0, mesh_position_y: 0,
    });
    const ajoutes = [];
    const essai = (n) => {
      if (n >= 25) return resolve({ ok: false, code: 'boucle', message: 'Trop de reglages manquants.' });
      const definition = { version: 2, name: 'Maquette', inherits: 'fdmprinter', metadata: { visible: false, author: 'maquettes', manufacturer: 'maquettes', file_formats: 'text/x-gcode' }, overrides: {} };
      for (const [k, v] of Object.entries(reglages)) definition.overrides[k] = { default_value: v };
      const def = path.join(os.tmpdir(), 'machine_maquette.def.json');
      fs.writeFileSync(def, JSON.stringify(definition));
      const args = ['slice', '-d', cura.defs + path.delimiter + cura.ext, '-j', def, '-e0', '-j', path.join(cura.ext, 'fdmextruder.def.json')];
      for (const [k, v] of Object.entries(reglages)) args.push('-s', k + '=' + texte(v));
      args.push('-l', stl, '-o', sortie);
      execFile(cura.moteur, args, { timeout: 900000, maxBuffer: 1 << 28 }, (err, out, errTxt) => {
        const journal = (out || '') + (errTxt || '');
        const manque = journal.match(/no value given: *([A-Za-z0-9_]+)/);
        if (manque && !(manque[1] in reglages)) {
          const val = valeurParDefaut(cura.defs, manque[1]);
          if (val === null || typeof val === 'object') return resolve({ ok: false, code: 'reglage_manquant', message: `CuraEngine exige le reglage ${manque[1]} que je ne sais pas remplir.`, journal: journal.slice(-1500) });
          reglages[manque[1]] = val; ajoutes.push(manque[1]); return essai(n + 1);
        }
        if (err && err.killed) return resolve({ ok: false, code: 'delai', message: 'Le tranchage a depasse 15 minutes.' });
        if (!err && existe(sortie) && fs.statSync(sortie).size > 1000) {
          const a = analyserGcode(sortie), e = a.etendue;
          const hors = e.xmin < -0.5 || e.ymin < -0.5 || e.xmax > p.bx + 0.5 || e.ymax > p.by + 0.5;
          return resolve({ ok: true, fichier: sortie, nom: nom + '.gcode', duree_s: a.duree, filament_m: a.filament, filament_source: a.source, etendue: e, hors_plateau: hors, reglages_ajoutes: ajoutes });
        }
        resolve({ ok: false, code: 'echec', message: `CuraEngine a echoue (code ${err ? err.code : '?'}).`, journal: journal.slice(-1500) });
      });
    };
    essai(0);
  });
}

function ouvrir(chemin, app) {
  if (process.platform === 'darwin') {
    for (const nom of APPS[app] || []) {
      const r = spawnSync('open', ['-a', nom, chemin]);
      if (r.status === 0) return nom;
    }
    spawn('open', [chemin], { detached: true, stdio: 'ignore' }).unref();
    return 'programme par defaut';
  }
  if (process.platform === 'win32') {
    for (const modele of WIN_APPS[app] || []) {
      for (const exe of glob(modele)) { spawn(exe, [chemin], { detached: true, stdio: 'ignore' }).unref(); return exe; }
    }
    spawn('cmd', ['/c', 'start', GUIL + GUIL, GUIL + chemin + GUIL], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
    return 'programme par defaut';
  }
  spawn('xdg-open', [chemin], { detached: true, stdio: 'ignore' }).unref();
  return 'programme par defaut';
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

function creerServeur(opts) {
  const webDir = opts.webDir;
  creer(DOSSIER); creer(DOSS_3D); creer(DOSS_LASER);
  const lire = (req) => new Promise((ok) => { const b = []; req.on('data', (c) => b.push(c)); req.on('end', () => ok(Buffer.concat(b))); });
  const json = (res, obj, code) => { res.writeHead(code || 200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
  const dossierDe = (sub) => (sub === 'laser' ? DOSS_LASER : (sub === '3d' ? DOSS_3D : DOSSIER));
  return http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    const u = new URL(req.url, 'http://127.0.0.1:' + PORT), q = u.searchParams, route = u.pathname;
    try {
      if (route === '/ping') { const c = trouverCura(); return json(res, { ok: true, laser: true, version: VERSION, systeme: SYSTEME, dossier: DOSSIER, dossier3d: DOSS_3D, dossierlaser: DOSS_LASER, cura: !!c, moteur: c ? c.moteur : null }); }
      if (route === '/stl' && req.method === 'POST') {
        const nom = nomSur(q.get('nom') || 'maquette_site'), cible = q.get('app') || 'none', chemin = path.join(creer(DOSS_3D), nom + '.stl');
        fs.writeFileSync(chemin, await lire(req));
        return json(res, { ok: true, fichier: chemin, ouvert_avec: cible === 'none' ? null : ouvrir(chemin, APPS[cible] ? cible : '') });
      }
      if (route === '/slice' && req.method === 'POST') {
        const nom = nomSur(q.get('nom') || 'plateau_1');
        fs.writeFileSync(path.join(creer(DOSS_3D), nom + '.stl'), await lire(req));
        const f = (k, d) => { const v = parseFloat(q.get(k)); return isNaN(v) ? d : v; };
        const adh = q.get('adhesion') || 'skirt';
        const p = { bx: f('bx', 220), by: f('by', 220), bz: f('bz', 250), buse: f('buse', 0.4), filament: f('filament', 1.75), couche: f('couche', 0.2), remplissage: f('remplissage', 10), t_buse: f('t_buse', 200), t_lit: f('t_lit', 60), adhesion: ['skirt', 'brim', 'none'].includes(adh) ? adh : 'skirt' };
        return json(res, await trancher(nom, p));
      }
      if (route === '/laser' && req.method === 'POST') {
        const nom = nomSur(q.get('nom') || 'decoupe_laser');
        const fmt = ['dxf', 'svg', 'gcode'].includes(q.get('fmt')) ? q.get('fmt') : 'dxf', cible = q.get('app') || '';
        const chemin = path.join(creer(DOSS_LASER), nom + '.' + fmt);
        fs.writeFileSync(chemin, await lire(req));
        return json(res, { ok: true, fichier: chemin, ouvert_avec: cible === 'none' ? null : ouvrir(chemin, APPS[cible] ? cible : '') });
      }
      if (route === '/ouvrir') {
        const chemin = path.join(dossierDe(q.get('sub') === 'laser' ? 'laser' : '3d'), path.basename(q.get('nom') || ''));
        if (!existe(chemin)) return json(res, { ok: false, message: 'Fichier introuvable' }, 404);
        return json(res, { ok: true, ouvert_avec: ouvrir(chemin, q.get('app') || '') });
      }
      if (route === '/fichier') {
        const nom = path.basename(q.get('nom') || ''), chemin = path.join(dossierDe(q.get('sub') === 'laser' ? 'laser' : '3d'), nom);
        if (!existe(chemin)) { res.writeHead(404); return res.end('Introuvable'); }
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename=' + GUIL + nom + GUIL });
        return fs.createReadStream(chemin).pipe(res);
      }
      if (route === '/dossier') {
        const cible = creer(dossierDe(q.get('sub')));
        ouvrir(cible, '');
        return json(res, { ok: true });
      }
      if (route === '/stop') { json(res, { ok: true }); return setTimeout(() => process.exit(0), 300); }
      /* fichiers de la page (index.html, /lib/...) */
      let rel = decodeURIComponent(route === '/' ? '/index.html' : route);
      const f = path.normalize(path.join(webDir, rel));
      if (!f.startsWith(path.normalize(webDir)) || !existe(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('Introuvable'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream' });
      return fs.createReadStream(f).pipe(res);
    } catch (e) {
      return json(res, { ok: false, message: String((e && e.message) || e) }, 500);
    }
  });
}
function demarrer(opts) {
  return new Promise((ok, ko) => {
    const s = creerServeur(opts);
    s.once('error', ko);
    s.listen(PORT, '127.0.0.1', () => ok(s));
  });
}
module.exports = { demarrer, creerServeur, trouverCura, analyserGcode, nomSur, VERSION, PORT, DOSSIER, DOSS_3D, DOSS_LASER };
