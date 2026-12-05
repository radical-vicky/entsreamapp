import React, { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  FlatList,
  Image,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { VideoView, useVideoPlayer } from "expo-video";
import { useFocusEffect, useRouter } from "expo-router";
import { supabase } from "../../lib/supabase";
import { COLORS, RADIUS, SCREEN, SPACING, TYPOGRAPHY } from "../../theme";
import ScreenState from "../../components/ui/ScreenState";
import Avatar from "../../components/ui/Avatar";

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get("window");

const CARD_GAP = SPACING.xs;
const CARD_WIDTH = (SCREEN_WIDTH - SCREEN.paddingX * 2 - CARD_GAP * 2) / 3;
const CARD_HEIGHT = CARD_WIDTH;

// ... (Keep all your types: ProfileData, MinuteWallet, ActiveSession, CreatorMedia, MenuRowProps) ...
type ProfileData = {
  id?: string;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  username?: string | null;
  bio?: string | null;
  instagram_url?: string | null;
  tiktok_url?: string | null;
  youtube_url?: string | null;
  age_verified: boolean | null;
  coins: number | null;
  avatar_url?: string | null;
  profile_image_url?: string | null;
  photo_url?: string | null;
  cover_image_url?: string | null;
  cover_url?: string | null;
  banner_url?: string | null;
};

type MinuteWallet = { free_seconds: number; paid_seconds: number; };
type ActiveSession = { id: string; title: string | null; };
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
type MenuRowProps = {
  icon: keyof typeof Feather.glyphMap;
  title: string;
  subtitle: string;
  color?: string;
  onPress: () => void;
};

function getErrorMessage(error: unknown): string {
  if (error && typeof error === "object") {
    const value = error as Record<string, unknown>;
    const parts = [
      value.message,
      value.details,
      value.hint,
      value.code ? `Code: ${value.code}` : null,
    ]
      .filter((item) => typeof item === "string" && item.trim())
      .map(String);

    if (parts.length) return parts.join("\n");
  }

  if (typeof error === "string" && error.trim()) return error;

  return "An unexpected error occurred. Please try again.";
}

function MenuRow({ icon, title, subtitle, color = COLORS.primary, onPress }: MenuRowProps) {
  return (
    <Pressable style={({ pressed }) => [styles.menuRow, pressed && styles.pressed]} onPress={onPress}>
      <View style={[styles.menuIcon, { backgroundColor: `${color}18` }]}>
        <Feather name={icon} size={18} color={color} />
      </View>
      <View style={styles.menuText}>
        <Text style={styles.menuTitle}>{title}</Text>
        <Text style={styles.menuSubtitle}>{subtitle}</Text>
      </View>
      <Feather name="chevron-right" size={18} color={COLORS.textTertiary} />
    </Pressable>
  );
}

function formatTime(seconds: number) {
  const safeSeconds = Math.max(0, Math.floor(seconds || 0));
  const minutes = Math.floor(safeSeconds / 60);
  const remainingSeconds = safeSeconds % 60;
  if (minutes === 0) return `${remainingSeconds}s`;
  if (remainingSeconds === 0) return `${minutes} min`;
  return `${minutes}m ${remainingSeconds}s`;
}

function getMediaUrl(storagePath: string) {
  if (/^https?:\/\//i.test(storagePath)) return storagePath;
  return supabase.storage.from("creator-media").getPublicUrl(storagePath).data.publicUrl;
}

function getVideoPlaybackUrl(url: string) {
  if (!url.includes("res.cloudinary.com") || url.includes(".m3u8")) return url;
  return url.replace("/video/upload/", "/video/upload/sp_auto/").replace(/\.(mp4|mov|webm|mkv)(\?.*)?$/i, ".m3u8$2");
}

function getVideoThumbnailUrl(url: string) {
  if (!url.includes("res.cloudinary.com")) return null;
  return url.replace("/video/upload/", "/video/upload/so_0,w_600,h_600,c_fill/").replace(/\.(mp4|mov|webm|mkv|m3u8)(\?.*)?$/i, ".jpg$2");
}

function ProfileGridVideo({ url }: { url: string }) {
  const thumbnail = getVideoThumbnailUrl(url);
  if (thumbnail) return <Image source={{ uri: thumbnail }} style={styles.mediaImage} resizeMode="cover" />;
  return <FallbackGridVideo url={url} />;
}

function FallbackGridVideo({ url }: { url: string }) {
  const player = useVideoPlayer(url, (instance) => {
    instance.loop = true;
    instance.muted = true;
    instance.play();
  });
  return <VideoView player={player} style={styles.mediaImage} contentFit="cover" />;
}

function MediaViewerVideo({ url }: { url: string }) {
  const player = useVideoPlayer(url, (instance) => {
    instance.loop = false;
    instance.muted = false;
    instance.play();
  });
  return (
    <VideoView player={player} style={styles.viewerMedia} contentFit="contain" nativeControls allowsFullscreen allowsPictureInPicture />
  );
}

function MediaViewerItem({ item }: { item: CreatorMedia }) {
  return (
    <View style={styles.viewerPage}>
      {item.media_type === "photo" ? (
        // FIXED: Changed from contain to cover so it fills the screen
        <Image source={{ uri: item.publicUrl }} style={styles.viewerMedia} resizeMode="cover" />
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

function getImageType(asset: ImagePicker.ImagePickerAsset) {
  const suppliedMime = asset.mimeType?.toLowerCase();
  const fileName = asset.fileName?.toLowerCase() || "";
  if (suppliedMime === "image/png" || fileName.endsWith(".png")) return { mimeType: "image/png", extension: "png" };
  if (suppliedMime === "image/webp" || fileName.endsWith(".webp")) return { mimeType: "image/webp", extension: "webp" };
  if (suppliedMime === "image/heic" || suppliedMime === "image/heif" || fileName.endsWith(".heic") || fileName.endsWith(".heif")) {
    return { mimeType: suppliedMime || "image/heic", extension: fileName.endsWith(".heif") ? "heif" : "heic" };
  }
  if (suppliedMime && suppliedMime !== "image/jpeg" && suppliedMime !== "image/jpg") {
    throw new Error(`Unsupported image format: ${suppliedMime}`);
  }
  return { mimeType: "image/jpeg", extension: "jpg" };
}

export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const imagePickerBusyRef = useRef<"avatar" | "cover" | null>(null);
  const viewerListRef = useRef<FlatList<CreatorMedia>>(null);

  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [email, setEmail] = useState("");
  const [userId, setUserId] = useState<string | null>(null);

  const [liveCount, setLiveCount] = useState(0);
  const [activeSession, setActiveSession] = useState<ActiveSession | null>(null);

  const [minuteWallet, setMinuteWallet] = useState<MinuteWallet>({ free_seconds: 0, paid_seconds: 0 });

  const [creatorMedia, setCreatorMedia] = useState<CreatorMedia[]>([]);
  const [selectedMediaIndex, setSelectedMediaIndex] = useState<number | null>(null);
  const [deletingMediaId, setDeletingMediaId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);

  const loadProfile = useCallback(async () => {
    try {
      setError("");
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      const user = authData.user;
      if (!user) { router.replace("/welcome"); return; }

      setUserId(user.id);
      setEmail(user.email || "");

      const [profileResult, sessionsResult, activeSessionResult, walletResult, mediaResult] = await Promise.all([
        supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
        supabase.from("live_sessions").select("id", { count: "exact", head: true }).eq("creator_id", user.id).eq("status", "ended"),
        supabase.from("live_sessions").select("id,title").eq("creator_id", user.id).eq("status", "live").order("created_at", { ascending: false }).limit(1).maybeSingle(),
        supabase.from("minute_wallets").select("free_seconds,paid_seconds").eq("user_id", user.id).maybeSingle(),
        supabase.from("creator_media").select("*").eq("creator_id", user.id).order("created_at", { ascending: false }),
      ]);

      if (profileResult.error) throw profileResult.error;
      if (sessionsResult.error) throw sessionsResult.error;
      if (activeSessionResult.error) throw activeSessionResult.error;
      if (walletResult.error) throw walletResult.error;
      if (mediaResult.error) throw mediaResult.error;

      const record = profileResult.data as ProfileData | null;
      const metadata = user.user_metadata || {};

      setProfile({
        ...(record || { full_name: metadata.full_name || metadata.name || null, phone: user.phone || null, email: user.email || null, age_verified: null, coins: null }),
        id: user.id,
        email: record?.email || user.email || null,
        avatar_url: record?.avatar_url || record?.profile_image_url || record?.photo_url || metadata.avatar_url || metadata.picture || null,
        cover_image_url: record?.cover_image_url || record?.cover_url || record?.banner_url || metadata.cover_image_url || metadata.cover_url || null,
        username: record?.username || metadata.username || null,
        bio: record?.bio || metadata.bio || null,
        instagram_url: record?.instagram_url || metadata.instagram_url || null,
        tiktok_url: record?.tiktok_url || metadata.tiktok_url || null,
        youtube_url: record?.youtube_url || metadata.youtube_url || null,
      });

      setLiveCount(sessionsResult.count || 0);
      setActiveSession(activeSessionResult.data ? { id: activeSessionResult.data.id, title: activeSessionResult.data.title } : null);
      setMinuteWallet({ free_seconds: Number(walletResult.data?.free_seconds || 0), paid_seconds: Number(walletResult.data?.paid_seconds || 0) });

      const media = (mediaResult.data || []).map((item: any) => {
        const publicUrl = getMediaUrl(item.storage_path);
        return { ...item, publicUrl, playbackUrl: item.media_type === "video" ? getVideoPlaybackUrl(publicUrl) : publicUrl } as CreatorMedia;
      });
      setCreatorMedia(media);
    } catch (err) {
      console.error("[EntStream Profile] Load failed:", err);
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [router]);

  useFocusEffect(useCallback(() => { void loadProfile(); }, [loadProfile]));

  const uploadProfileImage = async (imageType: "avatar" | "cover") => {
    if (imagePickerBusyRef.current) return;
    imagePickerBusyRef.current = imageType;
    if (imageType === "avatar") setAvatarUploading(true); else setCoverUploading(true);

    let uploadedFilePath: string | null = null;

    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: false, quality: 1 });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      if (!asset.uri) throw new Error("The selected image does not have a readable file URI.");

      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      const user = authData.user;
      if (!user) { Alert.alert("Sign in required", "Please sign in to update your profile."); return; }

      const { mimeType, extension } = getImageType(asset);
      const response = await fetch(asset.uri);
      if (!response.ok) throw new Error(`Could not read the selected image. File request returned ${response.status}.`);

      const arrayBuffer = await response.arrayBuffer();
      if (!arrayBuffer || arrayBuffer.byteLength === 0) throw new Error("The selected image is empty or could not be read.");

      const filePath = `${user.id}/${imageType}-${Date.now()}.${extension}`;
      const { error: uploadError } = await supabase.storage.from("profile-media").upload(filePath, arrayBuffer, { contentType: mimeType, upsert: false, cacheControl: "3600" });
      if (uploadError) throw new Error(`Storage upload failed:\n${getErrorMessage(uploadError)}`);
      uploadedFilePath = filePath;

      const { data: publicData } = supabase.storage.from("profile-media").getPublicUrl(filePath);
      const imageUrl = publicData?.publicUrl;
      if (!imageUrl) throw new Error("Supabase did not return a public image URL.");

      const metadata = user.user_metadata || {};
      const avatarUrl = imageType === "avatar" ? imageUrl : profile?.avatar_url || profile?.profile_image_url || profile?.photo_url || metadata.avatar_url || metadata.picture || null;
      const coverUrl = imageType === "cover" ? imageUrl : profile?.cover_image_url || profile?.cover_url || profile?.banner_url || metadata.cover_image_url || metadata.cover_url || null;

      const { error: profileError } = await supabase.rpc("update_my_entstream_profile", {
        p_full_name: profile?.full_name?.trim() || metadata.full_name || metadata.name || "",
        p_username: profile?.username || metadata.username || null,
        p_phone: profile?.phone || user.phone || null,
        p_bio: profile?.bio || metadata.bio || null,
        p_avatar_url: avatarUrl,
        p_cover_url: coverUrl,
        p_instagram_url: profile?.instagram_url || null,
        p_tiktok_url: profile?.tiktok_url || null,
        p_youtube_url: profile?.youtube_url || null,
      });

      if (profileError) throw new Error(`Profile database update failed:\n${getErrorMessage(profileError)}`);

      setProfile((current) => ({
        ...(current || { full_name: null, phone: user.phone || null, email: user.email || null, age_verified: null, coins: null }),
        avatar_url: avatarUrl,
        cover_image_url: coverUrl,
        profile_image_url: null,
        photo_url: null,
        cover_url: null,
        banner_url: null,
      }));

      uploadedFilePath = null;
      Alert.alert(imageType === "avatar" ? "Photo updated" : "Cover updated", imageType === "avatar" ? "Your profile picture has been updated." : "Your profile cover has been updated.");
    } catch (err) {
      const message = getErrorMessage(err);
      if (uploadedFilePath) {
        const { error: cleanupError } = await supabase.storage.from("profile-media").remove([uploadedFilePath]);
        if (cleanupError) console.warn("[EntStream Profile] Uploaded image cleanup failed:", getErrorMessage(cleanupError));
      }
      console.error(`[EntStream Profile] ${imageType} upload failed:`, err);
      Alert.alert("Unable to update profile image", message);
    } finally {
      imagePickerBusyRef.current = null;
      setAvatarUploading(false);
      setCoverUploading(false);
    }
  };

  const changeAvatar = () => uploadProfileImage("avatar");
  const changeCover = () => uploadProfileImage("cover");

  const openSocialLink = (value: string) => {
    const trimmed = value.trim();
    const url = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    Linking.openURL(url).catch(() => Alert.alert("Unable to open link", "This social profile link could not be opened."));
  };

  const openMedia = (item: CreatorMedia) => {
    const index = creatorMedia.findIndex((media) => media.id === item.id);
    if (index >= 0) setSelectedMediaIndex(index);
  };

  const closeMediaViewer = () => setSelectedMediaIndex(null);

  const goToMedia = (index: number) => {
    if (index < 0 || index >= creatorMedia.length) return;
    viewerListRef.current?.scrollToIndex({ index, animated: true });
    setSelectedMediaIndex(index);
  };

  const deleteCreatorMedia = (item: CreatorMedia) => {
    if (!userId || deletingMediaId) return;
    Alert.alert("Delete post?", "This will remove this photo or video from your profile.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          setDeletingMediaId(item.id);
          try {
            const { error: deleteError } = await supabase.from("creator_media").delete().eq("id", item.id).eq("creator_id", userId);
            if (deleteError) throw deleteError;
            if (!/^https?:\/\//i.test(item.storage_path)) {
              const { error: storageError } = await supabase.storage.from("creator-media").remove([item.storage_path]);
              if (storageError) console.warn("[EntStream Profile] Media file cleanup failed:", storageError);
            }
            setCreatorMedia((current) => current.filter((media) => media.id !== item.id));
            setSelectedMediaIndex(null);
          } catch (err) {
            console.error("[EntStream Profile] Media deletion failed:", err);
            Alert.alert("Unable to delete", "Please try again.");
          } finally {
            setDeletingMediaId(null);
          }
        },
      },
    ]);
  };

  const displayName = profile?.full_name?.trim() || "EntStream member";
  const avatarUri = profile?.avatar_url || profile?.profile_image_url || profile?.photo_url || null;
  const coverUri = profile?.cover_image_url || profile?.cover_url || profile?.banner_url || null;
  const totalSeconds = minuteWallet.free_seconds + minuteWallet.paid_seconds;

  const handleSignOut = () => {
    Alert.alert("Sign out", "Are you sure you want to sign out of EntStream?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign out",
        style: "destructive",
        onPress: async () => {
          try {
            setSigningOut(true);
            const { error: signOutError } = await supabase.auth.signOut();
            if (signOutError) throw signOutError;
            router.replace("/welcome");
          } catch (err) {
            Alert.alert("Sign out failed", getErrorMessage(err));
          } finally {
            setSigningOut(false);
          }
        },
      },
    ]);
  };

  const handleLivePress = () => {
    if (activeSession) {
      router.push({ pathname: "/broadcast", params: { sessionId: activeSession.id } });
      return;
    }
    router.push("/golive");
  };

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <View style={styles.header}>
        <Text style={styles.logoTitle}>Profile</Text>
        <View style={styles.headerIcons}>
          <Pressable style={styles.iconBtn} hitSlop={8} onPress={() => router.push("/wallet")}>
            <Feather name="credit-card" size={22} color={COLORS.textPrimary} />
          </Pressable>
          <Pressable style={styles.iconBtn} hitSlop={8} onPress={() => router.push("/settings")}>
            <Feather name="settings" size={22} color={COLORS.textPrimary} />
          </Pressable>
        </View>
      </View>

      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.loadingText}>Loading your profile...</Text>
        </View>
      ) : (
        <>
          {error ? (
            <View style={styles.errorBox}>
              <Feather name="alert-circle" size={17} color={COLORS.primary} />
              <Text style={styles.errorText}>{error}</Text>
              <Pressable onPress={() => { setRefreshing(true); void loadProfile(); }}>
                <Text style={styles.retry}>Retry</Text>
              </Pressable>
            </View>
          ) : null}

          <ScrollView
            style={styles.scroll}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 100 }]}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void loadProfile(); }} tintColor={COLORS.primary} colors={[COLORS.primary]} />}
          >
            <View style={styles.heroSection}>
              {/* FIXED: Increased height to 200 and using cover to fill the space */}
              <Pressable style={styles.coverContainer} onPress={changeCover} disabled={coverUploading || avatarUploading}>
                {coverUri ? (
                  <Image source={{ uri: coverUri }} style={styles.coverImage} resizeMode="cover" />
                ) : (
                  <View style={styles.coverFallback}>
                    <Feather name="radio" size={40} color={`${COLORS.primary}30`} />
                    <Text style={styles.coverBrand}>ENTSTREAM</Text>
                  </View>
                )}
                <View style={styles.coverShade} />
                <View style={styles.coverEditBadge}>
                   {coverUploading ? <ActivityIndicator size="small" color={COLORS.textInverse} /> : <Feather name="camera" size={14} color={COLORS.textInverse} />}
                </View>
              </Pressable>

              <View style={styles.identityRow}>
                <View style={styles.avatarWrap}>
                  <Avatar name={displayName} uri={avatarUri} size={86} borderWidth={4} borderColor={COLORS.background} />
                  <Pressable style={styles.cameraButton} onPress={changeAvatar} disabled={avatarUploading || coverUploading}>
                    {avatarUploading ? <ActivityIndicator size="small" color={COLORS.textInverse} /> : <Feather name="camera" size={14} color={COLORS.textInverse} />}
                  </Pressable>
                </View>

                <View style={styles.statsRow}>
                  <View style={styles.statItem}>
                    <Text style={styles.statValue}>{creatorMedia.length}</Text>
                    <Text style={styles.statLabel}>Posts</Text>
                  </View>
                  <View style={styles.statDivider} />
                  <View style={styles.statItem}>
                    <Text style={styles.statValue}>{liveCount}</Text>
                    <Text style={styles.statLabel}>Lives</Text>
                  </View>
                  <View style={styles.statDivider} />
                  <View style={styles.statItem}>
                    <Text style={styles.statValue}>{profile?.coins !== null && profile?.coins !== undefined && Number.isFinite(Number(profile.coins)) ? Number(profile.coins).toLocaleString() : "—"}</Text>
                    <Text style={styles.statLabel}>Coins</Text>
                  </View>
                </View>
              </View>

              <View style={styles.identityDetails}>
                <Text style={styles.name} numberOfLines={1}>{displayName}</Text>
                {profile?.username?.trim() ? (
                  <Text style={styles.username} numberOfLines={1}>@{profile.username.trim().replace(/^@/, "")}</Text>
                ) : (
                  <Text style={styles.usernameMissing} numberOfLines={1}>Add username in Edit Profile</Text>
                )}
                <Text style={styles.bio} numberOfLines={3}>{profile?.bio?.trim() || "Live your moment on EntStream"}</Text>
                <Text style={styles.email} numberOfLines={1}>{profile?.email || email || "No email available"}</Text>

                {(profile?.instagram_url?.trim() || profile?.tiktok_url?.trim() || profile?.youtube_url?.trim()) ? (
                  <View style={styles.profileSocialLinks}>
                    {profile?.instagram_url?.trim() ? (
                      <Pressable style={styles.profileSocialLink} onPress={() => openSocialLink(profile.instagram_url!)}>
                        <Feather name="instagram" size={14} color={COLORS.primary} />
                        <Text style={styles.profileSocialText}>Instagram</Text>
                      </Pressable>
                    ) : null}
                    {profile?.tiktok_url?.trim() ? (
                      <Pressable style={styles.profileSocialLink} onPress={() => openSocialLink(profile.tiktok_url!)}>
                        <Feather name="music" size={14} color={COLORS.primary} />
                        <Text style={styles.profileSocialText}>TikTok</Text>
                      </Pressable>
                    ) : null}
                    {profile?.youtube_url?.trim() ? (
                      <Pressable style={styles.profileSocialLink} onPress={() => openSocialLink(profile.youtube_url!)}>
                        <Feather name="youtube" size={14} color={COLORS.primary} />
                        <Text style={styles.profileSocialText}>YouTube</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </View>

              <View style={styles.actionButtons}>
                <Pressable style={styles.editButton} onPress={() => router.push("/edit-profile")}>
                  <Text style={styles.editButtonText}>Edit profile</Text>
                </Pressable>
                <Pressable style={styles.liveButton} onPress={handleLivePress}>
                  <Feather name={activeSession ? "radio" : "video"} size={16} color={COLORS.textInverse} />
                  <Text style={styles.liveButtonText}>{activeSession ? "Continue Live" : "Go Live"}</Text>
                </Pressable>
              </View>

              {activeSession ? (
                <View style={styles.activeSessionInfo}>
                  <View style={styles.activeSessionDot} />
                  <View style={styles.activeSessionTextWrap}>
                    <Text style={styles.activeSessionTitle}>Your broadcast is still active</Text>
                    <Text style={styles.activeSessionSubtitle} numberOfLines={1}>{activeSession.title || "Your live broadcast"}</Text>
                  </View>
                </View>
              ) : null}
            </View>

            <Pressable style={styles.walletStrip} onPress={() => router.push("/wallet")}>
              <View style={styles.walletStripLeft}>
                <Feather name="clock" size={16} color={COLORS.primary} />
                <Text style={styles.walletStripText}>Minutes</Text>
              </View>
              <View style={styles.walletStripRight}>
                <Text style={styles.walletStripValue}>{formatTime(totalSeconds)}</Text>
                <Feather name="chevron-right" size={16} color={COLORS.textTertiary} />
              </View>
            </Pressable>

            <View style={styles.gallerySection}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Photos & videos</Text>
                <Pressable style={styles.galleryUploadButton} onPress={() => router.push("/upload-media")}>
                  <Feather name="plus" size={16} color={COLORS.primary} />
                  <Text style={styles.galleryUploadText}>Upload</Text>
                </Pressable>
              </View>

              {creatorMedia.length > 0 ? (
                <View style={styles.grid}>
                  {creatorMedia.map((item) => (
                    <Pressable key={item.id} style={styles.mediaTile} onPress={() => openMedia(item)}>
                      {item.media_type === "photo" ? (
                        <Image source={{ uri: item.publicUrl }} style={styles.mediaImage} resizeMode="cover" />
                      ) : (
                        <ProfileGridVideo url={item.publicUrl} />
                      )}
                      {item.media_type === "video" ? (
                        <View style={styles.videoBadge}><Feather name="play" size={12} color={COLORS.textPrimary} /></View>
                      ) : null}
                      <Pressable style={styles.deleteMediaButton} onPress={() => deleteCreatorMedia(item)} disabled={deletingMediaId === item.id} hitSlop={8}>
                        {deletingMediaId === item.id ? <ActivityIndicator size="small" color={COLORS.textPrimary} /> : <Feather name="trash-2" size={14} color={COLORS.textPrimary} />}
                      </Pressable>
                    </Pressable>
                  ))}
                </View>
              ) : (
                <ScreenState icon="image" title="Your gallery is empty" message="Share your first photo or video with your audience." action={{ label: "Upload media", onPress: () => router.push("/upload-media"), variant: "ghost" }} />
              )}
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitleSmall}>CREATOR CENTRE</Text>
              <View style={styles.menuCard}>
                <MenuRow icon="trending-up" title="Earnings" subtitle="View your creator earnings" onPress={() => router.push("/earnings")} />
                <View style={styles.menuDivider} />
                <MenuRow icon="credit-card" title="Wallet" subtitle="Manage your minute balance and coins" onPress={() => router.push("/wallet")} />
                <View style={styles.menuDivider} />
                <MenuRow icon="download" title="Withdraw earnings" subtitle="Manage your M-Pesa payouts" onPress={() => router.push("/withdraw")} />
              </View>
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitleSmall}>ACCOUNT</Text>
              <View style={styles.menuCard}>
                <MenuRow icon="bell" title="Notifications" subtitle="Manage your notifications" onPress={() => router.push("/notifications")} />
                <View style={styles.menuDivider} />
                <MenuRow icon="settings" title="Settings" subtitle="Privacy, preferences and account settings" onPress={() => router.push("/settings")} />
              </View>
            </View>

            <Pressable style={styles.signOutButton} onPress={handleSignOut} disabled={signingOut}>
              {signingOut ? <ActivityIndicator color={'#FF6464'} /> : <><Feather name="log-out" size={17} color={'#FF6464'} /><Text style={styles.signOutText}>Sign out</Text></>}
            </Pressable>

            <Text style={styles.footer}>ENTSTREAM · LIVE YOUR MOMENT</Text>
          </ScrollView>
        </>
      )}

      <Modal visible={selectedMediaIndex !== null} transparent animationType="fade" statusBarTranslucent onRequestClose={closeMediaViewer}
        onShow={() => {
          if (selectedMediaIndex !== null) {
            requestAnimationFrame(() => viewerListRef.current?.scrollToIndex({ index: selectedMediaIndex, animated: false }));
          }
        }}
      >
        <View style={styles.mediaViewer}>
          <View style={[styles.viewerHeader, { top: insets.top + 12 }]}>
            <Pressable style={styles.viewerClose} onPress={closeMediaViewer}><Feather name="x" size={22} color={COLORS.textPrimary} /></Pressable>
            <Text style={styles.viewerCounter}>{selectedMediaIndex !== null ? `${selectedMediaIndex + 1} / ${creatorMedia.length}` : ""}</Text>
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
              getItemLayout={(_, index) => ({ length: SCREEN_WIDTH, offset: SCREEN_WIDTH * index, index })}
              onMomentumScrollEnd={(event) => setSelectedMediaIndex(Math.round(event.nativeEvent.contentOffset.x / SCREEN_WIDTH))}
              onScrollToIndexFailed={(info) => setTimeout(() => viewerListRef.current?.scrollToIndex({ index: info.index, animated: false }), 100)}
              windowSize={2}
              initialNumToRender={1}
              maxToRenderPerBatch={1}
              renderItem={({ item }) => <MediaViewerItem item={item} />}
            />
          ) : null}

          {creatorMedia.length > 1 && selectedMediaIndex !== null ? (
            <View pointerEvents="box-none" style={styles.viewerNavigation}>
              <Pressable style={[styles.viewerNavButton, selectedMediaIndex === 0 && styles.viewerNavDisabled]} disabled={selectedMediaIndex === 0} onPress={() => goToMedia(selectedMediaIndex - 1)}>
                <Feather name="chevron-left" size={26} color={COLORS.textPrimary} />
              </Pressable>
              <Pressable style={[styles.viewerNavButton, selectedMediaIndex === creatorMedia.length - 1 && styles.viewerNavDisabled]} disabled={selectedMediaIndex === creatorMedia.length - 1} onPress={() => goToMedia(selectedMediaIndex + 1)}>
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
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SCREEN.paddingX, paddingVertical: SPACING.sm },
  logoTitle: { ...TYPOGRAPHY.h2, fontSize: 22, color: COLORS.textPrimary, letterSpacing: -0.6 },
  headerIcons: { flexDirection: 'row', gap: SPACING.md },
  iconBtn: { padding: 4 },
  scroll: { flex: 1 },
  scrollContent: {},
  loading: { flex: 1, minHeight: 300, alignItems: "center", justifyContent: "center", gap: SPACING.md },
  loadingText: { color: COLORS.textTertiary, fontSize: 12 },
  errorBox: { marginHorizontal: SCREEN.paddingX, marginBottom: SPACING.md, padding: SPACING.md, borderRadius: RADIUS.md, backgroundColor: '#241713', flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  errorText: { flex: 1, color: COLORS.textPrimary, fontSize: 12 },
  retry: { color: COLORS.primary, fontWeight: "800", fontSize: 12 },

  heroSection: { paddingHorizontal: SCREEN.paddingX, marginBottom: SPACING.lg },
  coverContainer: { width: "100%", height: 200, backgroundColor: COLORS.surface, overflow: "hidden", position: "relative" },
  coverImage: { width: "100%", height: "100%" },
  coverFallback: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: COLORS.surface, gap: 8 },
  coverBrand: { color: COLORS.textTertiary, fontSize: 10, fontWeight: "900", letterSpacing: 4 },
  coverShade: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.2)" },
  coverEditBadge: { position: "absolute", top: 12, right: 12, width: 32, height: 32, borderRadius: 16, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center" },
  identityRow: { flexDirection: "row", alignItems: "flex-end", marginTop: -40, marginBottom: SPACING.md },
  avatarWrap: { position: "relative", marginRight: SPACING.md },
  cameraButton: { position: "absolute", right: 0, bottom: 0, width: 28, height: 28, borderRadius: 999, backgroundColor: COLORS.primary, borderWidth: 2, borderColor: COLORS.background, alignItems: "center", justifyContent: "center" },
  statsRow: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-around", paddingBottom: SPACING.sm },
  statItem: { alignItems: "center" },
  statValue: { color: COLORS.textPrimary, fontSize: 16, fontWeight: "800" },
  statLabel: { color: COLORS.textTertiary, fontSize: 11, marginTop: 2 },
  statDivider: { width: 1, height: 20, backgroundColor: COLORS.border },
  identityDetails: { paddingTop: SPACING.xs },
  name: { color: COLORS.textPrimary, fontSize: 20, fontWeight: "800" },
  username: { color: COLORS.primary, fontSize: 13, fontWeight: "600", marginTop: 2 },
  usernameMissing: { color: COLORS.textTertiary, fontSize: 13, marginTop: 2 },
  bio: { color: COLORS.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 8 },
  email: { color: COLORS.textTertiary, fontSize: 11, marginTop: 4 },
  profileSocialLinks: { flexDirection: "row", flexWrap: "wrap", gap: SPACING.sm, marginTop: SPACING.md },
  profileSocialLink: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: SPACING.sm, paddingVertical: 6, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 999 },
  profileSocialText: { color: COLORS.textPrimary, fontSize: 11, fontWeight: "600" },
  actionButtons: { flexDirection: "row", gap: SPACING.sm, marginTop: SPACING.lg },
  editButton: { flex: 1, height: 40, borderRadius: RADIUS.md, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, alignItems: "center", justifyContent: "center" },
  editButtonText: { color: COLORS.textPrimary, fontSize: 13, fontWeight: "700" },
  liveButton: { flex: 1, height: 40, borderRadius: RADIUS.md, backgroundColor: COLORS.primary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  liveButtonText: { color: COLORS.textInverse, fontSize: 13, fontWeight: "800" },
  activeSessionInfo: { flexDirection: "row", alignItems: "center", gap: SPACING.sm, marginTop: SPACING.md, padding: SPACING.md, backgroundColor: "rgba(53,201,138,0.1)", borderRadius: RADIUS.md, borderWidth: 1, borderColor: "rgba(53,201,138,0.2)" },
  activeSessionDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#35C98A" },
  activeSessionTextWrap: { flex: 1 },
  activeSessionTitle: { color: COLORS.textPrimary, fontSize: 12, fontWeight: "700" },
  activeSessionSubtitle: { color: COLORS.textTertiary, fontSize: 11, marginTop: 2 },
  walletStrip: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginHorizontal: SCREEN.paddingX, marginBottom: SPACING.lg, padding: SPACING.md, backgroundColor: COLORS.surface, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border },
  walletStripLeft: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  walletStripText: { color: COLORS.textPrimary, fontSize: 13, fontWeight: "600" },
  walletStripRight: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  walletStripValue: { color: COLORS.primary, fontSize: 14, fontWeight: "800" },
  gallerySection: { marginBottom: SPACING.xl },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: SCREEN.paddingX, marginTop: SPACING.sm, marginBottom: SPACING.md },
  sectionTitle: { ...TYPOGRAPHY.h2, color: COLORS.textPrimary },
  galleryUploadButton: { flexDirection: "row", alignItems: "center", gap: 4 },
  galleryUploadText: { color: COLORS.primary, fontSize: 13, fontWeight: "700" },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: SCREEN.paddingX, gap: CARD_GAP },
  mediaTile: { width: CARD_WIDTH, height: CARD_HEIGHT, borderRadius: RADIUS.sm, overflow: "hidden", backgroundColor: COLORS.surface, position: "relative" },
  mediaImage: { width: "100%", height: "100%" },
  videoBadge: { position: "absolute", top: 6, right: 6, width: 22, height: 22, borderRadius: 11, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center" },
  deleteMediaButton: { position: "absolute", bottom: 6, right: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center" },
  section: { marginTop: SPACING.md, marginBottom: SPACING.lg },
  sectionTitleSmall: { color: COLORS.textTertiary, fontSize: 11, fontWeight: "800", letterSpacing: 1.2, marginBottom: SPACING.sm, paddingHorizontal: SCREEN.paddingX },
  menuCard: { backgroundColor: COLORS.surface, borderRadius: RADIUS.lg, marginHorizontal: SCREEN.paddingX, overflow: "hidden" },
  menuRow: { flexDirection: "row", alignItems: "center", padding: SPACING.md, gap: SPACING.md },
  menuIcon: { width: 36, height: 36, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  menuText: { flex: 1 },
  menuTitle: { color: COLORS.textPrimary, fontSize: 14, fontWeight: "600" },
  menuSubtitle: { color: COLORS.textTertiary, fontSize: 11, marginTop: 2 },
  menuDivider: { height: 1, backgroundColor: COLORS.border, marginLeft: 64 },
  pressed: { opacity: 0.7 },
  signOutButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: SPACING.sm, marginHorizontal: SCREEN.paddingX, marginTop: SPACING.md, height: 48, borderRadius: RADIUS.md, backgroundColor: "rgba(255,100,100,0.1)" },
  signOutText: { color: '#FF6464', fontSize: 14, fontWeight: "700" },
  footer: { textAlign: "center", color: COLORS.textTertiary, fontSize: 10, fontWeight: "700", letterSpacing: 2, marginTop: SPACING.xl, marginBottom: 40 },
  mediaViewer: { flex: 1, backgroundColor: "#000000" },
  viewerHeader: { position: "absolute", left: 16, right: 16, zIndex: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  viewerClose: { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(35,35,35,0.9)", alignItems: "center", justifyContent: "center" },
  viewerCounter: { color: COLORS.textPrimary, fontSize: 14, fontWeight: "600" },
  viewerPage: { width: SCREEN_WIDTH, height: SCREEN_HEIGHT, justifyContent: "center", alignItems: "center" },
  viewerMedia: { width: "100%", height: "100%" },
  viewerCaptionContainer: { position: "absolute", bottom: 60, left: 20, right: 20, padding: 16, backgroundColor: "rgba(0,0,0,0.7)", borderRadius: RADIUS.lg },
  viewerCaption: { color: COLORS.textPrimary, fontSize: 14, lineHeight: 20 },
  viewerNavigation: { position: "absolute", top: "50%", left: 0, right: 0, flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 16, transform: [{ translateY: -21 }] },
  viewerNavButton: { width: 42, height: 42, borderRadius: 21, backgroundColor: "rgba(35,35,35,0.85)", alignItems: "center", justifyContent: "center" },
  viewerNavDisabled: { opacity: 0.3 },
});