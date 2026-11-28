import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { supabase } from "../lib/supabase";

const C = {
  bg: "#08090B",
  panel: "#111317",
  panel2: "#191C22",
  border: "#292D36",
  orange: "#FF9626",
  white: "#FFFFFF",
  muted: "#9298A3",
  green: "#35C98A",
  red: "#EF705F",
  yellow: "#E9B34C",
};

type Session = {
  id: string;
  creator_id: string;
  title: string;
  room_name: string;
  status: "live" | "ended";
  started_at: string;
  ended_at: string | null;
  unique_viewers: number;
};

type Wallet = {
  creator_id: string;
  balance: number;
  currency: string;
  updated_at: string;
};

type Transaction = {
  id: string;
  creator_id: string;
  session_id: string | null;
  amount: number;
  currency: string;
  transaction_type: string;
  description: string | null;
  created_at: string;
};

type DashboardData = {
  overview: {
    active_sessions: number;
    sessions_loaded: number;
    viewer_records_total: number;
    reward_transactions_total: number;
    wallet_balances_loaded: number;
    wallet_balance_total_loaded: number;
    recent_reward_amount_loaded: number;
    currency: string;
    generated_at: string;
  };
  sessions: Session[];
  wallets: Wallet[];
  transactions: Transaction[];
};

