// Garde-fou des mises à jour à distance (audit du 16/12/2026).
//
// app.json fixe "runtimeVersion": "1.2.0" : chaque `eas update` part vers TOUS les téléphones en 1.2.0, quelle que soit
// leur build (1.2 à 1.8). Tant que la partie native (modules, plugins, patches, réglages natifs d'app.json) ne change
// pas, c'est sans risque. Si elle change, le JS envoyé peut appeler un module absent des vieilles builds : l'app plante
// au lancement ou un bouton reste mort.
//
// Ce script calcule l'empreinte native du projet et la compare à celle des builds en service (natif-reference.json).
//   node scripts/verifier-natif.mjs            vérifier avant un `eas update`
//   node scripts/verifier-natif.mjs --noter    après une NOUVELLE build avec une runtimeVersion changée : nouvelle référence
import { createFingerprintAsync, SourceSkips } from '@expo/fingerprint';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const refFile = join(root, 'scripts', 'natif-reference.json');
const runtime = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')).expo.runtimeVersion;

// Sans effet sur ce que contient l'app installée : les raccourcis de package.json, le numéro de version affiché et la
// section `extra` d'app.json (lue par le JS).
const sourceSkips = SourceSkips.PackageJsonScriptsAll | SourceSkips.ExpoConfigVersions | SourceSkips.ExpoConfigExtraSection;
const now = {};
for (const platform of ['ios', 'android']) {
  const fp = await createFingerprintAsync(root, { platforms: [platform], sourceSkips });
  now[platform] = { hash: fp.hash, sources: fp.sources.map(s => `${s.type}:${s.filePath ?? s.id ?? ''}:${s.hash}`) };
}

if (process.argv.includes('--noter')) {
  writeFileSync(refFile, JSON.stringify({ runtimeVersion: runtime, notedAt: new Date().toISOString(), ...now }, null, 2) + '\n');
  console.log(`Référence enregistrée pour la runtimeVersion ${runtime}.`);
  process.exit(0);
}

if (!existsSync(refFile)) { console.error('Pas de référence : lance d\'abord avec --noter.'); process.exit(2); }
const ref = JSON.parse(readFileSync(refFile, 'utf8'));
if (ref.runtimeVersion !== runtime) {
  console.log(`runtimeVersion passée de ${ref.runtimeVersion} à ${runtime} : nouvelle build, pense à --noter après l'avoir publiée.`);
  process.exit(0);
}
let bad = false;
for (const platform of ['ios', 'android']) {
  if (now[platform].hash === ref[platform].hash) { console.log(`${platform} : partie native identique, eas update sans risque.`); continue; }
  bad = true;
  const before = new Set(ref[platform].sources);
  const after = new Set(now[platform].sources);
  console.log(`\n${platform} : LA PARTIE NATIVE A CHANGÉ depuis les builds en service.`);
  for (const s of after) if (!before.has(s)) console.log('  + ' + s.split(':').slice(0, 2).join(' '));
  for (const s of before) if (!after.has(s)) console.log('  - ' + s.split(':').slice(0, 2).join(' '));
}
if (bad) {
  console.log('\nNE PAS lancer eas update tel quel : il faut une nouvelle build avec une runtimeVersion changée dans app.json,');
  console.log('ou retirer le changement natif.');
  process.exit(1);
}
