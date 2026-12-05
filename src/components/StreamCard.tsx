import { Image, Pressable, StyleSheet, Text, View, Dimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { COLORS, RADIUS, SPACING } from '../theme';
import Avatar from './ui/Avatar';

const { width } = Dimensions.get('window');

type Props = {
  id: string;
  creatorName: string;
  creatorAvatar?: string | null;
  creatorCountry?: string | null;
  thumbnailUrl?: string | null;
  viewerCount?: number | null;
  onPress: () => void;
  onCreatorPress?: () => void;
  cardWidth?: number;
  cardHeight?: number;
};

function countryToFlag(code?: string | null) {
  if (!code) return '🌐';
  const cc = code.toUpperCase();
  if (cc.length !== 2) return '🌐';
  return String.fromCodePoint(
    ...[...cc].map((c) => 127397 + c.charCodeAt(0))
  );
}

export default function StreamCard({
  id,
  creatorName,
  creatorAvatar,
  creatorCountry,
  thumbnailUrl,
  viewerCount = 0,
  onPress,
  onCreatorPress,
  cardWidth,
  cardHeight,
}: Props) {
  const resolvedWidth = cardWidth ?? (width - SPACING.md * 2 - SPACING.xs * 2) / 3;
  const resolvedHeight = cardHeight ?? resolvedWidth * 1.4;
  const flag = countryToFlag(creatorCountry);

  const thumbnailSource = thumbnailUrl
    ? { uri: thumbnailUrl }
    : { uri: `https://picsum.photos/seed/${id}/300/400` };

  const formattedViews =
    viewerCount >= 1000
      ? (viewerCount / 1000).toFixed(1) + 'K'
      : viewerCount.toString();

  return (
    <Pressable
      style={({ pressed }) => [
        styles.card,
        { width: resolvedWidth, height: resolvedHeight },
        pressed && styles.pressed,
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Watch ${creatorName}'s live stream`}
    >
      <View style={styles.imageContainer}>
        <Image
          source={thumbnailSource}
          style={styles.image}
          resizeMode="cover"
        />

        <View style={styles.topBadges} pointerEvents="none">
          <View style={styles.liveBadge}>
            <View style={styles.liveDot} />
            <Text style={styles.liveText}>LIVE</Text>
          </View>
          <View style={styles.viewersBadge}>
            <Feather name="eye" size={10} color={COLORS.textPrimary} />
            <Text style={styles.viewersText}>{formattedViews}</Text>
          </View>
        </View>

        <View style={styles.bottomOverlay}>
          <Pressable
            style={styles.userInfo}
            onPress={onCreatorPress}
            hitSlop={4}
            disabled={!onCreatorPress}
            accessibilityRole={onCreatorPress ? 'button' : undefined}
            accessibilityLabel={
              onCreatorPress
                ? `Open ${creatorName}'s profile`
                : undefined
            }
          >
            <Avatar
              uri={creatorAvatar}
              name={creatorName}
              size={22}
              borderWidth={1}
            />
            <Text style={styles.name} numberOfLines={1}>
              {creatorName}
            </Text>
            <Text style={styles.flag}>{flag}</Text>
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 0,
    overflow: 'hidden',
    backgroundColor: COLORS.surface,
  },
  pressed: {
    opacity: 0.92,
  },
  imageContainer: {
    flex: 1,
    position: 'relative',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  topBadges: {
    position: 'absolute',
    top: SPACING.xs + 2,
    left: SPACING.xs + 2,
    right: SPACING.xs + 2,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.overlay,
    paddingHorizontal: 5,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
    gap: 3,
  },
  liveDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: COLORS.success,
  },
  liveText: {
    fontSize: 9,
    fontWeight: '800',
    color: COLORS.textPrimary,
    letterSpacing: 0.2,
  },
  viewersBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.overlay,
    paddingHorizontal: 5,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
    gap: 3,
  },
  viewersText: {
    fontSize: 9,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  bottomOverlay: {
    position: 'absolute',
    bottom: SPACING.xs + 2,
    left: SPACING.xs + 2,
    right: SPACING.xs + 2,
  },
  userInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.overlay,
    paddingRight: SPACING.xs,
    paddingLeft: 2,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
    gap: SPACING.xs - 2,
  },
  name: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 11,
    fontWeight: '600',
  },
  flag: {
    fontSize: 12,
    marginLeft: 2,
  },
});