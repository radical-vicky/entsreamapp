import { Image, StyleSheet, Text, View } from 'react-native';
import { COLORS, RADIUS } from '../../theme';

type Props = {
  uri?: string | null;
  name: string;
  size?: number;
  borderWidth?: number;
  borderColor?: string;
};

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? '').join('');
}

export default function Avatar({
  uri,
  name,
  size = 32,
  borderWidth = 0,
  borderColor = COLORS.border,
}: Props) {
  const containerStyle = {
    width: size,
    height: size,
    borderRadius: RADIUS.pill,
    borderWidth,
    borderColor,
    overflow: 'hidden' as const,
  };

  if (uri) {
    return <Image source={{ uri }} style={containerStyle} />;
  }

  return (
    <View
      style={[
        styles.fallback,
        containerStyle,
        { backgroundColor: COLORS.surfaceRaised },
      ]}
    >
      <Text
        style={[
          styles.initials,
          { fontSize: size * 0.4, color: COLORS.textSecondary },
        ]}
      >
        {getInitials(name) || '?'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: {
    fontWeight: '700',
  },
});