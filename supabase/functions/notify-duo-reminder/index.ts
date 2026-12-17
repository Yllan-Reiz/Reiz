import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { T, asLang, fill } from './texts.ts';
import { sendExpo, forgetDeadTokens, unreadCounts, pushBlocked } from './push.ts';

// Rappels d'un duo, façon BeReal : quand un ami t'a identifié dans sa séance, tu as 1 heure pour poster la tienne.
// Deux rappels, si tu n'as pas encore posté :
//   - vers 30 min de la fin (entre 28 et 38 min après son post)
//   - vers 10 min de la fin (entre 48 et 58 min après son post)
// Appelée toutes les 5 minutes par pg_cron. Chaque rappel n'est envoyé qu'une fois (table duo_reminders).
// Un rappel n'existe que s'il y avait un « duo_tag » : donc jamais pour un objectif privé, jamais pour un ami bloqué.
//
// Test sans rien envoyer : ?dry=1. Pour rejouer un instant passé : ?at=2026-10-21T10:30:00Z (avec dry=1).
//
// Audit du 30/11/2026 : une lecture en échec répond 500 sans rien envoyer (avant, un journal illisible faisait
// repartir tous les rappels). La réponse d'Expo est lue : un rappel n'est noté que s'il est vraiment parti, un échec
// est retenté au passage suivant tant que sa fenêtre de 10 minutes est ouverte, un jeton mort est effacé de users.

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SERVICE_KEY')!);

const MIN = 60 * 1000;
const WINDOW_MIN = 60;
const STAGES = [
  { stage: 1, from: 28, to: 38 },
  { stage: 2, from: 48, to: 58 },
];
const first = (n?: string | null) => (n || '').split(' ')[0] || '';

