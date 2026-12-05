import React, { useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  StatusBar,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { VideoView, useVideoPlayer } from 'expo-video';
import { Feather } from '@expo/vector-icons';
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { COLORS, RADIUS, SCREEN, SPACING, TYPOGRAPHY } from '../theme';

function getPlaybackUrl(url: string) {
  if (!url.includes('res.cloudinary.com/')) return url;
  if (url.includes('.m3u8')) return url;

  return url
    .replace('/video/upload/', '/video/upload/sp_auto/')
    .replace(/\.(mp4|mov|webm|mkv)(\?.*)?$/i, '.m3u8$2');
}

export default function MediaPlayerScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const params = useLocalSearchParams<{
    url?: string;
    caption?: string;
  }>();

  const videoUrl = typeof params.url === 'string' ? params.url : '';
  const caption = typeof params.caption === 'string' ? params.caption : '';

  const playbackUrl = getPlaybackUrl(videoUrl);

  const player = useVideoPlayer(playbackUrl || null, (instance) => {
    instance.loop = false;
    instance.muted = false;
    instance.play();
  });

  useEffect(() => {
    if (!playbackUrl) return;
    player.play();
    return () => {
      player.pause();
    };
  }, [player, playbackUrl]);

  // ==========================================
  // EMPTY STATE (missing URL)
  // ==========================================
  if (!videoUrl) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        <View style={styles.errorHeader}>
          <Pressable
            style={styles.floatingBackButton}
            onPress={() => router.back()}
            hitSlop={10}
          >
            <Feather name="arrow-left" size={22} color={COLORS.textPrimary} />
          </Pressable>
        </View>

        <View style={styles.errorContent}>
          <Feather name="video-off" size={38} color={COLORS.textTertiary} />
          <Text style={styles.error}>This video is unavailable.</Text>
          <Pressable
            style={styles.backToProfile}
            onPress={() => router.back()}
          >
            <Text style={styles.backToProfileText}>Go back</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  // ==========================================
  // PLAYER
  // ==========================================
  return (
    <View style={styles.fullscreenContainer}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />

      <View
        style={[
          styles.videoWrapper,
          {
            paddingTop: insets.top,
            paddingBottom: insets.bottom > 0 ? insets.bottom : 16,
          },
        ]}
      >
        <VideoView
          player={player}
          style={styles.video}
          contentFit="contain"
          nativeControls
          allowsFullscreen
          allowsPictureInPicture
        />
      </View>

      <View
        style={[
          styles.floatingTopBar,
          { paddingTop: insets.top + SPACING.sm },
        ]}
        pointerEvents="box-none"
      >
        <Pressable
          style={styles.backButton}
          onPress={() => router.back()}
          hitSlop={12}
        >
          <Feather name="arrow-left" size={24} color={COLORS.textPrimary} />
        </Pressable>
      </View>

      {!!caption && (
        <View
          style={[
            styles.floatingBottomBar,
            { paddingBottom: insets.bottom + SPACING.lg + 40 },
          ]}
          pointerEvents="box-none"
        >
          <View style={styles.captionGlass}>
            <Text style={styles.captionText} numberOfLines={4}>
              {caption}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  fullscreenContainer: {
    flex: 1,
    backgroundColor: '#000000',
  },
  videoWrapper: {
    flex: 1,
    width: '100%',
    justifyContent: 'center',
  },
  video: {
    width: '100%',
    height: '100%',
  },

  floatingTopBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    paddingHorizontal: SCREEN.paddingX,
    flexDirection: 'row',
    alignItems: 'center',
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.pill,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },

  floatingBottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    paddingHorizontal: SCREEN.paddingX,
  },
  captionGlass: {
    backgroundColor: 'rgba(18,18,18,0.85)',
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  captionText: {
    ...TYPOGRAPHY.bodySm,
    color: COLORS.textPrimary,
    lineHeight: 20,
  },

  errorHeader: {
    height: 65,
    paddingHorizontal: SCREEN.paddingX,
    justifyContent: 'center',
  },
  floatingBackButton: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  errorContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
  },
  error: {
    ...TYPOGRAPHY.bodySm,
    color: COLORS.textTertiary,
    textAlign: 'center',
  },
  backToProfile: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  backToProfileText: {
    ...TYPOGRAPHY.label,
    color: COLORS.primary,
    fontWeight: '700',
  },
});