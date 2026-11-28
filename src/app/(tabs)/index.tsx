
import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Image,
  Dimensions,
  RefreshControl,
  Animated,
  Easing,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { supabase } from '../../lib/supabase';

const C = {
  bg: '#08090B',
  surface: '#16181D',
  border: '#282C33',
  primary: '#FF9626',
  textPrimary: '#FFFFFF',
  textSecondary: '#92969F',
  success: '#4ADE80',
};

const { width } = Dimensions.get('window');
const PADDING = 16;
const GAP = 8;
const CARD_WIDTH = (width - PADDING * 2 - GAP * 2) / 3;

const CATEGORIES = ['All', 'Girls', 'Boys', 'Couples', 'New'];

type LiveSession = {
  id: string;
  title: string;
  creator_id: string;
  started_at: string;
  viewer_count?: number | null;
  thumbnail_url?: string | null;
  creator_name?: string;
  creator_avatar?: string | null;
  creator_country?: string | null;
};

function countryToFlag(code?: string | null) {
  if (!code) return '🌐';

  const cc = code.toUpperCase();

  if (cc.length !== 2) return '🌐';

  return String.fromCodePoint(
    ...[...cc].map(character => 127397 + character.charCodeAt(0))
  );
}

function isNetworkError(error: unknown): boolean {
  const message =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : String(error ?? '');

  const normalized = message.toLowerCase();

  return [
    'fetch failed',
    'failed to fetch',
    'network request failed',
    'networkerror',
    'network error',
    'load failed',
    'internet disconnected',
    'err_internet_disconnected',
    'enotfound',
    'econnrefused',
    'econnreset',
    'authretryablefetcherror',
    'timeout',
  ].some(term => normalized.includes(term));
}

// SHIMMER SKELETON
function SkeletonCard() {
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

  return (
    <Animated.View
      style={[
        styles.card,
        {
          opacity: pulse,
          backgroundColor: C.surface,
        },
      ]}
    >
      <View style={{ flex: 1 }} />
    </Animated.View>
  );
}