Deno.serve(async (req) => {
  const expected = Deno.env.get('CRON_SECRET');
  // Sans mot de passe défini, on refuse (audit du 16/12) : avant, tout le monde pouvait déclencher l'envoi.
  if (!expected || req.headers.get('x-cron-secret') !== expected) return new Response('Unauthorized', { status: 401 });
  const url = new URL(req.url);
  const dry = url.searchParams.get('dry') === '1';
  const now = url.searchParams.get('at') ? new Date(url.searchParams.get('at')!) : new Date();

  // Posts avec des amis identifiés, publiés dans la dernière heure.
  const since = new Date(now.getTime() - WINDOW_MIN * MIN).toISOString();
  // Une lecture en échec : on s'arrête là, le passage suivant (5 minutes) réessaie.
  const unreadable = (what: string, error: { message: string }) => {
    console.error('lecture impossible', what, error.message);
    return new Response(`Lecture impossible (${what}), rien n'est parti. ${error.message}`, { status: 500 });
  };
  const { data: posts, error: postsErr } = await supabase
    .from('updates')
    .select('id, user_id, created_at, with_user_ids')
    .gte('created_at', since).lte('created_at', now.toISOString())
    .not('with_user_ids', 'eq', '{}');
  if (postsErr) return unreadable('updates', postsErr);
  if (!posts || posts.length === 0) return new Response(dry ? '[]' : 'Aucun duo en cours');

  // Seulement ceux qui ont reçu la notification « duo_tag » (objectif non privé, pas de blocage).
  const ids = posts.map(p => p.id);
  const { data: tags, error: tagsErr } = await supabase.from('notifications').select('recipient_id, update_id').eq('type', 'duo_tag').in('update_id', ids);
  if (tagsErr) return unreadable('notifications', tagsErr);
  const tagged = new Set((tags || []).map(t => `${t.update_id}:${t.recipient_id}`));

  const { data: logs, error: logsErr } = await supabase.from('duo_reminders').select('update_id, user_id, stage').in('update_id', ids);
  if (logsErr) return unreadable('duo_reminders', logsErr);
  const done = new Set((logs || []).map(l => `${l.update_id}:${l.user_id}:${l.stage}`));
  // Carte du duo en cours sur son iPhone (Activité en direct avec jeton) : c'est elle qui rappelle, en changeant de couleur.
  const { data: cards, error: cardsErr } = await supabase.from('live_activity_runs').select('update_id, user_id').in('update_id', ids).not('update_token', 'is', null);
  if (cardsErr) return unreadable('live_activity_runs', cardsErr);
  const withCard = new Set((cards || []).map(c => `${c.update_id}:${c.user_id}`));

  type Todo = { postId: string; authorId: string; userId: string; stage: number };
  const todo: Todo[] = [];
  for (const p of posts) {
    const elapsed = (now.getTime() - new Date(p.created_at).getTime()) / MIN;
    const st = STAGES.find(s => elapsed >= s.from && elapsed < s.to);
    if (!st) continue;
    for (const uid of (p.with_user_ids || []) as string[]) {
      if (!tagged.has(`${p.id}:${uid}`) || done.has(`${p.id}:${uid}:${st.stage}`) || withCard.has(`${p.id}:${uid}`)) continue;
      // Déjà validé ? Il a posté, en identifiant l'auteur, à moins d'une heure de ce post.
      const lo = new Date(new Date(p.created_at).getTime() - WINDOW_MIN * MIN).toISOString();
      const hi = new Date(new Date(p.created_at).getTime() + WINDOW_MIN * MIN).toISOString();
      const { count, error: answeredErr } = await supabase.from('updates').select('id', { count: 'exact', head: true })
        .eq('user_id', uid).contains('with_user_ids', [p.user_id]).gte('created_at', lo).lte('created_at', hi);
      // Impossible de savoir s'il a déjà posté : pas de rappel maintenant, le passage suivant reposera la question.
      if (answeredErr) { console.error('duo déjà validé ?', answeredErr.message); continue; }
      if ((count || 0) > 0) continue;
      todo.push({ postId: p.id, authorId: p.user_id, userId: uid, stage: st.stage });
    }
  }
  if (todo.length === 0) return new Response(dry ? '[]' : 'Rien à rappeler');

  const people = [...new Set(todo.flatMap(t => [t.authorId, t.userId]))];
  const { data: users, error: usersErr } = await supabase.from('users').select('id, full_name, push_token, language').in('id', people);
  if (usersErr) return unreadable('users', usersErr);
  const byId = new Map((users || []).map(u => [u.id, u]));

  const msgs = todo.map(t => {
    // Dans la langue de celui qui reçoit le rappel.
    const tx = T[asLang(byId.get(t.userId)?.language)];
    const who = first(byId.get(t.authorId)?.full_name) || tx.yourFriend;
    const left = t.stage === 1 ? tx.duoLeft30 : tx.duoLeft10;
    return {
      t, to: byId.get(t.userId)?.push_token as string | undefined,
      title: fill(t.stage === 1 ? tx.duoRemind1Title : tx.duoRemind2Title, { who }),
      body: fill(t.stage === 1 ? tx.duoRemind1Body : tx.duoRemind2Body, { left }),
    };
  });

  if (dry) {
    // Jamais de jeton dans la réponse.
    return new Response(JSON.stringify(msgs.map(m => ({ post: m.t.postId, stage: m.t.stage, title: m.title, body: m.body, hasToken: !!m.to })), null, 2), { headers: { 'Content-Type': 'application/json' } });
  }

  // Réglages du membre (phase 59) : pause ou rappels coupés, pas de sonnerie.
  const blockedDuo = await pushBlocked(supabase, msgs.map(m => m.t.userId), 'reminders');
  const sendable = msgs.filter(m => !!m.to && !blockedDuo.has(m.t.userId));
  // Pour la pastille de l'icône : les notifications non lues de chacun, plus ce rappel.
  const unread = await unreadCounts(supabase, sendable.map(m => m.t.userId));
  const results = await sendExpo(sendable.map(m => ({ to: m.to!, title: m.title, body: m.body, sound: 'default', badge: (unread.get(m.t.userId) || 0) + 1, data: { type: 'activity' } })));
  await forgetDeadTokens(supabase, sendable.filter((_, i) => results[i]?.dead).map(m => m.to!));
  // Notés comme faits : les rappels vraiment partis, et ceux qu'il est inutile de réessayer (pas de jeton, jeton mort).
  // Un échec passager (Expo en panne) n'est pas noté : le passage suivant réessaie, tant que la fenêtre est ouverte.
  const lost = new Set(sendable.filter((_, i) => !results[i]?.ok && !results[i]?.dead));
  const settled = msgs.filter(m => !lost.has(m));
  if (settled.length > 0) {
    const { error } = await supabase.from('duo_reminders').upsert(settled.map(m => ({ update_id: m.t.postId, user_id: m.t.userId, stage: m.t.stage })), { onConflict: 'update_id,user_id,stage', ignoreDuplicates: true });
    if (error) console.error('rappels non notés', error.message);
  }
  return new Response(`Rappels envoyés : ${results.filter(r => r.ok).length}${lost.size > 0 ? `, ${lost.size} à réessayer` : ''}`);
});
