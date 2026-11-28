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

type Transaction = {
  id: string;
  amount: number;
  currency: string;
  transaction_type: string;
  description: string;
  created_at: string;
};

export default function WalletScreen() {
  const router = useRouter();
  const [balance, setBalance] = useState(0);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadWallet = useCallback(async () => {
    try {
      setError("");
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) {
        router.replace("/welcome");
        return;
      }

      const [walletResult, transactionResult] = await Promise.all([
        supabase
          .from("creator_wallets")
          .select("balance, currency")
          .eq("creator_id", auth.user.id)
          .maybeSingle(),
        supabase
          .from("creator_wallet_transactions")
          .select("id, amount, currency, transaction_type, description, created_at")
          .eq("creator_id", auth.user.id)
          .order("created_at", { ascending: false })
          .limit(50),
      ]);

      if (walletResult.error) throw walletResult.error;
      if (transactionResult.error) throw transactionResult.error;

      setBalance(Number(walletResult.data?.balance || 0));
      setTransactions((transactionResult.data || []) as Transaction[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load wallet.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      loadWallet();
    }, [loadWallet])
  );

  const money = (amount: number) =>
    `KSh ${Number(amount || 0).toLocaleString("en-KE", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    })}`;

  const renderTransaction = ({ item }: { item: Transaction }) => {
    const isReward = item.transaction_type === "live_reward";
    const isWithdrawal = item.transaction_type === "withdrawal";

    return (
      <View style={styles.transaction}>
        <View style={[styles.transactionIcon, isReward && styles.rewardIcon]}>
          <Feather
            name={isWithdrawal ? "arrow-up-right" : isReward ? "gift" : "activity"}
            size={17}
            color={isReward ? C.gold : C.muted}
          />
        </View>
        <View style={styles.transactionInfo}>
          <Text style={styles.transactionTitle}>
            {isReward ? "Live session reward" : item.description}
          </Text>
          <Text style={styles.transactionDate}>
            {new Date(item.created_at).toLocaleString()}
          </Text>
        </View>
        <Text style={[
          styles.transactionAmount,
          item.amount > 0 ? styles.positive : styles.negative,
        ]}>
          {item.amount > 0 ? "+" : ""}{money(item.amount)}
        </Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <StatusBar barStyle="light-content" />

      <View style={styles.header}>
        <Pressable style={styles.backButton} onPress={() => router.back()}>
          <Feather name="arrow-left" size={20} color={C.white} />
        </Pressable>
        <View style={styles.headerText}>
          <Text style={styles.heading}>My wallet</Text>
          <Text style={styles.subtitle}>Your EntStream earnings</Text>
        </View>
        <View style={styles.headerIcon}>
          <Feather name="credit-card" size={19} color={C.orange} />
        </View>
      </View>

      <FlatList
        data={transactions}
        keyExtractor={(item) => item.id}
        renderItem={renderTransaction}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await loadWallet();
            }}
            tintColor={C.orange}
            colors={[C.orange]}
          />
        }
        ListHeaderComponent={
          <>
            <View style={styles.balanceCard}>
              <View style={styles.balanceTop}>
                <Text style={styles.balanceLabel}>AVAILABLE BALANCE</Text>
                <View style={styles.currencyBadge}>
                  <Text style={styles.currencyText}>KES</Text>
                </View>
              </View>
              {loading ? (
                <ActivityIndicator color={C.white} style={{ marginVertical: 16 }} />
              ) : (
                <Text style={styles.balance}>{money(balance)}</Text>
              )}
              <View style={styles.balanceBottom}>
                <View style={styles.balanceStatus}>
                  <View style={styles.greenDot} />
                  <Text style={styles.balanceStatusText}>Account wallet</Text>
                </View>
                <Feather name="shield" size={18} color={C.gold} />
              </View>
            </View>

            <View style={styles.quickActions}>
              <Pressable
                style={styles.action}
                onPress={() => router.push("/earnings")}
              >
                <View style={styles.actionIcon}>
                  <Feather name="trending-up" size={18} color={C.orange} />
                </View>
                <Text style={styles.actionText}>Earnings</Text>
              </Pressable>
              <View style={styles.actionDivider} />
              <Pressable
                style={styles.action}
                onPress={() => router.push("/settings")}
              >
                <View style={styles.actionIcon}>
                  <Feather name="help-circle" size={18} color={C.orange} />
                </View>
                <Text style={styles.actionText}>Help & support</Text>
              </Pressable>
            </View>

            <View style={styles.sectionHeader}>
              <View>
                <Text style={styles.sectionTitle}>Transactions</Text>
                <Text style={styles.sectionSubtitle}>
                  Your recorded wallet activity
                </Text>
              </View>
              <Text style={styles.count}>{transactions.length} RECORDS</Text>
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
              <Feather name="inbox" size={27} color={C.orange} />
              <Text style={styles.emptyTitle}>No transactions yet</Text>
              <Text style={styles.emptyText}>
                Qualifying creator rewards will appear here after a live session ends.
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
  heading: { color: C.white, fontSize: 20, fontWeight: "900" },
  subtitle: { color: C.muted, fontSize: 10, marginTop: 4 },
  headerIcon: {
    width: 41,
    height: 41,
    borderRadius: 13,
    backgroundColor: "#302216",
    alignItems: "center",
    justifyContent: "center",
  },
  list: { paddingHorizontal: 16, flexGrow: 1 },
  balanceCard: {
    padding: 19,
    minHeight: 170,
    borderRadius: 19,
    backgroundColor: "#251A11",
    borderWidth: 1,
    borderColor: "#674322",
  },
  balanceTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  balanceLabel: { color: "#D4B18A", fontSize: 9, fontWeight: "900", letterSpacing: 1.5 },
  currencyBadge: { paddingHorizontal: 9, paddingVertical: 5, backgroundColor: "#46301C", borderRadius: 7 },
  currencyText: { color: C.gold, fontSize: 9, fontWeight: "900" },
  balance: { color: C.white, fontSize: 31, fontWeight: "900", marginTop: 22 },
  balanceBottom: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 20,
  },
  balanceStatus: { flexDirection: "row", alignItems: "center", gap: 7 },
  greenDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.green },
  balanceStatusText: { color: "#D4B18A", fontSize: 9 },
  quickActions: {
    marginTop: 13,
    minHeight: 72,
    backgroundColor: C.panel,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    flexDirection: "row",
    alignItems: "center",
  },
  action: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  actionIcon: {
    width: 33,
    height: 33,
    borderRadius: 10,
    backgroundColor: "#302216",
    alignItems: "center",
    justifyContent: "center",
  },
  actionText: { color: C.white, fontSize: 10, fontWeight: "800" },
  actionDivider: { width: 1, height: 32, backgroundColor: C.border },
  sectionHeader: {
    marginTop: 25,
    marginBottom: 12,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  sectionTitle: { color: C.white, fontSize: 15, fontWeight: "900" },
  sectionSubtitle: { color: C.muted, fontSize: 9, marginTop: 4 },
  count: { color: C.muted, fontSize: 8, letterSpacing: 1 },
  transaction: {
    minHeight: 69,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  transactionIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: C.panel2,
    alignItems: "center",
    justifyContent: "center",
  },
  rewardIcon: { backgroundColor: "#302216" },
  transactionInfo: { flex: 1 },
  transactionTitle: { color: C.white, fontSize: 11, fontWeight: "800" },
  transactionDate: { color: C.muted, fontSize: 8, marginTop: 5 },
  transactionAmount: { fontSize: 10, fontWeight: "900" },
  positive: { color: C.green },
  negative: { color: C.orange },
  empty: { alignItems: "center", paddingHorizontal: 25, paddingVertical: 45 },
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