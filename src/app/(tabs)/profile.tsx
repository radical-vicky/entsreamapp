import React, { useCallback, useState } from "react";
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
  gold: "#F5B94C",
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

type VerificationStatus = "pending" | "approved" | "rejected" | null;

type MenuRowProps = {
  icon: keyof typeof Feather.glyphMap;
  title: string;
  subtitle: string;
  color?: string;
  onPress: () => void;
};

function MenuRow({
  icon,
  title,
  subtitle,
  color = C.orange,
  onPress,
}: MenuRowProps) {
  return (
    <Pressable
      style={({ pressed }) => [
        styles.menuRow,
        pressed && styles.pressed,
      ]}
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

export default function ProfileScreen() {
  const router = useRouter();

  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [email, setEmail] = useState("");
  const [verification, setVerification] =
    useState<VerificationStatus>(null);
  const [liveCount, setLiveCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);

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
        verificationResult,
        sessionsResult,
      ] = await Promise.all([
        supabase
          .from("profiles")
          .select("*")
          .eq("id", user.id)
          .maybeSingle(),

        supabase
          .from("creator_verifications")
          .select("status")
          .eq("user_id", user.id)
          .maybeSingle(),

        supabase
          .from("live_sessions")
          .select("id", { count: "exact", head: true })
          .eq("creator_id", user.id)
          .eq("status", "ended"),
      ]);

      if (profileResult.error) throw profileResult.error;
      if (verificationResult.error) throw verificationResult.error;
      if (sessionsResult.error) throw sessionsResult.error;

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
        instagram_url: record?.instagram_url || metadata.instagram_url || null,
        tiktok_url: record?.tiktok_url || metadata.tiktok_url || null,
        youtube_url: record?.youtube_url || metadata.youtube_url || null,
      });

      setVerification(
        (verificationResult.data?.status as VerificationStatus) || null
      );

      setLiveCount(sessionsResult.count || 0);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load your profile."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      loadProfile();
    }, [loadProfile])
  );

  const changeAvatar = async () => {
    if (avatarUploading) return;

    try {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError) throw authError;

      const user = authData.user;
      if (!user) {
        Alert.alert("Sign in required", "Please sign in to change your photo.");
        return;
      }

      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permission.granted) {
        Alert.alert(
          "Photo permission required",
          "Allow EntStream to access your photos so you can select an avatar."
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.9,
      });

      if (result.canceled || !result.assets?.length) return;

      setAvatarUploading(true);

      const asset = result.assets[0];
      const mimeType = asset.mimeType || "image/jpeg";

      if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
        throw new Error("Please choose a JPG, PNG or WEBP image.");
      }

      const extension =
        mimeType === "image/png"
          ? "png"
          : mimeType === "image/webp"
          ? "webp"
          : "jpg";

      const response = await fetch(asset.uri);
      const arrayBuffer = await response.arrayBuffer();

      const filePath = `${user.id}/avatar-${Date.now()}.${extension}`;

      const { error: uploadError } = await supabase.storage
        .from("profile-media")
        .upload(filePath, arrayBuffer, {
          contentType: mimeType,
          upsert: false,
          cacheControl: "3600",
        });

      if (uploadError) throw uploadError;

      const { data: publicData } = supabase.storage
        .from("profile-media")
        .getPublicUrl(filePath);

      const avatarUrl = publicData.publicUrl;
      const metadata = user.user_metadata || {};

      // Preserve the other profile details while changing only the avatar.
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
          p_cover_url:
            profile?.cover_url || profile?.cover_image_url || null,
          p_instagram_url: profile?.instagram_url || null,
          p_tiktok_url: profile?.tiktok_url || null,
          p_youtube_url: profile?.youtube_url || null,
        }
      );

      if (profileError) throw profileError;

      setProfile((current) =>
        current
          ? {
              ...current,
              avatar_url: avatarUrl,
              profile_image_url: null,
              photo_url: null,
            }
          : current
      );

      Alert.alert("Photo updated", "Your profile picture has been updated.");
    } catch (err) {
      Alert.alert(
        "Upload failed",
        err instanceof Error
          ? err.message
          : "Unable to update your profile picture."
      );
    } finally {
      setAvatarUploading(false);
    }
  };
  const openSocialLink = (value: string) => {
    const trimmed = value.trim();
    const url = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;

    Linking.openURL(url).catch(() => {
      Alert.alert("Unable to open link", "This social profile link could not be opened.");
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

  const verificationLabel =
    verification === "approved"
      ? "Verified creator"
      : verification === "pending"
      ? "Verification pending"
      : verification === "rejected"
      ? "Verification rejected"
      : "Become a verified creator";

  const verificationColor =
    verification === "approved"
      ? C.green
      : verification === "pending"
      ? C.gold
      : verification === "rejected"
      ? C.red
      : C.orange;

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
              Alert.alert(
                "Sign out failed",
                err instanceof Error
                  ? err.message
                  : "Please try again."
              );
            } finally {
              setSigningOut(false);
            }
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <StatusBar barStyle="light-content" />

      
        {/* Page header */}
        <View style={styles.header}>
          <View>
            
            <Text style={styles.headerTitle}>Profile</Text>
          </View>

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
                <Pressable onPress={loadProfile}>
                  <Text style={styles.retry}>Retry</Text>
                </Pressable>
              </View>
            ) : null}

            {/* Profile cover and avatar */}
            <View style={styles.heroCard}>
              <View style={styles.coverContainer}>
                {coverUri ? (
                  <Image
                    source={{ uri: coverUri }}
                    style={styles.coverImage}
                    resizeMode="cover"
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
                    
                  </View>
                </View>
              </View>

              <View style={styles.identitySection}>
                <View style={styles.avatarWrap}>
                  <View style={styles.avatar}>
                    {avatarUri ? (
                      <Image
                        source={{ uri: avatarUri }}
                        style={styles.avatarImage}
                        resizeMode="cover"
                      />
                    ) : (
                      <Text style={styles.avatarInitials}>{initials}</Text>
                    )}
                  </View>

                  <Pressable
                    style={styles.cameraButton}
                    onPress={changeAvatar}
                    disabled={avatarUploading}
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
                  <View style={styles.nameRow}>
                    <Text style={styles.name} numberOfLines={1}>
                      {displayName}
                    </Text>

                    {verification === "approved" && (
                      <Feather
                        name="check-circle"
                        size={17}
                        color={C.orange}
                      />
                    )}
                  </View>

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
                    (verification === "approved"
                      ? "Verified EntStream creator"
                      : "Live your moment on EntStream")}
                </Text>

                <View
                  style={[
                    styles.statusBadge,
                    { backgroundColor: `${verificationColor}18` },
                  ]}
                >
                  <View
                    style={[
                      styles.statusDot,
                      { backgroundColor: verificationColor },
                    ]}
                  />
                  <Text
                    style={[
                      styles.statusText,
                      { color: verificationColor },
                    ]}
                  >
                    {verification === "approved"
                      ? "VERIFIED"
                      : verification === "pending"
                      ? "PENDING"
                      : verification === "rejected"
                      ? "REVIEW NEEDED"
                      : "MEMBER"}
                  </Text>
                </View>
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

            <ScrollView
              style={{ flex: 1 }}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 28 }}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => {
                    setRefreshing(true);
                    loadProfile();
                  }}
                  tintColor={C.orange}
                  colors={[C.orange]}
                />
              }
            >
            {/* Actual account statistics */}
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
                  <Feather name="circle" size={17} color={C.gold} />
                </View>
                <Text style={styles.statValue}>
                  {(profile?.coins ?? 0).toLocaleString()}
                </Text>
                <Text style={styles.statLabel}>Coins</Text>
              </View>

              <View style={styles.statCard}>
                <View style={styles.statIcon}>
                  <Feather
                    name="shield"
                    size={17}
                    color={profile?.age_verified ? C.green : C.muted}
                  />
                </View>
                <Text style={styles.statValueSmall}>
                  {profile?.age_verified ? "Verified" : "Pending"}
                </Text>
                <Text style={styles.statLabel}>Age status</Text>
              </View>
            </View>

            {/* Main actions */}
            <View style={styles.actionRow}>
              <Pressable
                style={styles.primaryAction}
                onPress={() => router.push("/golive")}
              >
                <Feather name="video" size={17} color="#17110A" />
                <Text style={styles.primaryActionText}>Go Live</Text>
              </Pressable>


            </View>

            {/* Creator centre */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>CREATOR CENTRE</Text>

              <View style={styles.menuCard}>
                <MenuRow
                  icon="shield"
                  title={verificationLabel}
                  subtitle={
                    verification === "approved"
                      ? "Your creator verification is approved"
                      : "Manage your creator verification"
                  }
                  color={verificationColor}
                  onPress={() => router.push("/creator-verification")}
                />

                <View style={styles.menuDivider} />

                <MenuRow
                  icon="radio"
                  title="Go Live"
                  subtitle="Start a new live broadcast"
                  onPress={() => router.push("/golive")}
                />

                <View style={styles.menuDivider} />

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
                  subtitle="Manage your balance and coins"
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

            {/* Account */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>ACCOUNT</Text>

              <View style={styles.menuCard}>
                <MenuRow
                  icon="user-check"
                  title="Age verification"
                  subtitle={
                    profile?.age_verified
                      ? "Your age verification is complete"
                      : "Complete your age verification"
                  }
                  color={profile?.age_verified ? C.green : C.orange}
                  onPress={() => router.push("/age-verification")}
                />

                <View style={styles.menuDivider} />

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

            {/* Sign out */}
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

            <Text style={styles.footer}>
              ENTSTREAM  ·  LIVE YOUR MOMENT
            </Text>
            </ScrollView>
          </>
        )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },
  header: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 17,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerEyebrow: {
    color: C.orange,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 2,
    marginBottom: 4,
  },
  headerTitle: {
    color: C.white,
    fontSize: 25,
    fontWeight: "900",
  },
  headerActions: {
    flexDirection: "row",
    gap: 9,
  },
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
  loading: {
    minHeight: 300,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  loadingText: {
    color: C.muted,
    fontSize: 12,
  },
  errorBox: {
    marginHorizontal: 16,
    marginBottom: 14,
    padding: 13,
    borderRadius: 0,
    backgroundColor: "#241713",
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  errorText: {
    flex: 1,
    color: C.white,
    fontSize: 11,
  },
  retry: {
    color: C.orange,
    fontWeight: "800",
    fontSize: 12,
  },
  heroCard: {
    marginHorizontal: 0,
    marginBottom: 17,
    backgroundColor: "transparent",
    borderRadius: 0,
    borderWidth: 0,
    borderColor: "transparent",
    overflow: "visible",
  },
  coverContainer: {
    width: "100%",
    height: 190,
    backgroundColor: "#17191E",
    overflow: "hidden",
    borderRadius: 0,
  },
  coverImage: {
    width: "100%",
    height: "100%",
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
    backgroundColor: "rgba(0,0,0,0.17)",
  },
  coverTop: {
    position: "absolute",
    top: 13,
    left: 14,
  },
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
  },
  avatarInitials: {
    color: C.gold,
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
  identityDetails: {
    flex: 1,
    paddingBottom: 5,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  name: {
    color: C.white,
    fontSize: 18,
    fontWeight: "900",
    flexShrink: 1,
  },
  username: {
    color: C.gold,
    fontSize: 11,
    marginTop: 3,
  },
  email: {
    color: C.muted,
    fontSize: 10,
    marginTop: 4,
  },
  bioRow: {
    paddingHorizontal: 16,
    paddingTop: 15,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  bio: {
    color: "#D4D5D8",
    fontSize: 11,
    flex: 1,
  },
  statusBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 20,
  },
  statusDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  statusText: {
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  usernameMissing: {
    color: C.muted,
    fontSize: 11,
    marginTop: 3,
  },
  profileSocialLinks: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
    marginTop: 15,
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
  },  editButton: {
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
  statIcon: {
    marginBottom: 8,
  },
  statValue: {
    color: C.white,
    fontSize: 19,
    fontWeight: "900",
  },
  statValueSmall: {
    color: C.white,
    fontSize: 12,
    fontWeight: "800",
  },
  statLabel: {
    color: C.muted,
    fontSize: 9,
    marginTop: 4,
  },
  actionRow: {
    flexDirection: "row",
    marginHorizontal: 16,
    gap: 10,
    marginBottom: 24,
  },
  primaryAction: {
    flex: 1,
    height: 47,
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
  secondaryAction: {
    flex: 1,
    height: 47,
    backgroundColor: C.panel2,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  secondaryActionText: {
    color: C.white,
    fontSize: 12,
    fontWeight: "800",
  },
  section: {
    marginHorizontal: 16,
    marginBottom: 23,
  },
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
  menuText: {
    flex: 1,
  },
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
    marginBottom: 28,
  },
  pressed: {
    opacity: 0.7,
  },
});









