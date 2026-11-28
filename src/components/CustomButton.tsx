import { TouchableOpacity, Text, StyleSheet, ViewStyle } from 'react-native';
import { COLORS, SPACING } from '../theme';

type Props = {
  title: string;
  onPress?: () => void;
  type?: 'primary' | 'outline';
  style?: ViewStyle;
};

export default function CustomButton({ title, onPress, type = 'primary', style }: Props) {
  const isPrimary = type === 'primary';

  return (
    <TouchableOpacity
      style={[styles.button, isPrimary ? styles.primaryBtn : styles.outlineBtn, style]}
      onPress={onPress}
    >
      <Text style={[styles.text, isPrimary ? styles.primaryText : styles.outlineText]}>
        {title}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: { width: '100%', paddingVertical: SPACING.md, alignItems: 'center', justifyContent: 'center', marginVertical: SPACING.sm, borderRadius: 12 },
  primaryBtn: { backgroundColor: COLORS.primary },
  outlineBtn: { borderWidth: 1, borderColor: COLORS.border },
  text: { fontSize: 16, fontWeight: 'bold' },
  primaryText: { color: '#000' },
  outlineText: { color: COLORS.textPrimary },
});

