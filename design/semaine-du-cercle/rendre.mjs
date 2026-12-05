// Transforme la maquette en images avec Chrome sans fenêtre.
//   node rendre.mjs            → les trois planches et les huit écrans (390 x 844) dans apercus/
//   node rendre.mjs 320        → en plus, les huit écrans en 320 x 693 (affichage agrandi) dans apercus/320/
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ICI = path.dirname(new URL(import.meta.url).pathname);
const RACINE = path.dirname(ICI); // design/ : la maquette lit les polices dans ../store/fonts
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const MIME = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.ttf': 'font/ttf' };
const PORT = 8900 + Math.floor(Math.random() * 90);
const srv = http.createServer((q, s) => {
  const f = path.join(RACINE, decodeURIComponent(q.url.split('?')[0]));
  fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); s.end(d); });
}).listen(PORT, '127.0.0.1');
const profil = fs.mkdtempSync(path.join(os.tmpdir(), 'reiz-maquette-'));

// spawn et non spawnSync : le serveur ci-dessus tourne dans ce même programme, il doit pouvoir répondre à Chrome.
function photo(query, w, h, fichier, echelle = 2) {
  fs.mkdirSync(path.dirname(fichier), { recursive: true });
  return new Promise(fin => {
    const c = spawn(CHROME, ['--headless=new', '--hide-scrollbars', `--user-data-dir=${profil}`, `--force-device-scale-factor=${echelle}`, `--window-size=${w},${h}`,
      '--virtual-time-budget=4000', `--screenshot=${fichier}`, `http://127.0.0.1:${PORT}/semaine-du-cercle/maquette.html?${query}`], { stdio: 'ignore' });
    c.on('exit', () => { if (!fs.existsSync(fichier)) console.log('RATÉ', fichier); fin(); });
  });
}

const ECRANS = ['fil', 'tableau', 'verrou', 'bilan', 'inscription', 'arrivee', 'tableau2', 'bandeau'];
const out = path.join(ICI, 'apercus');
await photo('p=1', 1800, 1190, path.join(out, 'planche-1-semaine-du-cercle.png'));
await photo('p=2', 1362, 1190, path.join(out, 'planche-2-premier-post.png'));
await photo('p=3', 924, 1165, path.join(out, 'planche-3-emplacement.png'));
// Un écran seul : rendu dans un cadre à la bonne largeur (fenêtre de 520), puis recadré.
const FFMPEG = '/opt/homebrew/bin/ffmpeg';
async function ecran(e, w, h, dossier) {
  const brut = path.join(profil, e + '.png'), fichier = path.join(out, dossier, e + '.png');
  await photo(`v=${w}x${h}&e=${e}`, 520, h, brut, 2);
  fs.mkdirSync(path.dirname(fichier), { recursive: true });
  await new Promise(fin => spawn(FFMPEG, ['-y', '-loglevel', 'error', '-i', brut, '-vf', `crop=${w * 2}:${h * 2}:0:0`, fichier], { stdio: 'ignore' }).on('exit', fin));
}
for (const e of ECRANS) await ecran(e, 390, 844, 'ecrans');
if (process.argv[2] === '320') for (const e of ECRANS) await ecran(e, 320, 693, '320');
srv.close();
fs.rmSync(profil, { recursive: true, force: true });
