
import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "@/lib/supabase";

type CreatorProfile = {
  id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
};

type LiveSession = {
  id: string;
  title: string;
  creator_id: string;
  started_at: string | null;
  thumbnail_url?: string | null;
  creator?: CreatorProfile | null;
};

const COLORS = {
  background: "#08090B",
  surface: "#111317",
  surfaceLight: "#191C21",
  border: "#252930",
  orange: "#FF9626",
  gold: "#F5B94C",
  green: "#20D66B",
  text: "#F7F7F7",
  muted: "#858B95",
};

function isNetworkError(error: unknown): boolean {
  const message =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : String(error ?? "");

  const normalized = message.toLowerCase();

  return [
    "fetch failed",
    "failed to fetch",
    "network request failed",
    "networkerror",
    "network error",
    "load failed",
    "internet disconnected",
    "err_internet_disconnected",
    "enotfound",
    "econnrefused",
    "econnreset",
    "authretryablefetcherror",
    "timeout",
  ].some(term => normalized.includes(term));
}

function getFriendlySearchError(error: unknown): string {
  if (isNetworkError(error)) {
    return "No internet connection. Check your connection and try again.";
  }

  const message =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : "";

  const normalized = message.toLowerCase();

  if (
    normalized.includes("permission denied") ||
    normalized.includes("row-level security")
  ) {
    return "We couldn't access live broadcasts. Please try again later.";
  }

  return "We couldn't load live broadcasts right now. Please try again.";
}

function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);

  if (words.length === 0) return "E";

  return words
    .slice(0, 2)
    .map(word => word.charAt(0).toUpperCase())
    .join("");
}

