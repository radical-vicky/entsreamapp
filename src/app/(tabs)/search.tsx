import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  Pressable,
  View,
  Dimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { supabase } from '../../lib/supabase';
import { COLORS, RADIUS, SCREEN, SPACING, TYPOGRAPHY } from '../../theme';
import StreamCard from '../../components/StreamCard';
import ScreenState from '../../components/ui/ScreenState';

const PAGE_SIZE = 60;

// Match the Home screen 3-column math
const { width } = Dimensions.get('window');
const CARD_GAP = SPACING.xs;
const CARD_WIDTH = (width - SCREEN.paddingX * 2 - CARD_GAP * 2) / 3;
const CARD_HEIGHT = CARD_WIDTH * 1.4;

type LiveSession = {
  id: string;
  title: string | null;
  creator_id: string;
  started_at: string | null;
  thumbnail_url: string | null;
  viewer_count: number | null;
  creator_name: string;
  creator_avatar: string | null;
  creator_country: string | null;
};

function isNetworkError(error: unknown) {
  const message =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : String(error ?? '');

  const value = message.toLowerCase();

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
    'timeout',
  ].some((term) => value.includes(term));
}

export default function SearchScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [query, setQuery] = useState('');
  const [streams, setStreams] = useState<LiveSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [loadError, setLoadError] = useState('');

  const mounted = useRef(true);
  const requestInProgress = useRef(false);
  const hasLoadedOnce = useRef(false);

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
        .select('id, title, creator_id, started_at, thumbnail_url, viewer_count')
        .eq('status', 'live')
        .order('started_at', { ascending: false })
        .limit(PAGE_SIZE);

      if (error) throw error;

      if (!sessions?.length) {
        if (mounted.current) {
          setStreams([]);
          setLoadError('');
          hasLoadedOnce.current = true;
        }
        return;
      }

      const creatorIds = [
        ...new Set(
          sessions
            .map((session) => session.creator_id)
            .filter((id): id is string => Boolean(id))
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
          console.warn('[EntStream Search] Creator profile lookup failed:', profileError);
        } else {
          profiles = data || [];
        }
      }

      const profileById = new Map(
        profiles.map((profile) => [profile.id, profile])
      );

      const merged: LiveSession[] = sessions.map((session) => {
        const profile = profileById.get(session.creator_id);

        return {
          id: String(session.id),
          title: session.title || null,
          creator_id: String(session.creator_id),
          started_at: session.started_at || null,
          thumbnail_url: session.thumbnail_url || null,
          viewer_count: session.viewer_count ?? 0,
          creator_name: profile?.full_name?.trim() || 'Creator',
          creator_avatar: profile?.avatar_url || null,
          creator_country: profile?.country_code || null,
        };
      });

      if (mounted.current) {
        setStreams(merged);
        setLoadError('');
        hasLoadedOnce.current = true;
      }
    } catch (error) {
      console.warn('[EntStream Search] Failed to load live streams:', error);

      if (mounted.current) {
        setLoadError(
          isNetworkError(error)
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
    const channelName = `search-live-sessions-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'live_sessions' },
        () => {
          if (active) void fetchStreams();
        }
      )
      .subscribe((status, error) => {
        if (!active) return;

        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn('[EntStream Search] Realtime connection issue:', error || status);
        }
      });

    return () => {
      active = false;
      void supabase.removeChannel(channel).catch((error) => {
        console.warn('[EntStream Search] Could not close realtime channel:', error);
      });
    };
  }, [fetchStreams]);

  const visibleStreams = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return streams;

    return streams.filter((stream) => {
      const title = stream.title?.toLowerCase() || '';
      const creator = stream.creator_name.toLowerCase();
      const creatorId = stream.creator_id.toLowerCase();

      return (
        title.includes(normalized) ||
        creator.includes(normalized) ||
        creatorId.includes(normalized)
      );
    });
  }, [query, streams]);

  const openLive = useCallback(
    async (stream: LiveSession) => {
      Keyboard.dismiss();

      try {
        const {
          data: { session },
          error,
        } = await supabase.auth.getSession();

        if (error) throw error;

        if (!session?.user?.id) {
          Alert.alert('Sign in required', 'Please sign in to open this live stream.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Sign in', onPress: () => router.push('/login') },
          ]);
          return;
        }

        if (session.user.id === stream.creator_id) {
          router.push({
            pathname: '/broadcast',
            params: { sessionId: stream.id, resume: 'true' },
          });
          return;
        }

        router.push({
          pathname: '/stream/[id]',
          params: { id: stream.id },
        });
      } catch (error) {
        console.warn('[EntStream Search] Could not open live:', error);

        Alert.alert(
          'Unable to open live',
          isNetworkError(error)
            ? 'No internet connection. Check your connection and try again.'
            : 'We could not open this live right now. Please try again.'
        );
      }
    },
    [router]
  );

  const openCreatorProfile = useCallback(
    (creatorId: string) => {
      if (!creatorId) return;
      Keyboard.dismiss();
      router.push({ pathname: '/user/[id]', params: { id: creatorId } });
    },
    [router]
  );

  const onRefresh = useCallback(() => {
    if (requestInProgress.current) return;
    setRefreshing(true);
    void fetchStreams();
  }, [fetchStreams]);

  const onRetry = useCallback(() => {
    setLoading(true);
    setLoadError('');
    void fetchStreams(true);
  }, [fetchStreams]);

  const renderItem = useCallback(
    ({ item }: { item: LiveSession }) => (
      <StreamCard
        id={item.id}
        creatorName={item.creator_name}
        creatorAvatar={item.creator_avatar}
        creatorCountry={item.creator_country}
        thumbnailUrl={item.thumbnail_url}
        viewerCount={item.viewer_count}
        cardWidth={CARD_WIDTH}
        cardHeight={CARD_HEIGHT}
        onPress={() => openLive(item)}
        onCreatorPress={() => openCreatorProfile(item.creator_id)}
      />
    ),
    [openLive, openCreatorProfile]
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <Pressable
          style={styles.backButton}
          onPress={() => router.back()}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Feather name="chevron-left" size={24} color={COLORS.textPrimary} />
        </Pressable>

        <View style={styles.headerCopy}>
          <Text style={styles.heading}>Search</Text>
        </View>
      </View>

      <View style={styles.searchBox}>
        <Feather name="search" size={18} color={COLORS.textTertiary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search live titles or creators..."
          placeholderTextColor={COLORS.textTertiary}
          style={styles.searchInput}
          returnKeyType="search"
          autoCapitalize="none"
          autoCorrect={false}
          clearButtonMode="never"
          accessibilityLabel="Search live streams"
        />

        {query.length > 0 && (
          <Pressable
            onPress={() => setQuery('')}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
          >
            <Feather name="x-circle" size={17} color={COLORS.textTertiary} />
          </Pressable>
        )}
      </View>

      <View style={styles.resultsHeader}>
        <View>
          <Text style={styles.sectionTitle}>
            {query.trim() ? 'Search results' : 'Live now'}
          </Text>
          <Text style={styles.resultsSubtitle}>
            {loading && streams.length === 0
              ? 'Finding live broadcasts...'
              : `${visibleStreams.length} ${visibleStreams.length === 1 ? 'broadcast' : 'broadcasts'}`}
          </Text>
        </View>

        <Pressable
          style={styles.refreshIconButton}
          onPress={onRefresh}
          disabled={refreshing || loading}
          accessibilityRole="button"
          accessibilityLabel="Refresh live streams"
        >
          {refreshing ? (
            <ActivityIndicator size="small" color={COLORS.primary} />
          ) : (
            <Feather name="refresh-cw" size={17} color={COLORS.primary} />
          )}
        </Pressable>
      </View>

      {loading && streams.length === 0 ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.stateTitle}>Finding live streams</Text>
          <Text style={styles.stateDescription}>Just a moment while we load broadcasts.</Text>
        </View>
      ) : loadError && streams.length === 0 ? (
        <ScreenState
          icon="wifi-off"
          iconColor={COLORS.primary}
          title="Connection problem"
          message={loadError}
          action={{
            label: 'Try again',
            onPress: onRetry,
            loading: retrying,
            variant: 'primary',
          }}
        />
      ) : visibleStreams.length === 0 ? (
        <ScreenState
          icon={query.trim() ? 'search' : 'video'}
          title={query.trim() ? 'No matching broadcasts' : 'No one is live right now'}
          message={
            query.trim()
              ? 'Try another title or creator name.'
              : 'When creators start broadcasting, their live streams will appear here.'
          }
          action={
            query.trim()
              ? { label: 'Clear search', onPress: () => setQuery(''), variant: 'ghost' }
              : { label: 'Refresh', onPress: onRetry, loading: retrying, variant: 'primary' }
          }
        />
      ) : (
        <>
          {loadError ? (
            <View style={styles.inlineWarning}>
              <Feather name="alert-circle" size={14} color={COLORS.primary} />
              <Text style={styles.inlineWarningText}>
                Showing saved results. Pull down to try again.
              </Text>
            </View>
          ) : null}

          <FlatList
            data={visibleStreams}
            keyExtractor={(item) => item.id}
            renderItem={renderItem}
            numColumns={3}
            columnWrapperStyle={styles.gridRow}
            contentContainerStyle={[
              styles.listContent,
              { paddingBottom: insets.bottom + SPACING['2xl'] },
            ]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={COLORS.primary}
                colors={[COLORS.primary]}
              />
            }
          />
        </>
      )}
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
    paddingHorizontal: SCREEN.paddingX,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.md,
  },
  backButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -8,
    marginRight: 4,
  },
  headerCopy: {
    flex: 1,
  },
  heading: {
    ...TYPOGRAPHY.h2,
    color: COLORS.textPrimary,
  },
  searchBox: {
    minHeight: 48,
    marginHorizontal: SCREEN.paddingX,
    paddingHorizontal: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    color: COLORS.textPrimary,
    fontSize: 14,
    paddingVertical: 10,
  },
  resultsHeader: {
    paddingHorizontal: SCREEN.paddingX,
    paddingTop: SPACING.xl,
    paddingBottom: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    ...TYPOGRAPHY.h3,
    color: COLORS.textPrimary,
  },
  resultsSubtitle: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
    marginTop: 3,
  },
  refreshIconButton: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    paddingHorizontal: SCREEN.paddingX,
    paddingTop: SPACING.xs,
  },
  gridRow: {
    justifyContent: 'flex-start',
    gap: CARD_GAP,
    marginBottom: CARD_GAP,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.xl,
    paddingBottom: 50,
  },
  stateTitle: {
    ...TYPOGRAPHY.h3,
    color: COLORS.textPrimary,
    textAlign: 'center',
    marginTop: SPACING.md,
  },
  stateDescription: {
    ...TYPOGRAPHY.bodySm,
    color: COLORS.textSecondary,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: SPACING.xs,
    maxWidth: 290,
  },
  inlineWarning: {
    marginHorizontal: SCREEN.paddingX,
    marginBottom: SPACING.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    backgroundColor: COLORS.primaryMuted,
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.sm,
  },
  inlineWarningText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.primary,
    flex: 1,
  },
});