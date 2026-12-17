import { currentUser } from './supabase';
import { loadCircleRhythm, type FriendRhythm } from './rhythm';
import { loadCloseCircle } from './closeCircle';
import { loadMyWeekData } from './helpers';
import { localDay, saveWidgetAvatars, setWidgetData, widgetAvailable } from '../../modules/reiz-widget';

// Le widget « Ton cercle » (17/12/2026) : qui de ton cercle a posté aujourd'hui. Même choix de visages que la carte
// du cercle du jour (CircleTodayCard, éteinte dans le fil) : ton cercle proche s'il a au moins 2 amis, sinon tes 8 amis
// les plus réguliers. Appelé avec la flamme (lib/flames.ts : ouverture, retour au fil, après un post).

export async function syncCircleWidget(force = false): Promise<void> {
  if (!widgetAvailable()) return;
  const user = await currentUser();
  if (!user) return;
  const [rhythm, close, week] = await Promise.all([
    loadCircleRhythm(force),
    loadCloseCircle().catch(() => []),
    loadMyWeekData(user.id).catch(() => null),
  ]);
  if (!rhythm) return; // réseau : le widget garde ce qu'il savait
  const closeIds = new Set(close.map(c => c.id));
  const inClose = rhythm.friends.filter(f => closeIds.has(f.id));
  const members: FriendRhythm[] = inClose.length >= 2
    ? inClose.slice(0, 15)
    : [...rhythm.friends].sort((a, b) => b.posted.filter(Boolean).length - a.posted.filter(Boolean).length || (a.daysAgo ?? 99) - (b.daysAgo ?? 99)).slice(0, 8);
  const today = (new Date().getDay() + 6) % 7;
  const day = localDay();
  const myPosted = !!week?.dates.some(d => localDay(new Date(d)) === day);
  setWidgetData('cercle', {
    day,
    myPosted,
    faces: members.map(m => ({ id: m.id, name: m.full_name, posted: !!m.posted[today], off: !m.scheduled[today] })),
  });
  const photos: Record<string, string> = {};
  members.forEach(m => { if (m.avatar_url) photos[m.id] = m.avatar_url; });
  saveWidgetAvatars(photos);
}
