import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
  Dimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { VideoView, useVideoPlayer } from 'expo-video';
import { supabase } from '@/lib/supabase';
import { COLORS, RADIUS, SCREEN, SPACING, TYPOGRAPHY } from '../../theme';
import ScreenState from '../../components/ui/ScreenState';
import Avatar from '../../components/ui/Avatar';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

const CARD_GAP = SPACING.xs;
const CARD_WIDTH = (SCREEN_WIDTH - SCREEN.paddingX * 2 - CARD_GAP * 2) / 3;
const CARD_HEIGHT = CARD_WIDTH * 1.4;

type CreatorProfile = {
  id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  country_code?: string | null;
};

type LiveSession = {
  id: string;
  title: string;
  creator_id: string;
  started_at: string | null;
  thumbnail_url?: string | null;
  viewer_count?: number | null;
  creator?: CreatorProfile | null;
  media_type: 'live';
};

type CreatorMedia = {
  id: string;
  creator_id: string;
  media_type: 'photo' | 'video';
  storage_path: string;
  caption: string | null;
  created_at: string;
  publicUrl: string;
  playbackUrl: string;
  thumbnailUrl?: string | null;
  creator?: CreatorProfile | null;
};

type ExploreItem = LiveSession | CreatorMedia;

function isNetworkError(error: unknown): boolean {
  const message =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : String(error ?? '');
  const normalized = message.toLowerCase();
  return [
    'fetch failed', 'failed to fetch', 'network request failed', 'networkerror',
    'network error', 'load failed', 'internet disconnected', 'err_internet_disconnected',
    'enotfound', 'econnrefused', 'econnreset', 'authretryablefetcherror', 'timeout',
  ].some((term) => normalized.includes(term));
}

function getFriendlyError(error: unknown): string {
  if (isNetworkError(error)) return 'No internet connection. Check your connection and try again.';
  return "We couldn't load broadcasts right now. Please try again.";
}

