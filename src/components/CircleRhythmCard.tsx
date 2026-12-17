import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Image, Alert } from 'react-native';
import { supabase } from '../lib/supabase';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { GlassCard } from './GlassSurface';
import { loadCircleRhythm, CircleRhythm, FriendRhythm } from '../lib/rhythm';
import { DAY_LETTERS } from '../constants';
import { F } from '../styles';
import { t } from '../i18n';
import { CachedImage } from './CachedImage';
import { FlameBadge } from './FlameBadge';
import { FEATURES } from '../lib/features';

// « Ton cercle cette semaine » : la régularité de tes amis d'un coup d'œil. Combien ont posté, qui est à relancer,
// et en touchant la carte, le détail jour par jour (L M M J V S D) de chacun.

const label = { color: 'rgba(255,255,255,0.55)', fontSize: 10, fontFamily: F.bold, letterSpacing: 1.5 } as const;

function Face(p: { f: FriendRhythm; size: number }) {
  return <View><FacePhoto {...p} /><FlameBadge userId={p.f.id} size={p.size} /></View>;
}

function FacePhoto({ f, size }: { f: FriendRhythm; size: number }) {
  return f.avatar_url
    ? <CachedImage uri={f.avatar_url} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#222' }} />
    : <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: size * 0.4, fontFamily: F.bold }}>{f.full_name.charAt(0).toUpperCase()}</Text></View>;
}

// « Relancer » : une notification « X te relance 💪 » à l'ami (fonction nudge_friend, une fois par jour au plus).
// Depuis la phase 65, un message peut l'accompagner (fenêtre NudgeSheet de l'onglet Cercle).
export async function sendNudge(f: Pick<FriendRhythm, 'id' | 'full_name'>, message?: string): Promise<boolean> {
  const msg = message?.trim();
  const { data, error } = await supabase.rpc('nudge_friend', msg ? { p_friend: f.id, p_message: msg } : { p_friend: f.id });
  const first = f.full_name.split(' ')[0];
  if (error) { Alert.alert(t('rhythm.nudge'), t('rhythm.nudgeFailed')); return false; }
  if (data === 'already') { Alert.alert(t('rhythm.alreadyTitle'), t('rhythm.alreadyText', { name: first })); return true; }
  if (data !== 'sent') { Alert.alert(t('rhythm.nudge'), t('rhythm.cannot', { name: first })); return false; }
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  return true;
}

const lastLabel = (f: FriendRhythm) => (f.daysAgo === null ? t('rhythm.inactive') : f.daysAgo === 0 ? t('rhythm.today') : f.daysAgo === 1 ? t('rhythm.yesterday') : t('rhythm.daysAgo', { n: f.daysAgo }));

function Week({ f }: { f: FriendRhythm }) {
  const todayIdx = (new Date().getDay() + 6) % 7;
  return (
    <View style={{ flexDirection: 'row', gap: 5 }}>
      {DAY_LETTERS.map((l, i) => {
        const hit = f.posted[i];
        const today = i === todayIdx && !hit;
        return (
          <View key={i} style={{ width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: hit ? '#fff' : 'transparent', borderWidth: today ? 1.5 : 0, borderColor: '#fff' }}>
            <Text style={{ color: hit ? '#000' : i < todayIdx ? 'rgba(255,255,255,0.3)' : '#fff', fontSize: 9, fontFamily: F.extrabold }}>{l}</Text>
          </View>
        );
      })}
    </View>
  );
}

