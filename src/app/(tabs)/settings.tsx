
import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { supabase } from "../../lib/supabase";

const C = {
  background: "#08090B",
  surface: "#121316",
  surfaceLight: "#191A1E",
  border: "#25262B",
  orange: "#FF861F",
  orangeLight: "#FF9626",
  white: "#FFFFFF",
  text: "#E8E8EA",
  muted: "#85858D",
  green: "#35C982",
};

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
        <Feather name={icon} size={19} color={C.orangeLight} />
      </View>

      <View style={styles.rowContent}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowDescription}>{description}</Text>
      </View>

      <Feather name="chevron-right" size={19} color="#696A72" />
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
  const [avatarFailed, setAvatarFailed] = useState(false);

  const loadAccount = useCallback(async () => {
    try {
      const { data, error } = await supabase.auth.getUser();

      if (error) throw error;

      const user = data.user;

      if (!user) {
        setFullName("Your account");
        setEmail("");
        setUsername("");
        setAvatarUrl(null);
        setAvatarFailed(false);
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

      // Use the same avatar fallbacks as the Profile screen.
      let avatar =
        metadata.avatar_url ||
        metadata.picture ||
        metadata.profile_image_url ||
        metadata.photo_url ||
        null;

      // Show the metadata image immediately while the profile loads.
      if (avatar && typeof avatar === "string") {
        setAvatarUrl(avatar);
        setAvatarFailed(false);
      }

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

      console.log("EntStream Settings avatar:", {
        hasProfile: !!profile,
        hasAvatar: !!validAvatar,
        avatarSource: profile?.avatar_url
          ? "profiles.avatar_url"
          : profile?.profile_image_url
            ? "profiles.profile_image_url"
            : profile?.photo_url
              ? "profiles.photo_url"
              : metadata.avatar_url
                ? "user_metadata.avatar_url"
                : metadata.picture
                  ? "user_metadata.picture"
                  : "no avatar URL found",
      });

      setFullName(name);
      setUsername(userName);
      setAvatarUrl(validAvatar);
      setAvatarFailed(false);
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
    Alert.alert(
      "Log out",
      "Are you sure you want to log out of EntStream?",
      [
        {
          text: "Cancel",
          style: "cancel",
        },
        {
          text: "Log out",
          style: "destructive",
          onPress: async () => {
            if (signingOut) return;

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
      ]
    );
  };

  const showAbout = () => {
    Alert.alert(
      "About EntStream",
      "EntStream is a live-streaming platform where people connect, broadcast and interact in real time.\n\nVersion 1.0.0"
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      <StatusBar
        barStyle="light-content"
        backgroundColor={C.background}
      />

      <View style={styles.header}>
        <Pressable
          onPress={goBack}
          style={styles.backButton}
          hitSlop={10}
        >
          <Feather name="arrow-left" size={22} color={C.white} />
        </Pressable>

        <View style={styles.headerText}>
          <Text style={styles.headerTitle}>Settings</Text>
          <Text style={styles.headerSubtitle}>
            Manage your EntStream experience
          </Text>
        </View>

        <View style={styles.headerMark}>
          <Feather name="sliders" size={19} color={C.orangeLight} />
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Pressable
          onPress={() => router.push("/edit-profile")}
          style={({ pressed }) => [
            styles.accountCard,
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.avatar}>
            {avatarUrl && !avatarFailed ? (
              <Image
                key={avatarUrl}
                source={{ uri: avatarUrl }}
                style={styles.avatarImage}
                resizeMode="cover"
                onLoad={() => setAvatarFailed(false)}
                onError={(event) => {
                  console.warn(
                    "Settings avatar image failed to load:",
                    event.nativeEvent.error
                  );
                  setAvatarFailed(true);
                }}
              />
            ) : (
              <Feather
                name="user"
                size={27}
                color={C.orangeLight}
              />
            )}

            <View style={styles.avatarEdit}>
              <Feather name="edit-2" size={10} color={C.background} />
            </View>
          </View>

          <View style={styles.accountInfo}>
            {loading ? (
              <ActivityIndicator color={C.orange} size="small" />
            ) : (
              <>
                <Text style={styles.accountName} numberOfLines={1}>
                  {fullName}
                </Text>

                {username ? (
                  <Text style={styles.accountUsername} numberOfLines={1}>
                    @{username}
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
            <Feather
              name="chevron-right"
              size={15}
              color={C.orangeLight}
            />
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
            icon="wallet"
            title="Wallet"
            description="Manage your EntStream coins"
            onPress={() => router.push("/wallet")}
          />
          <SettingRow
            icon="trending-up"
            title="Earnings"
            description="View your creator earnings and rewards"
            onPress={() => router.push("/earnings")}
            last
          />
        </Section>

        <Section title="CREATOR TOOLS">
          <SettingRow
            icon="radio"
            title="Go Live"
            description="Start a live broadcast"
            onPress={() => router.push("/(tabs)/golive")}
          />
          <SettingRow
            icon="shield-check"
            title="Creator verification"
            description="Manage your creator verification"
            onPress={() => router.push("/creator-verification")}
          />
          <SettingRow
            icon="check-circle"
            title="Age verification"
            description="Manage your age verification status"
            onPress={() => router.push("/age-verification")}
            last
          />
        </Section>

        <Section title="PREFERENCES">
          <SettingRow
            icon="bell"
            title="Notifications"
            description="View your notifications and activity"
            onPress={() => router.push("/notifications")}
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
            <ActivityIndicator color={C.orangeLight} />
          ) : (
            <Feather
              name="log-out"
              size={19}
              color={C.orangeLight}
            />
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
  safeArea: {
    flex: 1,
    backgroundColor: C.background,
  },
  header: {
    minHeight: 70,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 19,
    borderBottomWidth: 1,
    borderBottomColor: "#17181B",
  },
  backButton: {
    width: 39,
    height: 39,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.surfaceLight,
  },
  headerText: {
    flex: 1,
    marginLeft: 13,
  },
  headerTitle: {
    color: C.white,
    fontSize: 21,
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  headerSubtitle: {
    color: C.muted,
    fontSize: 11,
    marginTop: 3,
  },
  headerMark: {
    width: 39,
    height: 39,
    borderRadius: 13,
    backgroundColor: "#281B12",
    alignItems: "center",
    justifyContent: "center",
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 17,
    paddingTop: 19,
    paddingBottom: 35,
  },
  accountCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: C.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#30251D",
    padding: 15,
    marginBottom: 27,
  },
  avatar: {
    width: 57,
    height: 57,
    borderRadius: 29,
    backgroundColor: "#302013",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#68401F",
    overflow: "visible",
  },
  avatarImage: {
    width: 55,
    height: 55,
    borderRadius: 28,
  },
  avatarEdit: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: C.orangeLight,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: C.surface,
  },
  accountInfo: {
    flex: 1,
    marginLeft: 13,
    minWidth: 0,
  },
  accountName: {
    color: C.white,
    fontSize: 15,
    fontWeight: "800",
  },
  accountUsername: {
    color: C.orangeLight,
    fontSize: 11,
    marginTop: 3,
  },
  accountEmail: {
    color: C.muted,
    fontSize: 11,
    marginTop: 4,
  },
  editProfile: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    marginLeft: 7,
  },
  editProfileText: {
    color: C.orangeLight,
    fontSize: 12,
    fontWeight: "700",
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    color: "#96969D",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.5,
    marginBottom: 10,
    marginLeft: 3,
  },
  sectionCard: {
    backgroundColor: C.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 13,
  },
  settingRow: {
    minHeight: 73,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: "#25262A",
    paddingVertical: 11,
  },
  settingRowLast: {
    borderBottomWidth: 0,
  },
  rowIcon: {
    width: 39,
    height: 39,
    borderRadius: 12,
    backgroundColor: "#292017",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  rowContent: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    color: C.text,
    fontSize: 13,
    fontWeight: "700",
  },
  rowDescription: {
    color: C.muted,
    fontSize: 10,
    marginTop: 5,
  },
  pressed: {
    opacity: 0.68,
  },
  logoutButton: {
    minHeight: 54,
    borderRadius: 15,
    backgroundColor: "#21180F",
    borderWidth: 1,
    borderColor: "#53341D",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    marginTop: 2,
  },
  logoutText: {
    color: C.orangeLight,
    fontSize: 14,
    fontWeight: "800",
  },
  disabled: {
    opacity: 0.6,
  },
  footer: {
    alignItems: "center",
    paddingTop: 29,
    paddingBottom: 12,
  },
  footerBrand: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  footerDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: C.orangeLight,
  },
  footerName: {
    color: "#D9D9DC",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 2,
  },
  footerVersion: {
    color: "#77777F",
    fontSize: 10,
    marginTop: 8,
  },
  footerCopyright: {
    color: "#5F6067",
    fontSize: 10,
    marginTop: 5,
  },
});
