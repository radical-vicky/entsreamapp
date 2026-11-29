
import React, { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useFocusEffect, useRouter } from "expo-router";
import { supabase } from "../../lib/supabase";

const C = {
  bg: "#08090B",
  panel: "#111317",
  panel2: "#191C21",
  border: "#282C33",
  orange: "#FF9626",
  orangeLight: "#FFB15C",
  white: "#FFFFFF",
  muted: "#92969F",
  green: "#35C98A",
  red: "#FF6464",
};

type ProfileData = {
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

type MinuteWallet = {
  free_seconds: number;
  paid_seconds: number;
};

type ActiveSession = {
  id: string;
  title: string | null;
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

function MenuRow({
  icon,
  title,
  subtitle,
  color = C.orange,
  onPress,
}: MenuRowProps) {
  return (
    <Pressable
      style={({ pressed }) => [styles.menuRow, pressed && styles.pressed]}
      onPress={onPress}
    >
      <View style={[styles.menuIcon, { backgroundColor: `${color}18` }]}>
        <Feather name={icon} size={18} color={color} />
      </View>

      <View style={styles.menuText}>
        <Text style={styles.menuTitle}>{title}</Text>
        <Text style={styles.menuSubtitle}>{subtitle}</Text>
      </View>

      <Feather name="chevron-right" size={18} color={C.muted} />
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

function getImageType(asset: ImagePicker.ImagePickerAsset) {
  const suppliedMime = asset.mimeType?.toLowerCase();
  const fileName = asset.fileName?.toLowerCase() || "";

  if (suppliedMime === "image/png" || fileName.endsWith(".png")) {
    return { mimeType: "image/png", extension: "png" };
  }

  if (suppliedMime === "image/webp" || fileName.endsWith(".webp")) {
    return { mimeType: "image/webp", extension: "webp" };
  }

  if (
    suppliedMime === "image/heic" ||
    suppliedMime === "image/heif" ||
    fileName.endsWith(".heic") ||
    fileName.endsWith(".heif")
  ) {
    return {
      mimeType: suppliedMime || "image/heic",
      extension: fileName.endsWith(".heif") ? "heif" : "heic",
    };
  }

  if (
    suppliedMime &&
    suppliedMime !== "image/jpeg" &&
    suppliedMime !== "image/jpg"
  ) {
    throw new Error(`Unsupported image format: ${suppliedMime}`);
  }

  return { mimeType: "image/jpeg", extension: "jpg" };
}

export default function ProfileScreen() {
  const router = useRouter();

  const imagePickerBusyRef = useRef<"avatar" | "cover" | null>(null);

  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [email, setEmail] = useState("");
  const [liveCount, setLiveCount] = useState(0);
  const [activeSession, setActiveSession] =
    useState<ActiveSession | null>(null);

  const [minuteWallet, setMinuteWallet] = useState<MinuteWallet>({
    free_seconds: 0,
    paid_seconds: 0,
  });

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);

  const loadProfile = useCallback(async () => {
    try {
      setError("");

      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError) throw authError;

      const user = authData.user;

      if (!user) {
        router.replace("/welcome");
        return;
      }

      setEmail(user.email || "");

      const [
        profileResult,
        sessionsResult,
        activeSessionResult,
        walletResult,
      ] = await Promise.all([
        supabase
          .from("profiles")
          .select("*")
          .eq("id", user.id)
          .maybeSingle(),

        supabase
          .from("live_sessions")
          .select("id", { count: "exact", head: true })
          .eq("creator_id", user.id)
          .eq("status", "ended"),

        supabase
          .from("live_sessions")
          .select("id,title")
          .eq("creator_id", user.id)
          .eq("status", "live")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),

        supabase
          .from("minute_wallets")
          .select("free_seconds,paid_seconds")
          .eq("user_id", user.id)
          .maybeSingle(),
      ]);

      if (profileResult.error) throw profileResult.error;
      if (sessionsResult.error) throw sessionsResult.error;
      if (activeSessionResult.error) throw activeSessionResult.error;
      if (walletResult.error) throw walletResult.error;

      const record = profileResult.data as ProfileData | null;
      const metadata = user.user_metadata || {};

      setProfile({
        ...(record || {
          full_name: metadata.full_name || metadata.name || null,
          phone: user.phone || null,
          email: user.email || null,
          age_verified: null,
          coins: null,
        }),
        email: record?.email || user.email || null,
        avatar_url:
          record?.avatar_url ||
          record?.profile_image_url ||
          record?.photo_url ||
          metadata.avatar_url ||
          metadata.picture ||
          null,
        cover_image_url:
          record?.cover_image_url ||
          record?.cover_url ||
          record?.banner_url ||
          metadata.cover_image_url ||
          metadata.cover_url ||
          null,
        username: record?.username || metadata.username || null,
        bio: record?.bio || metadata.bio || null,
        instagram_url:
          record?.instagram_url || metadata.instagram_url || null,
        tiktok_url:
          record?.tiktok_url || metadata.tiktok_url || null,
        youtube_url:
          record?.youtube_url || metadata.youtube_url || null,
      });

      setLiveCount(sessionsResult.count || 0);

      setActiveSession(
        activeSessionResult.data
          ? {
              id: activeSessionResult.data.id,
              title: activeSessionResult.data.title,
            }
          : null
      );

      setMinuteWallet({
        free_seconds: Number(walletResult.data?.free_seconds || 0),
        paid_seconds: Number(walletResult.data?.paid_seconds || 0),
      });
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      void loadProfile();
    }, [loadProfile])
  );

  // Open the gallery immediately. Authentication and uploads happen
  // only after an image has been selected.
  const uploadProfileImage = async (imageType: "avatar" | "cover") => {
    if (imagePickerBusyRef.current) return;

    imagePickerBusyRef.current = imageType;

    if (imageType === "avatar") {
      setAvatarUploading(true);
    } else {
      setCoverUploading(true);
    }

    let uploadedFilePath: string | null = null;

    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: false,
        quality: 1,
      });

      if (result.canceled || !result.assets?.length) return;

      const asset = result.assets[0];

      if (!asset.uri) {
        throw new Error(
          "The selected image does not have a readable file URI."
        );
      }

      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError) throw authError;

      const user = authData.user;

      if (!user) {
        Alert.alert(
          "Sign in required",
          "Please sign in to update your profile."
        );
        return;
      }

      const { mimeType, extension } = getImageType(asset);
      const response = await fetch(asset.uri);

      if (!response.ok) {
        throw new Error(
          `Could not read the selected image. File request returned ${response.status}.`
        );
      }

      const arrayBuffer = await response.arrayBuffer();

      if (!arrayBuffer || arrayBuffer.byteLength === 0) {
        throw new Error(
          "The selected image is empty or could not be read."
        );
      }

      const filePath =
        `${user.id}/${imageType}-${Date.now()}.${extension}`;

      const { error: uploadError } = await supabase.storage
        .from("profile-media")
        .upload(filePath, arrayBuffer, {
          contentType: mimeType,
          upsert: false,
          cacheControl: "3600",
        });

      if (uploadError) {
        throw new Error(
          `Storage upload failed:\n${getErrorMessage(uploadError)}`
        );
      }

      uploadedFilePath = filePath;

      const { data: publicData } = supabase.storage
        .from("profile-media")
        .getPublicUrl(filePath);

      const imageUrl = publicData?.publicUrl;

      if (!imageUrl) {
        throw new Error("Supabase did not return a public image URL.");
      }

      const metadata = user.user_metadata || {};

      const avatarUrl =
        imageType === "avatar"
          ? imageUrl
          : profile?.avatar_url ||
            profile?.profile_image_url ||
            profile?.photo_url ||
            metadata.avatar_url ||
            metadata.picture ||
            null;

      const coverUrl =
        imageType === "cover"
          ? imageUrl
          : profile?.cover_image_url ||
            profile?.cover_url ||
            profile?.banner_url ||
            metadata.cover_image_url ||
            metadata.cover_url ||
            null;

      const { error: profileError } = await supabase.rpc(
        "update_my_entstream_profile",
        {
          p_full_name:
            profile?.full_name?.trim() ||
            metadata.full_name ||
            metadata.name ||
            "",
          p_username: profile?.username || metadata.username || null,
          p_phone: profile?.phone || user.phone || null,
          p_bio: profile?.bio || metadata.bio || null,
          p_avatar_url: avatarUrl,
          p_cover_url: coverUrl,
          p_instagram_url: profile?.instagram_url || null,
          p_tiktok_url: profile?.tiktok_url || null,
          p_youtube_url: profile?.youtube_url || null,
        }
      );

      if (profileError) {
        throw new Error(
          `Profile database update failed:\n${getErrorMessage(profileError)}`
        );
      }

      setProfile((current) => ({
        ...(current || {
          full_name: null,
          phone: user.phone || null,
          email: user.email || null,
          age_verified: null,
          coins: null,
        }),
        avatar_url: avatarUrl,
        cover_image_url: coverUrl,
        profile_image_url: null,
        photo_url: null,
        cover_url: null,
        banner_url: null,
      }));

      uploadedFilePath = null;

      Alert.alert(
        imageType === "avatar" ? "Photo updated" : "Cover updated",
        imageType === "avatar"
          ? "Your profile picture has been updated."
          : "Your profile cover has been updated."
      );
    } catch (err) {
      const message = getErrorMessage(err);

      if (uploadedFilePath) {
        const { error: cleanupError } = await supabase.storage
          .from("profile-media")
          .remove([uploadedFilePath]);

        if (cleanupError) {
          console.warn(
            "[EntStream Profile] Uploaded image cleanup failed:",
            getErrorMessage(cleanupError)
          );
        }
      }

      console.error(
        `[EntStream Profile] ${imageType} upload failed:`,
        err
      );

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
    const url = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;

    Linking.openURL(url).catch(() => {
      Alert.alert(
        "Unable to open link",
        "This social profile link could not be opened."
      );
    });
  };

  const displayName =
    profile?.full_name?.trim() || "EntStream member";

  const initials =
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "E";

  const avatarUri =
    profile?.avatar_url ||
    profile?.profile_image_url ||
    profile?.photo_url ||
    null;

  const coverUri =
    profile?.cover_image_url ||
    profile?.cover_url ||
    profile?.banner_url ||
    null;

  const totalSeconds =
    minuteWallet.free_seconds + minuteWallet.paid_seconds;

  const handleSignOut = () => {
    Alert.alert(
      "Sign out",
      "Are you sure you want to sign out of EntStream?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Sign out",
          style: "destructive",
          onPress: async () => {
            try {
              setSigningOut(true);

              const { error: signOutError } =
                await supabase.auth.signOut();

              if (signOutError) throw signOutError;

              router.replace("/welcome");
            } catch (err) {
              Alert.alert("Sign out failed", getErrorMessage(err));
            } finally {
              setSigningOut(false);
            }
          },
        },
      ]
    );
  };

  const handleLivePress = () => {
    if (activeSession) {
      router.push({
        pathname: "/broadcast",
        params: { sessionId: activeSession.id },
      });
      return;
    }

    router.push("/golive");
  };

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <StatusBar barStyle="light-content" />

      <View style={styles.header}>
        <Text style={styles.headerTitle}>Profile</Text>

        <View style={styles.headerActions}>
          <Pressable
            style={styles.headerButton}
            onPress={() => router.push("/wallet")}
          >
            <Feather name="credit-card" size={18} color={C.white} />
          </Pressable>

          <Pressable
            style={styles.headerButton}
            onPress={() => router.push("/settings")}
          >
            <Feather name="settings" size={18} color={C.white} />
          </Pressable>
        </View>
      </View>

      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={C.orange} />
          <Text style={styles.loadingText}>Loading your profile...</Text>
        </View>
      ) : (
        <>
          {error ? (
            <View style={styles.errorBox}>
              <Feather name="alert-circle" size={17} color={C.orange} />
              <Text style={styles.errorText}>{error}</Text>
              <Pressable
                onPress={() => {
                  setRefreshing(true);
                  void loadProfile();
                }}
              >
                <Text style={styles.retry}>Retry</Text>
              </Pressable>
            </View>
          ) : null}

          <ScrollView
            style={styles.scroll}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  void loadProfile();
                }}
                tintColor={C.orange}
                colors={[C.orange]}
              />
            }
          >
            <View style={styles.heroCard}>
              <View style={styles.coverContainer}>
                {coverUri ? (
                  <Image
                    source={{ uri: coverUri }}
                    style={styles.coverImage}
                    resizeMode="contain"
                  />
                ) : (
                  <View style={styles.coverFallback}>
                    <View style={styles.coverGlow} />
                    <Feather
                      name="radio"
                      size={76}
                      color="rgba(255,150,38,0.16)"
                    />
                    <Text style={styles.coverBrand}>ENTSTREAM</Text>
                  </View>
                )}

                <View style={styles.coverShade} />

                <View style={styles.coverTop}>
                  <View style={styles.liveMemberTag}>
                    <View style={styles.onlineDot} />
                    <Text style={styles.liveMemberText}>YOUR PROFILE</Text>
                  </View>
                </View>

                <Pressable
                  style={styles.coverCameraButton}
                  onPress={changeCover}
                  disabled={coverUploading || avatarUploading}
                  accessibilityRole="button"
                  accessibilityLabel="Upload a new cover photo"
                >
                  {coverUploading ? (
                    <ActivityIndicator size="small" color="#08090B" />
                  ) : (
                    <Feather name="camera" size={16} color="#08090B" />
                  )}

                  <Text style={styles.coverCameraText}>
                    {coverUploading ? "Uploading" : "Edit cover"}
                  </Text>
                </Pressable>
              </View>

              <View style={styles.identitySection}>
                <View style={styles.avatarWrap}>
                  <View style={styles.avatar}>
                    {avatarUri ? (
                      <Image
                        source={{ uri: avatarUri }}
                        style={styles.avatarImage}
                        resizeMode="contain"
                      />
                    ) : (
                      <Text style={styles.avatarInitials}>{initials}</Text>
                    )}
                  </View>

                  <Pressable
                    style={styles.cameraButton}
                    onPress={changeAvatar}
                    disabled={avatarUploading || coverUploading}
                    accessibilityRole="button"
                    accessibilityLabel="Upload a new profile photo"
                  >
                    {avatarUploading ? (
                      <ActivityIndicator size="small" color="#08090B" />
                    ) : (
                      <Feather name="camera" size={14} color="#08090B" />
                    )}
                  </Pressable>
                </View>

                <View style={styles.identityDetails}>
                  <Text style={styles.name} numberOfLines={1}>
                    {displayName}
                  </Text>

                  {profile?.username?.trim() ? (
                    <Text style={styles.username} numberOfLines={1}>
                      @{profile.username.trim().replace(/^@/, "")}
                    </Text>
                  ) : (
                    <Text style={styles.usernameMissing} numberOfLines={1}>
                      Add your username in Edit Profile
                    </Text>
                  )}

                  <Text style={styles.email} numberOfLines={1}>
                    {profile?.email || email || "No email available"}
                  </Text>
                </View>
              </View>

              <View style={styles.bioRow}>
                <Text style={styles.bio}>
                  {profile?.bio?.trim() ||
                    "Live your moment on EntStream"}
                </Text>
              </View>

              {(profile?.instagram_url?.trim() ||
                profile?.tiktok_url?.trim() ||
                profile?.youtube_url?.trim()) ? (
                <View style={styles.profileSocialLinks}>
                  {profile?.instagram_url?.trim() ? (
                    <Pressable
                      style={styles.profileSocialLink}
                      onPress={() => openSocialLink(profile.instagram_url!)}
                    >
                      <Feather name="instagram" size={15} color={C.orange} />
                      <Text style={styles.profileSocialText}>Instagram</Text>
                    </Pressable>
                  ) : null}

                  {profile?.tiktok_url?.trim() ? (
                    <Pressable
                      style={styles.profileSocialLink}
                      onPress={() => openSocialLink(profile.tiktok_url!)}
                    >
                      <Feather name="music" size={15} color={C.orange} />
                      <Text style={styles.profileSocialText}>TikTok</Text>
                    </Pressable>
                  ) : null}

                  {profile?.youtube_url?.trim() ? (
                    <Pressable
                      style={styles.profileSocialLink}
                      onPress={() => openSocialLink(profile.youtube_url!)}
                    >
                      <Feather name="youtube" size={15} color={C.orange} />
                      <Text style={styles.profileSocialText}>YouTube</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}

              <Pressable
                style={styles.editButton}
                onPress={() => router.push("/edit-profile")}
              >
                <Feather name="edit-2" size={15} color="#17110A" />
                <Text style={styles.editButtonText}>Edit profile</Text>
              </Pressable>
            </View>

            <Pressable
              style={styles.minutesCard}
              onPress={() => router.push("/wallet")}
            >
              <View style={styles.minutesHeader}>
                <View style={styles.minutesIcon}>
                  <Feather name="clock" size={19} color={C.orange} />
                </View>

                <View style={styles.minutesHeading}>
                  <Text style={styles.minutesTitle}>MINUTE BALANCE</Text>
                  <Text style={styles.minutesSubtitle}>
                    Shared across watching and broadcasting
                  </Text>
                </View>

                <Feather name="chevron-right" size={19} color={C.muted} />
              </View>

              <View style={styles.minutesTotalRow}>
                <Text style={styles.minutesTotal}>
                  {formatTime(totalSeconds)}
                </Text>
                <Text style={styles.minutesAvailable}>AVAILABLE</Text>
              </View>

              <View style={styles.minutesBreakdown}>
                <View style={styles.minuteType}>
                  <View style={styles.freeDot} />
                  <View style={styles.minuteTypeText}>
                    <Text style={styles.minuteTypeLabel}>Free minutes</Text>
                    <Text style={styles.minuteTypeValue}>
                      {formatTime(minuteWallet.free_seconds)}
                    </Text>
                  </View>
                </View>

                <View style={styles.minuteType}>
                  <View style={styles.paidDot} />
                  <View style={styles.minuteTypeText}>
                    <Text style={styles.minuteTypeLabel}>Paid minutes</Text>
                    <Text style={styles.minuteTypeValue}>
                      {formatTime(minuteWallet.paid_seconds)}
                    </Text>
                  </View>
                </View>
              </View>

              <Text style={styles.minutesFootnote}>
                Free minutes are used first. Your balance updates as you use
                EntStream.
              </Text>
            </Pressable>

            <View style={styles.statsRow}>
              <View style={styles.statCard}>
                <View style={styles.statIcon}>
                  <Feather name="radio" size={17} color={C.orange} />
                </View>
                <Text style={styles.statValue}>{liveCount}</Text>
                <Text style={styles.statLabel}>Completed lives</Text>
              </View>

              <View style={styles.statCard}>
                <View style={styles.statIcon}>
                  <Feather name="circle" size={17} color={C.orangeLight} />
                </View>
                <Text style={styles.statValue}>
                  {(profile?.coins ?? 0).toLocaleString()}
                </Text>
                <Text style={styles.statLabel}>Coins</Text>
              </View>
            </View>

            {/* There is only one live-session action on this screen. */}
            <View style={styles.actionRow}>
              <Pressable
                style={styles.primaryAction}
                onPress={handleLivePress}
              >
                <Feather
                  name={activeSession ? "radio" : "video"}
                  size={17}
                  color="#17110A"
                />
                <Text style={styles.primaryActionText}>
                  {activeSession ? "Continue live session" : "Go Live"}
                </Text>
              </Pressable>
            </View>

            {activeSession ? (
              <View style={styles.activeSessionInfo}>
                <View style={styles.activeSessionDot} />
                <View style={styles.activeSessionTextWrap}>
                  <Text style={styles.activeSessionTitle}>
                    Your broadcast is still active
                  </Text>
                  <Text style={styles.activeSessionSubtitle} numberOfLines={1}>
                    {activeSession.title || "Your live broadcast"}
                  </Text>
                </View>
              </View>
            ) : null}

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>CREATOR CENTRE</Text>

              <View style={styles.menuCard}>
                <MenuRow
                  icon="trending-up"
                  title="Earnings"
                  subtitle="View your creator earnings"
                  onPress={() => router.push("/earnings")}
                />

                <View style={styles.menuDivider} />

                <MenuRow
                  icon="credit-card"
                  title="Wallet"
                  subtitle="Manage your minute balance and coins"
                  onPress={() => router.push("/wallet")}
                />

                <View style={styles.menuDivider} />

                <MenuRow
                  icon="download"
                  title="Withdraw earnings"
                  subtitle="Manage your M-Pesa payouts"
                  onPress={() => router.push("/withdraw")}
                />
              </View>
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>ACCOUNT</Text>

              <View style={styles.menuCard}>
                <MenuRow
                  icon="bell"
                  title="Notifications"
                  subtitle="Manage your notifications"
                  onPress={() => router.push("/notifications")}
                />

                <View style={styles.menuDivider} />

                <MenuRow
                  icon="settings"
                  title="Settings"
                  subtitle="Privacy, preferences and account settings"
                  onPress={() => router.push("/settings")}
                />
              </View>
            </View>

            <Pressable
              style={styles.signOutButton}
              onPress={handleSignOut}
              disabled={signingOut}
            >
              {signingOut ? (
                <ActivityIndicator color={C.red} />
              ) : (
                <>
                  <Feather name="log-out" size={17} color={C.red} />
                  <Text style={styles.signOutText}>Sign out</Text>
                </>
              )}
            </Pressable>

            <Text style={styles.footer}>ENTSTREAM · LIVE YOUR MOMENT</Text>
          </ScrollView>
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },

  header: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 17,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerTitle: { color: C.white, fontSize: 25, fontWeight: "900" },
  headerActions: { flexDirection: "row", gap: 9 },
  headerButton: {
    width: 39,
    height: 39,
    borderRadius: 13,
    backgroundColor: C.panel2,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: "center",
    justifyContent: "center",
  },

  scroll: { flex: 1 },
  scrollContent: { paddingBottom: 110 },

  loading: {
    flex: 1,
    minHeight: 300,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  loadingText: { color: C.muted, fontSize: 12 },

  errorBox: {
    marginHorizontal: 16,
    marginBottom: 14,
    padding: 13,
    borderRadius: 10,
    backgroundColor: "#241713",
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  errorText: { flex: 1, color: C.white, fontSize: 11 },
  retry: { color: C.orange, fontWeight: "800", fontSize: 12 },

  heroCard: {
    marginHorizontal: 0,
    marginBottom: 17,
    backgroundColor: "transparent",
    overflow: "visible",
  },
  coverContainer: {
    width: "100%",
    height: 190,
    backgroundColor: "#17191E",
    overflow: "hidden",
  },
  coverImage: {
    width: "100%",
    height: "100%",
    backgroundColor: "#17191E",
  },
  coverFallback: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#17191E",
  },
  coverGlow: {
    position: "absolute",
    width: 220,
    height: 150,
    borderRadius: 110,
    backgroundColor: "rgba(255,150,38,0.09)",
    transform: [{ rotate: "-25deg" }],
  },
  coverBrand: {
    color: "rgba(255,255,255,0.28)",
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 5,
    marginTop: 8,
  },
  coverShade: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.10)",
  },
  coverTop: { position: "absolute", top: 13, left: 14 },
  liveMemberTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: "rgba(0,0,0,0.45)",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 20,
  },
  onlineDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: C.orange,
  },
  liveMemberText: {
    color: C.white,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.2,
  },
  coverCameraButton: {
    position: "absolute",
    right: 14,
    bottom: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 18,
    backgroundColor: C.orange,
  },
  coverCameraText: {
    color: "#17110A",
    fontSize: 10,
    fontWeight: "900",
  },

  identitySection: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: 15,
    marginTop: -43,
    zIndex: 2,
  },
  avatarWrap: {
    width: 91,
    height: 91,
    position: "relative",
    marginRight: 13,
  },
  avatar: {
    width: 91,
    height: 91,
    borderRadius: 46,
    borderWidth: 4,
    borderColor: C.panel,
    backgroundColor: "#292D34",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarImage: {
    width: "100%",
    height: "100%",
    backgroundColor: "#292D34",
  },
  avatarInitials: {
    color: C.orangeLight,
    fontSize: 29,
    fontWeight: "900",
  },
  cameraButton: {
    position: "absolute",
    right: -1,
    bottom: 1,
    width: 29,
    height: 29,
    borderRadius: 15,
    backgroundColor: C.orange,
    borderWidth: 2,
    borderColor: C.panel,
    alignItems: "center",
    justifyContent: "center",
  },
  identityDetails: { flex: 1, paddingBottom: 5 },
  name: {
    color: C.white,
    fontSize: 18,
    fontWeight: "900",
  },
  username: { color: C.orangeLight, fontSize: 11, marginTop: 3 },
  email: { color: C.muted, fontSize: 10, marginTop: 4 },
  usernameMissing: { color: C.muted, fontSize: 11, marginTop: 3 },

  bioRow: {
    paddingHorizontal: 16,
    paddingTop: 15,
  },
  bio: { color: "#D4D5D8", fontSize: 11 },

  profileSocialLinks: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
    marginTop: 15,
    marginHorizontal: 15,
    marginBottom: 4,
  },
  profileSocialLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: "#17191E",
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 20,
  },
  profileSocialText: {
    color: C.white,
    fontSize: 11,
    fontWeight: "600",
  },
  editButton: {
    height: 42,
    marginHorizontal: 15,
    marginTop: 15,
    marginBottom: 15,
    borderRadius: 11,
    backgroundColor: C.orange,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  editButtonText: {
    color: "#17110A",
    fontSize: 12,
    fontWeight: "900",
  },

  minutesCard: {
    marginHorizontal: 16,
    marginBottom: 17,
    padding: 15,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 14,
  },
  minutesHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  minutesIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: "rgba(255,150,38,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  minutesHeading: { flex: 1 },
  minutesTitle: {
    color: C.white,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 1.2,
  },
  minutesSubtitle: { color: C.muted, fontSize: 9, marginTop: 4 },
  minutesTotalRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 9,
    marginTop: 17,
  },
  minutesTotal: {
    color: C.white,
    fontSize: 29,
    fontWeight: "900",
  },
  minutesAvailable: {
    color: C.green,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1,
  },
  minutesBreakdown: {
    flexDirection: "row",
    gap: 12,
    marginTop: 14,
  },
  minuteType: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    padding: 10,
    borderRadius: 9,
    backgroundColor: C.panel2,
  },
  freeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: C.green,
  },
  paidDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: C.orangeLight,
  },
  minuteTypeText: { flex: 1 },
  minuteTypeLabel: { color: C.muted, fontSize: 9 },
  minuteTypeValue: {
    color: C.white,
    fontSize: 12,
    fontWeight: "800",
    marginTop: 4,
  },
  minutesFootnote: {
    color: C.muted,
    fontSize: 9,
    lineHeight: 14,
    marginTop: 12,
  },

  statsRow: {
    flexDirection: "row",
    marginHorizontal: 16,
    gap: 9,
    marginBottom: 17,
  },
  statCard: {
    flex: 1,
    minHeight: 103,
    backgroundColor: C.panel,
    borderRadius: 0,
    borderWidth: 1,
    borderColor: C.border,
    padding: 11,
    justifyContent: "center",
  },
  statIcon: { marginBottom: 8 },
  statValue: {
    color: C.white,
    fontSize: 19,
    fontWeight: "900",
  },
  statLabel: { color: C.muted, fontSize: 9, marginTop: 4 },

  actionRow: {
    flexDirection: "row",
    marginHorizontal: 16,
    gap: 10,
    marginBottom: 12,
  },
  primaryAction: {
    flex: 1,
    minHeight: 49,
    paddingHorizontal: 12,
    backgroundColor: C.orange,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primaryActionText: {
    color: "#17110A",
    fontSize: 12,
    fontWeight: "900",
  },

  activeSessionInfo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: 16,
    marginBottom: 22,
    padding: 12,
    backgroundColor: "rgba(53,201,138,0.08)",
    borderWidth: 1,
    borderColor: "rgba(53,201,138,0.25)",
    borderRadius: 10,
  },
  activeSessionDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: C.green,
  },
  activeSessionTextWrap: { flex: 1 },
  activeSessionTitle: {
    color: C.white,
    fontSize: 11,
    fontWeight: "800",
  },
  activeSessionSubtitle: {
    color: C.muted,
    fontSize: 10,
    marginTop: 4,
  },

  section: { marginHorizontal: 16, marginBottom: 23 },
  sectionTitle: {
    color: C.muted,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.5,
    marginBottom: 11,
    marginLeft: 3,
  },
  menuCard: {
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 0,
    paddingHorizontal: 13,
  },
  menuRow: {
    minHeight: 68,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
  },
  menuIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  menuText: { flex: 1 },
  menuTitle: {
    color: C.white,
    fontSize: 12,
    fontWeight: "800",
  },
  menuSubtitle: {
    color: C.muted,
    fontSize: 10,
    marginTop: 4,
  },
  menuDivider: {
    height: 1,
    backgroundColor: C.border,
    marginLeft: 50,
  },

  signOutButton: {
    minHeight: 49,
    marginHorizontal: 16,
    marginTop: 2,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,100,100,0.25)",
    backgroundColor: "rgba(255,100,100,0.06)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
  },
  signOutText: {
    color: C.red,
    fontSize: 12,
    fontWeight: "800",
  },
  footer: {
    color: "#555962",
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 2,
    textAlign: "center",
    marginTop: 24,
    marginBottom: 20,
  },
  pressed: { opacity: 0.7 },
});
