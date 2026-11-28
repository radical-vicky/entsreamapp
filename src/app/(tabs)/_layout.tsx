import { useEffect, useState } from "react";
import { Tabs } from "expo-router";
import { View, StyleSheet, Platform } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../../lib/supabase";

// UNIFIED THEME
const C = {
  bg: "#08090B",
  primary: "#FF9626",
  inactive: "#92969F",
  border: "rgba(255,255,255,0.05)",
};

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    let mounted = true;

    const checkAdmin = async () => {
      const { data, error } = await supabase.auth.getUser();
      if (!mounted) return;
      setIsAdmin(!error && data.user?.app_metadata?.entstream_admin === true);
    };

    checkAdmin();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => {
      checkAdmin();
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const bottomInset = Platform.OS === "android" ? Math.max(insets.bottom, 12) : insets.bottom;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: C.bg,
          borderTopColor: C.border,
          borderTopWidth: 1,
          height: 58 + bottomInset,
          paddingBottom: bottomInset,
          paddingTop: 7,
        },
        tabBarItemStyle: { height: 50 },
        tabBarActiveTintColor: C.primary,
        tabBarInactiveTintColor: C.inactive,
        tabBarShowLabel: false,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          tabBarIcon: ({ color }) => <Feather name="home" size={24} color={color} />,
        }}
      />
      <Tabs.Screen
        name="search"
        options={{
          tabBarIcon: ({ color }) => <Feather name="search" size={24} color={color} />,
        }}
      />
      
      {/* CENTER + BUTTON */}
      <Tabs.Screen
        name="golive"
        options={{
          tabBarIcon: () => (
            <View style={styles.goLiveButton}>
              <Feather name="plus" size={26} color="#000" />
            </View>
          ),
        }}
        listeners={{
          tabPress: (e) => {
            e.preventDefault();
            const { router } = require('expo-router');
            router.push('/(tabs)/golive');
          },
        }}
      />

      <Tabs.Screen
        name="messages"
        options={{
          tabBarIcon: ({ color }) => <Feather name="message-circle" size={24} color={color} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          tabBarIcon: ({ color }) => <Feather name="user" size={24} color={color} />,
        }}
      />

      {/* ADMIN TAB (Only shows if logged in as admin) */}
      <Tabs.Screen
        name="admin"
        options={{
          href: isAdmin ? "/admin" : null,
          tabBarIcon: ({ color }) => <Feather name="shield" size={24} color={color} />,
        }}
        listeners={{
          tabPress: (e) => {
            e.preventDefault();
            if (isAdmin) {
              const { router } = require('expo-router');
              router.push('/admin');
            }
          },
        }}
      />
          <Tabs.Screen name="settings" options={{ href: null, tabBarStyle: { display: "none" } }} />
</Tabs>
  );
}

const styles = StyleSheet.create({
  goLiveButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: C.primary,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20, // Lifts the button up
    shadowColor: C.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 8, // Required for Android shadow
  },
});