function getMediaUrl(storagePath: string) {
  if (/^https?:\/\//i.test(storagePath)) return storagePath;
  return supabase.storage.from("creator-media").getPublicUrl(storagePath).data.publicUrl;
}

function getVideoPlaybackUrl(url: string) {
  if (!url.includes("res.cloudinary.com") || url.includes(".m3u8")) return url;
  return url.replace("/video/upload/", "/video/upload/sp_auto/").replace(/\.(mp4|mov|webm|mkv)(\?.*)?$/i, ".m3u8$2");
}

// GENERATE REAL VIDEO THUMBNAIL FROM CLOUDINARY
function getVideoThumbnailUrl(url: string) {
  if (!url.includes("res.cloudinary.com")) return null;
  return url
    .replace("/video/upload/", "/video/upload/so_0,w_600,h_600,c_fill/")
    .replace(/\.(mp4|mov|webm|mkv|m3u8)(\?.*)?$/i, ".jpg$2");
}

// Full-screen video component
function FullScreenVideo({ url }: { url: string }) {
  const player = useVideoPlayer(url, (p) => {
    p.loop = false;
    p.muted = false;
    p.play();
  });
  return (
    <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls />
  );
}

// Swipeable media viewer
function MediaSwiper({
  mediaList,
  initialIndex,
  onClose,
  insetsTop,
}: {
  mediaList: CreatorMedia[];
  initialIndex: number;
  onClose: () => void;
  insetsTop: number;
}) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);

  return (
    <View style={styles.fullScreenViewer}>
      <FlatList
        data={mediaList}
        keyExtractor={(item) => item.id}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        initialScrollIndex={initialIndex}
        getItemLayout={(_, index) => ({
          length: SCREEN_WIDTH,
          offset: SCREEN_WIDTH * index,
          index,
        })}
        onMomentumScrollEnd={(e) => {
          const newIndex = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
          setCurrentIndex(newIndex);
        }}
        renderItem={({ item }) => (
          <View style={{ width: SCREEN_WIDTH, height: SCREEN_HEIGHT }}>
            {item.media_type === 'video' ? (
              <FullScreenVideo url={item.playbackUrl} />
            ) : (
              <Image source={{ uri: item.publicUrl }} style={StyleSheet.absoluteFill} resizeMode="contain" />
            )}
          </View>
        )}
      />

      <View style={[styles.viewerHeader, { top: insetsTop + 12 }]}>
        <Pressable style={styles.closeBtn} onPress={onClose} hitSlop={12}>
          <Feather name="x" size={24} color="#FFF" />
        </Pressable>
        {mediaList.length > 1 && (
          <View style={styles.counterBadge}>
            <Text style={styles.counterText}>
              {currentIndex + 1} / {mediaList.length}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

export default function ExploreScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [query, setQuery] = useState('');
  const [items, setItems] = useState<ExploreItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [retrying, setRetrying] = useState(false);

  // Media Viewer State
  const [viewingMedia, setViewingMedia] = useState<{ initialIndex: number } | null>(null);

  const requestId = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      requestId.current += 1;
    };
  }, []);

  const fetchExploreData = useCallback(
    async (options: { refresh?: boolean } = {}) => {
      const { refresh = false } = options;
      const currentRequest = ++requestId.current;

      if (mounted.current) {
        if (refresh) setRefreshing(true);
        else setLoading(true);
        setError('');
      }

      try {
        const { data: liveData, error: liveError } = await supabase
          .from('live_sessions')
          .select('id,title,creator_id,started_at,thumbnail_url,viewer_count')
          .eq('status', 'live')
          .order('started_at', { ascending: false })
          .limit(50);

        if (liveError) throw liveError;

        const { data: mediaData, error: mediaError } = await supabase
          .from('creator_media')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(50);

        if (mediaError) throw mediaError;

        if (!mounted.current || currentRequest !== requestId.current) return;

        const liveSessions = (liveData || []) as any[];
        const mediaItems = (mediaData || []) as any[];

        const creatorIds = [
          ...new Set([
            ...liveSessions.map((s) => s.creator_id),
            ...mediaItems.map((m) => m.creator_id),
          ].filter(Boolean)),
        ];

        let profiles: CreatorProfile[] = [];
        if (creatorIds.length > 0) {
          const { data: profileData } = await supabase
            .from('profiles')
            .select('id,full_name,username,avatar_url,country_code')
            .in('id', creatorIds);
          profiles = (profileData || []) as CreatorProfile[];
        }

        const profileMap = new Map(profiles.map((p) => [p.id, p]));

        const formattedLive: ExploreItem[] = liveSessions.map((s) => ({
          ...s,
          media_type: 'live',
          creator: profileMap.get(s.creator_id) || null,
        }));

        const formattedMedia: CreatorMedia[] = mediaItems.map((m) => {
          const publicUrl = getMediaUrl(m.storage_path);
          return {
            ...m,
            publicUrl,
            playbackUrl: m.media_type === 'video' ? getVideoPlaybackUrl(publicUrl) : publicUrl,
            thumbnailUrl: m.media_type === 'video' ? getVideoThumbnailUrl(publicUrl) : publicUrl,
            creator: profileMap.get(m.creator_id) || null,
          };
        });

        const combined = [...formattedLive, ...formattedMedia].sort((a, b) => {
          const dateA = a.media_type === 'live' ? new Date(a.started_at || 0).getTime() : new Date(a.created_at).getTime();
          const dateB = b.media_type === 'live' ? new Date(b.started_at || 0).getTime() : new Date(b.created_at).getTime();
          return dateB - dateA;
        });

        setItems(combined);
        setError('');
      } catch (err) {
        if (!mounted.current || currentRequest !== requestId.current) return;
        setError(getFriendlyError(err));
      } finally {
        if (mounted.current && currentRequest === requestId.current) {
          setLoading(false);
          setRefreshing(false);
          setRetrying(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    void fetchExploreData();
  }, [fetchExploreData]);

  useEffect(() => {
    const liveChannel = supabase.channel('explore-live').on('postgres_changes', { event: '*', schema: 'public', table: 'live_sessions' }, () => void fetchExploreData({ refresh: true })).subscribe();
    const mediaChannel = supabase.channel('explore-media').on('postgres_changes', { event: '*', schema: 'public', table: 'creator_media' }, () => void fetchExploreData({ refresh: true })).subscribe();
    return () => {
      void supabase.removeChannel(liveChannel);
      void supabase.removeChannel(mediaChannel);
    };
  }, [fetchExploreData]);

  const visibleItems = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return items;

    return items.filter((item) => {
      const creatorName = item.creator?.full_name?.toLowerCase() || item.creator?.username?.toLowerCase() || '';
      if (item.media_type === 'live') {
        return item.title?.toLowerCase().includes(term) || creatorName.includes(term);
      } else {
        return item.caption?.toLowerCase().includes(term) || creatorName.includes(term);
      }
    });
  }, [query, items]);

  // Filter only the actual media for the viewer (no live streams)
  const mediaOnlyList = useMemo(() => {
    return items.filter((i) => i.media_type !== 'live') as CreatorMedia[];
  }, [items]);

  const handleRetry = () => {
    setRetrying(true);
    void fetchExploreData();
  };

  const openStream = useCallback(async (stream: LiveSession) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user?.id === stream.creator_id) {
        router.push('/broadcast');
        return;
      }
      router.push({ pathname: '/stream/[id]', params: { id: String(stream.id) } });
    } catch {
      router.push({ pathname: '/stream/[id]', params: { id: String(stream.id) } });
    }
  }, [router]);

  const openProfile = useCallback((creatorId: string) => {
    if (!creatorId) return;
    router.push({ pathname: '/user/[id]', params: { id: creatorId } });
  }, [router]);

  const renderItem = ({ item }: { item: ExploreItem }) => {
    const creatorName = item.creator?.full_name?.trim() || item.creator?.username?.trim() || 'EntStream Creator';
    const isLive = item.media_type === 'live';

    // Get the image to display
    let displayImage = '';
    if (isLive) {
      displayImage = item.thumbnail_url || `https://picsum.photos/seed/${item.id}/300/400`;
    } else {
      const media = item as CreatorMedia;
      // Show the real video thumbnail if it's a video, otherwise show the photo
      displayImage = media.thumbnailUrl || media.publicUrl;
    }

    return (
      <Pressable
        style={styles.card}
        onPress={() => {
          if (isLive) {
            void openStream(item as LiveSession);
          } else {
            const media = item as CreatorMedia;
            const index = mediaOnlyList.findIndex((m) => m.id === media.id);
            if (index >= 0) {
              setViewingMedia({ initialIndex: index });
            }
          }
        }}
      >
        <View style={styles.imageContainer}>
          <Image source={{ uri: displayImage }} style={styles.image} resizeMode="cover" />

          {/* Live Badge */}
          {isLive && (
            <View style={styles.liveBadge}>
              <View style={styles.liveDot} />
              <Text style={styles.liveText}>LIVE</Text>
            </View>
          )}

          {/* Video Play Icon */}
          {!isLive && (item as CreatorMedia).media_type === 'video' && (
            <View style={styles.playIcon}>
              <Feather name="play" size={20} color={COLORS.textPrimary} />
            </View>
          )}

          {/* Creator Overlay */}
          <View style={styles.bottomOverlay}>
            <Pressable style={styles.userInfo} onPress={() => openProfile(item.creator_id)}>
              <Avatar name={creatorName} uri={item.creator?.avatar_url} size={20} />
              <Text style={styles.cardName} numberOfLines={1}>{creatorName}</Text>
            </Pressable>
          </View>
        </View>
      </Pressable>
    );
  };

  // If the user is viewing media, show the full-screen swiper
  if (viewingMedia) {
    return (
      <MediaSwiper
        mediaList={mediaOnlyList}
        initialIndex={viewingMedia.initialIndex}
        onClose={() => setViewingMedia(null)}
        insetsTop={insets.top}
      />
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.heading}>Explore</Text>
        </View>

        <View style={styles.searchBox}>
          <Feather name="search" size={18} color={COLORS.textTertiary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search live streams, photos, videos..."
            placeholderTextColor={COLORS.textTertiary}
            style={styles.searchInput}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {query.length > 0 && (
            <Pressable onPress={() => setQuery('')} hitSlop={10}>
              <Feather name="x-circle" size={17} color={COLORS.textTertiary} />
            </Pressable>
          )}
        </View>

        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleWrap}>
            <View style={styles.sectionAccent} />
            <Text style={styles.sectionTitle}>
              {query.trim() ? 'SEARCH RESULTS' : 'DISCOVER'}
            </Text>
          </View>
          <View style={styles.countBadge}>
            <Text style={styles.countText}>{visibleItems.length}</Text>
          </View>
        </View>

        {loading && items.length === 0 ? (
          <View style={styles.centerState}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={styles.stateCaption}>Discovering broadcasts...</Text>
          </View>
        ) : error && items.length === 0 ? (
          <ScreenState
            icon="wifi-off"
            iconColor={COLORS.primary}
            title="Couldn't load"
            message={error}
            action={{ label: 'Try again', onPress: handleRetry, loading: retrying, variant: 'primary' }}
          />
        ) : visibleItems.length === 0 ? (
          <ScreenState
            icon={query ? 'search' : 'radio'}
            title={query ? 'No results found' : 'Nothing here yet'}
            message={query ? 'Try another search.' : 'When creators go live or upload photos, they will appear here.'}
            action={query ? { label: 'Clear search', onPress: () => setQuery(''), variant: 'ghost' } : undefined}
          />
        ) : (
          <FlatList
            data={visibleItems}
            keyExtractor={(item) => item.id}
            renderItem={renderItem}
            numColumns={3}
            columnWrapperStyle={styles.cardRow}
            contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + SPACING['3xl'] }]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => void fetchExploreData({ refresh: true })}
                tintColor={COLORS.primary}
                colors={[COLORS.primary]}
              />
            }
          />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  container: { flex: 1, paddingHorizontal: SCREEN.paddingX },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.md,
  },
  heading: { ...TYPOGRAPHY.h2, fontSize: 26, color: COLORS.textPrimary, letterSpacing: -0.5 },
  searchBox: {
    height: 48,
    paddingHorizontal: SPACING.md,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginBottom: SPACING.lg,
  },
  searchInput: { flex: 1, ...TYPOGRAPHY.bodySm, color: COLORS.textPrimary, height: '100%' },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.md,
  },
  sectionTitleWrap: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  sectionAccent: { width: 3, height: 14, borderRadius: 2, backgroundColor: COLORS.primary },
  sectionTitle: { ...TYPOGRAPHY.label, color: COLORS.textPrimary, letterSpacing: 1 },
  countBadge: {
    minWidth: 26,
    height: 24,
    paddingHorizontal: SPACING.xs,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: { ...TYPOGRAPHY.label, color: COLORS.primary, fontWeight: '800' },
  listContent: { paddingTop: SPACING.xs },
  cardRow: { justifyContent: 'flex-start', gap: CARD_GAP, marginBottom: CARD_GAP },
  card: {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    borderRadius: 0,
    overflow: 'hidden',
    backgroundColor: COLORS.surface,
  },
  imageContainer: { flex: 1, position: 'relative' },
  image: { width: '100%', height: '100%' },
  liveBadge: {
    position: 'absolute',
    top: SPACING.xs + 2,
    left: SPACING.xs + 2,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.overlay,
    paddingHorizontal: 5,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
    gap: 3,
  },
  liveDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: COLORS.success },
  liveText: { fontSize: 9, fontWeight: '800', color: COLORS.textPrimary, letterSpacing: 0.2 },
  playIcon: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginTop: -16,
    marginLeft: -16,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 2,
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
  cardName: { flex: 1, color: COLORS.textPrimary, fontSize: 11, fontWeight: '600' },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACING.xl },
  stateCaption: { ...TYPOGRAPHY.bodySm, color: COLORS.textSecondary, marginTop: SPACING.sm },

  // Fullscreen Viewer Styles
  fullScreenViewer: {
    flex: 1,
    backgroundColor: '#000',
  },
  viewerHeader: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 9999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterBadge: {
    backgroundColor: 'rgba(255,255,255,0.15)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  counterText: {
    ...TYPOGRAPHY.bodySm,
    color: '#FFF',
    fontWeight: '700',
  },
});