export default function AdminOperationsScreen() {
  const router = useRouter();

  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [section, setSection] = useState<"live" | "sessions" | "wallets" | "transactions">("live");

  const loadDashboard = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError || !user) {
        router.replace("/welcome");
        return;
      }

      if (user.app_metadata?.entstream_admin !== true) {
        router.replace("/");
        return;
      }

      const { data: result, error } = await supabase.functions.invoke(
        "admin-operations",
        { body: { action: "overview" } }
      );

      if (error) throw error;
      if (result?.error) throw new Error(result.error);

      setData(result as DashboardData);
    } catch (error) {
      console.error("Admin dashboard:", error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [router]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const money = (amount: number) =>
    `KSh ${Number(amount || 0).toLocaleString("en-KE", {
      maximumFractionDigits: 2,
    })}`;

  const shortId = (value: string) =>
    value ? `${value.slice(0, 8)}...${value.slice(-4)}` : "Unknown";

  const date = (value: string) => {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime())
      ? "Unknown date"
      : parsed.toLocaleString();
  };

  const sessions = data?.sessions ?? [];
  const wallets = data?.wallets ?? [];
  const transactions = data?.transactions ?? [];
  const liveSessions = sessions.filter(item => item.status === "live");

  const renderSession = ({ item }: { item: Session }) => (
    <View style={styles.itemCard}>
      <View style={styles.itemHeader}>
        <View style={styles.liveIndicator}>
          <View style={[
            styles.dot,
            { backgroundColor: item.status === "live" ? C.green : C.muted },
          ]} />
          <Text style={[
            styles.liveText,
            { color: item.status === "live" ? C.green : C.muted },
          ]}>
            {item.status.toUpperCase()}
          </Text>
        </View>
        <Text style={styles.itemDate}>{date(item.started_at)}</Text>
      </View>

      <Text style={styles.itemTitle}>{item.title}</Text>
      <Text style={styles.itemMeta}>Creator: {shortId(item.creator_id)}</Text>
      <Text style={styles.itemMeta}>Session: {shortId(item.id)}</Text>

      <View style={styles.viewerRow}>
        <Feather name="users" color={C.orange} size={17} />
        <Text style={styles.viewerCount}>
          {item.unique_viewers} recorded unique viewers
        </Text>
      </View>
    </View>
  );

  const renderWallet = ({ item }: { item: Wallet }) => (
    <View style={styles.itemCard}>
      <View style={styles.walletRow}>
        <View style={styles.walletIcon}>
          <Feather name="credit-card" color={C.orange} size={19} />
        </View>
        <View style={styles.walletInfo}>
          <Text style={styles.itemTitle}>{shortId(item.creator_id)}</Text>
          <Text style={styles.itemMeta}>Creator wallet</Text>
        </View>
        <Text style={styles.walletAmount}>{money(item.balance)}</Text>
      </View>
      <Text style={styles.itemDate}>Updated {date(item.updated_at)}</Text>
    </View>
  );

  const renderTransaction = ({ item }: { item: Transaction }) => (
    <View style={styles.itemCard}>
      <View style={styles.transactionRow}>
        <View style={[
          styles.transactionIcon,
          {
            backgroundColor: item.transaction_type === "live_reward"
              ? "#163025"
              : "#29231A",
          },
        ]}>
          <Feather
            name={item.transaction_type === "live_reward" ? "gift" : "activity"}
            size={18}
            color={item.transaction_type === "live_reward" ? C.green : C.orange}
          />
        </View>
        <View style={styles.transactionInfo}>
          <Text style={styles.itemTitle}>
            {item.transaction_type.replace(/_/g, " ").toUpperCase()}
          </Text>
          <Text style={styles.itemMeta}>
            Creator: {shortId(item.creator_id)}
          </Text>
          <Text style={styles.itemDate}>{date(item.created_at)}</Text>
        </View>
        <Text style={[
          styles.transactionAmount,
          { color: Number(item.amount) >= 0 ? C.green : C.red },
        ]}>
          {money(Number(item.amount))}
        </Text>
      </View>
      {item.description ? (
        <Text style={styles.itemMeta}>{item.description}</Text>
      ) : null}
    </View>
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.loadingScreen}>
        <ActivityIndicator size="large" color={C.orange} />
        <Text style={styles.loadingText}>Loading admin operations...</Text>
      </SafeAreaView>
    );
  }

  if (!data) {
    return (
      <SafeAreaView style={styles.loadingScreen}>
        <Feather name="alert-circle" color={C.yellow} size={30} />
        <Text style={styles.emptyTitle}>Dashboard unavailable</Text>
        <Text style={styles.loadingText}>
          Check that the admin-operations function is deployed and the
          database migrations have been applied.
        </Text>
        <TouchableOpacity
          style={styles.retryButton}
          onPress={() => loadDashboard()}
        >
          <Text style={styles.retryText}>Try again</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => router.back()}
        >
          <Feather name="arrow-left" size={20} color={C.white} />
        </TouchableOpacity>
        <View style={styles.headerInfo}>
          <Text style={styles.headerTitle}>Admin operations</Text>
          <Text style={styles.headerSubtitle}>Live platform monitoring</Text>
        </View>
        <TouchableOpacity
          style={styles.refreshButton}
          onPress={() => loadDashboard(true)}
          disabled={refreshing}
        >
          <Feather name="refresh-cw" color={C.orange} size={18} />
        </TouchableOpacity>
      </View>

      <FlatList
        key={section}
        data={
          section === "live" ? liveSessions :
          section === "sessions" ? sessions :
          section === "wallets" ? wallets : transactions
        }
        keyExtractor={(item: any, index) =>
          item.id ?? item.creator_id ?? String(index)
        }
        renderItem={
          section === "live" || section === "sessions"
            ? renderSession as any
            : section === "wallets"
              ? renderWallet as any
              : renderTransaction as any
        }
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadDashboard(true)}
            tintColor={C.orange}
            colors={[C.orange]}
          />
        }
        ListHeaderComponent={
          <View>
            <View style={styles.hero}>
              <Text style={styles.heroEyebrow}>PLATFORM OVERVIEW</Text>
              <Text style={styles.heroTitle}>EntStream control centre</Text>
              <Text style={styles.heroSubtitle}>
                Monitor broadcasting activity and creator finances.
              </Text>
            </View>

            <View style={styles.statsGrid}>
              <Metric
                icon="radio"
                label="ACTIVE LIVES"
                value={String(data.overview.active_sessions)}
                color={C.green}
              />
              <Metric
                icon="users"
                label="VIEWER RECORDS"
                value={Number(data.overview.viewer_records_total).toLocaleString()}
                color={C.orange}
              />
              <Metric
                icon="gift"
                label="REWARD CREDITS"
                value={String(data.overview.reward_transactions_total)}
                color={C.yellow}
              />
              <Metric
                icon="credit-card"
                label="WALLETS LOADED"
                value={String(data.overview.wallet_balances_loaded)}
                color={C.white}
              />
            </View>

            <View style={styles.moneyCard}>
              <Text style={styles.moneyLabel}>
                COMBINED BALANCES IN LOADED WALLETS
              </Text>
              <Text style={styles.moneyValue}>
                {money(data.overview.wallet_balance_total_loaded)}
              </Text>
              <Text style={styles.moneyNote}>
                This is the total of up to 100 wallet records returned.
              </Text>
              <View style={styles.moneyDivider} />
              <Text style={styles.moneyLabel}>
                REWARDS IN THE 100 MOST RECENT TRANSACTIONS
              </Text>
              <Text style={styles.moneySecondary}>
                {money(data.overview.recent_reward_amount_loaded)}
              </Text>
            </View>

            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Management</Text>
              <Text style={styles.sectionSubtitle}>Select a data view</Text>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.tabs}
            >
              {([
                ["live", "Live now", "radio"],
                ["sessions", "All sessions", "video"],
                ["wallets", "Wallets", "credit-card"],
                ["transactions", "Transactions", "list"],
              ] as const).map(([key, label, icon]) => (
                <TouchableOpacity
                  key={key}
                  style={[
                    styles.tab,
                    section === key && styles.tabActive,
                  ]}
                  onPress={() => setSection(key)}
                >
                  <Feather
                    name={icon}
                    size={14}
                    color={section === key ? C.orange : C.muted}
                  />
                  <Text style={[
                    styles.tabText,
                    section === key && styles.tabTextActive,
                  ]}>
                    {label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <Text style={styles.listHeading}>
              {section === "live" ? "Currently broadcasting" :
               section === "sessions" ? "Recent sessions" :
               section === "wallets" ? "Creator wallets" :
               "Recent wallet transactions"}
            </Text>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Feather name="inbox" size={31} color={C.muted} />
            <Text style={styles.emptyTitle}>Nothing to display</Text>
            <Text style={styles.emptyDescription}>
              Records will appear here when the platform has activity.
            </Text>
          </View>
        }
        ListFooterComponent={
          <Text style={styles.footerNote}>
            Last refreshed: {date(data.overview.generated_at)}{"\n"}
            Lists are limited to the latest 100 records. Viewer totals cover
            the recorded viewer entries in the database.
          </Text>
        }
      />
    </SafeAreaView>
  );
}

function Metric({
  icon,
  label,
  value,
  color,
}: {
  icon: keyof typeof Feather.glyphMap;
  label: string;
  value: string;
  color: string;
}) {
  return (
    <View style={styles.metric}>
      <Feather name={icon} size={17} color={color} />
      <Text style={[styles.metricValue, { color }]}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  loadingScreen: {
    flex: 1,
    backgroundColor: C.bg,
    alignItems: "center",
    justifyContent: "center",
    padding: 25,
  },
  loadingText: {
    color: C.muted,
    fontSize: 12,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 12,
  },
  emptyTitle: {
    color: C.white,
    fontSize: 16,
    fontWeight: "800",
    marginTop: 13,
  },
  retryButton: {
    backgroundColor: C.orange,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 11,
    marginTop: 18,
  },
  retryText: { color: "#111111", fontWeight: "900", fontSize: 12 },

  header: {
    minHeight: 64,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  backButton: {
    width: 39,
    height: 39,
    borderRadius: 12,
    backgroundColor: C.panel2,
    alignItems: "center",
    justifyContent: "center",
  },
  headerInfo: { flex: 1 },
  headerTitle: { color: C.white, fontSize: 16, fontWeight: "900" },
  headerSubtitle: { color: C.muted, fontSize: 10, marginTop: 3 },
  refreshButton: {
    width: 39,
    height: 39,
    borderRadius: 12,
    backgroundColor: C.panel2,
    alignItems: "center",
    justifyContent: "center",
  },

  listContent: { padding: 16, paddingBottom: 35 },
  hero: { paddingVertical: 12 },
  heroEyebrow: {
    color: C.orange,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.5,
  },
  heroTitle: {
    color: C.white,
    fontSize: 22,
    fontWeight: "900",
    marginTop: 7,
  },
  heroSubtitle: {
    color: C.muted,
    fontSize: 11,
    marginTop: 6,
    lineHeight: 17,
  },

  statsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 14,
  },
  metric: {
    width: "48%",
    flexGrow: 1,
    minHeight: 100,
    backgroundColor: C.panel,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    padding: 13,
  },
  metricValue: { fontSize: 23, fontWeight: "900", marginTop: 10 },
  metricLabel: {
    color: C.muted,
    fontSize: 8,
    fontWeight: "800",
    letterSpacing: 0.7,
    marginTop: 4,
  },

  moneyCard: {
    backgroundColor: "#211A13",
    borderWidth: 1,
    borderColor: "#594025",
    borderRadius: 16,
    padding: 16,
    marginTop: 13,
  },
  moneyLabel: {
    color: "#C5A37F",
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  moneyValue: {
    color: C.orange,
    fontSize: 25,
    fontWeight: "900",
    marginTop: 7,
  },
  moneyNote: { color: C.muted, fontSize: 9, marginTop: 5 },
  moneyDivider: {
    height: 1,
    backgroundColor: "#594025",
    marginVertical: 13,
  },
  moneySecondary: {
    color: C.white,
    fontSize: 17,
    fontWeight: "800",
    marginTop: 6,
  },

  sectionHeader: {
    marginTop: 24,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  sectionTitle: { color: C.white, fontSize: 14, fontWeight: "900" },
  sectionSubtitle: { color: C.muted, fontSize: 10 },
  tabs: { gap: 8, paddingVertical: 13 },
  tab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
  },
  tabActive: { backgroundColor: "#352313", borderColor: "#87501F" },
  tabText: { color: C.muted, fontSize: 10, fontWeight: "700" },
  tabTextActive: { color: C.orange },
  listHeading: {
    color: C.white,
    fontSize: 13,
    fontWeight: "900",
    marginBottom: 11,
  },

  itemCard: {
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
  },
  itemHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  liveIndicator: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  liveText: { fontSize: 9, fontWeight: "900" },
  itemDate: { color: C.muted, fontSize: 9 },
  itemTitle: {
    color: C.white,
    fontSize: 13,
    fontWeight: "800",
    marginTop: 9,
  },
  itemMeta: { color: C.muted, fontSize: 10, marginTop: 5 },
  viewerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: C.border,
    paddingTop: 11,
    marginTop: 12,
  },
  viewerCount: { color: C.orange, fontSize: 11, fontWeight: "800" },

  walletRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  walletIcon: {
    width: 39,
    height: 39,
    borderRadius: 12,
    backgroundColor: "#302315",
    alignItems: "center",
    justifyContent: "center",
  },
  walletInfo: { flex: 1 },
  walletAmount: { color: C.green, fontSize: 13, fontWeight: "900" },

  transactionRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  transactionIcon: {
    width: 39,
    height: 39,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  transactionInfo: { flex: 1 },
  transactionAmount: { fontSize: 12, fontWeight: "900" },

  emptyState: { alignItems: "center", paddingVertical: 35 },
  emptyDescription: {
    color: C.muted,
    fontSize: 11,
    textAlign: "center",
    marginTop: 7,
  },
  footerNote: {
    color: "#747B86",
    fontSize: 9,
    lineHeight: 15,
    textAlign: "center",
    marginTop: 17,
  },
});
