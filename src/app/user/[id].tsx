import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  FlatList,
  Image,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import {
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from "expo-router";
import { VideoView, useVideoPlayer } from "expo-video";
import { supabase } from "../../lib/supabase";
import { COLORS, RADIUS, SCREEN, SPACING, TYPOGRAPHY } from "../../theme";
import Avatar from "../../components/ui/Avatar";
import ScreenState from "../../components/ui/ScreenState";

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } =
  Dimensions.get("window");

type PublicProfile = {
  id: string;
  full_name: string | null;
  username: string | null;
  bio: string | null;
  avatar_url: string | null;
  profile_image_url: string | null;
  photo_url: string | null;
  cover_image_url: string | null;
  cover_url: string | null;
  banner_url: string | null;
  country_code: string | null;
  instagram_url: string | null;
  tiktok_url: string | null;
  youtube_url: string | null;
};

type LiveSession = {
  id: string;
  title: string | null;
};

type CreatorMedia = {
  id: string;
  creator_id: string;
  media_type: "photo" | "video";
  storage_path: string;
  caption: string | null;
  created_at: string;
  publicUrl: string;
  playbackUrl: string;
};

function getMediaUrl(storagePath: string) {
  if (/^https?:\/\//i.test(storagePath)) {
    return storagePath;
  }

  return supabase.storage
    .from("creator-media")
    .getPublicUrl(storagePath).data.publicUrl;
}

function getVideoPlaybackUrl(url: string) {
  if (!url.includes("res.cloudinary.com/")) {
    return url;
  }

  if (url.includes(".m3u8")) {
    return url;
  }

  return url
    .replace("/video/upload/", "/video/upload/sp_auto/")
    .replace(/\.(mp4|mov|webm|mkv)(\?.*)?$/i, ".m3u8$2");
}

function getVideoThumbnailUrl(url: string) {
  if (!url.includes("res.cloudinary.com/")) {
    return null;
  }

  if (url.includes(".m3u8")) {
    return url
      .replace("/video/upload/", "/video/upload/so_0,w_600,h_600,c_fill/")
      .replace(/\.m3u8(\?.*)?$/i, ".jpg$1");
  }

  return url
    .replace("/video/upload/", "/video/upload/so_0,w_600,h_600,c_fill/")
    .replace(/\.(mp4|mov|webm|mkv)(\?.*)?$/i, ".jpg$2");
}

function ProfileGridVideo({ url }: { url: string }) {
  const thumbnail = getVideoThumbnailUrl(url);

  if (thumbnail) {
    return (
      <Image
        source={{ uri: thumbnail }}
        style={styles.mediaImage}
        resizeMode="cover"
      />
    );
  }

  return <FallbackGridVideo url={url} />;
}

function FallbackGridVideo({ url }: { url: string }) {
  const player = useVideoPlayer(url, (instance) => {
    instance.loop = true;
    instance.muted = true;
    instance.play();
  });

  return (
    <VideoView
      player={player}
      style={styles.mediaImage}
      contentFit="cover"
    />
  );
}

function MediaViewerVideo({ url }: { url: string }) {
  const player = useVideoPlayer(url, (instance) => {
    instance.loop = false;
    instance.muted = false;
    instance.play();
  });

  return (
    <VideoView
      player={player}
      style={styles.viewerMedia}
      contentFit="contain"
      nativeControls
      allowsFullscreen
      allowsPictureInPicture
    />
  );
}

function MediaViewerItem({ item }: { item: CreatorMedia }) {
  return (
    <View style={styles.viewerPage}>
      {item.media_type === "photo" ? (
        <Image
          source={{ uri: item.publicUrl }}
          style={styles.viewerMedia}
          resizeMode="contain"
        />
      ) : (
        <MediaViewerVideo url={item.playbackUrl} />
      )}

      {!!item.caption && (
        <View style={styles.viewerCaptionContainer}>
          <Text style={styles.viewerCaption}>{item.caption}</Text>
        </View>
      )}
    </View>
  );
}

