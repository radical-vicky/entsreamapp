import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Dimensions } from 'react-native';
import { COLORS, SPACING } from '../../theme';

const { width } = Dimensions.get('window');

type Props = {
  cardWidth?: number;
  cardHeight?: number;
};

export default function SkeletonCard({ cardWidth, cardHeight }: Props) {
  const pulse = useRef(new Animated.Value(0.3)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.7,
          duration: 800,
          useNativeDriver: true,
          easing: Easing.inOut(Easing.ease),
        }),
        Animated.timing(pulse, {
          toValue: 0.3,
          duration: 800,
          useNativeDriver: true,
          easing: Easing.inOut(Easing.ease),
        }),
      ])
    );
    animation.start();
    return () => animation.stop();
  }, [pulse]);

  const resolvedWidth =
    cardWidth ?? (width - SPACING.md * 2 - SPACING.xs * 2) / 3;
  const resolvedHeight = cardHeight ?? resolvedWidth * 1.4;

  return (
    <Animated.View
      style={[
        styles.card,
        {
          width: resolvedWidth,
          height: resolvedHeight,
          opacity: pulse,
          backgroundColor: COLORS.surface,
        },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 0,
  },
});