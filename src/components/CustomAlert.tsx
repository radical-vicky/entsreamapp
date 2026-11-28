import { useEffect, useRef } from 'react';
import {
  View, Text, StyleSheet, Modal, Animated, TouchableOpacity, Pressable,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING } from '../theme';

type AlertType = 'success' | 'error' | 'info';

type Props = {
  visible: boolean;
  type: AlertType;
  title: string;
  message?: string;
  onClose: () => void;
};

const typeConfig: Record<AlertType, { icon: keyof typeof Ionicons.glyphMap; color: string; bg: string }> = {
  success: { icon: 'checkmark', color: COLORS.success, bg: 'rgba(76, 175, 80, 0.15)' },
  error: { icon: 'close', color: COLORS.danger, bg: 'rgba(244, 67, 54, 0.15)' },
  info: { icon: 'information', color: COLORS.primary, bg: 'rgba(255, 122, 0, 0.15)' },
};

export default function CustomAlert({ visible, type, title, message, onClose }: Props) {
  const scale = useRef(new Animated.Value(0.95)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      Animated.parallel([
        Animated.spring(scale, { toValue: 1, useNativeDriver: true, friction: 8, tension: 60 }),
        Animated.timing(opacity, { toValue: 1, duration: 150, useNativeDriver: true }),
      ]).start();
    } else {
      scale.setValue(0.95);
      opacity.setValue(0);
    }
  }, [visible, scale, opacity]);

  const cfg = typeConfig[type];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Animated.View style={[styles.card, { opacity, transform: [{ scale }] }]}>
          <Pressable style={styles.innerContent} onPress={(e) => e.stopPropagation()}>
            
            <View style={[styles.iconWrap, { backgroundColor: cfg.bg }]}>
              <Ionicons name={cfg.icon} size={24} color={cfg.color} />
            </View>

            <Text style={styles.title}>{title}</Text>
            {message ? <Text style={styles.message}>{message}</Text> : null}

            <TouchableOpacity style={styles.button} onPress={onClose} activeOpacity={0.8}>
              <Text style={styles.buttonText}>OK</Text>
            </TouchableOpacity>
            
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  card: {
    width: '100%',
    maxWidth: 280, // Reduced from 340
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: SPACING.lg, // Reduced from xl
  },
  innerContent: {
    width: '100%',
    alignItems: 'center',
  },
  iconWrap: {
    width: 48, // Reduced from 64
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  title: {
    fontSize: 18, // Reduced from 22
    fontWeight: '800',
    color: COLORS.textPrimary,
    textAlign: 'center',
    marginBottom: 6,
  },
  message: {
    fontSize: 13, // Reduced from 15
    color: COLORS.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: SPACING.lg,
  },
  button: {
    width: '100%',
    backgroundColor: COLORS.primary,
    paddingVertical: 12, // Reduced from 16
    borderRadius: 10,
    alignItems: 'center',
  },
  buttonText: {
    color: '#000',
    fontWeight: '800',
    fontSize: 15,
    letterSpacing: 0.5,
  },
});
