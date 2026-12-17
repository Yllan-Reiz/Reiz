import { View, Text, TouchableOpacity, ScrollView, RefreshControl, ActivityIndicator, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { CircleWeekPanel } from './CircleWeek';
import { ChallengeCard } from './PromoChallenge';
import { InviteCircleCard } from './InviteCircleCard';
import type { CircleWeek } from '../lib/circleWeek';
import type { Challenge } from '../lib/challenge';
import { GUTTER } from '../constants';
import { F, s } from '../styles';
import { t, formatDate } from '../i18n';

// L'onglet Cercle (17/12/2026, FEATURES.circleTab) : il remplace l'onglet Objectifs, que presque personne n'ouvrait
// (15 objectifs sur 22 créés à l'accueil, la mise à jour se fait en publiant, tout le reste est déjà sur le profil).
// Ici, le jeu entre amis : le défi en cours, puis la semaine du cercle (qui a tenu son rythme, qui est en course,
// qui relancer). Les objectifs, eux, vivent sur le profil.

type Me = { name: string | null; avatar: string | null };

export function CircleTab({ data, loading, me, userId, friendCount, challenge, onOpenChallenge, onOpenProfile, onPost, refreshing, onRefresh, bottomPad }: {
  data: CircleWeek | null;
  loading: boolean;
  me: Me;
  userId: string | null;
  friendCount: number | null;
  challenge: Challenge | null;
  onOpenChallenge: () => void;
  onOpenProfile: (id: string) => void;
  onPost: () => void;
  refreshing: boolean;
  onRefresh: () => void;
  bottomPad: number;
}) {
  const mine = data?.rows.find(r => r.me);
  const todayIdx = data ? 7 - data.daysLeft : 0;
  // Il me reste des séances et je n'ai pas posté aujourd'hui : le bouton pour aller compter dans le tableau.
  const canPost = !!mine && !mine.weekDone && !mine.posted[todayIdx];
  const alone = !!data && data.total < 2;

  return (
    <View style={{ flex: 1 }}>
    <ScrollView
      style={{ flex: 1 }}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingBottom: bottomPad + 24 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#fff" colors={['#fff']} progressBackgroundColor="#1a1a1a" />}
    >
      <View style={{ paddingHorizontal: GUTTER, paddingTop: 22 }}>
        <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 10, fontFamily: F.bold, letterSpacing: 1.5 }} maxFontSizeMultiplier={1.2}>
          {data ? t('circleWeek.weekOf', { date: formatDate(data.monday, { day: 'numeric', month: 'long' }).toUpperCase() }) : t('circleTab.kicker')}
        </Text>
        <Text style={{ color: '#fff', fontSize: 36, lineHeight: 40, fontFamily: F.black, letterSpacing: -1.2, marginTop: 4 }} maxFontSizeMultiplier={1.15}>
          {t('circleTab.title')}
        </Text>
      </View>

      {!!challenge && (
        <View style={{ paddingHorizontal: GUTTER, marginTop: 18 }}>
          <ChallengeCard data={challenge} onOpen={onOpenChallenge} />
        </View>
      )}

      <View style={{ paddingHorizontal: GUTTER, marginTop: challenge ? 4 : 18 }}>
        {!data && loading && (
          <View style={{ height: 220, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#fff" /></View>
        )}
        {!!data && !alone && <CircleWeekPanel data={data} me={me} onOpenProfile={onOpenProfile} />}
        {(alone || (!data && !loading)) && (
          <View style={{ paddingVertical: 8 }}>
            <Text style={{ color: '#fff', fontSize: 20, lineHeight: 25, fontFamily: F.black, letterSpacing: -0.5 }} maxFontSizeMultiplier={1.2}>{t('circleTab.emptyTitle')}</Text>
            <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 14, lineHeight: 20, fontFamily: F.regular, marginTop: 6, marginBottom: 14 }} maxFontSizeMultiplier={1.2}>{t('circleTab.emptyText')}</Text>
          </View>
        )}
      </View>
      {(alone || (!data && !loading)) && <InviteCircleCard userId={userId} friendCount={friendCount} />}

      {!!data && !alone && canPost && (
        <View style={{ paddingHorizontal: GUTTER, marginTop: 16 }}>
          <TouchableOpacity style={s.btn} onPress={onPost} activeOpacity={0.85} accessibilityRole="button">
            <Text style={s.btnText} maxFontSizeMultiplier={1.2}>{t('circleWeek.postCta')}</Text>
          </TouchableOpacity>
        </View>
      )}

      {!!data && !alone && (
        <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 13, lineHeight: 19, fontFamily: F.regular, textAlign: 'center', marginTop: 16, marginHorizontal: GUTTER + 14 }} maxFontSizeMultiplier={1.2}>
          {t('circleWeek.rule')}
        </Text>
      )}
    </ScrollView>
    {/* Sous l'en-tête fixe (logo, cloche), la liste qui défile s'éteint dans le noir au lieu d'être coupée net. */}
    <LinearGradient pointerEvents="none" colors={['#0a0a0a', 'rgba(10,10,10,0.62)', 'rgba(10,10,10,0)']} locations={[0, 0.42, 1]} style={st.fade} />
    </View>
  );
}

const st = StyleSheet.create({
  fade: { position: 'absolute', top: 0, left: 0, right: 0, height: 22 },
});
