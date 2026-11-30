import { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Image, Alert } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { loadFriendIds } from '../lib/circle';
import { supabase } from '../lib/supabase';
import { signAvatars } from '../lib/storage';
import { loadJourney } from '../lib/journey';
import { num } from '../lib/helpers';
import { track } from '../lib/track';
import { FEATURES } from '../lib/features';
import { GlassSurface } from './GlassSurface';
import { JourneyModal } from './JourneyModal';
import { F } from '../styles';
import { t, dirIcon } from '../i18n';

// Un rythme fini, dans le fil (15/11/2026). Un record atteint se voit déjà : c'est le post gagnant, avec sa pastille
// « Objectif atteint ». Un rythme, lui, se termine à son échéance, sans post : rien n'apparaissait chez les amis.
// Ici, une carte par rythme terminé depuis moins de 3 jours dans ton cercle (et les tiens) : qui, quel objectif,
// combien de séances, les dernières images, et le parcours complet d'un geste (JourneyModal).
//   seulement les rythmes tenus à 60 % ou plus : on ne met pas en avant la période ratée d'un ami
//   la visibilité reste celle de la base (un objectif privé ou réservé aux proches n'arrive pas ici)
// Féliciter (29/11/2026, idée de Yllan : « dommage qu'on ne puisse pas interagir avec elle ») : sous la carte d'un ami,
// 4 réactions. Une touche envoie « Eli te félicite 👏 » (congratulate_win, phase 41), une seule fois par objectif.
// Sur ta propre carte : qui t'a félicité. Interrupteur : FEATURES.congratsWins.
const CONGRATS = ['👏', '🔥', '🏆', '💪'];

const WINDOW_HOURS = 72;
const MIN_PCT = 60;
const MAX_WINS = 3;
const THUMBS = 4;
// Vignettes du parcours d'un rythme fini, gardées le temps du lancement (clé : l'objectif).
const winThumbs = new Map<string, string[]>();

type Win = { id: string; userId: string; title: string; done: number; total: number; name: string; avatar: string | null; thumbs: string[] };
type Received = { names: string[]; emojis: string[] };

