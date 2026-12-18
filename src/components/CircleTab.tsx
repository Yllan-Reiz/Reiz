import { memo, useRef, useState } from 'react';
import { View, Text, ScrollView, RefreshControl, ActivityIndicator, StyleSheet, TouchableOpacity, useWindowDimensions } from 'react-native';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { CircleWeekPanel } from './CircleWeek';
import { ChallengeCard } from './PromoChallenge';
import { InviteCircleCard } from './InviteCircleCard';
import type { CircleWeek } from '../lib/circleWeek';
import type { Challenge } from '../lib/challenge';
import { GUTTER } from '../constants';
import { F } from '../styles';
import { t, formatDate } from '../i18n';
import { track } from '../lib/track';

// L'onglet Cercle (17/12/2026, FEATURES.circleTab) : il remplace l'onglet Objectifs, que presque personne n'ouvrait
// (15 objectifs sur 22 créés à l'accueil, la mise à jour se fait en publiant, tout le reste est déjà sur le profil).
// Ici, le jeu entre amis : le défi en cours, puis la semaine du cercle (qui a tenu son rythme, qui est en course,
// qui relancer). Les objectifs, eux, vivent sur le profil.

type Me = { name: string | null; avatar: string | null };

function CircleTabImpl({ data, loading, me, userId, friendCount, challenge, onOpenChallenge, onOpenProfile, refreshing, onRefresh, bottomPad }: {
  data: CircleWeek | null;
  loading: boolean;
  me: Me;
  userId: string | null;
  friendCount: number | null;
  challenge: Challenge | null;
  onOpenChallenge: () => void;
  onOpenProfile: (id: string) => void;
  onPost?: () => void;
  refreshing: boolean;
  onRefresh: () => void;
  bottomPad: number;
}) {
  // « Poster ma séance » retiré (17/12/2026, demande de Yllan) : le « + » de la barre du bas suffit.
  const { width } = useWindowDimensions();
  const alone = !!data && data.total < 2;
  const zero = data ? data.rows.filter(r => r.place === null).length : 0;
  // Deux pages qu'on fait glisser, comme le tableau d'avant (demande de Yllan, 17/12/2026) : « Classement » et
  // « Pas encore posté ». Deux mots blancs en haut, sans bulle ; seulement s'il y a quelqu'un à zéro.
  const tabs = !!data && !alone && zero > 0;
  const [page, setPage] = useState(0);
  const pager = useRef<ScrollView>(null);
  const shown = useRef(0);
  const show = (i: number, by: 'tap' | 'swipe') => {
    if (shown.current === i) return;
    shown.current = i;
    setPage(i);
    track('circle_week_tab', { tab: i === 1 ? 'waiting' : 'board', by, waiting: zero }, 'circle');
  };
  const go = (i: number) => {
    Haptics.selectionAsync().catch(() => {});
    show(i, 'tap');
    pager.current?.scrollTo({ x: i * width, animated: true });
  };
  const refresh = <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#fff" colors={['#fff']} progressBackgroundColor="#1a1a1a" />;
  const pageStyle = { paddingTop: 18, paddingBottom: bottomPad + 24 };

  const board = (
    <>
      {!!challenge && (
        <View style={{ paddingHorizontal: GUTTER }}>
          <ChallengeCard data={challenge} onOpen={onOpenChallenge} />
        </View>
      )}
      <View style={{ paddingHorizontal: GUTTER, marginTop: challenge ? 4 : 0 }}>
        {!data && loading && (
          <View style={{ height: 220, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#fff" /></View>
        )}
        {!!data && !alone && <CircleWeekPanel data={data} me={me} onOpenProfile={onOpenProfile} page="board" />}
        {(alone || (!data && !loading)) && (
          <View style={{ paddingVertical: 8 }}>
            <Text style={{ color: '#fff', fontSize: 20, lineHeight: 25, fontFamily: F.black, letterSpacing: -0.5 }} maxFontSizeMultiplier={1.2}>{t('circleTab.emptyTitle')}</Text>
            <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 14, lineHeight: 20, fontFamily: F.regular, marginTop: 6, marginBottom: 14 }} maxFontSizeMultiplier={1.2}>{t('circleTab.emptyText')}</Text>
          </View>
        )}
      </View>
      {(alone || (!data && !loading)) && <InviteCircleCard userId={userId} friendCount={friendCount} />}
      {!!data && !alone && <Text style={st.note} maxFontSizeMultiplier={1.2}>{t('circleWeek.rateRule')}</Text>}
    </>
  );

  return (
    <View style={{ flex: 1 }}>
      {/* Titre et onglets fixes ; les pages défilent dessous et s'y fondent. */}
      <View style={{ paddingHorizontal: GUTTER, paddingTop: 22 }}>
        <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 10, fontFamily: F.bold, letterSpacing: 1.5 }} maxFontSizeMultiplier={1.2}>
          {data ? t('circleWeek.weekOf', { date: formatDate(data.monday, { day: 'numeric', month: 'long' }).toUpperCase() }) : t('circleTab.kicker')}
        </Text>
        <Text style={{ color: '#fff', fontSize: 36, lineHeight: 40, fontFamily: F.black, letterSpacing: -1.2, marginTop: 4 }} maxFontSizeMultiplier={1.15}>
          {t('circleTab.title')}
        </Text>
        {tabs && (
          <View accessibilityRole="tablist" style={{ flexDirection: 'row', justifyContent: 'center', gap: width < 350 ? 22 : 30, marginTop: 10 }}>
            {[t('circleWeek.tabBoard'), t('circleWeek.tabWaiting')].map((name, i) => (
              <TouchableOpacity
                key={i}
                onPress={() => go(i)}
                activeOpacity={0.7}
                hitSlop={{ top: 6, bottom: 6, left: 10, right: 10 }}
                accessibilityRole="tab"
                accessibilityState={{ selected: page === i }}
                accessibilityLabel={i === 1 ? `${name}, ${zero}` : name}
                style={st.tab}
              >
                <Text style={[st.tabText, page === i && st.tabTextOn]} maxFontSizeMultiplier={1.15}>{name}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>

      <View style={{ flex: 1 }}>
        {tabs ? (
          <ScrollView
            ref={pager}
            horizontal
            pagingEnabled
            bounces={false}
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={e => show(Math.round(e.nativeEvent.contentOffset.x / width), 'swipe')}
            style={{ flex: 1 }}
          >
            <ScrollView style={{ width }} contentContainerStyle={pageStyle} showsVerticalScrollIndicator={false} refreshControl={refresh}>
              {board}
            </ScrollView>
            <ScrollView style={{ width }} contentContainerStyle={pageStyle} showsVerticalScrollIndicator={false} refreshControl={refresh}>
              <View style={{ paddingHorizontal: GUTTER }}>
                <CircleWeekPanel data={data!} me={me} onOpenProfile={onOpenProfile} page="waiting" />
              </View>
              <Text style={st.note} maxFontSizeMultiplier={1.2}>{t('circleWeek.nudgeRule')}</Text>
            </ScrollView>
          </ScrollView>
        ) : (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={pageStyle} showsVerticalScrollIndicator={false} refreshControl={refresh}>
            {board}
          </ScrollView>
        )}
        {/* Sous le titre fixe, la liste qui défile s'éteint dans le noir au lieu d'être coupée net. */}
        <LinearGradient pointerEvents="none" colors={['#0a0a0a', 'rgba(10,10,10,0.62)', 'rgba(10,10,10,0)']} locations={[0, 0.42, 1]} style={st.fade} />
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  fade: { position: 'absolute', top: 0, left: 0, right: 0, height: 18 },
  note: { color: 'rgba(255,255,255,0.6)', fontSize: 13, lineHeight: 19, fontFamily: F.regular, textAlign: 'center', marginTop: 16, marginHorizontal: GUTTER + 14 },
  // Les deux onglets : du texte seul, même graisse pour les deux (rien ne bouge quand on change), seul le blanc change.
  tab: { height: 36, alignItems: 'center', justifyContent: 'center' },
  tabText: { color: 'rgba(255,255,255,0.5)', fontSize: 16, lineHeight: 20, fontFamily: F.bold, letterSpacing: -0.2 },
  tabTextOn: { color: '#fff' },
});

// Mémorisé (18/12/2026) : Main se redessine à chaque onglet changé ou fenêtre ouverte ; cet onglet, gardé monté,
// ne se redessine plus que si ce qu'il reçoit a vraiment changé (Main lui passe des fonctions stables).
export const CircleTab = memo(CircleTabImpl);
