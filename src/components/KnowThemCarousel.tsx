import { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert, useWindowDimensions, type NativeSyntheticEvent, type NativeScrollEvent } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { signAvatars } from '../lib/storage';
import { frError } from '../lib/helpers';
import { track } from '../lib/track';
import { GlassCard } from './GlassSurface';
import { Avatar } from './FriendsGlassView';
import { WithSeal } from './Ambassador';
import { GUTTER } from '../constants';
import { F } from '../styles';
import { t, tp } from '../i18n';

// « Tu connais peut-être » dans le fil (02/12/2026, enquête « pourquoi personne ne s'ajoute »).
// Constat : 211 paires de membres avaient au moins deux amis en commun sans être reliées, pour 165 amitiés en tout.
// Ces suggestions existaient déjà (fonction suggest_friends), mais seulement dans l'onglet Amis, sous d'autres blocs.
// Ici, les amis de tes amis, ceux qui ont le plus d'amis en commun d'abord, avec le même dessin que « Nouveaux sur
// Reiz » de l'onglet Amis. Rien ne s'affiche à moins de deux personnes à proposer.
//   - la croix d'une carte : cette personne n'est plus proposée (même liste que la croix de l'onglet Amis) ;
//   - la croix du titre : la rangée disparaît pour 14 jours.
// Retour arrière : FEATURES.feedSuggestions = false (features.ts), le fil redevient celui d'avant.

type Person = { id: string; full_name: string; username: string; avatar_url: string | null; mutual: number };

// Trois dispositions essayées le 02/12/2026. Yllan a retenu « list » ; les deux autres restent pour revenir en arrière.
//   list   : une liste qui défile de haut en bas dans un cadre de deux lignes et demie, avec un fondu noir en bas
//            (la troisième ligne, à moitié visible, dit qu'il y en a d'autres) ;
//   row    : les mêmes lignes dans une rangée horizontale ;
//   column : cartes en colonne (photo au-dessus) dans une rangée horizontale, le premier essai.
const LAYOUT = 'list' as 'list' | 'row' | 'column';
// Liste : une ligne = photo de 44 + deux marges de 10. Deux lignes entières, la moitié de la troisième.
const LIST_ROW_H = 64;
const LIST_GAP = 8;
const LIST_HEIGHT = 4 + LIST_ROW_H * 2 + LIST_GAP * 2 + LIST_ROW_H / 2;
const LIST_FADE = 56;
// Largeur d'une carte en ligne : 300 au plus, et toujours un bout de la carte suivante visible (écrans de 320).
const ROW_MAX_WIDTH = 300;
const ROW_PEEK = 28;
const MAX_CARDS = 8;
const MIN_CARDS = 2;
const SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;
// La même clé que l'onglet Amis (FriendsTab) : une personne écartée là-bas ne revient pas ici, et inversement.
const hiddenKey = (uid: string) => `reiz.suggest.hidden.${uid}`;
const snoozeKey = (uid: string) => `reiz.feedsuggest.snooze.${uid}`;

