import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
  TextStyle,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { COLORS, RADIUS, SPACING, TYPOGRAPHY } from '../theme';

type Variant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

type Props = {
  title: string;
  onPress?: () => void;
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  disabled?: boolean;
  icon?: keyof typeof Feather.glyphMap;
  iconRight?: keyof typeof Feather.glyphMap;
  fullWidth?: boolean;
  style?: ViewStyle;
  textStyle?: TextStyle;
};

const SIZES: Record<Size, { height: number; px: number; radius: number; text: TextStyle }> = {
  sm: { height: 36, px: 14, radius: RADIUS.sm, text: TYPOGRAPHY.label },
  md: { height: 44, px: 18, radius: RADIUS.md, text: TYPOGRAPHY.button },
  lg: { height: 52, px: 22, radius: RADIUS.md, text: TYPOGRAPHY.button },
};

export default function CustomButton({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  icon,
  iconRight,
  fullWidth = true,
  style,
  textStyle,
}: Props) {
  const isDisabled = disabled || loading;
  const s = SIZES[size];

  const palette = getPalette(variant);
  const iconColor = palette.text.color as string;

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        {
          height: s.height,
          paddingHorizontal: s.px,
          borderRadius: s.radius,
          backgroundColor: palette.bg,
          borderColor: palette.border ?? 'transparent',
          borderWidth: palette.border ? 1 : 0,
        },
        fullWidth && styles.fullWidth,
        pressed && !isDisabled && styles.pressed,
        isDisabled && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={iconColor} size="small" />
      ) : (
        <View style={styles.row}>
          {icon ? <Feather name={icon} size={16} color={iconColor} style={{ marginRight: SPACING.sm - 2 }} /> : null}
          <Text style={[s.text, palette.text, textStyle]} numberOfLines={1}>
            {title}
          </Text>
          {iconRight ? <Feather name={iconRight} size={16} color={iconColor} style={{ marginLeft: SPACING.sm - 2 }} /> : null}
        </View>
      )}
    </Pressable>
  );
}

function getPalette(variant: Variant): { bg: string; text: TextStyle; border?: string } {
  switch (variant) {
    case 'primary':
      return { bg: COLORS.primary, text: { color: COLORS.textInverse } };
    case 'secondary':
      return { bg: COLORS.surfaceRaised, text: { color: COLORS.textPrimary } };
    case 'outline':
      return { bg: 'transparent', text: { color: COLORS.textPrimary }, border: COLORS.border };
    case 'ghost':
      return { bg: 'transparent', text: { color: COLORS.primary } };
    case 'danger':
      return { bg: COLORS.danger, text: { color: '#FFFFFF' } };
  }
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullWidth: {
    width: '100%',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.85,
  },
  disabled: {
    opacity: 0.5,
  },
});