export default function HomeScreen() {
  const router = useRouter();

  const [activeCategory, setActiveCategory] = useState('All');
  const [streams, setStreams] = useState<LiveSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [retrying, setRetrying] = useState(false);

  const requestInProgress = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  const fetchStreams = useCallback(async (manualRetry = false) => {
    if (requestInProgress.current) return;

    requestInProgress.current = true;

    if (manualRetry && mounted.current) {
      setRetrying(true);
    }

    try {
      const { data: sessions, error } = await supabase
        .from('live_sessions')
        .select('*')
        .eq('status', 'live')
        .order('started_at', { ascending: false });

      if (error) throw error;

      if (!sessions || sessions.length === 0) {
        if (mounted.current) {
          setStreams([]);
          setLoadError('');
        }

        return;
      }

      const creatorIds = [
        ...new Set(
          sessions.map(session => session.creator_id).filter(Boolean)
        ),
      ];

      let profiles: {
        id: string;
        full_name: string | null;
        avatar_url: string | null;
        country_code: string | null;
      }[] = [];

      if (creatorIds.length > 0) {
        const { data, error: profileError } = await supabase
          .from('profiles')
          .select('id, full_name, avatar_url, country_code')
          .in('id', creatorIds);

        if (profileError) {
          console.warn('Could not load creator profiles:', profileError);
        } else {
          profiles = data || [];
        }
      }

      const merged = sessions.map(session => {
        const profile = profiles.find(
          item => item.id === session.creator_id
        );

        return {
          ...session,
          creator_name: profile?.full_name || 'Creator',
          creator_avatar: profile?.avatar_url || null,
          creator_country: profile?.country_code || null,
        };
      });

      if (mounted.current) {
        setStreams(merged as LiveSession[]);
        setLoadError('');
      }
    } catch (error) {
      console.warn('Failed to load live streams:', error);

      if (mounted.current) {
        const networkError = isNetworkError(error);

        setLoadError(
          networkError
            ? 'No internet connection. Check your connection and try again.'
            : 'We could not load live streams right now. Please try again.'
        );
      }
    } finally {
      requestInProgress.current = false;

      if (mounted.current) {
        setLoading(false);
        setRefreshing(false);
        setRetrying(false);
      }
    }
  }, []);

  // Refresh whenever Home becomes active.
  useFocusEffect(
    useCallback(() => {
      fetchStreams();

      return undefined;
    }, [fetchStreams])
  );

  // Listen for live session changes.
  useEffect(() => {
    const channel = supabase
      .channel('public:live_sessions')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'live_sessions',
        },
        () => {
          fetchStreams();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchStreams]);

  // Owners return to their broadcast screen.
  // Other users enter the session as viewers.
  const openLive = useCallback(
    async (stream: LiveSession) => {
      try {
        const {
          data: { session },
          error,
        } = await supabase.auth.getSession();

        if (error) throw error;

        const currentUserId = session?.user?.id;

        if (
          currentUserId &&
          currentUserId === stream.creator_id
        ) {
          router.push('/broadcast');
          return;
        }

        router.push(`/stream/${stream.id}`);
      } catch (error) {
        console.warn('Could not determine live session owner:', error);

        router.push(`/stream/${stream.id}`);
      }
    },
    [router]
  );

  const onRefresh = useCallback(() => {
    if (requestInProgress.current) return;

    setRefreshing(true);
    fetchStreams();
  }, [fetchStreams]);

  const handleRetry = useCallback(() => {
    setLoading(true);
    setLoadError('');
    fetchStreams(true);
  }, [fetchStreams]);

  const visibleStreams = streams.filter(stream => {
    if (activeCategory === 'All') return true;

    // Category filtering can be connected to your actual
    // session/profile category field when available.
    return true;
  });

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.logoTitle}>EntStream</Text>

        <View style={styles.headerIcons}>
          <TouchableOpacity
            style={styles.iconBtn}
            activeOpacity={0.7}
            onPress={() => router.push('/(tabs)/search')}
          >
            <Feather
              name="search"
              size={24}
              color={C.textPrimary}
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.iconBtn}
            activeOpacity={0.7}
            onPress={() => router.push('/notifications')}
          >
            <Feather
              name="bell"
              size={24}
              color={C.textPrimary}
            />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={C.primary}
            colors={[C.primary]}
          />
        }
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoriesRow}
        >
          {CATEGORIES.map(category => (
            <TouchableOpacity
              key={category}
              style={[
                styles.categoryPill,
                activeCategory === category &&
                  styles.categoryPillActive,
              ]}
              onPress={() => setActiveCategory(category)}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.categoryText,
                  activeCategory === category &&
                    styles.categoryTextActive,
                ]}
              >
                {category}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Live now</Text>

          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => router.push('/(tabs)/explore')}
          >
            <Text style={styles.seeAll}>See all</Text>
          </TouchableOpacity>
        </View>

        {loading ? (
          <View style={styles.grid}>
            {Array.from({ length: 6 }).map((_, index) => (
              <SkeletonCard key={index} />
            ))}
          </View>
        ) : loadError ? (
          <View style={styles.errorContainer}>
            <View style={styles.errorIcon}>
              <Feather
                name="wifi-off"
                size={25}
                color={C.primary}
              />
            </View>

            <Text style={styles.errorTitle}>
              Connection problem
            </Text>

            <Text style={styles.errorText}>
              {loadError}
            </Text>

            <TouchableOpacity
              style={styles.retryButton}
              onPress={handleRetry}
              disabled={retrying}
              activeOpacity={0.8}
            >
              {retrying ? (
                <ActivityIndicator
                  color="#000"
                  size="small"
                />
              ) : (
                <>
                  <Feather
                    name="refresh-cw"
                    size={15}
                    color="#000"
                  />
                  <Text style={styles.retryText}>
                    Try again
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        ) : visibleStreams.length === 0 ? (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIcon}>
              <Feather
                name="video"
                size={26}
                color={C.textSecondary}
              />
            </View>

            <Text style={styles.emptyTitle}>
              No live streams right now
            </Text>

            <Text style={styles.emptyText}>
              When creators go live, their streams will appear here.
            </Text>

            <TouchableOpacity
              style={styles.refreshButton}
              onPress={handleRetry}
              disabled={retrying}
              activeOpacity={0.8}
            >
              <Text style={styles.refreshButtonText}>
                Refresh
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.grid}>
            {visibleStreams.map(stream => {
              const creatorName =
                stream.creator_name || 'Creator';

              const flag = countryToFlag(
                stream.creator_country
              );

              const avatarSource = stream.creator_avatar
                ? { uri: stream.creator_avatar }
                : {
                    uri: `https://ui-avatars.com/api/?name=${encodeURIComponent(
                      creatorName
                    )}&background=random`,
                  };

              const thumbnailSource = stream.thumbnail_url
                ? { uri: stream.thumbnail_url }
                : {
                    uri: `https://picsum.photos/seed/${stream.id}/300/400`,
                  };

              const viewCount = stream.viewer_count || 0;

              const formattedViews =
                viewCount >= 1000
                  ? (viewCount / 1000).toFixed(1) + 'K'
                  : viewCount.toString();

              return (
                <TouchableOpacity
                  key={stream.id}
                  style={styles.card}
                  activeOpacity={0.85}
                  onPress={() => openLive(stream)}
                >
                  <View style={styles.cardImageContainer}>
                    <Image
                      source={thumbnailSource}
                      style={styles.cardImage}
                      resizeMode="cover"
                    />

                    <View style={styles.topBadges}>
                      <View style={styles.liveBadge}>
                        <View style={styles.liveDot} />

                        <Text style={styles.liveBadgeText}>
                          LIVE
                        </Text>
                      </View>

                      <View style={styles.viewersBadge}>
                        <Feather
                          name="eye"
                          size={10}
                          color="#FFF"
                        />

                        <Text style={styles.viewersText}>
                          {formattedViews}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.bottomOverlay}>
                      <View style={styles.userInfo}>
                        <Image
                          source={avatarSource}
                          style={styles.avatarImg}
                        />

                        <Text
                          style={styles.cardName}
                          numberOfLines={1}
                        >
                          {creatorName}
                        </Text>

                        <Text style={styles.flagText}>
                          {flag}
                        </Text>
                      </View>

                      <View style={styles.camIconBox}>
                        <Feather
                          name="video"
                          size={14}
                          color="#000"
                        />
                      </View>
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: PADDING,
    paddingVertical: 16,
  },

  logoTitle: {
    color: C.textPrimary,
    fontSize: 26,
    fontWeight: '900',
    letterSpacing: -0.5,
  },

  headerIcons: {
    flexDirection: 'row',
  },

  iconBtn: {
    padding: 4,
    marginLeft: 16,
  },

  scrollContent: {
    paddingBottom: 20,
  },

  categoriesRow: {
    paddingHorizontal: PADDING,
    paddingVertical: 12,
    gap: 10,
  },

  categoryPill: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 24,
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: C.border,
  },

  categoryPillActive: {
    backgroundColor: C.primary,
    borderColor: C.primary,
  },

  categoryText: {
    color: C.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },

  categoryTextActive: {
    color: '#000',
  },

  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: PADDING,
    marginTop: 12,
    marginBottom: 16,
  },

  sectionTitle: {
    color: C.textPrimary,
    fontSize: 22,
    fontWeight: '800',
  },

  seeAll: {
    color: C.primary,
    fontSize: 14,
    fontWeight: '700',
  },

  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: PADDING,
    gap: GAP,
  },

  card: {
    width: CARD_WIDTH,
    height: CARD_WIDTH * 1.4,
    borderRadius: 0,
    overflow: 'hidden',
    backgroundColor: C.surface,
  },

  cardImageContainer: {
    flex: 1,
    position: 'relative',
  },

  cardImage: {
    width: '100%',
    height: '100%',
  },

  topBadges: {
    position: 'absolute',
    top: 8,
    left: 8,
    right: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 4,
  },

  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: C.success,
  },

  liveBadgeText: {
    color: '#FFF',
    fontSize: 9,
    fontWeight: '800',
  },

  viewersBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 3,
  },

  viewersText: {
    color: '#FFF',
    fontSize: 9,
    fontWeight: '700',
  },

  bottomOverlay: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  userInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    paddingRight: 6,
    borderRadius: 16,
  },

  avatarImg: {
    width: 24,
    height: 24,
    borderRadius: 12,
    marginRight: 6,
    borderWidth: 1,
    borderColor: '#FFF',
  },

  cardName: {
    color: '#FFF',
    fontSize: 11,
    fontWeight: 'bold',
    flex: 1,
  },

  flagText: {
    fontSize: 12,
    marginRight: 4,
  },

  camIconBox: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  errorContainer: {
    alignItems: 'center',
    paddingHorizontal: 28,
    paddingVertical: 48,
  },

  errorIcon: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: C.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },

  errorTitle: {
    color: C.textPrimary,
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 8,
  },

  errorText: {
    color: C.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
  },

  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: C.primary,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 8,
    marginTop: 20,
    minWidth: 120,
  },

  retryText: {
    color: '#000',
    fontSize: 13,
    fontWeight: '800',
  },

  emptyContainer: {
    alignItems: 'center',
    paddingHorizontal: 28,
    paddingVertical: 48,
  },

  emptyIcon: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: C.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },

  emptyTitle: {
    color: C.textPrimary,
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 8,
    textAlign: 'center',
  },

  emptyText: {
    color: C.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
  },

  refreshButton: {
    marginTop: 18,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 8,
  },

  refreshButtonText: {
    color: C.primary,
    fontSize: 13,
    fontWeight: '700',
  },
});