export function CircleWinsCard({ userId, reloadKey, onOpenProfile }: { userId: string; reloadKey?: number; onOpenProfile?: (id: string) => void }) {
  const [wins, setWins] = useState<Win[]>([]);
  const [open, setOpen] = useState<Win | null>(null);
  // Mes félicitations déjà envoyées (objectif -> emoji), et celles reçues sur mes propres cartes.
  const [sent, setSent] = useState<Record<string, string>>({});
  const [received, setReceived] = useState<Record<string, Received>>({});

  const load = useCallback(async () => {
    if (!userId) return;
    const ids = [userId, ...((await loadFriendIds(userId)) ?? [])];
    const since = new Date(Date.now() - WINDOW_HOURS * 3600 * 1000).toISOString();
    const { data, error } = await supabase.from('objectives')
      .select('id, user_id, title, current_value, target_value, visibility, completed_at')
      .in('user_id', ids).eq('is_completed', true).not('per_week', 'is', null).gte('completed_at', since)
      .order('completed_at', { ascending: false }).limit(12);
    if (error || !data) return;
    const rows = (data as any[])
      .filter(o => (o.user_id === userId || o.visibility !== 'private') && Number(o.target_value) > 0
        && (Number(o.current_value) / Number(o.target_value)) * 100 >= MIN_PCT)
      .slice(0, MAX_WINS);
    if (rows.length === 0) { setWins([]); return; }

    const { data: people } = await supabase.from('users').select('id, full_name, avatar_url').in('id', [...new Set(rows.map(o => o.user_id))]);
    const who = new Map(((people || []) as any[]).map(p => [p.id, p]));
    const signed = await signAvatars([...who.values()].map(p => p.avatar_url)).catch(() => ({} as Record<string, string>));
    const base: Win[] = rows.map(o => {
      const p = who.get(o.user_id);
      return {
        id: o.id, userId: o.user_id, title: (o.title || '').trim(), done: Number(o.current_value) || 0, total: Number(o.target_value),
        name: (p?.full_name || '').split(' ')[0] || t('activity.someone'), avatar: p?.avatar_url ? signed[p.avatar_url] ?? null : null, thumbs: [],
      };
    });
    // Les vignettes déjà connues restent en place : avant le 30/11/2026, chaque actualisation les vidait puis les
    // recalculait (la rangée d'images disparaissait, la carte changeait de hauteur et le fil sautait).
    base.forEach(w => { w.thumbs = winThumbs.get(w.id) ?? []; });
    setWins(base);
    if (FEATURES.congratsWins) {
      const theirs = base.filter(w => w.userId !== userId).map(w => w.id);
      const mineIds = base.filter(w => w.userId === userId).map(w => w.id);
      // Avant la phase 41 la fonction n'existe pas : l'erreur est ignorée, les boutons restent proposés.
      if (theirs.length) supabase.rpc('my_congrats', { p_objectives: theirs }).then(({ data }) => {
        if (data) setSent(Object.fromEntries((data as { objective_id: string; emoji: string }[]).map(r => [r.objective_id, r.emoji])));
      }, () => {});
      if (mineIds.length) supabase.from('notifications')
        .select('objective_id, emoji, created_at, actor:users!notifications_actor_id_fkey(full_name)')
        .eq('recipient_id', userId).eq('type', 'congrats').in('objective_id', mineIds).order('created_at', { ascending: true })
        .then(({ data }) => {
          const by: Record<string, Received> = {};
          ((data || []) as any[]).forEach(r => {
            const b = by[r.objective_id] || { names: [], emojis: [] };
            const first = (r.actor?.full_name || '').split(' ')[0];
            if (first && !b.names.includes(first)) b.names.push(first);
            if (r.emoji && !b.emojis.includes(r.emoji)) b.emojis.push(r.emoji);
            by[r.objective_id] = b;
          });
          setReceived(by);
        }, () => {});
    }
    // Les images arrivent ensuite, sans retarder la carte (vignettes des vidéos comprises).
    // Un rythme fini ne change plus : son parcours (tous ses posts, une image tirée de chaque vidéo) n'est lu qu'une
    // fois par lancement, plus à chaque ouverture du fil ni à chaque « tirer pour actualiser ».
    base.filter(w => !winThumbs.has(w.id)).forEach(w => {
      loadJourney(w.id).then(j => {
        const thumbs = (j?.steps || []).map(s => s.thumb).filter(Boolean).slice(-THUMBS) as string[];
        if (!thumbs.length) return;
        winThumbs.set(w.id, thumbs);
        setWins(prev => prev.map(x => (x.id === w.id ? { ...x, thumbs } : x)));
      }, () => {});
    });
  }, [userId]);

  useEffect(() => { load(); }, [load, reloadKey]);

  // Tout de suite à l'écran, l'envoi derrière. Refusé (plus amis, objectif devenu privé, réseau) : on revient en arrière.
  const congratulate = async (w: Win, emoji: string) => {
    if (sent[w.id]) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setSent(prev => ({ ...prev, [w.id]: emoji }));
    track('win_congrats', { emoji }, 'feed');
    const { data, error } = await supabase.rpc('congratulate_win', { p_objective: w.id, p_emoji: emoji });
    if (error || (data !== 'sent' && data !== 'already')) {
      setSent(prev => { const next = { ...prev }; delete next[w.id]; return next; });
      Alert.alert(t('wins.congrats', { name: w.name }), t('wins.congratsFailed'));
    }
  };
  const receivedLine = (r: Received) => {
    const emojis = r.emojis.slice(0, 4).join('');
    const [a, b] = r.names;
    if (r.names.length === 1) return t('wins.receivedOne', { a, emojis });
    if (r.names.length === 2) return t('wins.receivedTwo', { a, b, emojis });
    return t('wins.receivedMore', { a, b, n: r.names.length - 2, emojis });
  };

  if (wins.length === 0) return null;
  return (
    <>
      {wins.map(w => {
        const mine = w.userId === userId;
        const pct = Math.round((w.done / Math.max(1, w.total)) * 100);
        return (
          <GlassSurface key={w.id} radius={28} style={{ marginBottom: 14 }}>
            <TouchableOpacity activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={`${mine ? t('wins.mine') : t('wins.title', { name: w.name })}. ${t('journey.seeJourney')}`}
              onPress={() => { track('win_card_open', { own: mine }, 'feed'); setOpen(w); }}
              style={{ padding: 18, backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: 28, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="trophy" size={13} color="rgba(255,255,255,0.7)" />
                <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 10, fontFamily: F.bold, letterSpacing: 1.5 }}>{t('wins.label')}</Text>
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 }}>
                <TouchableOpacity disabled={mine || !onOpenProfile} onPress={() => onOpenProfile?.(w.userId)} hitSlop={6} accessibilityLabel={w.name}>
                  {w.avatar
                    ? <Image source={{ uri: w.avatar }} style={{ width: 44, height: 44, borderRadius: 22 }} />
                    : <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' }}>
                        <Text style={{ color: '#fff', fontSize: 17, fontFamily: F.bold }}>{w.name.charAt(0).toUpperCase()}</Text>
                      </View>}
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: '#fff', fontSize: 20, lineHeight: 24, fontFamily: F.black, letterSpacing: -0.5 }} numberOfLines={2} maxFontSizeMultiplier={1.3}>
                    {mine ? t('wins.mine') : t('wins.title', { name: w.name })}
                  </Text>
                  <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 14, lineHeight: 19, fontFamily: F.semibold, marginTop: 2 }} numberOfLines={2}>
                    {w.title}
                  </Text>
                </View>
              </View>

              {w.thumbs.length > 0 && (
                <View style={{ flexDirection: 'row', gap: 6, marginTop: 14 }}>
                  {/* Une seule image : en grand, sur toute la largeur. Deux : carrées. Trois ou quatre : en portrait. */}
                  {w.thumbs.map((uri, i) => (
                    <Image key={`${uri}.${i}`} source={{ uri }} style={{ flex: 1, aspectRatio: w.thumbs.length === 1 ? 16 / 10 : w.thumbs.length === 2 ? 1 : 3 / 4, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)' }} />
                  ))}
                </View>
              )}

              {FEATURES.congratsWins && !mine && (
                sent[w.id] ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14, minHeight: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.08)' }} accessibilityLiveRegion="polite">
                    <Ionicons name="checkmark-circle" size={18} color="#fff" />
                    <Text style={{ flex: 1, color: '#fff', fontSize: 14, fontFamily: F.semibold }} numberOfLines={1}>{t('wins.congratsSent', { name: w.name, emoji: sent[w.id] })}</Text>
                  </View>
                ) : (
                  <View style={{ marginTop: 14 }}>
                    <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13, fontFamily: F.semibold }} numberOfLines={1}>{t('wins.congrats', { name: w.name })}</Text>
                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                      {CONGRATS.map(e => (
                        <TouchableOpacity key={e} onPress={() => congratulate(w, e)} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={t('wins.congratsWith', { name: w.name, emoji: e })}
                          style={{ flex: 1, minHeight: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
                          <Text style={{ fontSize: 20 }} maxFontSizeMultiplier={1.2}>{e}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                )
              )}
              {FEATURES.congratsWins && mine && !!received[w.id] && (
                <Text style={{ color: '#fff', fontSize: 14, lineHeight: 19, fontFamily: F.semibold, marginTop: 14 }} numberOfLines={2}>{receivedLine(received[w.id])}</Text>
              )}

              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 }}>
                <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 13, fontFamily: F.regular, flex: 1 }} numberOfLines={1}>
                  {t('goal.summary', { done: num(w.done), total: num(w.total), pct })}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={{ color: '#fff', fontSize: 13.5, fontFamily: F.bold }}>{t('journey.seeJourney')}</Text>
                  <Ionicons name={dirIcon('chevron-forward')} size={14} color="#fff" />
                </View>
              </View>
            </TouchableOpacity>
          </GlassSurface>
        );
      })}
      <JourneyModal objectiveId={open?.id ?? null} own={open?.userId === userId} ownerName={open && open.userId !== userId ? open.name : undefined} from="feed_win" onClose={() => setOpen(null)} />
    </>
  );
}
