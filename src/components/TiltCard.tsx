import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View, Animated, PanResponder, StyleSheet, AccessibilityInfo } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';

// Carte en relief qui suit le doigt (11/12/2026, Yllan : « quand je touche la carte, elle flotte, réactive au
// tactile »). Le doigt appuie sur la carte : le côté touché s'enfonce, la carte se soulève un peu, un reflet passe
// dessus, et au lâcher elle revient à plat avec un léger rebond. Rien de natif ajouté (Animated + PanResponder de
// React Native), donc ça part aussi par mise à jour à distance. Le reflet est posé AU-DESSUS de la carte, hors de la
// vue capturée par captureRef : l'image envoyée sur Instagram reste la carte à plat, sans reflet.
// « Réduire les animations » d'iOS ou d'Android : la carte reste immobile.

const MAX_TILT = 12; // degrés, au bord de la carte
const LIFT = 1.035;
const PAD = 28; // place autour de la carte pour son inclinaison et son agrandissement

export function TiltCard({ children, radius }: { children: ReactNode; radius: number }) {
  const box = useRef<View>(null);
  const origin = useRef({ x: 0, y: 0, w: 1, h: 1 });
  const tx = useRef(new Animated.Value(0)).current; // -1 (bord gauche) à 1 (bord droit)
  const ty = useRef(new Animated.Value(0)).current; // -1 (haut) à 1 (bas)
  const held = useRef(new Animated.Value(0)).current; // 0 au repos, 1 sous le doigt
  const [still, setStill] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setStill).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => sub.remove();
  }, []);

  const responder = useMemo(() => {
    const follow = (pageX: number, pageY: number) => {
      const { x, y, w, h } = origin.current;
      const nx = Math.max(-1, Math.min(1, ((pageX - x) / w) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, ((pageY - y) / h) * 2 - 1));
      // Ressort raide : la carte colle au doigt sans saccade quand le doigt va vite.
      Animated.spring(tx, { toValue: nx, stiffness: 420, damping: 30, mass: 0.6, useNativeDriver: true }).start();
      Animated.spring(ty, { toValue: ny, stiffness: 420, damping: 30, mass: 0.6, useNativeDriver: true }).start();
    };
    const settle = () => {
      // Retour à plat plus souple, avec un petit rebond : la carte « retombe ».
      Animated.spring(tx, { toValue: 0, stiffness: 170, damping: 11, mass: 0.8, useNativeDriver: true }).start();
      Animated.spring(ty, { toValue: 0, stiffness: 170, damping: 11, mass: 0.8, useNativeDriver: true }).start();
      Animated.spring(held, { toValue: 0, stiffness: 200, damping: 18, useNativeDriver: true }).start();
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: e => {
        const { pageX, pageY } = e.nativeEvent;
        Haptics.selectionAsync().catch(() => {});
        Animated.spring(held, { toValue: 1, stiffness: 320, damping: 22, useNativeDriver: true }).start();
        box.current?.measureInWindow((x, y, w, h) => {
          origin.current = { x, y, w: w || 1, h: h || 1 };
          follow(pageX, pageY);
        });
      },
      onPanResponderMove: (_e, g) => follow(g.moveX, g.moveY),
      onPanResponderRelease: settle,
      onPanResponderTerminate: settle,
      onPanResponderTerminationRequest: () => true,
    });
  }, [tx, ty, held]);

  if (still) return <>{children}</>;

  const rotateY = tx.interpolate({ inputRange: [-1, 1], outputRange: [`-${MAX_TILT}deg`, `${MAX_TILT}deg`] });
  const rotateX = ty.interpolate({ inputRange: [-1, 1], outputRange: [`${MAX_TILT}deg`, `-${MAX_TILT}deg`] });
  const scale = held.interpolate({ inputRange: [0, 1], outputRange: [1, LIFT] });
  const lift = held.interpolate({ inputRange: [0, 1], outputRange: [0, -6] });
  // Le reflet glisse à l'opposé du doigt, comme une lumière fixe au-dessus d'une carte qui bouge.
  const shineX = tx.interpolate({ inputRange: [-1, 1], outputRange: [60, -60] });
  const shineY = ty.interpolate({ inputRange: [-1, 1], outputRange: [80, -80] });

  // Cadre qui « aplatit » la carte inclinée (iOS) : sans lui, la moitié qui s'enfonce passe derrière le fond flouté de
  // la feuille et disparaît en biais (vu au simulateur le 11/12/2026). Une vue qui coupe ses bords dessine ses enfants
  // dans son propre plan. La marge laisse de la place à la carte soulevée, sans rien changer à la mise en page.
  return (
    <View style={{ overflow: 'hidden', padding: PAD, margin: -PAD }}>
    <Animated.View
      ref={box}
      collapsable={false}
      {...responder.panHandlers}
      style={{ transform: [{ perspective: 900 }, { translateY: lift }, { rotateX }, { rotateY }, { scale }] }}
    >
      {children}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}>
        <Animated.View style={{ position: 'absolute', top: '-50%', left: '-50%', width: '200%', height: '200%', opacity: held, transform: [{ translateX: shineX }, { translateY: shineY }] }}>
          <LinearGradient
            colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.2)', 'rgba(255,255,255,0)']}
            locations={[0.3, 0.5, 0.7]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      </View>
    </Animated.View>
    </View>
  );
}
