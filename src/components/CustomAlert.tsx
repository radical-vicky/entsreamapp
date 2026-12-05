import { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { COLORS, RADIUS, SPACING, TYPOGRAPHY } from '../theme';

type AlertType = 'success' | 'error' | 'info';

type Props = {
  visible: boolean;
  type: AlertType;
  title: string;
  message?: string;
  onClose: () => void;
};

const TYPE_CONFIG: Record<AlertType, { icon: keyof typeof Feather.glyphMap; color: string; bg: string }> = {
  success: { icon: 'check',   color: COLORS.success, bg: 'rgba(74,222,128,0.12)' },
  error:   { icon: 'x',       color: COLORS.danger,  bg: 'rgba(244,91,91,0.12)' },
  info:    { icon: 'info',    color: COLORS.primary, bg: COLORS.primaryMuted },
};

export default function CustomAlert({ visible, type, title, message, onClose }: Props) {
  const scale = useRef(new Animated.Value(0.96)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      Animated.parallel([
        Animated.timing(opacity, { toValue: 1, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(scale,   { toValue: 1, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]).start();
    } else {
      scale.setValue(0.96);
      opacity.setValue(0);
    }
  }, [visible, scale, opacity]);

  const cfg = TYPE_CONFIG[type];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Animated.View style={[styles.card, { opacity, transform: [{ scale }] }]}>
          <Pressable style={styles.inner} onPress={(e) => e.stopPropagation()}>
            <View style={[styles.iconWrap, { backgroundColor: cfg.bg }]}>
              <Feather name={cfg.icon} size={20} color={cfg.color} />
            </View>

            <Text style={[TYPOGRAPHY.h3, { color: COLORS.textPrimary, textAlign: 'center', marginBottom: 6 }]}>
              {title}
            </Text>

            {message ? (
              <Text style={[TYPOGRAPHY.bodySm, { color: COLORS.textSecondary, textAlign: 'center', marginBottom: SPACING.lg }]}>
                {message}
              </Text>
            ) : null}

            <Pressable
              onPress={onClose}
              style={({ pressed }) => [
                styles.button,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={[TYPOGRAPHY.button, { color: COLORS.textInverse }]}>OK</Text>
            </Pressable>
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: COLORS.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  card: {
    width: '100%',
    maxWidth: 300,
    backgroundColor: COLORS.surfaceRaised,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
  },
  inner: {
    alignItems: 'center',
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  button: {
    width: '100%',
    backgroundColor: COLORS.primary,
    paddingVertical: 12,
    borderRadius: RADIUS.md,
    alignItems: 'center',
  },
});