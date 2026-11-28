import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { supabase } from "../lib/supabase";

const C = {
  bg: "#08090B",
  panel: "#121316",
  panel2: "#191A1E",
  border: "#292A2F",
  text: "#F5F5F5",
  muted: "#92939A",
  orange: "#FF9626",
  green: "#35C98A",
};

type AdminUser = {
  id: string;
  email?: string;
  isAdmin: boolean;
};

export default function AdminHubScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;

    const checkAdmin = async () => {
      try {
        const { data, error: authError } = await supabase.auth.getUser();
        if (authError) throw authError;

        if (!data.user) {
          if (alive) {
            setError("Sign in to access administration.");
            setLoading(false);
          }
          return;
        }

        const isAdmin = data.user.app_metadata?.entstream_admin === true;

        if (alive) {
          setAdmin({
            id: data.user.id,
            email: data.user.email ?? undefined,
            isAdmin,
          });
          if (!isAdmin) setError("This account does not have administrator privileges.");
          setLoading(false);
        }
      } catch (e: any) {
        if (alive) {
          setError(e?.message ?? "Unable to check administrator access.");
          setLoading(false);
        }
      }
    };

    checkAdmin();
    return () => { alive = false; };
  }, []);

  const open = (path: string) => {
    router.push(path as any);
  };

  const tools = [
    {
      title: "Platform operations",
      description: "Monitor live sessions, viewer records, rewards, wallets and transactions.",
      icon: "activity" as const,
      route: "/admin-operations",
    },
    {
      title: "Creator verification",
      description: "Review creator applications and approve or reject requests.",
      icon: "user-check" as const,
      route: "/admin-verifications",
    },    {
      title: "Creator withdrawals",
      description: "Review payout requests and record completed payments.",
      icon: "credit-card" as const,
      route: "/admin-withdrawals",
    },
    {
      title: "Admin dashboard",
      description: "Open the existing EntStream administration dashboard.",
      icon: "grid" as const,
      route: "/admin",
    },
  ];

  return (
    <SafeAreaView style={s.safe} edges={["top", "bottom"]}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />
      <ScrollView contentContainerStyle={s.content}>
        <View style={s.header}>
          <View>
            <Text style={s.eyebrow}>ENTSTREAM CONTROL CENTER</Text>
            <Text style={s.heading}>Admin Hub</Text>
            <Text style={s.subheading}>Platform management and oversight</Text>
          </View>
          <View style={s.logo}>
            <Feather name="shield" size={23} color={C.orange} />
          </View>
        </View>

        {loading ? (
          <View style={s.state}>
            <ActivityIndicator color={C.orange} size="large" />
            <Text style={s.muted}>Checking administrator access...</Text>
          </View>
        ) : error ? (
          <View style={s.errorCard}>
            <Feather name="lock" size={24} color={C.orange} />
            <Text style={s.errorTitle}>Access restricted</Text>
            <Text style={s.muted}>{error}</Text>
            <TouchableOpacity
              style={s.retry}
              onPress={() => router.replace("/welcome" as any)}
            >
              <Text style={s.retryText}>Return to sign in</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={s.statusCard}>
              <View style={s.statusIcon}>
                <Feather name="check-circle" size={21} color={C.green} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.statusTitle}>Administrator access active</Text>
                <Text style={s.muted} numberOfLines={1}>
                  {admin?.email ?? admin?.id}
                </Text>
              </View>
              <View style={s.activePill}>
                <View style={s.dot} />
                <Text style={s.activeText}>ACTIVE</Text>
              </View>
            </View>

            <Text style={s.sectionTitle}>MANAGEMENT TOOLS</Text>

            {tools.map((tool) => (
              <TouchableOpacity
                key={tool.route}
                activeOpacity={0.8}
                style={s.tool}
                onPress={() => open(tool.route)}
              >
                <View style={s.toolIcon}>
                  <Feather name={tool.icon} size={21} color={C.orange} />
                </View>
                <View style={s.toolBody}>
                  <Text style={s.toolTitle}>{tool.title}</Text>
                  <Text style={s.toolDescription}>{tool.description}</Text>
                </View>
                <Feather name="chevron-right" size={20} color={C.muted} />
              </TouchableOpacity>
            ))}

            <View style={s.notice}>
              <Feather name="info" size={17} color={C.orange} />
              <Text style={s.noticeText}>
                Administrative actions are checked again by secure server functions.
                Access to this screen alone does not grant backend privileges.
              </Text>
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  content: { padding: 20, paddingBottom: 40 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 26 },
  eyebrow: { color: C.orange, fontSize: 10, fontWeight: "900", letterSpacing: 2 },
  heading: { color: C.text, fontSize: 30, fontWeight: "900", marginTop: 7 },
  subheading: { color: C.muted, fontSize: 13, marginTop: 5 },
  logo: { width: 49, height: 49, borderRadius: 16, backgroundColor: "#21170F", borderWidth: 1, borderColor: "#5A3820", alignItems: "center", justifyContent: "center" },
  state: { padding: 35, alignItems: "center", gap: 14 },
  muted: { color: C.muted, fontSize: 12, lineHeight: 18 },
  errorCard: { backgroundColor: C.panel, borderWidth: 1, borderColor: C.border, borderRadius: 18, padding: 22, alignItems: "center", gap: 12 },
  errorTitle: { color: C.text, fontSize: 18, fontWeight: "800" },
  retry: { backgroundColor: C.orange, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 12, marginTop: 5 },
  retryText: { color: "#17100A", fontWeight: "900" },
  statusCard: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.panel, borderWidth: 1, borderColor: C.border, borderRadius: 17, padding: 15, marginBottom: 30 },
  statusIcon: { width: 40, height: 40, borderRadius: 13, backgroundColor: "#10251D", alignItems: "center", justifyContent: "center" },
  statusTitle: { color: C.text, fontSize: 13, fontWeight: "800", marginBottom: 4 },
  activePill: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "#10251D", borderRadius: 20, paddingHorizontal: 9, paddingVertical: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.green },
  activeText: { color: C.green, fontSize: 9, fontWeight: "900" },
  sectionTitle: { color: C.muted, fontSize: 10, fontWeight: "900", letterSpacing: 1.6, marginBottom: 12 },
  tool: { flexDirection: "row", alignItems: "center", backgroundColor: C.panel, borderWidth: 1, borderColor: C.border, borderRadius: 16, padding: 15, marginBottom: 11, gap: 13 },
  toolIcon: { width: 43, height: 43, borderRadius: 13, backgroundColor: "#24180F", alignItems: "center", justifyContent: "center" },
  toolBody: { flex: 1, gap: 5 },
  toolTitle: { color: C.text, fontSize: 14, fontWeight: "800" },
  toolDescription: { color: C.muted, fontSize: 11, lineHeight: 16 },
  notice: { flexDirection: "row", gap: 10, backgroundColor: "#17130F", borderWidth: 1, borderColor: "#49301B", borderRadius: 14, padding: 14, marginTop: 12 },
  noticeText: { color: "#B9A38D", fontSize: 11, lineHeight: 17, flex: 1 },
});

