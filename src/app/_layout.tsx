
import { registerGlobals } from "@livekit/react-native";
import { useEffect } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { AlertProvider } from "../lib/alert";
import { Platform, View, StyleSheet } from "react-native";

registerGlobals();

export default function RootLayout() {
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync("#000000");

    if (Platform.OS === "android") {
      try {
        const NavigationBar = require("expo-navigation-bar");

        if (NavigationBar.setBackgroundColorAsync) {
          void NavigationBar.setBackgroundColorAsync("#000000");
        }
      } catch (error) {
        // Navigation bar configuration is optional.
      }
    }
  }, []);

  return (
    <>
      <StatusBar style="light" />

      <View style={styles.root}>
        <AlertProvider>
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: "#121212" },
              animation: "slide_from_right",
            }}
          >
            <Stack.Screen name="index" />
            <Stack.Screen name="welcome" />
            <Stack.Screen name="login" />
            <Stack.Screen name="register" />
            <Stack.Screen name="age-verification" />

            <Stack.Screen
              name="(tabs)"
              options={{ animation: "fade" }}
            />

            <Stack.Screen
              name="stream/[id]"
              options={{
                animation: "slide_from_bottom",
                presentation: "fullScreenModal",
              }}
            />

            <Stack.Screen
              name="broadcast"
              options={{
                animation: "fade",
                presentation: "fullScreenModal",
              }}
            />

            <Stack.Screen
              name="edit-profile"
              options={{
                animation: "slide_from_bottom",
                presentation: "modal",
              }}
            />

            <Stack.Screen
              name="wallet"
              options={{ presentation: "modal" }}
            />

            <Stack.Screen
              name="earnings"
              options={{ presentation: "card" }}
            />

            <Stack.Screen
              name="admin"
              options={{ animation: "slide_from_right" }}
            />

            <Stack.Screen
              name="admin-hub"
              options={{ animation: "slide_from_right" }}
            />

            <Stack.Screen
              name="admin-operations"
              options={{ animation: "slide_from_right" }}
            />

            <Stack.Screen
              name="admin-verifications"
              options={{ animation: "slide_from_right" }}
            />

            <Stack.Screen
              name="admin-withdrawals"
              options={{ animation: "slide_from_right" }}
            />

            <Stack.Screen
              name="creator-verification"
              options={{ animation: "slide_from_right" }}
            />

            <Stack.Screen
              name="withdraw"
              options={{
                animation: "slide_from_bottom",
                presentation: "modal",
              }}
            />

            <Stack.Screen
              name="auth-callback"
              options={{ animation: "fade" }}
            />
          </Stack>
        </AlertProvider>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#000000",
  },
});
