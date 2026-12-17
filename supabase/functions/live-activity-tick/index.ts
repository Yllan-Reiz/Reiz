import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { T, asLang, fill } from './texts.ts';

// Carte du duo (Activité en direct) : appelée toutes les minutes par pg_cron.
// La carte ne se redessine que quand elle reçoit une mise à jour : on lui en envoie une quand elle passe
// à l'orange (20 minutes restantes) puis au rouge (5 minutes), avec une alerte « ⏳ » qui remplace les rappels
// classiques du duo. Quand l'heure est passée, on la ferme. Il faut le jeton de mise à jour que l'iPhone a donné
// pour cette carte (live_activity_runs.update_token) : sans lui, rien à faire ici (les rappels classiques s'en chargent).
//
// Cartes « semaine » (lancées par notify-moment et send-push, author_name = '#semaine') : 15 minutes depuis le
// 08/12/2026, aucune alerte sonore au passage à l'orange ou au rouge, fermées à l'heure ou dès que la personne a posté.
//
// Test sans rien envoyer : ?dry=1.
//
// Audit du 30/11/2026 : on ne note que ce qu'Apple a accepté. Une fermeture refusée (Apple en panne, trop d'appels)
// garde sa ligne et repart au passage suivant, jusqu'à 30 minutes après l'heure prévue ; avant, la ligne était
// supprimée quand même et la carte restait affichée sans que plus rien ne la ferme. Une mise à jour de couleur refusée
// repart elle aussi au passage suivant. Un appel qui échoue (réseau) n'arrête plus le traitement des autres cartes.

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SERVICE_KEY')!);
const BUNDLE_ID = 'com.yllan.reiz';
const MIN = 60 * 1000;
const WEEK_CARD = '#semaine';
let apnsJwt: { token: string; at: number } | null = null;

const b64url = (bytes: Uint8Array | string) =>
  btoa(typeof bytes === 'string' ? bytes : String.fromCharCode(...bytes)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

async function apnsToken(): Promise<string | null> {
  const pem = Deno.env.get('APNS_KEY'), kid = Deno.env.get('APNS_KEY_ID'), iss = Deno.env.get('APNS_TEAM_ID');
  if (!pem || !kid || !iss) return null;
  if (apnsJwt && Date.now() - apnsJwt.at < 50 * MIN) return apnsJwt.token;
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64url(JSON.stringify({ alg: 'ES256', kid }));
  const claims = b64url(JSON.stringify({ iss, iat: Math.floor(Date.now() / 1000) }));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(`${head}.${claims}`)));
  apnsJwt = { token: `${head}.${claims}.${b64url(sig)}`, at: Date.now() };
  return apnsJwt.token;
}

type Phase = 'vert' | 'orange' | 'rouge' | 'fin';
const phaseAt = (deadline: number, now: number): Phase => {
  const left = deadline - now;
  if (left <= 0) return 'fin';
  if (left <= 5 * MIN) return 'rouge';
  if (left <= 20 * MIN) return 'orange';
  return 'vert';
};