export function KnowThemCarousel({ userId, reloadKey, onOpenProfile }: { userId: string; reloadKey?: number; onOpenProfile: (id: string) => void }) {
  const [people, setPeople] = useState<Person[]>([]);
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const counted = useRef(false);
  // Liste : arrivé en bas, le fondu s'efface (il n'y a plus rien à découvrir).
  const [atEnd, setAtEnd] = useState(false);
  // Et dès qu'on a fait glisser, un fondu plus court en haut : la ligne qui sort n'est pas coupée net.
  const [atTop, setAtTop] = useState(true);
  const onListScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
    const end = contentOffset.y + layoutMeasurement.height >= contentSize.height - 12;
    if (end !== atEnd) setAtEnd(end);
    const top = contentOffset.y <= 4;
    if (top !== atTop) setAtTop(top);
  };
  const { width: screenW } = useWindowDimensions();
  const rowWidth = Math.min(ROW_MAX_WIDTH, screenW - GUTTER - 10 - ROW_PEEK);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [snooze, hiddenRaw] = await Promise.all([
        AsyncStorage.getItem(snoozeKey(userId)).catch(() => null),
        AsyncStorage.getItem(hiddenKey(userId)).catch(() => null),
      ]);
      if (snooze && Date.now() - Number(snooze) < SNOOZE_MS) { if (alive) setPeople([]); return; }
      let hidden: string[] = [];
      try { hidden = JSON.parse(hiddenRaw || '[]'); } catch {}
      // suggest_friends écarte déjà mes amis, les demandes en cours, les blocages et ceux qui ne veulent pas être proposés.
      const { data } = await supabase.rpc('suggest_friends', { p_limit: 12 });
      const list = ((data as Person[]) || []).filter(u => !hidden.includes(u.id)).slice(0, MAX_CARDS);
      const signed = await signAvatars(list.map(u => u.avatar_url));
      list.forEach(u => { if (u.avatar_url) u.avatar_url = signed[u.avatar_url] ?? null; });
      if (!alive) return;
      setPeople(list);
      // Une fois par ouverture de l'app : combien de personnes la rangée a montrées.
      if (list.length >= MIN_CARDS && !counted.current) {
        counted.current = true;
        track('suggest_view', { n: list.length }, 'feed');
      }
    })().catch(() => {});
    return () => { alive = false; };
  }, [userId, reloadKey]);

  const add = async (u: Person) => {
    if (busy || sent.has(u.id)) return;
    setBusy(u.id);
    const { error } = await supabase.from('friendships').insert({ requester_id: userId, receiver_id: u.id, status: 'pending' });
    setBusy(null);
    // 23505 : une demande existe déjà entre vous deux, « Envoyé » dit vrai.
    if (error && error.code !== '23505') { Alert.alert(t('common.error'), frError(error)); return; }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    if (!error) track('friend_request', { from: 'feed_suggest' }, 'feed');
    setSent(prev => new Set(prev).add(u.id));
  };

  const hideOne = async (u: Person) => {
    Haptics.selectionAsync().catch(() => {});
    setPeople(prev => prev.filter(p => p.id !== u.id));
    track('suggest_hide', { all: false }, 'feed');
    try {
      const prev: string[] = JSON.parse((await AsyncStorage.getItem(hiddenKey(userId))) || '[]');
      await AsyncStorage.setItem(hiddenKey(userId), JSON.stringify([...new Set([...prev, u.id])].slice(-200)));
    } catch {}
  };

  const hideAll = () => {
    Haptics.selectionAsync().catch(() => {});
    setPeople([]);
    track('suggest_hide', { all: true }, 'feed');
    AsyncStorage.setItem(snoozeKey(userId), String(Date.now())).catch(() => {});
  };

  if (people.length < MIN_CARDS) return null;

  const addButton = (u: Person, done: boolean, column: boolean) => (
    <TouchableOpacity onPress={() => add(u)} disabled={done || !!busy} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={t('suggest.addA11y', { name: u.full_name })} accessibilityState={{ disabled: done }}
      style={{ height: 34, borderRadius: 17, paddingHorizontal: column ? 18 : 13, marginTop: column ? 10 : 0, backgroundColor: done ? 'transparent' : '#fff', borderWidth: done ? 1 : 0, borderColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center', opacity: busy === u.id ? 0.5 : 1 }}>
      <Text style={{ color: done ? 'rgba(255,255,255,0.6)' : '#000', fontSize: 13, fontFamily: F.extrabold }}>{done ? t('friendsGlass.sent') : t('friends.add')}</Text>
    </TouchableOpacity>
  );

  // Une ligne : photo, prénom et amis en commun, « Ajouter », croix. Comme les lignes « Amis recommandés » de l'onglet
  // Amis. Sert à la liste (pleine largeur) et à la rangée horizontale (largeur donnée).
  const line = (u: Person, width?: number) => {
    const done = sent.has(u.id);
    return (
      <TouchableOpacity key={u.id} onPress={() => onOpenProfile(u.id)} activeOpacity={0.85} style={width ? { width } : undefined} accessibilityRole="button" accessibilityLabel={u.full_name}>
        <GlassCard radius={26}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, paddingRight: done ? 12 : 6, minHeight: LIST_ROW_H }}>
            <Avatar id={u.id} url={u.avatar_url} name={u.full_name} size={44} />
            <View style={{ flex: 1 }}>
              <WithSeal userId={u.id} size={15}><Text style={{ color: '#fff', fontSize: 15, fontFamily: F.bold }} numberOfLines={1}>{u.full_name}</Text></WithSeal>
              {/* Sur un écran étroit, le texte rétrécit un peu plutôt que de finir en « … ». */}
              <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12, fontFamily: F.regular, marginTop: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{tp('friends.mutual', u.mutual)}</Text>
            </View>
            {addButton(u, done, false)}
            {!done && (
              <TouchableOpacity onPress={() => hideOne(u)} hitSlop={{ top: 10, bottom: 10, left: 4, right: 8 }} accessibilityRole="button" accessibilityLabel={t('suggest.hideOne', { name: u.full_name })}
                style={{ width: 20, height: 34, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="close" size={15} color="rgba(255,255,255,0.45)" />
              </TouchableOpacity>
            )}
          </View>
        </GlassCard>
      </TouchableOpacity>
    );
  };

  // Carte en colonne (premier essai) : le dessin de « Nouveaux sur Reiz » dans l'onglet Amis.
  const column = (u: Person) => {
    const done = sent.has(u.id);
    return (
      <TouchableOpacity key={u.id} onPress={() => onOpenProfile(u.id)} activeOpacity={0.85} style={{ width: 140 }} accessibilityRole="button" accessibilityLabel={u.full_name}>
        <GlassCard radius={24}>
          <View style={{ padding: 14, alignItems: 'center' }}>
            <Avatar id={u.id} url={u.avatar_url} name={u.full_name} size={60} />
            <WithSeal userId={u.id} size={15}><Text style={{ color: '#fff', fontSize: 15, fontFamily: F.bold, marginTop: 8 }} numberOfLines={1}>{u.full_name}</Text></WithSeal>
            <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12, fontFamily: F.regular, marginTop: 1 }} numberOfLines={1}>{tp('friends.mutual', u.mutual)}</Text>
            {addButton(u, done, true)}
          </View>
        </GlassCard>
        {!done && (
          <TouchableOpacity onPress={() => hideOne(u)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel={t('suggest.hideOne', { name: u.full_name })}
            style={{ position: 'absolute', top: 8, right: 8, width: 24, height: 24, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="close" size={15} color="rgba(255,255,255,0.45)" />
          </TouchableOpacity>
        )}
      </TouchableOpacity>
    );
  };

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12, fontFamily: F.bold, letterSpacing: 1.5, marginBottom: 6 }}>{t('suggest.maybeKnow')}</Text>
      <TouchableOpacity onPress={hideAll} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={t('suggest.hideAll')} style={{ marginBottom: 6 }}>
        <Ionicons name="close" size={18} color="rgba(255,255,255,0.5)" />
      </TouchableOpacity>
    </View>
  );

  if (LAYOUT === 'list') {
    // Deux personnes : elles tiennent dans le cadre, rien à faire défiler, pas de fondu.
    const scrollable = people.length > 2;
    return (
      <View style={{ marginBottom: 14 }}>
        {header}
        <View style={scrollable ? { height: LIST_HEIGHT } : undefined}>
          <ScrollView nestedScrollEnabled bounces={false} overScrollMode="never" scrollEnabled={scrollable} showsVerticalScrollIndicator={false}
            onScroll={onListScroll} scrollEventThrottle={64}
            contentContainerStyle={{ gap: LIST_GAP, paddingTop: 4, paddingBottom: scrollable ? LIST_FADE / 2 : 0 }}>
            {people.map(u => line(u))}
          </ScrollView>
          {scrollable && !atTop && (
            <LinearGradient pointerEvents="none" colors={['#0a0a0a', 'rgba(10,10,10,0)']} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 28 }} />
          )}
          {/* Le fondu noir du bas : on devine la ligne suivante, donc on sait qu'on peut faire glisser vers le haut. */}
          {scrollable && !atEnd && (
            <LinearGradient pointerEvents="none" colors={['rgba(10,10,10,0)', '#0a0a0a']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: LIST_FADE }} />
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={{ marginBottom: 14 }}>
      {header}
      {/* La rangée va d'un bord à l'autre de l'écran : le fil a une marge de GUTTER de chaque côté. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -GUTTER }} contentContainerStyle={{ gap: 10, paddingHorizontal: GUTTER, paddingTop: 4 }}>
        {people.map(u => (LAYOUT === 'row' ? line(u, rowWidth) : column(u)))}
      </ScrollView>
    </View>
  );
}