function formatStarted(value: string | null): string {
  if (!value) return "Start time unavailable";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Start time unavailable";
  }

  return `Started ${date.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

export default function SearchScreen() {
  const router = useRouter();

  const [streams, setStreams] = useState<LiveSession[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [retrying, setRetrying] = useState(false);

  const requestId = useRef(0);
  const mounted = useRef(true);

  const fetchStreamsRef = useRef<
    (options?: {
      refresh?: boolean;
      silent?: boolean;
    }) => Promise<void>
  >(async () => {});

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
      requestId.current += 1;
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 300);

    return () => clearTimeout(timer);
  }, [search]);

  const fetchStreams = useCallback(
    async (
      options: {
        refresh?: boolean;
        silent?: boolean;
      } = {}
    ) => {
      const { refresh = false, silent = false } = options;
      const currentRequest = ++requestId.current;

      if (mounted.current) {
        if (refresh) {
          setRefreshing(true);
        } else if (!silent) {
          setLoading(true);
        }

        setError("");
      }

      try {
        let query = supabase
          .from("live_sessions")
          .select("id,title,creator_id,started_at,thumbnail_url")
          .eq("status", "live")
          .order("started_at", { ascending: false })
          .limit(60);

        if (debouncedSearch) {
          const safeTerm = debouncedSearch
            .replace(/[,%()]/g, " ")
            .trim();

          if (safeTerm) {
            query = query.ilike("title", `%${safeTerm}%`);
          }
        }

        const { data, error: fetchError } = await query;

        if (fetchError) throw fetchError;

        if (
          !mounted.current ||
          currentRequest !== requestId.current
        ) {
          return;
        }

        const liveSessions = (data || []) as LiveSession[];

        // Load creator profiles separately so this does not depend
        // on a particular Supabase foreign-key relationship name.
        const creatorIds = [
          ...new Set(
            liveSessions
              .map(stream => stream.creator_id)
              .filter(Boolean)
          ),
        ];

        let profiles: CreatorProfile[] = [];

        if (creatorIds.length > 0) {
          const {
            data: profileData,
            error: profileError,
          } = await supabase
            .from("profiles")
            .select("id,full_name,username,avatar_url")
            .in("id", creatorIds);

          if (profileError) {
            console.warn(
              "[EntStream Search] Could not load creator profiles:",
              profileError.message
            );
          } else {
            profiles = (profileData || []) as CreatorProfile[];
          }
        }

        if (
          !mounted.current ||
          currentRequest !== requestId.current
        ) {
          return;
        }

        const profileMap = new Map(
          profiles.map(profile => [profile.id, profile])
        );

        const streamsWithCreators = liveSessions.map(stream => ({
          ...stream,
          creator: profileMap.get(stream.creator_id) || null,
        }));

        setStreams(streamsWithCreators);
        setError("");
      } catch (err) {
        console.error("[EntStream Search]", err);

        if (
          !mounted.current ||
          currentRequest !== requestId.current
        ) {
          return;
        }

        setError(getFriendlySearchError(err));
      } finally {
        if (
          mounted.current &&
          currentRequest === requestId.current
        ) {
          setLoading(false);
          setRefreshing(false);
          setRetrying(false);
        }
      }
    },
    [debouncedSearch]
  );

  useEffect(() => {
    fetchStreamsRef.current = fetchStreams;
  }, [fetchStreams]);

  useEffect(() => {
    fetchStreams();
  }, [fetchStreams]);

  useEffect(() => {
    const channel = supabase
      .channel("entstream-search-live-sessions")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "live_sessions",
        },
        () => {
          fetchStreamsRef.current({ silent: true });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const openStream = useCallback(
    async (stream: LiveSession) => {
      try {
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();

        if (sessionError) throw sessionError;

        const currentUserId = session?.user?.id;

        if (
          currentUserId &&
          currentUserId === stream.creator_id
        ) {
          router.push("/broadcast");
          return;
        }

        router.push({
          pathname: "/stream/[id]",
          params: { id: String(stream.id) },
        });
      } catch (err) {
        console.warn(
          "[EntStream Search] Could not check broadcast owner:",
          err
        );

        router.push({
          pathname: "/stream/[id]",
          params: { id: String(stream.id) },
        });
      }
    },
    [router]
  );

  const handleRefresh = useCallback(() => {
    fetchStreams({ refresh: true });
  }, [fetchStreams]);

  const handleRetry = useCallback(() => {
    setRetrying(true);
    fetchStreams();
  }, [fetchStreams]);

  const emptyTitle = search.trim()
    ? "No matching broadcasts"
    : "No one is live right now";

  const emptyDescription = search.trim()
    ? "Try another title or check back later."
    : "Live broadcasts will appear here when creators go live.";

  const hasSearch = search.trim().length > 0;

  const renderStream = ({
    item,
  }: {
    item: LiveSession;
  }) => {
    const creatorName =
      item.creator?.full_name?.trim() ||
      item.creator?.username?.trim() ||
      "EntStream Creator";

    const avatarUrl = item.creator?.avatar_url;

    return (
      <Pressable
        style={styles.streamCard}
        onPress={() => openStream(item)}
      >
        <View style={styles.thumbnail}>
          {item.thumbnail_url ? (
            <Image
              source={{ uri: item.thumbnail_url }}
              style={styles.thumbnailImage}
              resizeMode="contain"
            />
          ) : (
            <View style={styles.thumbnailFallback}>
              <Text style={styles.fallbackText}>
                LIVE BROADCAST
              </Text>
            </View>
          )}

          <View style={styles.liveBadge}>
            <View style={styles.liveDot} />
            <Text style={styles.liveBadgeText}>
              LIVE
            </Text>
          </View>
        </View>

        <View style={styles.cardDetails}>
          <View style={styles.creatorRow}>
            {avatarUrl ? (
              <Image
                source={{ uri: avatarUrl }}
                style={styles.creatorAvatar}
              />
            ) : (
              <View style={styles.avatarFallback}>
                <Text style={styles.avatarInitials}>
                  {getInitials(creatorName)}
                </Text>
              </View>
            )}

            <View style={styles.creatorInfo}>
              <Text
                style={styles.streamTitle}
                numberOfLines={2}
              >
                {item.title || "Live broadcast"}
              </Text>

              <Text
                style={styles.creatorName}
                numberOfLines={1}
              >
                {creatorName}
              </Text>

              <Text style={styles.metaText}>
                {formatStarted(item.started_at)}
              </Text>
            </View>
          </View>
        </View>
      </Pressable>
    );
  };

  return (
    <SafeAreaView
      style={styles.safeArea}
      edges={["top"]}
    >
      <StatusBar
        barStyle="light-content"
        backgroundColor={COLORS.background}
      />

      <View style={styles.container}>
        <View style={styles.header}>
          <View>
            <Text style={styles.heading}>
              Search
            </Text>

            <Text style={styles.subtitle}>
              Find live broadcasts worth watching.
            </Text>
          </View>
        </View>

        <View style={styles.searchBox}>
          <Ionicons
            name="search"
            size={21}
            color={COLORS.orange}
          />

          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search live broadcasts..."
            placeholderTextColor="#777D87"
            style={styles.searchInput}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
          />

          {search.length > 0 && (
            <Pressable
              onPress={() => setSearch("")}
              hitSlop={12}
              style={styles.clearButton}
            >
              <Ionicons
                name="close-circle"
                size={19}
                color={COLORS.muted}
              />
            </Pressable>
          )}
        </View>

        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleWrap}>
            <View style={styles.sectionAccent} />

            <Text style={styles.sectionTitle}>
              {hasSearch
                ? "SEARCH RESULTS"
                : "LIVE RIGHT NOW"}
            </Text>
          </View>

          <View style={styles.countBadge}>
            <Text style={styles.countText}>
              {streams.length}
            </Text>
          </View>
        </View>

        {loading && streams.length === 0 ? (
          <View style={styles.centerState}>
            <ActivityIndicator
              size="large"
              color={COLORS.orange}
            />

            <Text style={styles.stateCaption}>
              Finding live broadcasts...
            </Text>
          </View>
        ) : error && streams.length === 0 ? (
          <View style={styles.centerState}>
            <View style={styles.emptyIcon}>
              <Ionicons
                name="cloud-offline-outline"
                size={34}
                color={COLORS.orange}
              />
            </View>

            <Text style={styles.emptyTitle}>
              Couldn't load broadcasts
            </Text>

            <Text style={styles.emptyDescription}>
              {error}
            </Text>

            <Pressable
              style={styles.retryButton}
              onPress={handleRetry}
              disabled={retrying}
            >
              {retrying ? (
                <ActivityIndicator
                  size="small"
                  color="#17110A"
                />
              ) : (
                <Text style={styles.retryText}>
                  Try again
                </Text>
              )}
            </Pressable>
          </View>
        ) : streams.length === 0 ? (
          <View style={styles.centerState}>
            <View style={styles.emptyIcon}>
              <Ionicons
                name={
                  hasSearch
                    ? "search-outline"
                    : "radio-outline"
                }
                size={34}
                color={COLORS.orange}
              />
            </View>

            <Text style={styles.emptyTitle}>
              {emptyTitle}
            </Text>

            <Text style={styles.emptyDescription}>
              {emptyDescription}
            </Text>

            <Pressable
              style={styles.retryButton}
              onPress={handleRefresh}
            >
              <Text style={styles.retryText}>
                Refresh
              </Text>
            </Pressable>
          </View>
        ) : (
          <>
            {error ? (
              <View style={styles.warningBanner}>
                <Ionicons
                  name="cloud-offline-outline"
                  size={16}
                  color={COLORS.gold}
                />

                <Text style={styles.warningText}>
                  {error}
                </Text>

                <Pressable
                  onPress={handleRetry}
                  hitSlop={8}
                >
                  <Text style={styles.warningRetry}>
                    Retry
                  </Text>
                </Pressable>
              </View>
            ) : null}

            <FlatList
              data={streams}
              keyExtractor={item => String(item.id)}
              renderItem={renderStream}
              numColumns={2}
              columnWrapperStyle={styles.cardRow}
              contentContainerStyle={styles.listContent}
              showsVerticalScrollIndicator={false}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={handleRefresh}
                  tintColor={COLORS.orange}
                  colors={[COLORS.orange]}
                />
              }
            />
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },

  container: {
    flex: 1,
    paddingHorizontal: 17,
  },

  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 13,
    paddingBottom: 20,
  },

  heading: {
    color: COLORS.text,
    fontSize: 31,
    fontWeight: "900",
    letterSpacing: -0.9,
  },

  subtitle: {
    color: COLORS.muted,
    fontSize: 12,
    marginTop: 5,
  },

  searchBox: {
    minHeight: 55,
    borderRadius: 17,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: "#34302A",
    paddingHorizontal: 15,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    marginBottom: 25,
  },

  searchInput: {
    flex: 1,
    color: COLORS.text,
    fontSize: 14,
    paddingVertical: 13,
  },

  clearButton: {
    padding: 3,
  },

  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 15,
  },

  sectionTitleWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },

  sectionAccent: {
    width: 3,
    height: 17,
    borderRadius: 4,
    backgroundColor: COLORS.orange,
  },

  sectionTitle: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 1.1,
  },

  countBadge: {
    minWidth: 27,
    height: 25,
    paddingHorizontal: 8,
    borderRadius: 9,
    backgroundColor: COLORS.surfaceLight,
    alignItems: "center",
    justifyContent: "center",
  },

  countText: {
    color: COLORS.gold,
    fontSize: 11,
    fontWeight: "800",
  },

  listContent: {
    paddingBottom: 28,
  },

  cardRow: {
    justifyContent: "space-between",
    marginBottom: 23,
  },

  // Transparent card: no border, background or rounded corners.
  streamCard: {
    width: "48.2%",
    overflow: "hidden",
    backgroundColor: "transparent",
    borderWidth: 0,
    borderRadius: 0,
  },

  thumbnail: {
    width: "100%",
    aspectRatio: 0.88,
    backgroundColor: "transparent",
    overflow: "hidden",
    position: "relative",
  },

  thumbnailImage: {
    width: "100%",
    height: "100%",
  },

  thumbnailFallback: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#17191E",
  },

  fallbackText: {
    color: "#8D929B",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.5,
  },

  liveBadge: {
    position: "absolute",
    top: 9,
    left: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(8, 9, 11, 0.88)",
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 3,
  },

  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.green,
  },

  liveBadgeText: {
    color: "#FFFFFF",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.7,
  },

  cardDetails: {
    paddingTop: 10,
    paddingHorizontal: 0,
    paddingBottom: 0,
    backgroundColor: "transparent",
  },

  creatorRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
  },

  creatorAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.surfaceLight,
  },

  avatarFallback: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#29231B",
    alignItems: "center",
    justifyContent: "center",
  },

  avatarInitials: {
    color: COLORS.gold,
    fontSize: 11,
    fontWeight: "900",
  },

  creatorInfo: {
    flex: 1,
    minWidth: 0,
  },

  streamTitle: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: "800",
    lineHeight: 17,
  },

  creatorName: {
    color: "#B0B4BC",
    fontSize: 10,
    fontWeight: "600",
    marginTop: 4,
  },

  metaText: {
    color: COLORS.muted,
    fontSize: 9,
    fontWeight: "600",
    marginTop: 5,
  },

  centerState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 30,
    paddingBottom: 60,
  },

  stateCaption: {
    color: COLORS.muted,
    fontSize: 12,
    marginTop: 13,
  },

  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 24,
    backgroundColor: "#21180F",
    borderWidth: 1,
    borderColor: "#49301A",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 18,
  },

  emptyTitle: {
    color: COLORS.text,
    fontSize: 17,
    fontWeight: "900",
    textAlign: "center",
  },

  emptyDescription: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 9,
  },

  retryButton: {
    marginTop: 19,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: COLORS.orange,
    minWidth: 105,
    alignItems: "center",
  },

  retryText: {
    color: "#17110A",
    fontSize: 12,
    fontWeight: "900",
  },

  warningBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 10,
    marginBottom: 14,
  },

  warningText: {
    flex: 1,
    color: COLORS.muted,
    fontSize: 11,
    lineHeight: 16,
  },

  warningRetry: {
    color: COLORS.gold,
    fontSize: 11,
    fontWeight: "800",
  },
});
