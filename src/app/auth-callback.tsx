import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "@/lib/supabase";

export default function AuthCallbackScreen() {
  const router = useRouter();
  const [message, setMessage] = useState("Checking your account...");

  useEffect(() => {
    let active = true;

    const continueToApp = async () => {
      try {
        const { data, error } = await supabase.auth.getSession();

        if (error) throw error;

        const user = data.session?.user;

        if (!user) {
          if (active) router.replace("/welcome");
          return;
        }

        setMessage("Preparing your EntStream account...");

        const { data: profile, error: profileError } = await supabase
          .from("profiles")
          .select("age_verified")
          .eq("id", user.id)
          .maybeSingle();

        if (profileError) throw profileError;

        if (!active) return;

        if (profile?.age_verified !== true) {
          router.replace("/age-verification");
          return;
        }

        router.replace("/(tabs)");
      } catch (error: any) {
        if (!active) return;

        setMessage(
          error?.message || "Unable to continue. Please try again."
        );
      }
    };

    continueToApp();

    return () => {
      active = false;
    };
  }, [router]);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.content}>
        <View style={styles.logo}>
          <Text style={styles.logoText}>E</Text>
        </View>

        <Text style={styles.brand}>
          ENT<Text style={styles.accent}>STREAM</Text>
        </Text>

        <ActivityIndicator
          color="#FF9626"
          size="large"
          style={styles.spinner}
        />

        <Text style={styles.message}>{message}</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#08090B",
    justifyContent: "center",
    alignItems: "center",
    padding: 28,
  },
  content: {
    alignItems: "center",
    width: "100%",
  },
  logo: {
    width: 66,
    height: 66,
    borderRadius: 20,
    backgroundColor: "#20150D",
    borderWidth: 1,
    borderColor: "#70451F",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 19,
  },
  logoText: {
    color: "#FF9626",
    fontSize: 39,
    fontWeight: "900",
  },
  brand: {
    color: "#FFFFFF",
    fontSize: 24,
    fontWeight: "900",
    letterSpacing: 2,
  },
  accent: {
    color: "#FF9626",
  },
  spinner: {
    marginTop: 48,
    marginBottom: 17,
  },
  message: {
    color: "#99999F",
    fontSize: 12,
    textAlign: "center",
  },
});