export function CircleRhythmCard({ onOpenProfile, reloadKey }: { onOpenProfile: (id: string) => void; reloadKey?: unknown }) {
  const [data, setData] = useState<CircleRhythm | null>(null);
  const [open, setOpen] = useState(false);
  const [nudged, setNudged] = useState<Set<string>>(new Set());
  const doNudge = async (f: FriendRhythm) => { if (await sendNudge(f)) setNudged(prev => new Set(prev).add(f.id)); };
  useEffect(() => { loadCircleRhythm(reloadKey !== undefined && reloadKey !== 0).then(setData).catch(() => setData(null)); }, [reloadKey]);

  if (!data || data.total === 0) return null;
  const pct = Math.round((data.active / data.total) * 100);
  const nudge = data.toNudge.slice(0, 3);

  return (
    <GlassCard radius={28} style={{ marginBottom: 12 }}>
      <TouchableOpacity activeOpacity={0.85} onPress={() => { Haptics.selectionAsync().catch(() => {}); setOpen(o => !o); }} style={{ padding: 16 }} accessibilityLabel={t('rhythm.a11y')}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="pulse" size={13} color="rgba(255,255,255,0.55)" />
            <Text style={label}>{t('rhythm.title')}</Text>
          </View>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color="rgba(255,255,255,0.5)" />
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 8 }}>
          <Text style={{ color: '#fff', fontSize: 28, fontFamily: F.black, letterSpacing: -0.8 }}>{data.active}<Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 17, fontFamily: F.semibold, letterSpacing: 0 }}>{` / ${data.total}`}</Text></Text>
          <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 14, fontFamily: F.regular }}>{t('rhythm.postedThisWeek')}</Text>
        </View>
        <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.16)', marginTop: 8, overflow: 'hidden' }}>
          <View style={{ width: `${pct}%`, height: '100%', backgroundColor: '#fff', borderRadius: 4 }} />
        </View>

        {FEATURES.manualNudges && nudge.length > 0 ? (
          <View style={{ marginTop: 12 }}>
            <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13, fontFamily: F.semibold }}>{t('rhythm.toNudge')}</Text>
            {nudge.map(f => {
              const done = nudged.has(f.id);
              return (
                <View key={f.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 }}>
                  <TouchableOpacity onPress={() => onOpenProfile(f.id)} activeOpacity={0.8} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Face f={f} size={30} />
                    <Text style={{ color: '#fff', fontSize: 14, fontFamily: F.semibold }} numberOfLines={1}>{f.full_name.split(' ')[0]}</Text>
                    <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: 12, fontFamily: F.regular }}>{f.daysAgo === null ? t('rhythm.inactive') : t('rhythm.daysWithout', { n: f.daysAgo })}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => doNudge(f)}
                    disabled={done}
                    activeOpacity={0.85}
                    accessibilityLabel={done ? t('rhythm.nudgedName', { name: f.full_name }) : t('rhythm.nudgeName', { name: f.full_name })}
                    style={{ height: 32, borderRadius: 16, paddingHorizontal: 14, backgroundColor: done ? 'transparent' : '#fff', borderWidth: done ? 1 : 0, borderColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' }}
                  >
                    <Text style={{ color: done ? 'rgba(255,255,255,0.6)' : '#000', fontSize: 13, fontFamily: F.extrabold }}>{done ? t('rhythm.nudged') : t('rhythm.nudgeBtn')}</Text>
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        ) : data.active > 0 ? (
          <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13, fontFamily: F.semibold, marginTop: 14 }}>{t('rhythm.allGood')}</Text>
        ) : null}
      </TouchableOpacity>

      {open && (
        <View style={{ paddingHorizontal: 18, paddingBottom: 14, gap: 4 }}>
          <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.12)', marginBottom: 8 }} />
          {data.friends.map(f => (
            <TouchableOpacity key={f.id} onPress={() => onOpenProfile(f.id)} activeOpacity={0.8} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 }}>
              <Face f={f} size={36} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#fff', fontSize: 15, fontFamily: F.bold }} numberOfLines={1}>{f.full_name}</Text>
                <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: 12, fontFamily: F.regular }}>{f.quota > 1 ? t('goal.thisWeek', { done: f.done, per: f.quota }) : lastLabel(f)}</Text>
              </View>
              <Week f={f} />
            </TouchableOpacity>
          ))}
        </View>
      )}
    </GlassCard>
  );
}
