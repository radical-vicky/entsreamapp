
import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "@/lib/supabase";

const splashIcon = require("../../assets/images/splash-icon.png");

export default function AppEntryScreen() {
  const router = useRouter();
  const [error, setError] = useState("");

  const openApp = useCallback(async () => {
    setError("");

    try {
      const { data, error: sessionError } =
        await supabase.auth.getSession();

      if (sessionError) throw sessionError;

      const user = data.session?.user;

      if (!user) {
        router.replace("/welcome");
        return;
      }

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("age_verified")
        .eq("id", user.id)
        .maybeSingle();

      if (profileError) throw profileError;

      if (profile?.age_verified !== true) {
        router.replace("/age-verification");
        return;
      }

      router.replace("/(tabs)");
    } catch (e: any) {
      setError(
        e?.message || "We could not check your account. Please try again."
      );
    }
  }, [router]);

  useEffect(() => {
    openApp();
  }, [openApp]);

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#08090B" />

      <View style={styles.center}>
        <Image
          source={splashIcon}
          style={styles.splashIcon}
          resizeMode="contain"
          accessibilityLabel="EntStream"
        />

        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>

            <TouchableOpacity
              activeOpacity={0.8}
              onPress={openApp}
              style={styles.retryButton}
            >
              <Text style={styles.retryText}>TRY AGAIN</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.loading}>
            <ActivityIndicator color="#FF9626" size="small" />
            <Text style={styles.loadingText}>
              Preparing your experience
            </Text>
          </View>
        )}
      </View>

      <Text style={styles.footer}>YOUR WORLD. LIVE.</Text>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#08090B",
    alignItems: "center",
    justifyContent: "center",
    padding: 26,
  },
  center: {
    alignItems: "center",
    width: "100%",
  },
  splashIcon: {
    width: 150,
    height: 150,
    borderRadius: 30,
    overflow: "hidden",
    marginBottom: 20,
  },
  loading: {
    alignItems: "center",
    marginTop: 30,
    gap: 13,
  },
  loadingText: {
    color: "#92939A",
    fontSize: 12,
  },
  errorBox: {
    width: "100%",
    marginTop: 38,
    padding: 17,
    borderRadius: 14,
    backgroundColor: "#1B1712",
    borderWidth: 1,
    borderColor: "#57371F",
    alignItems: "center",
  },
  errorText: {
    color: "#E7D6C4",
    fontSize: 12,
    textAlign: "center",
    lineHeight: 19,
  },
  retryButton: {
    marginTop: 15,
    paddingHorizontal: 25,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: "#FF9626",
  },
  retryText: {
    color: "#17100A",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 1,
  },
  footer: {
    position: "absolute",
    bottom: 22,
    color: "#55555B",
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 2.5,
  },
});
