import { registerGlobals } from "@livekit/react-native";
import { useCallback, useEffect, useRef } from "react";
import {
  Stack,
  useNavigationContainerRef,
  useRootNavigationState,
} from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { AlertProvider } from "../lib/alert";
import { Platform, View, StyleSheet } from "react-native";
import { COLORS } from "../theme";

registerGlobals();

function NavigationDiagnostics() {
  const navigationRef = useNavigationContainerRef();
  const rootState = useRootNavigationState();

  const previousRouteRef = useRef<string | undefined>(undefined);
  const previousStateRef = useRef<string>("");
  const broadcastWasActiveRef = useRef(false);

  const inspectNavigation = useCallback(() => {
    if (!navigationRef.isReady()) return;

    const currentRoute = navigationRef.getCurrentRoute();
    const currentName = currentRoute?.name;
    const currentParams = currentRoute?.params;

    const currentState = JSON.stringify(
      navigationRef.getRootState()
    );

    if (currentState === previousStateRef.current) return;

    const previousRoute = previousRouteRef.current;

    console.log(
      "[EntStream Navigation] STATE CHANGED",
      {
        previousRoute: previousRoute ?? "unknown",
        currentRoute: currentName ?? "unknown",
        params: currentParams ?? {},
        timestamp: new Date().toISOString(),
      }
    );

    if (currentName === "broadcast") {
      broadcastWasActiveRef.current = true;

      console.log(
        "[EntStream Navigation] BROADCAST ROUTE ACTIVE",
        {
          timestamp: new Date().toISOString(),
        }
      );
    } else if (
      broadcastWasActiveRef.current &&
      previousRoute === "broadcast"
    ) {
      console.warn(
        "[EntStream Navigation] BROADCAST ROUTE LEFT",
        {
          previousRoute,
          currentRoute: currentName ?? "unknown",
          timestamp: new Date().toISOString(),
        }
      );

      broadcastWasActiveRef.current = false;
    }

    previousRouteRef.current = currentName;
    previousStateRef.current = currentState;
  }, [navigationRef]);

  useEffect(() => {
    if (!rootState?.key || !navigationRef.isReady()) return;

    console.log(
      "[EntStream Navigation] ROOT NAVIGATION READY"
    );

    inspectNavigation();

    const unsubscribe =
      navigationRef.addListener("state", inspectNavigation);

    return unsubscribe;
  }, [rootState?.key, navigationRef, inspectNavigation]);

  return null;
}

export default function RootLayout() {
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(COLORS.background);

    if (Platform.OS === "android") {
      try {
        const NavigationBar = require("expo-navigation-bar");

        if (NavigationBar.setBackgroundColorAsync) {
          void NavigationBar.setBackgroundColorAsync(COLORS.background);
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
              contentStyle: { backgroundColor: COLORS.background },
              animation: "slide_from_right",
            }}
          >
            <Stack.Screen name="index" />
            <Stack.Screen name="welcome" />
            <Stack.Screen name="login" />
            <Stack.Screen name="register" />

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

          <NavigationDiagnostics />
        </AlertProvider>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
});