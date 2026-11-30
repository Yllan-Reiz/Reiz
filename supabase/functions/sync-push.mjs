// Copie supabase/functions/_shared/push.ts dans chaque fonction qui l'importe (./push.ts) :
// le déploiement d'une fonction n'emporte que son propre dossier. Lancer après chaque modification de push.ts :
//   node supabase/functions/sync-push.mjs
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(root, '_shared', 'push.ts'), 'utf8');
const header = '// COPIE de supabase/functions/_shared/push.ts : ne pas modifier ici (node supabase/functions/sync-push.mjs).\n';
for (const fn of readdirSync(root, { withFileTypes: true })) {
  if (!fn.isDirectory() || fn.name.startsWith('_')) continue;
  const index = join(root, fn.name, 'index.ts');
  if (!existsSync(index) || !readFileSync(index, 'utf8').includes("from './push.ts'")) continue;
  writeFileSync(join(root, fn.name, 'push.ts'), header + source);
  console.log('push.ts copié dans', fn.name);
}
