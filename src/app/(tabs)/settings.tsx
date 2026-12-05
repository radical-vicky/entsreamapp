import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { supabase } from "../../lib/supabase";
import { COLORS, RADIUS, SCREEN, SPACING, TYPOGRAPHY } from "../../theme";
import Avatar from "../../components/ui/Avatar";

type IconName = React.ComponentProps<typeof Feather>["name"];

type SettingRowProps = {
  icon: IconName;
  title: string;
  description: string;
  onPress: () => void;
  last?: boolean;
};

function SettingRow({
  icon,
  title,
  description,
  onPress,
  last = false,
}: SettingRowProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.settingRow,
        last && styles.settingRowLast,
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.rowIcon}>
        <Feather name={icon} size={18} color={COLORS.primary} />
      </View>

      <View style={styles.rowContent}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowDescription}>{description}</Text>
      </View>

      <Feather name="chevron-right" size={18} color={COLORS.textTertiary} />
    </Pressable>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.sectionCard}>{children}</View>
    </View>
  );
}

export default function SettingsScreen() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [fullName, setFullName] = useState("Your account");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  const loadAccount = useCallback(async () => {
    try {
      setLoading(true);

      const { data, error } = await supabase.auth.getUser();
      if (error) throw error;

      const user = data.user;

      if (!user) {
        setFullName("Your account");
        setEmail("");
        setUsername("");
        setAvatarUrl(null);
        return;
      }

      const metadata = user.user_metadata ?? {};

      setEmail(user.email ?? "");

      let name =
        metadata.full_name ||
        metadata.name ||
        metadata.username ||
        "Your account";
      let userName = metadata.username || "";
      let avatar =
        metadata.avatar_url ||
        metadata.picture ||
        metadata.profile_image_url ||
        metadata.photo_url ||
        null;

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();

      if (profileError) {
        console.warn(
          "Settings profile query error:",
          profileError.message
        );
      }

      if (profile) {
        name = profile.full_name || name;
        userName = profile.username || userName;
        avatar =
          profile.avatar_url ||
          profile.profile_image_url ||
          profile.photo_url ||
          metadata.avatar_url ||
          metadata.picture ||
          metadata.profile_image_url ||
          metadata.photo_url ||
          null;
      }

      const validAvatar =
        typeof avatar === "string" && avatar.trim().length > 0
          ? avatar.trim()
          : null;

      setFullName(name);
      setUsername(userName);
      setAvatarUrl(validAvatar);
    } catch (error: any) {
      console.warn(
        "Settings account loading error:",
        error?.message || error
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAccount();
    }, [loadAccount])
  );

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/(tabs)/profile");
    }
  };

  const signOut = () => {
    if (signingOut) return;

    Alert.alert("Log out", "Are you sure you want to log out of EntStream?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Log out",
        style: "destructive",
        onPress: async () => {
          setSigningOut(true);
          try {
            const { error } = await supabase.auth.signOut();
            if (error) throw error;
            router.replace("/welcome");
          } catch (error: any) {
            Alert.alert(
              "Unable to log out",
              error?.message || "Please try again."
            );
            setSigningOut(false);
          }
        },
      },
    ]);
  };

  const showAbout = () => {
    Alert.alert(
      "About EntStream",
      "EntStream is a live-streaming platform where people connect, broadcast and interact in real time.\n\nVersion 1.0.0"
    );
  };

  const displayUsername = username
    ? `@${username.replace(/^@+/, "")}`
    : "";

  return (
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      {/* MINIMAL HEADER (Removed right-side icon) */}
      <View style={styles.header}>
        <Pressable
          onPress={goBack}
          style={styles.backBtn}
          hitSlop={12}
        >
          <Feather name="arrow-left" size={24} color={COLORS.textPrimary} />
        </Pressable>

        <Text style={styles.headerTitle}>Settings</Text>

        {/* Spacer to perfectly center the title */}
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* --- ACCOUNT CARD (Threads / IG profile header) --- */}
        <Pressable
          onPress={() => router.push("/edit-profile")}
          style={({ pressed }) => [
            styles.accountCard,
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.avatarWrap}>
            <Avatar
              name={fullName}
              uri={avatarUrl}
              size={60}
              borderWidth={3}
              borderColor={COLORS.background}
            />
            <View style={styles.avatarEdit}>
              <Feather name="edit-2" size={10} color={COLORS.textInverse} />
            </View>
          </View>

          <View style={styles.accountInfo}>
            {loading ? (
              <ActivityIndicator color={COLORS.primary} size="small" />
            ) : (
              <>
                <Text style={styles.accountName} numberOfLines={1}>
                  {fullName}
                </Text>
                {displayUsername ? (
                  <Text style={styles.accountUsername} numberOfLines={1}>
                    {displayUsername}
                  </Text>
                ) : null}
                <Text style={styles.accountEmail} numberOfLines={1}>
                  {email}
                </Text>
              </>
            )}
          </View>

          <View style={styles.editProfile}>
            <Text style={styles.editProfileText}>Edit</Text>
            <Feather name="chevron-right" size={15} color={COLORS.primary} />
          </View>
        </Pressable>

        <Section title="ACCOUNT">
          <SettingRow
            icon="user"
            title="Edit profile"
            description="Your name, username and profile photo"
            onPress={() => router.push("/edit-profile")}
          />
          <SettingRow
            icon="clock"
            title="Minute Wallet"
            description="Manage your shared watching and broadcasting minutes"
            onPress={() => router.push("/wallet")}
          />
          <SettingRow
            icon="trending-up"
            title="Creator Earnings"
            description="View earnings from paid viewer minutes"
            onPress={() => router.push("/earnings")}
          />
          <SettingRow
            icon="download"
            title="Withdraw Earnings"
            description="Request a withdrawal of your creator earnings"
            onPress={() => router.push("/withdraw")}
            last
          />
        </Section>

        <Section title="LIVE STREAMING">
          <SettingRow
            icon="radio"
            title="Go Live"
            description="Start or continue your live broadcast"
            onPress={() => router.push("/(tabs)/golive")}
            last
          />
        </Section>

        <Section title="PREFERENCES">
          <SettingRow
            icon="bell"
            title="Notifications"
            description="View your notifications and activity"
            onPress={() => router.push("/(tabs)/notifications")}
            last
          />
        </Section>

        <Section title="SUPPORT & INFORMATION">
          <SettingRow
            icon="help-circle"
            title="Help & support"
            description="Get help with your EntStream account"
            onPress={() =>
              Alert.alert(
                "Help & support",
                "Support options will be available here. Please use the available EntStream support channel in the meantime."
              )
            }
          />
          <SettingRow
            icon="info"
            title="About EntStream"
            description="Learn more about the platform"
            onPress={showAbout}
            last
          />
        </Section>

        {/* --- LOGOUT --- */}
        <Pressable
          onPress={signOut}
          disabled={signingOut}
          style={({ pressed }) => [
            styles.logoutButton,
            pressed && styles.pressed,
            signingOut && styles.disabled,
          ]}
        >
          {signingOut ? (
            <ActivityIndicator color={COLORS.danger} />
          ) : (
            <Feather name="log-out" size={18} color={COLORS.danger} />
          )}
          <Text style={styles.logoutText}>
            {signingOut ? "Logging out..." : "Log out"}
          </Text>
        </Pressable>

        <View style={styles.footer}>
          <View style={styles.footerBrand}>
            <View style={styles.footerDot} />
            <Text style={styles.footerName}>ENTSTREAM</Text>
          </View>
          <Text style={styles.footerVersion}>Version 1.0.0</Text>
          <Text style={styles.footerCopyright}>
            Connect. Broadcast. Experience.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },

  // HEADER
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SCREEN.paddingX,
    paddingVertical: SPACING.md,
  },
  backBtn: {
    padding: 4,
    marginLeft: -4, // Optical alignment
  },
  headerTitle: {
    ...TYPOGRAPHY.h2,
    fontSize: 22,
    color: COLORS.textPrimary,
    letterSpacing: -0.6,
  },
  headerSpacer: {
    width: 30, // Matches the back button width to center the title
  },

  scroll: { flex: 1 },
  content: {
    paddingHorizontal: SCREEN.paddingX,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.xxl,
  },

  // --- ACCOUNT CARD ---
  accountCard: {
    flexDirection: "row",
    alignItems: "center",
    padding: SPACING.md,
    marginBottom: SPACING.xl,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  avatarWrap: {
    position: "relative",
  },
  avatarEdit: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 20,
    height: 20,
    borderRadius: 999,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: COLORS.background,
  },
  accountInfo: {
    flex: 1,
    marginLeft: SPACING.md,
    minWidth: 0,
  },
  accountName: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: "800",
  },
  accountUsername: {
    color: COLORS.primary,
    fontSize: 11,
    marginTop: 3,
  },
  accountEmail: {
    color: COLORS.textTertiary,
    fontSize: 11,
    marginTop: 4,
  },
  editProfile: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    marginLeft: SPACING.sm,
  },
  editProfileText: {
    color: COLORS.primary,
    fontSize: 12,
    fontWeight: "700",
  },

  // --- SECTIONS / ROWS ---
  section: {
    marginBottom: SPACING.lg,
  },
  sectionTitle: {
    color: COLORS.textTertiary,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.2,
    marginBottom: SPACING.sm,
    marginLeft: 3,
  },
  sectionCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
  },
  settingRow: {
    minHeight: 70,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  settingRowLast: {
    borderBottomWidth: 0,
  },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.md,
    backgroundColor: `${COLORS.primary}18`,
    alignItems: "center",
    justifyContent: "center",
    marginRight: SPACING.md,
  },
  rowContent: { flex: 1, minWidth: 0 },
  rowTitle: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: "700",
  },
  rowDescription: {
    color: COLORS.textTertiary,
    fontSize: 10,
    marginTop: 5,
  },
  pressed: { opacity: 0.68 },

  // --- LOGOUT ---
  logoutButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACING.sm,
    marginTop: SPACING.sm,
    minHeight: 52,
    borderRadius: RADIUS.md,
    backgroundColor: "rgba(255,100,100,0.1)",
    borderWidth: 1,
    borderColor: "rgba(255,100,100,0.25)",
  },
  logoutText: {
    color: COLORS.danger,
    fontSize: 14,
    fontWeight: "800",
  },
  disabled: { opacity: 0.6 },

  // --- FOOTER ---
  footer: {
    alignItems: "center",
    paddingTop: SPACING.xl,
    paddingBottom: SPACING.md,
  },
  footerBrand: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
  },
  footerDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.primary,
  },
  footerName: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 2,
  },
  footerVersion: {
    color: COLORS.textTertiary,
    fontSize: 10,
    marginTop: SPACING.sm,
  },
  footerCopyright: {
    color: COLORS.textTertiary,
    fontSize: 10,
    marginTop: 5,
  },
});