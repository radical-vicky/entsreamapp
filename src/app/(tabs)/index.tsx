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
  Pressable,
  ScrollView,
  Dimensions,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import { supabase } from '../../lib/supabase';
import { COLORS, SCREEN, SPACING, TYPOGRAPHY } from '../../theme';
import { useUnreadCount } from '../../lib/notifications'; // <-- Added import
import StreamCard from '../../components/StreamCard';
import SkeletonCard from '../../components/ui/SkeletonCard';
import ScreenState from '../../components/ui/ScreenState';

const { width } = Dimensions.get('window');
const CARD_GAP = SPACING.xs;
const CARD_WIDTH = (width - SCREEN.paddingX * 2 - CARD_GAP * 2) / 3;
const CARD_HEIGHT = CARD_WIDTH * 1.4;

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
  ].some((term) => normalized.includes(term));
}

export default function HomeScreen() {
  const router = useRouter();
  
  // Fetch real unread count for the bell badge
  const unreadCount = useUnreadCount();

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
          sessions.map((session) => session.creator_id).filter(Boolean)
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

      const merged = sessions.map((session) => {
        const profile = profiles.find(
          (item) => item.id === session.creator_id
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

  useFocusEffect(
    useCallback(() => {
      void fetchStreams();
      return undefined;
    }, [fetchStreams])
  );

  useEffect(() => {
    let active = true;
    const uniqueChannelId = `${Date.now()}-${Math.random()
      .toString(36)
      .slice(2)}`;
    const channelTopic = `home-live-sessions-feed-${uniqueChannelId}`;
    const channel = supabase.channel(channelTopic);

    channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'live_sessions' },
      (payload) => {
        if (!active) return;
        console.log(
          '[EntStream Home] Live session changed:',
          payload.eventType
        );
        void fetchStreams();
      }
    );

    channel.subscribe((status, error) => {
      if (!active) return;
      if (status === 'SUBSCRIBED') {
        console.log('[EntStream Home] Realtime connected:', channelTopic);
      }
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        console.warn(
          '[EntStream Home] Realtime subscription issue:',
          error || status
        );
      }
    });

    return () => {
      active = false;
      void supabase.removeChannel(channel).catch((error) => {
        console.warn(
          '[EntStream Home] Could not remove Realtime channel:',
          error
        );
      });
    };
  }, [fetchStreams]);

  const openLive = useCallback(
    async (stream: LiveSession) => {
      try {
        const {
          data: { session },
          error,
        } = await supabase.auth.getSession();

        if (error) throw error;

        const currentUserId = session?.user?.id;
        if (currentUserId && currentUserId === stream.creator_id) {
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

  const openCreatorProfile = useCallback(
    (creatorId: string) => {
      if (!creatorId) return;
      router.push(`/user/${creatorId}`);
    },
    [router]
  );

  const onRefresh = useCallback(() => {
    if (requestInProgress.current) return;
    setRefreshing(true);
    void fetchStreams();
  }, [fetchStreams]);

  const handleRetry = useCallback(() => {
    setLoading(true);
    setLoadError('');
    void fetchStreams(true);
  }, [fetchStreams]);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.logoTitle}>EntStream</Text>
        <View style={styles.headerIcons}>
          <Pressable
            style={styles.iconBtn}
            hitSlop={8}
            onPress={() => router.navigate('/(tabs)/search')}
            accessibilityRole="button"
            accessibilityLabel="Search"
          >
            <Feather name="search" size={22} color={COLORS.textPrimary} />
          </Pressable>
          
          {/* Notification Bell with Badge */}
          <Pressable
            style={styles.iconBtn}
            hitSlop={8}
            onPress={() => router.navigate('/(tabs)/notifications')}
            accessibilityRole="button"
            accessibilityLabel={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
          >
            <View style={styles.iconWrapper}>
              <Feather name="bell" size={22} color={COLORS.textPrimary} />
              {unreadCount > 0 && (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </Text>
                </View>
              )}
            </View>
          </Pressable>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={COLORS.primary}
            colors={[COLORS.primary]}
          />
        }
      >
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Live now</Text>
          <Pressable
            hitSlop={8}
            onPress={() => router.navigate('/(tabs)/explore')}
          >
            <Text style={styles.seeAll}>See all</Text>
          </Pressable>
        </View>

        {loading ? (
          <View style={styles.grid}>
            {Array.from({ length: 6 }).map((_, index) => (
              <SkeletonCard
                key={index}
                cardWidth={CARD_WIDTH}
                cardHeight={CARD_HEIGHT}
              />
            ))}
          </View>
        ) : loadError ? (
          <ScreenState
            icon="wifi-off"
            iconColor={COLORS.primary}
            title="Connection problem"
            message={loadError}
            action={{
              label: 'Try again',
              onPress: handleRetry,
              loading: retrying,
              variant: 'primary',
            }}
          />
        ) : streams.length === 0 ? (
          <ScreenState
            icon="video"
            title="No live streams right now"
            message="When creators go live, their streams will appear here."
            action={{
              label: 'Refresh',
              onPress: handleRetry,
              loading: retrying,
              variant: 'ghost',
            }}
          />
        ) : (
          <View style={styles.grid}>
            {streams.map((stream) => (
              <StreamCard
                key={stream.id}
                id={stream.id}
                creatorName={stream.creator_name || 'Creator'}
                creatorAvatar={stream.creator_avatar}
                creatorCountry={stream.creator_country}
                thumbnailUrl={stream.thumbnail_url}
                viewerCount={stream.viewer_count}
                cardWidth={CARD_WIDTH}
                cardHeight={CARD_HEIGHT}
                onPress={() => openLive(stream)}
                onCreatorPress={() =>
                  openCreatorProfile(stream.creator_id)
                }
              />
            ))}
          </View>
        )}

        <View style={{ height: 80 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SCREEN.paddingX,
    paddingVertical: SPACING.sm,
  },
  logoTitle: {
    ...TYPOGRAPHY.h2,
    fontSize: 22,
    color: COLORS.textPrimary,
    letterSpacing: -0.6,
  },
  headerIcons: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  iconBtn: {
    padding: 4,
  },
  iconWrapper: {
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -6,
    backgroundColor: COLORS.danger,
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: COLORS.background,
  },
  badgeText: {
    color: COLORS.textPrimary,
    fontSize: 10,
    fontWeight: '800',
  },
  scrollContent: {
    paddingBottom: SPACING.lg,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    paddingHorizontal: SCREEN.paddingX,
    marginTop: SPACING.sm,
    marginBottom: SPACING.md,
  },
  sectionTitle: {
    ...TYPOGRAPHY.h2,
    color: COLORS.textPrimary,
  },
  seeAll: {
    ...TYPOGRAPHY.bodySm,
    color: COLORS.primary,
    fontWeight: '600',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: SCREEN.paddingX,
    gap: CARD_GAP,
  },
});