export default function PublicUserProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const params = useLocalSearchParams<{ id: string | string[] }>();
  const userId = Array.isArray(params.id) ? params.id[0] : params.id;

  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [completedLives, setCompletedLives] = useState(0);
  const [activeLive, setActiveLive] = useState<LiveSession | null>(null);
  const [creatorMedia, setCreatorMedia] = useState<CreatorMedia[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const [selectedMediaIndex, setSelectedMediaIndex] = useState<number | null>(
    null
  );
  const [deletingMediaId, setDeletingMediaId] = useState<string | null>(null);

  const mounted = useRef(true);
  const loadingRef = useRef(false);
  const entrance = useRef(new Animated.Value(0)).current;
  const viewerListRef = useRef<FlatList<CreatorMedia>>(null);
  const loadProfileRef = useRef<() => Promise<void>>();

  const isOwnProfile =
    !!currentUserId && !!profile && currentUserId === profile.id;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    entrance.setValue(0);

    const animation = Animated.timing(entrance, {
      toValue: 1,
      duration: 420,
      useNativeDriver: true,
    });

    animation.start();
    return () => animation.stop();
  }, [entrance, profile?.id]);

  const loadProfile = useCallback(async () => {
    if (!userId) {
      setError("This profile could not be found.");
      setLoading(false);
      setRefreshing(false);
      return;
    }

    if (loadingRef.current) return;
    loadingRef.current = true;

    try {
      setError("");

      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError) throw authError;

      if (mounted.current) {
        setCurrentUserId(authData.user?.id ?? null);
      }

      const [profileResult, completedResult, liveResult, mediaResult] =
        await Promise.all([
          supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
          supabase
            .from("live_sessions")
            .select("id", { count: "exact", head: true })
            .eq("creator_id", userId)
            .eq("status", "ended"),
          supabase
            .from("live_sessions")
            .select("id,title")
            .eq("creator_id", userId)
            .eq("status", "live")
            .order("started_at", { ascending: false })
            .limit(1)
            .maybeSingle(),
          supabase
            .from("creator_media")
            .select("*")
            .eq("creator_id", userId)
            .order("created_at", { ascending: false }),
        ]);

      if (profileResult.error) throw profileResult.error;
      if (completedResult.error) throw completedResult.error;
      if (liveResult.error) throw liveResult.error;

      if (!profileResult.data) {
        if (mounted.current) {
          setProfile(null);
          setCreatorMedia([]);
          setError("This profile is unavailable.");
        }
        return;
      }

      const row = profileResult.data as Record<string, any>;

      const nextProfile: PublicProfile = {
        id: row.id,
        full_name: row.full_name || null,
        username: row.username || null,
        bio: row.bio || null,
        avatar_url: row.avatar_url || null,
        profile_image_url: row.profile_image_url || null,
        photo_url: row.photo_url || null,
        cover_image_url: row.cover_image_url || null,
        cover_url: row.cover_url || null,
        banner_url: row.banner_url || null,
        country_code: row.country_code || null,
        instagram_url: row.instagram_url || null,
        tiktok_url: row.tiktok_url || null,
        youtube_url: row.youtube_url || null,
      };

      let nextMedia: CreatorMedia[] = [];

      if (mediaResult.error) {
        console.warn(
          "[EntStream Profile] Could not load creator media:",
          mediaResult.error
        );
      } else {
        nextMedia = (mediaResult.data || []).map((item: any) => {
          const publicUrl = getMediaUrl(item.storage_path);
          return {
            ...item,
            publicUrl,
            playbackUrl:
              item.media_type === "video"
                ? getVideoPlaybackUrl(publicUrl)
                : publicUrl,
          };
        });
      }

      if (!mounted.current) return;

      setProfile(nextProfile);
      setCompletedLives(completedResult.count || 0);
      setActiveLive(liveResult.data || null);
      setCreatorMedia(nextMedia);
    } catch (err) {
      console.warn("[EntStream Public Profile] Load failed:", err);
      if (mounted.current) {
        setError("We couldn't load this profile. Please try again.");
      }
    } finally {
      loadingRef.current = false;
      if (mounted.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [userId]);

  // Update the ref on every render so realtime callbacks always
  // use the freshest loadProfile without re-subscribing.
  useEffect(() => {
    loadProfileRef.current = loadProfile;
  }, [loadProfile]);

  useFocusEffect(
    useCallback(() => {
      void loadProfile();
      return undefined;
    }, [loadProfile])
  );

  // Realtime: unique topic + awaited removal.
  // Fixes "cannot add postgres_changes callbacks ... after subscribe()"
  // caused by Supabase reusing an un-removed channel with the same topic.
  useEffect(() => {
    if (!userId) return;

    // Unique topic guarantees Supabase never reuses a stale channel.
    const topic = `public-profile-${userId}-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2)}`;

    let cancelled = false;
    const channel = supabase.channel(topic);

    channel
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "live_sessions",
          filter: `creator_id=eq.${userId}`,
        },
        () => {
          if (!cancelled) void loadProfileRef.current?.();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "creator_media",
          filter: `creator_id=eq.${userId}`,
        },
        () => {
          if (!cancelled) void loadProfileRef.current?.();
        }
      )
      .subscribe((status, err) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.warn(
            "[EntStream Public Profile] Realtime issue:",
            err || status
          );
        }
      });

    return () => {
      cancelled = true;
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void loadProfile();
  }, [loadProfile]);

  const openSocialLink = (value: string) => {
    const trimmed = value.trim();
    const url = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

    Linking.openURL(url).catch(() => {
      Alert.alert("Unable to open link", "This link could not be opened.");
    });
  };

  const displayName = profile?.full_name?.trim() || "EntStream member";

  const avatar =
    profile?.avatar_url ||
    profile?.profile_image_url ||
    profile?.photo_url ||
    null;

  const cover =
    profile?.cover_image_url ||
    profile?.cover_url ||
    profile?.banner_url ||
    null;

  const country = profile?.country_code?.toUpperCase();

  const validCountry =
    country && /^[A-Z]{2}$/.test(country)
      ? String.fromCodePoint(
          ...[...country].map((char) => 127397 + char.charCodeAt(0))
        )
      : null;

  const username = profile?.username?.trim().replace(/^@/, "");

  const socialLinks = [
    {
      name: "Instagram",
      icon: "instagram" as const,
      url: profile?.instagram_url,
    },
    {
      name: "TikTok",
      icon: "music" as const,
      url: profile?.tiktok_url,
    },
    {
      name: "YouTube",
      icon: "youtube" as const,
      url: profile?.youtube_url,
    },
  ].filter((item) => item.url?.trim());

  const startChat = () => {
    if (!profile || isOwnProfile) return;

    if (!currentUserId) {
      Alert.alert("Sign in required", "Sign in to message this creator.");
      return;
    }

    router.push({
      pathname: "/(tabs)/messages",
      params: {
        recipientId: profile.id,
        recipientName: displayName,
        recipientUsername: profile.username || "",
      },
    });
  };

  const openEditProfile = () => {
    router.push("/edit-profile");
  };

  const openLive = () => {
    if (!activeLive) return;
    if (isOwnProfile) {
      router.push("/broadcast");
    } else {
      router.push(`/stream/${activeLive.id}`);
    }
  };

  const openCreatorMedia = (item: CreatorMedia) => {
    const index = creatorMedia.findIndex((media) => media.id === item.id);
    if (index < 0) return;
    setSelectedMediaIndex(index);
  };

  const closeMediaViewer = () => {
    setSelectedMediaIndex(null);
  };

  const goToMedia = (index: number) => {
    if (index < 0 || index >= creatorMedia.length) return;

    viewerListRef.current?.scrollToIndex({
      index,
      animated: true,
    });

    setSelectedMediaIndex(index);
  };

  const deleteCreatorMedia = (item: CreatorMedia) => {
    if (!isOwnProfile || !currentUserId || deletingMediaId) return;

    Alert.alert(
      "Delete post?",
      "This will permanently remove this photo or video from your profile.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setDeletingMediaId(item.id);

            try {
              const { error: deleteError } = await supabase
                .from("creator_media")
                .delete()
                .eq("id", item.id)
                .eq("creator_id", currentUserId);

              if (deleteError) throw deleteError;

              if (!/^https?:\/\//i.test(item.storage_path)) {
                const { error: storageError } = await supabase.storage
                  .from("creator-media")
                  .remove([item.storage_path]);

                if (storageError) {
                  console.warn(
                    "[EntStream] Media file cleanup failed:",
                    storageError
                  );
                }
              }

              if (mounted.current) {
                setCreatorMedia((current) =>
                  current.filter((media) => media.id !== item.id)
                );
              }
            } catch (err) {
              console.warn("[EntStream] Media deletion failed:", err);
              Alert.alert("Unable to delete", "Please try again.");
            } finally {
              if (mounted.current) {
                setDeletingMediaId(null);
              }
            }
          },
        },
      ]
    );
  };

  const animatedStyle = {
    opacity: entrance,
    transform: [
      {
        translateY: entrance.interpolate({
          inputRange: [0, 1],
          outputRange: [12, 0],
        }),
      },
    ],
  };

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <StatusBar barStyle="light-content" />

      {/* HEADER */}
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          style={styles.backBtn}
        >
          <Feather name="arrow-left" size={24} color={COLORS.textPrimary} />
        </Pressable>

        <Text style={styles.headerTitle}>
          {isOwnProfile ? "My profile" : "Profile"}
        </Text>

        <View style={styles.headerSpacer} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={COLORS.primary} size="small" />
          <Text style={styles.mutedText}>Loading profile...</Text>
        </View>
      ) : error || !profile ? (
        <View style={styles.center}>
          <Text style={styles.errorTitle}>Profile unavailable</Text>
          <Text style={styles.mutedText}>
            {error || "This profile could not be found."}
          </Text>
          <Pressable
            style={styles.retryButton}
            onPress={() => {
              setLoading(true);
              void loadProfile();
            }}
          >
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: insets.bottom + SPACING.xl },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={COLORS.primary}
              colors={[COLORS.primary]}
            />
          }
        >
          <Animated.View style={animatedStyle}>
            {/* SHARP COVER */}
            <View style={styles.cover}>
              {cover ? (
                <Image
                  source={{ uri: cover }}
                  style={styles.coverImage}
                  resizeMode="cover"
                />
              ) : (
                <View style={styles.coverFallback}>
                  <Feather name="radio" size={32} color={`${COLORS.primary}30`} />
                  <Text style={styles.coverTagline}>YOUR MOMENT. YOUR STAGE.</Text>
                </View>
              )}
              <View style={styles.coverShade} />
            </View>

            {/* AVATAR + IDENTITY */}
            <View style={styles.identity}>
              <View style={styles.avatarWrap}>
                <Avatar
                  name={displayName}
                  uri={avatar}
                  size={86}
                  borderWidth={4}
                  borderColor={COLORS.background}
                />
                {activeLive ? <View style={styles.liveDot} /> : null}
              </View>

              <View style={styles.identityDetails}>
                <Text style={styles.name} numberOfLines={2}>
                  {displayName}
                </Text>

                {username ? (
                  <Text style={styles.username}>@{username}</Text>
                ) : null}

                {validCountry ? (
                  <Text style={styles.country}>
                    {validCountry} {country}
                  </Text>
                ) : null}
              </View>
            </View>

            {/* ACTION BUTTON */}
            <View style={styles.actionRow}>
              {isOwnProfile ? (
                <Pressable style={styles.primaryAction} onPress={openEditProfile}>
                  <Text style={styles.primaryActionText}>Edit profile</Text>
                </Pressable>
              ) : currentUserId ? (
                <Pressable style={styles.primaryAction} onPress={startChat}>
                  <Text style={styles.primaryActionText}>Message</Text>
                </Pressable>
              ) : null}
            </View>

            {/* LIVE BANNER */}
            {activeLive ? (
              <Pressable style={styles.liveBanner} onPress={openLive}>
                <View style={styles.liveBannerLeft}>
                  <View style={styles.liveIndicator} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.liveBannerTitle}>
                      {isOwnProfile ? "YOUR LIVE IS ACTIVE" : "LIVE NOW"}
                    </Text>
                    <Text style={styles.liveBannerSubtitle} numberOfLines={1}>
                      {activeLive.title || "Join the live broadcast"}
                    </Text>
                  </View>
                </View>
                <Text style={styles.liveBannerAction}>
                  {isOwnProfile ? "RESUME" : "WATCH"}
                </Text>
              </Pressable>
            ) : null}

            <View style={styles.content}>
              {/* ABOUT */}
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>ABOUT</Text>
                <Text style={styles.bio}>
                  {profile.bio?.trim() ||
                    "Living the moment on EntStream. Follow along and be part of the experience."}
                </Text>
              </View>

              {/* STATS */}
              <View style={styles.statsRow}>
                <View style={styles.stat}>
                  <Text style={styles.statValue}>
                    {completedLives.toLocaleString()}
                  </Text>
                  <Text style={styles.statLabel}>Broadcasts</Text>
                </View>
                <View style={styles.statDivider} />
                <View style={styles.stat}>
                  <Text
                    style={[
                      styles.statValue,
                      activeLive ? styles.liveText : null,
                    ]}
                  >
                    {activeLive ? "Live" : "Offline"}
                  </Text>
                  <Text style={styles.statLabel}>Status</Text>
                </View>
                <View style={styles.statDivider} />
                <View style={styles.stat}>
                  <Text style={styles.statValue}>{country || "—"}</Text>
                  <Text style={styles.statLabel}>Country</Text>
                </View>
              </View>

              {/* SOCIAL */}
              {socialLinks.length > 0 ? (
                <View style={styles.section}>
                  <Text style={styles.sectionLabel}>SOCIAL</Text>
                  <View style={styles.socialRow}>
                    {socialLinks.map((item) => (
                      <Pressable
                        key={item.name}
                        style={({ pressed }) => [
                          styles.socialButton,
                          pressed && styles.pressed,
                        ]}
                        onPress={() => openSocialLink(item.url!)}
                      >
                        <Feather name={item.icon} size={14} color={COLORS.primary} />
                        <Text style={styles.socialText}>{item.name}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}

              {/* GALLERY */}
              <View style={styles.mediaSection}>
                <View style={styles.mediaHeader}>
                  <Text style={styles.sectionTitle}>Photos & videos</Text>
                  {isOwnProfile ? (
                    <Pressable
                      style={styles.mediaAddButton}
                      onPress={() => router.push("/upload-media")}
                    >
                      <Feather name="plus" size={16} color={COLORS.primary} />
                      <Text style={styles.mediaAddText}>Upload</Text>
                    </Pressable>
                  ) : null}
                </View>

                {creatorMedia.length > 0 ? (
                  <View style={styles.mediaGrid}>
                    {creatorMedia.map((item) => (
                      <Pressable
                        key={item.id}
                        style={styles.mediaTile}
                        onPress={() => openCreatorMedia(item)}
                      >
                        {item.media_type === "photo" ? (
                          <Image
                            source={{ uri: item.publicUrl }}
                            style={styles.mediaImage}
                            resizeMode="cover"
                          />
                        ) : (
                          <ProfileGridVideo url={item.publicUrl} />
                        )}

                        {item.media_type === "video" ? (
                          <View style={styles.videoBadge}>
                            <Feather name="play" size={11} color={COLORS.textPrimary} />
                          </View>
                        ) : null}

                        {isOwnProfile ? (
                          <Pressable
                            style={styles.deleteMediaButton}
                            onPress={() => deleteCreatorMedia(item)}
                            disabled={deletingMediaId === item.id}
                            hitSlop={8}
                          >
                            {deletingMediaId === item.id ? (
                              <ActivityIndicator
                                size="small"
                                color={COLORS.textPrimary}
                              />
                            ) : (
                              <Feather
                                name="trash-2"
                                size={13}
                                color={COLORS.textPrimary}
                              />
                            )}
                          </Pressable>
                        ) : null}
                      </Pressable>
                    ))}
                  </View>
                ) : (
                  <ScreenState
                    icon="image"
                    title={
                      isOwnProfile ? "Your gallery is empty" : "No posts yet"
                    }
                    message={
                      isOwnProfile
                        ? "Share your first photo or video with your audience."
                        : "This creator hasn't shared any photos or videos yet."
                    }
                    action={
                      isOwnProfile
                        ? {
                            label: "Upload media",
                            onPress: () => router.push("/upload-media"),
                            variant: "ghost",
                          }
                        : undefined
                    }
                  />
                )}
              </View>

              {/* BROADCAST CTA */}
              <View style={styles.broadcastSection}>
                <Text style={styles.broadcastTitle}>
                  {activeLive
                    ? isOwnProfile
                      ? "Continue your broadcast"
                      : "Join the broadcast"
                    : isOwnProfile
                      ? "Ready to go live?"
                      : "Stay connected"}
                </Text>

                <Text style={styles.broadcastSubtitle}>
                  {activeLive
                    ? isOwnProfile
                      ? "Your broadcast is still running. Resume it to continue."
                      : "This creator is sharing a moment right now."
                    : isOwnProfile
                      ? "Start a broadcast and share your moment with EntStream."
                      : "Check back later to catch their next live."}
                </Text>

                {activeLive ? (
                  <Pressable style={styles.watchButton} onPress={openLive}>
                    <Text style={styles.watchButtonText}>
                      {isOwnProfile ? "Resume live" : "Watch live"}
                    </Text>
                    <Feather
                      name="arrow-up-right"
                      size={17}
                      color={COLORS.textInverse}
                    />
                  </Pressable>
                ) : isOwnProfile ? (
                  <Pressable
                    style={styles.watchButton}
                    onPress={() => router.push("/broadcast")}
                  >
                    <Text style={styles.watchButtonText}>Start live</Text>
                    <Feather
                      name="arrow-up-right"
                      size={17}
                      color={COLORS.textInverse}
                    />
                  </Pressable>
                ) : (
                  <View style={styles.offlineRow}>
                    <View style={styles.offlineDot} />
                    <Text style={styles.offlineText}>Currently offline</Text>
                  </View>
                )}
              </View>

              <Text style={styles.footer}>ENTSTREAM</Text>
            </View>
          </Animated.View>
        </ScrollView>
      )}

      {/* FULLSCREEN MEDIA VIEWER */}
      <Modal
        visible={selectedMediaIndex !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={closeMediaViewer}
        onShow={() => {
          if (selectedMediaIndex !== null) {
            requestAnimationFrame(() => {
              viewerListRef.current?.scrollToIndex({
                index: selectedMediaIndex,
                animated: false,
              });
            });
          }
        }}
      >
        <View style={styles.mediaViewer}>
          <View style={[styles.viewerHeader, { top: insets.top + 12 }]}>
            <Pressable style={styles.viewerClose} onPress={closeMediaViewer}>
              <Feather name="x" size={22} color={COLORS.textPrimary} />
            </Pressable>

            <Text style={styles.viewerCounter}>
              {selectedMediaIndex !== null
                ? `${selectedMediaIndex + 1} / ${creatorMedia.length}`
                : ""}
            </Text>

            <View style={{ width: 40 }} />
          </View>

          {selectedMediaIndex !== null ? (
            <FlatList
              ref={viewerListRef}
              data={creatorMedia}
              horizontal
              pagingEnabled
              initialScrollIndex={selectedMediaIndex}
              keyExtractor={(item) => item.id}
              showsHorizontalScrollIndicator={false}
              getItemLayout={(_, index) => ({
                length: SCREEN_WIDTH,
                offset: SCREEN_WIDTH * index,
                index,
              })}
              onMomentumScrollEnd={(event) => {
                const nextIndex = Math.round(
                  event.nativeEvent.contentOffset.x / SCREEN_WIDTH
                );
                setSelectedMediaIndex(nextIndex);
              }}
              onScrollToIndexFailed={(info) => {
                setTimeout(() => {
                  viewerListRef.current?.scrollToIndex({
                    index: info.index,
                    animated: false,
                  });
                }, 100);
              }}
              windowSize={2}
              initialNumToRender={1}
              maxToRenderPerBatch={1}
              renderItem={({ item }) => <MediaViewerItem item={item} />}
            />
          ) : null}

          {creatorMedia.length > 1 && selectedMediaIndex !== null ? (
            <View pointerEvents="box-none" style={styles.viewerNavigation}>
              <Pressable
                style={[
                  styles.viewerNavButton,
                  selectedMediaIndex === 0 && styles.viewerNavDisabled,
                ]}
                disabled={selectedMediaIndex === 0}
                onPress={() => goToMedia(selectedMediaIndex - 1)}
              >
                <Feather name="chevron-left" size={26} color={COLORS.textPrimary} />
              </Pressable>

              <Pressable
                style={[
                  styles.viewerNavButton,
                  selectedMediaIndex === creatorMedia.length - 1 &&
                    styles.viewerNavDisabled,
                ]}
                disabled={selectedMediaIndex === creatorMedia.length - 1}
                onPress={() => goToMedia(selectedMediaIndex + 1)}
              >
                <Feather name="chevron-right" size={26} color={COLORS.textPrimary} />
              </Pressable>
            </View>
          ) : null}
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },

  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SCREEN.paddingX,
    paddingVertical: SPACING.md,
  },
  backBtn: { padding: 4, marginLeft: -4 },
  headerTitle: {
    ...TYPOGRAPHY.h2,
    fontSize: 22,
    color: COLORS.textPrimary,
    letterSpacing: -0.6,
  },
  headerSpacer: { width: 30 },

  scrollContent: { paddingBottom: 25 },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 25,
    gap: SPACING.sm,
  },
  mutedText: { color: COLORS.textTertiary, fontSize: 12, textAlign: "center" },
  errorTitle: { color: COLORS.textPrimary, fontSize: 17, fontWeight: "700" },
  retryButton: {
    marginTop: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primary,
  },
  retryText: { color: COLORS.textInverse, fontSize: 12, fontWeight: "800" },

  cover: {
    height: 165,
    backgroundColor: COLORS.surface,
    overflow: "hidden",
  },
  coverImage: { width: "100%", height: "100%" },
  coverFallback: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.surface,
    gap: 6,
  },
  coverTagline: {
    color: COLORS.textTertiary,
    fontSize: 9,
    letterSpacing: 1.8,
  },
  coverShade: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.12)",
  },

  identity: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: SCREEN.paddingX,
    marginTop: -43,
  },
  avatarWrap: { position: "relative", marginRight: SPACING.md },
  liveDot: {
    position: "absolute",
    right: 3,
    bottom: 3,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: COLORS.success || "#35C98A",
    borderWidth: 2,
    borderColor: COLORS.background,
  },
  identityDetails: { flex: 1, paddingBottom: SPACING.xs },
  name: {
    color: COLORS.textPrimary,
    fontSize: 20,
    fontWeight: "800",
  },
  username: { color: COLORS.primary, fontSize: 13, marginTop: 2 },
  country: { color: COLORS.textTertiary, fontSize: 11, marginTop: 4 },

  actionRow: {
    paddingHorizontal: SCREEN.paddingX,
    marginTop: SPACING.lg,
  },
  primaryAction: {
    height: 40,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryActionText: {
    color: COLORS.textInverse,
    fontSize: 13,
    fontWeight: "800",
  },

  liveBanner: {
    marginHorizontal: SCREEN.paddingX,
    marginTop: SPACING.lg,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 2,
    borderRadius: RADIUS.md,
    backgroundColor: `${COLORS.primary}18`,
    borderWidth: 1,
    borderColor: `${COLORS.primary}38`,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  liveBannerLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  liveIndicator: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.primary,
  },
  liveBannerTitle: {
    color: COLORS.textPrimary,
    fontSize: 11,
    fontWeight: "800",
  },
  liveBannerSubtitle: {
    color: COLORS.textTertiary,
    fontSize: 10,
    marginTop: 3,
  },
  liveBannerAction: {
    color: COLORS.primary,
    fontSize: 10,
    fontWeight: "800",
    marginLeft: SPACING.sm,
  },

  content: {
    paddingHorizontal: SCREEN.paddingX,
    paddingTop: SPACING.xl,
  },

  section: { marginBottom: SPACING.lg },
  sectionLabel: {
    color: COLORS.textTertiary,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.2,
    marginBottom: SPACING.sm,
  },
  sectionTitle: {
    ...TYPOGRAPHY.h2,
    color: COLORS.textPrimary,
    fontSize: 16,
  },
  bio: { color: COLORS.textSecondary, fontSize: 13, lineHeight: 20 },

  statsRow: {
    flexDirection: "row",
    paddingVertical: SPACING.md,
    marginBottom: SPACING.lg,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  stat: { flex: 1, alignItems: "center", gap: 5 },
  statValue: { color: COLORS.textPrimary, fontSize: 16, fontWeight: "800" },
  liveText: { color: COLORS.success || "#35C98A" },
  statLabel: { color: COLORS.textTertiary, fontSize: 9 },
  statDivider: { width: 1, height: 29, backgroundColor: COLORS.border },

  socialRow: { flexDirection: "row", flexWrap: "wrap", gap: SPACING.sm },
  socialButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: SPACING.md,
    paddingVertical: 9,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  socialText: { color: COLORS.textPrimary, fontSize: 11, fontWeight: "600" },
  pressed: { opacity: 0.65 },

  mediaSection: { marginBottom: SPACING.lg },
  mediaHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: SPACING.md,
  },
  mediaAddButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  mediaAddText: {
    color: COLORS.primary,
    fontSize: 13,
    fontWeight: "700",
  },
  mediaGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 2,
    marginHorizontal: -SCREEN.paddingX,
    paddingHorizontal: SCREEN.paddingX,
  },
  mediaTile: {
    width: (SCREEN_WIDTH - SCREEN.paddingX * 2 - 4) / 3,
    aspectRatio: 1,
    borderRadius: RADIUS.sm,
    overflow: "hidden",
    backgroundColor: COLORS.surface,
    position: "relative",
  },
  mediaImage: { width: "100%", height: "100%" },
  videoBadge: {
    position: "absolute",
    bottom: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "rgba(0,0,0,0.65)",
    alignItems: "center",
    justifyContent: "center",
  },
  deleteMediaButton: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "rgba(0,0,0,0.7)",
    alignItems: "center",
    justifyContent: "center",
  },

  broadcastSection: {
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginTop: 3,
  },
  broadcastTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: "800",
  },
  broadcastSubtitle: {
    color: COLORS.textTertiary,
    fontSize: 11,
    lineHeight: 17,
    marginTop: 5,
    marginBottom: SPACING.md,
  },
  watchButton: {
    height: 42,
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  watchButtonText: {
    color: COLORS.textInverse,
    fontSize: 12,
    fontWeight: "800",
  },
  offlineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    paddingTop: 3,
  },
  offlineDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.textTertiary,
  },
  offlineText: { color: COLORS.textTertiary, fontSize: 11 },
  footer: {
    color: COLORS.textTertiary,
    textAlign: "center",
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 3,
    paddingTop: SPACING.xl,
  },

  mediaViewer: { flex: 1, backgroundColor: "#000000" },
  viewerHeader: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  viewerClose: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(35,35,35,0.9)",
    alignItems: "center",
    justifyContent: "center",
  },
  viewerCounter: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: "600",
  },
  viewerPage: {
    width: SCREEN_WIDTH,
    height: SCREEN_HEIGHT,
    justifyContent: "center",
    alignItems: "center",
  },
  viewerMedia: {
    width: "100%",
    height: "100%",
  },
  viewerCaptionContainer: {
    position: "absolute",
    bottom: 60,
    left: 20,
    right: 20,
    padding: 16,
    backgroundColor: "rgba(0,0,0,0.7)",
    borderRadius: RADIUS.lg,
  },
  viewerCaption: {
    color: COLORS.textPrimary,
    fontSize: 14,
    lineHeight: 20,
  },
  viewerNavigation: {
    position: "absolute",
    top: "50%",
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    transform: [{ translateY: -21 }],
  },
  viewerNavButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(35,35,35,0.85)",
    alignItems: "center",
    justifyContent: "center",
  },
  viewerNavDisabled: { opacity: 0.3 },
});