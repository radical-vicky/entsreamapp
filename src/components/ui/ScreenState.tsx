import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { COLORS, RADIUS, SPACING, TYPOGRAPHY } from '../../theme';

type Props = {
  icon: keyof typeof Feather.glyphMap;
  iconColor?: string;
  title: string;
  message: string;
  action?: {
    label: string;
    onPress: () => void;
    loading?: boolean;
    variant?: 'primary' | 'ghost';
  };
};

export default function ScreenState({
  icon,
  iconColor = COLORS.textSecondary,
  title,
  message,
  action,
}: Props) {
  return (
    <View style={styles.container}>
      <View style={styles.iconCircle}>
        <Feather name={icon} size={24} color={iconColor} />
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.message}>{message}</Text>
      {action ? (
        <Pressable
          style={({ pressed }) => [
            action.variant === 'ghost' ? styles.ghostBtn : styles.primaryBtn,
            pressed && styles.pressed,
          ]}
          onPress={action.onPress}
          disabled={action.loading}
        >
          {action.loading ? (
            <ActivityIndicator
              color={
                action.variant === 'ghost'
                  ? COLORS.textPrimary
                  : COLORS.textInverse
              }
              size="small"
            />
          ) : (
            <Text
              style={
                action.variant === 'ghost'
                  ? styles.ghostText
                  : styles.primaryText
              }
            >
              {action.label}
            </Text>
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING['3xl'],
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  title: {
    ...TYPOGRAPHY.h3,
    color: COLORS.textPrimary,
    marginBottom: SPACING.xs,
    textAlign: 'center',
  },
  message: {
    ...TYPOGRAPHY.bodySm,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginBottom: SPACING.lg,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
    paddingHorizontal: SPACING.lg,
    height: 44,
    borderRadius: RADIUS.md,
    minWidth: 130,
  },
  primaryText: {
    ...TYPOGRAPHY.button,
    color: COLORS.textInverse,
  },
  ghostBtn: {
    height: 44,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostText: {
    ...TYPOGRAPHY.button,
    color: COLORS.textPrimary,
  },
  pressed: {
    opacity: 0.85,
  },
});