Deno.serve(async (req) => {
  const expected = Deno.env.get('CRON_SECRET');
  // Sans mot de passe défini, on refuse (audit du 16/12) : avant, tout le monde pouvait déclencher l'envoi.
  if (!expected || req.headers.get('x-cron-secret') !== expected) return new Response('Unauthorized', { status: 401 });
  const params = new URL(req.url).searchParams;
  const dry = params.get('dry') === '1';
  const now = Date.now();

  // Vérification de la clé APNs (?check=1) : on présente la clé à Apple avec un faux iPhone. « BadDeviceToken » veut
  // dire qu'Apple a ACCEPTÉ la clé (seul le téléphone est faux) ; « InvalidProviderToken » ou 403 : clé refusée.
  if (params.get('check') === '1') {
    const jwt = await apnsToken().catch(e => { console.error('clé APNs illisible', e); return null; });
    if (!jwt) return new Response(JSON.stringify({ cle: 'absente ou illisible' }), { headers: { 'Content-Type': 'application/json' } });
    const res = await fetch(`https://api.push.apple.com/3/device/${'0'.repeat(64)}`, {
      method: 'POST',
      headers: { authorization: `bearer ${jwt}`, 'apns-topic': `${BUNDLE_ID}.push-type.liveactivity`, 'apns-push-type': 'liveactivity', 'apns-priority': '10', 'content-type': 'application/json' },
      body: JSON.stringify({ aps: { timestamp: Math.floor(now / 1000), event: 'update', 'content-state': {} } }),
    });
    const reason = (await res.json().catch(() => ({})))?.reason || null;
    const ok = reason === 'BadDeviceToken' || reason === 'DeviceTokenNotForTopic';
    return new Response(JSON.stringify({ cle: ok ? 'acceptée par Apple' : 'refusée', statut: res.status, raison: reason }), { headers: { 'Content-Type': 'application/json' } });
  }

  // Les cartes sans jeton dont l'heure est passée depuis 10 minutes : plus rien à en faire.
  if (!dry) await supabase.from('live_activity_runs').delete().is('update_token', null).lt('deadline', new Date(now - 10 * MIN).toISOString());

  const { data: runs } = await supabase.from('live_activity_runs').select('*').not('update_token', 'is', null);
  if (!runs || runs.length === 0) return new Response(dry ? '[]' : 'Aucune carte en cours');

  const jwt = dry ? 'dry' : await apnsToken();
  if (!jwt) return new Response('Clé APNs absente');

  // Cartes « semaine » : qui a posté depuis le lancement de sa carte ?
  const weekRuns = runs.filter((r: any) => r.author_name === WEEK_CARD);
  const postedSince = new Set<string>();
  if (weekRuns.length > 0) {
    const oldest = weekRuns.map((r: any) => r.created_at).sort()[0];
    const { data: posts } = await supabase.from('updates').select('user_id, created_at').in('user_id', weekRuns.map((r: any) => r.user_id)).gte('created_at', oldest);
    (posts || []).forEach((p: any) => { if (weekRuns.some((r: any) => r.user_id === p.user_id && p.created_at >= r.created_at)) postedSince.add(p.user_id); });
  }

  const report: unknown[] = [];
  for (const r of runs) {
    const deadline = new Date(r.deadline).getTime();
    const week = r.author_name === WEEK_CARD;
    const phase = week && postedSince.has(r.user_id) ? 'fin' : phaseAt(deadline, now);
    if (phase !== 'fin' && phase === r.phase) continue;
    const t = T[asLang(r.lang)];
    const who = (r.author_name || '').split(' ')[0] || t.yourFriend;
    const aps: Record<string, unknown> = {
      timestamp: Math.floor(now / 1000),
      event: phase === 'fin' ? 'end' : 'update',
      'content-state': r.content,
    };
    if (phase === 'fin') aps['dismissal-date'] = Math.floor(now / 1000);
    if (!week && phase === 'orange') aps.alert = { title: fill(t.cardOrangeTitle, { who }), body: t.cardOrangeBody, sound: 'default' };
    if (!week && phase === 'rouge') aps.alert = { title: fill(t.cardRedTitle, { who }), body: t.cardRedBody, sound: 'default' };
    if (dry) { report.push({ update: r.update_id, phase }); continue; }

    // Un appel qui échoue (réseau, Apple injoignable) ne doit pas arrêter les autres cartes : il compte comme un refus.
    let res: Response | null = null;
    try {
      res = await fetch(`https://api.push.apple.com/3/device/${r.update_token}`, {
        method: 'POST',
        headers: {
          authorization: `bearer ${jwt}`,
          'apns-topic': `${BUNDLE_ID}.push-type.liveactivity`,
          'apns-push-type': 'liveactivity',
          'apns-priority': phase === 'vert' ? '5' : '10',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ aps }),
        signal: AbortSignal.timeout(15000),
      });
    } catch (e) {
      console.error('Apple injoignable', e);
    }
    const accepted = !!res?.ok;
    const reason = accepted ? null : !res ? 'réseau' : (await res.json().catch(() => ({})))?.reason || res.status;
    if (reason) console.error('mise à jour de carte refusée', reason);
    report.push({ update: r.update_id, phase, ok: accepted });
    // Carte disparue (fermée, app supprimée) : on l'oublie.
    const gone = res?.status === 410 || reason === 'BadDeviceToken' || reason === 'Unregistered';
    // Fin : la ligne n'est supprimée que si Apple a bien fermé la carte. Refusée, elle reste et le passage suivant
    // réessaie, jusqu'à 30 minutes après l'heure prévue : au-delà on renonce, iOS a déjà grisé la carte.
    const givenUp = phase === 'fin' && now - deadline > 30 * MIN;
    if (gone || (phase === 'fin' && (accepted || givenUp))) {
      await supabase.from('live_activity_runs').delete().eq('update_id', r.update_id).eq('user_id', r.user_id);
    } else if (accepted) {
      await supabase.from('live_activity_runs').update({ phase }).eq('update_id', r.update_id).eq('user_id', r.user_id);
    }
    // Sinon (refus passager) : rien n'est noté, la même mise à jour repartira au passage suivant.
  }
  if (dry) return new Response(JSON.stringify(report, null, 2));
  const refused = report.filter((x: any) => !x.ok).length;
  return new Response(`Cartes mises à jour : ${report.length - refused}${refused > 0 ? `, ${refused} refusées` : ''}`);
});
