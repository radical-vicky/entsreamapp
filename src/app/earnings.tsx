import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { supabase } from "../lib/supabase";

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
};

type Reward = {
  id: string;
  amount: number;
  currency: string;
  description: string;
  created_at: string;
  session_id: string | null;
};

export default function EarningsScreen() {
  const router = useRouter();
  const [balance, setBalance] = useState(0);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [endedSessions, setEndedSessions] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadEarnings = useCallback(async () => {
    try {
      setError("");
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) {
        router.replace("/welcome");
        return;
      }

      const [walletResult, rewardsResult, sessionsResult] = await Promise.all([
        supabase
          .from("creator_wallets")
          .select("balance")
          .eq("creator_id", auth.user.id)
          .maybeSingle(),
        supabase
          .from("creator_wallet_transactions")
          .select("id, amount, currency, description, created_at, session_id")
          .eq("creator_id", auth.user.id)
          .eq("transaction_type", "live_reward")
          .order("created_at", { ascending: false })
          .limit(100),
        supabase
          .from("live_sessions")
          .select("id", { count: "exact", head: true })
          .eq("creator_id", auth.user.id)
          .eq("status", "ended"),
      ]);

      if (walletResult.error) throw walletResult.error;
      if (rewardsResult.error) throw rewardsResult.error;
      if (sessionsResult.error) throw sessionsResult.error;

      setBalance(Number(walletResult.data?.balance || 0));
      setRewards((rewardsResult.data || []) as Reward[]);
      setEndedSessions(sessionsResult.count || 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load earnings.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      loadEarnings();
    }, [loadEarnings])
  );

  const totalRewards = rewards.reduce(
    (sum, reward) => sum + Number(reward.amount || 0),
    0
  );

  const money = (amount: number) =>
    `KSh ${Number(amount || 0).toLocaleString("en-KE", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    })}`;

  const renderReward = ({ item }: { item: Reward }) => (
    <View style={styles.rewardRow}>
      <View style={styles.rewardIcon}>
        <Feather name="gift" size={18} color={C.gold} />
      </View>
      <View style={styles.rewardInfo}>
        <Text style={styles.rewardTitle}>Qualifying live reward</Text>
        <Text style={styles.rewardDate}>
          {new Date(item.created_at).toLocaleString()}
        </Text>
        <Text style={styles.rewardDescription} numberOfLines={2}>
          {item.description}
        </Text>
      </View>
      <Text style={styles.rewardAmount}>+{money(Number(item.amount))}</Text>
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <StatusBar barStyle="light-content" />

      <View style={styles.header}>
        <Pressable style={styles.backButton} onPress={() => router.back()}>
          <Feather name="arrow-left" size={20} color={C.white} />
        </Pressable>
        <View style={styles.headerText}>
          <Text style={styles.heading}>Creator earnings</Text>
          <Text style={styles.subtitle}>Rewards from your live sessions</Text>
        </View>
        <View style={styles.headerIcon}>
          <Feather name="trending-up" size={19} color={C.orange} />
        </View>
      </View>

      <FlatList
        data={rewards}
        keyExtractor={(item) => item.id}
        renderItem={renderReward}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await loadEarnings();
            }}
            tintColor={C.orange}
            colors={[C.orange]}
          />
        }
        ListHeaderComponent={
          <>
            <View style={styles.heroCard}>
              <Text style={styles.heroLabel}>TOTAL CREATOR REWARDS</Text>
              {loading ? (
                <ActivityIndicator color={C.white} style={{ marginVertical: 15 }} />
              ) : (
                <Text style={styles.heroAmount}>{money(totalRewards)}</Text>
              )}
              <View style={styles.heroFooter}>
                <View style={styles.heroDot} />
                <Text style={styles.heroCaption}>Recorded reward credits</Text>
              </View>
            </View>

            <View style={styles.statsRow}>
              <View style={styles.statCard}>
                <Text style={styles.statLabel}>WALLET BALANCE</Text>
                <Text style={styles.statValue}>{money(balance)}</Text>
              </View>
              <View style={styles.statCard}>
                <Text style={styles.statLabel}>REWARDS EARNED</Text>
                <Text style={styles.statValue}>{rewards.length}</Text>
              </View>
              <View style={styles.statCard}>
                <Text style={styles.statLabel}>ENDED LIVES</Text>
                <Text style={styles.statValue}>{endedSessions}</Text>
              </View>
            </View>

            <View style={styles.ruleCard}>
              <View style={styles.ruleIcon}>
                <Feather name="award" size={20} color={C.gold} />
              </View>
              <View style={styles.ruleInfo}>
                <Text style={styles.ruleTitle}>EntStream creator reward</Text>
                <Text style={styles.ruleText}>
                  Earn KSh 300 when a live session reaches at least 50 unique viewers. The reward is credited when you end the session.
                </Text>
              </View>
            </View>

            <View style={styles.sectionHeader}>
              <View>
                <Text style={styles.sectionTitle}>Reward history</Text>
                <Text style={styles.sectionSubtitle}>
                  Completed qualifying sessions
                </Text>
              </View>
              <Pressable onPress={() => router.push("/wallet")}>
                <Text style={styles.walletLink}>Open wallet</Text>
              </Pressable>
            </View>

            {error ? (
              <View style={styles.errorBox}>
                <Feather name="alert-circle" size={16} color={C.orange} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}
          </>
        }
        ListEmptyComponent={
          loading ? null : (
            <View style={styles.empty}>
              <Feather name="award" size={29} color={C.orange} />
              <Text style={styles.emptyTitle}>No rewards recorded yet</Text>
              <Text style={styles.emptyText}>
                Your KSh 300 qualifying-live rewards will appear here after eligible sessions end.
              </Text>
            </View>
          )
        }
        ListFooterComponent={<View style={{ height: 30 }} />}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: {
    paddingHorizontal: 17,
    paddingTop: 13,
    paddingBottom: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: C.panel2,
    alignItems: "center",
    justifyContent: "center",
  },
  headerText: { flex: 1 },
  heading: { color: C.white, fontSize: 19, fontWeight: "900" },
  subtitle: { color: C.muted, fontSize: 9, marginTop: 4 },
  headerIcon: {
    width: 41,
    height: 41,
    borderRadius: 13,
    backgroundColor: "#302216",
    alignItems: "center",
    justifyContent: "center",
  },
  list: { paddingHorizontal: 16, flexGrow: 1 },
  heroCard: {
    minHeight: 151,
    borderRadius: 18,
    padding: 18,
    backgroundColor: "#251A11",
    borderWidth: 1,
    borderColor: "#674322",
    justifyContent: "center",
  },
  heroLabel: { color: "#D4B18A", fontSize: 9, fontWeight: "900", letterSpacing: 1.4 },
  heroAmount: { color: C.white, fontSize: 32, fontWeight: "900", marginTop: 15 },
  heroFooter: { flexDirection: "row", alignItems: "center", gap: 7, marginTop: 12 },
  heroDot: { width: 6, height: 6, borderRadius: 4, backgroundColor: C.green },
  heroCaption: { color: "#D4B18A", fontSize: 9 },
  statsRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  statCard: {
    flex: 1,
    minHeight: 76,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    padding: 10,
    justifyContent: "center",
  },
  statLabel: { color: C.muted, fontSize: 7, fontWeight: "900", letterSpacing: 0.5 },
  statValue: { color: C.white, fontSize: 13, fontWeight: "900", marginTop: 8 },
  ruleCard: {
    marginTop: 13,
    padding: 13,
    borderRadius: 13,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 11,
  },
  ruleIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "#302216",
    alignItems: "center",
    justifyContent: "center",
  },
  ruleInfo: { flex: 1 },
  ruleTitle: { color: C.white, fontSize: 11, fontWeight: "900" },
  ruleText: { color: C.muted, fontSize: 9, lineHeight: 15, marginTop: 5 },
  sectionHeader: {
    marginTop: 25,
    marginBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: { color: C.white, fontSize: 15, fontWeight: "900" },
  sectionSubtitle: { color: C.muted, fontSize: 9, marginTop: 4 },
  walletLink: { color: C.orange, fontSize: 10, fontWeight: "900" },
  rewardRow: {
    minHeight: 75,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  rewardIcon: {
    width: 39,
    height: 39,
    borderRadius: 12,
    backgroundColor: "#302216",
    alignItems: "center",
    justifyContent: "center",
  },
  rewardInfo: { flex: 1 },
  rewardTitle: { color: C.white, fontSize: 11, fontWeight: "900" },
  rewardDate: { color: C.muted, fontSize: 8, marginTop: 4 },
  rewardDescription: { color: C.muted, fontSize: 8, marginTop: 4 },
  rewardAmount: { color: C.green, fontSize: 10, fontWeight: "900" },
  empty: { alignItems: "center", paddingHorizontal: 25, paddingVertical: 40 },
  emptyTitle: { color: C.white, fontSize: 14, fontWeight: "900", marginTop: 13 },
  emptyText: { color: C.muted, fontSize: 10, lineHeight: 16, textAlign: "center", marginTop: 7 },
  errorBox: {
    flexDirection: "row",
    gap: 8,
    padding: 11,
    backgroundColor: "#302016",
    borderRadius: 10,
    marginBottom: 10,
  },
  errorText: { color: "#F2B77E", fontSize: 10, flex: 1 },
});