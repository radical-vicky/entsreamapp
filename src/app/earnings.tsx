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
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { supabase } from "../lib/supabase";
import { COLORS, RADIUS, SCREEN, SPACING, TYPOGRAPHY } from "../theme";

type EarningsTransaction = {
  id: string;
  amount: number;
  currency: string;
  description: string;
  created_at: string;
  session_id: string | null;
};

export default function EarningsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [balance, setBalance] = useState(0);
  const [earnings, setEarnings] = useState<EarningsTransaction[]>([]);
  const [endedSessions, setEndedSessions] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadEarnings = useCallback(async () => {
    try {
      setError("");

      const { data: auth, error: authError } =
        await supabase.auth.getUser();

      if (authError) throw authError;

      if (!auth.user) {
        router.replace("/welcome");
        return;
      }

      const [walletResult, earningsResult, sessionsResult] =
        await Promise.all([
          supabase
            .from("creator_wallets")
            .select("balance")
            .eq("creator_id", auth.user.id)
            .maybeSingle(),

          supabase
            .from("creator_wallet_transactions")
            .select(
              "id, amount, currency, description, created_at, session_id"
            )
            .eq("creator_id", auth.user.id)
            .eq("transaction_type", "viewer_earnings")
            .order("created_at", { ascending: false })
            .limit(100),

          supabase
            .from("live_sessions")
            .select("id", { count: "exact", head: true })
            .eq("creator_id", auth.user.id)
            .eq("status", "ended"),
        ]);

      if (walletResult.error) throw walletResult.error;
      if (earningsResult.error) throw earningsResult.error;
      if (sessionsResult.error) throw sessionsResult.error;

      setBalance(Number(walletResult.data?.balance || 0));
      setEarnings((earningsResult.data || []) as EarningsTransaction[]);
      setEndedSessions(sessionsResult.count || 0);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load your earnings."
      );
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

  const totalEarnings = earnings.reduce(
    (sum, item) => sum + Number(item.amount || 0),
    0
  );

  const money = (amount: number) =>
    `KSh ${Number(amount || 0).toLocaleString("en-KE", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    })}`;

  const formatDate = (date: string) =>
    new Date(date).toLocaleString("en-KE", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

  const renderEarning = ({ item }: { item: EarningsTransaction }) => (
    <View style={styles.transactionRow}>
      <View style={styles.transactionIcon}>
        <Feather name="trending-up" size={17} color={COLORS.primary} />
      </View>

      <View style={styles.transactionInfo}>
        <Text style={styles.transactionTitle}>Viewer earnings</Text>
        <Text style={styles.transactionDate}>{formatDate(item.created_at)}</Text>
        {item.description ? (
          <Text style={styles.transactionDescription} numberOfLines={2}>
            {item.description}
          </Text>
        ) : null}
      </View>

      <Text style={styles.transactionAmount}>
        +{money(Number(item.amount || 0))}
      </Text>
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <StatusBar barStyle="light-content" />

      {/* HEADER (matches profile / settings) */}
      <View style={styles.header}>
        <Pressable
          style={styles.backBtn}
          onPress={() => router.back()}
          hitSlop={12}
        >
          <Feather name="arrow-left" size={24} color={COLORS.textPrimary} />
        </Pressable>

        <Text style={styles.headerTitle}>Earnings</Text>

        <View style={styles.headerSpacer} />
      </View>

      <FlatList
        data={earnings}
        keyExtractor={(item) => item.id}
        renderItem={renderEarning}
        contentContainerStyle={[
          styles.list,
          { paddingBottom: insets.bottom + 40 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await loadEarnings();
            }}
            tintColor={COLORS.primary}
            colors={[COLORS.primary]}
          />
        }
        ListHeaderComponent={
          <>
            {/* HERO CARD */}
            <View style={styles.heroCard}>
              <View style={styles.heroTop}>
                <View>
                  <Text style={styles.heroLabel}>TOTAL CREATOR EARNINGS</Text>
                  <Text style={styles.heroDescription}>
                    From paid viewer minutes
                  </Text>
                </View>

                <View style={styles.heroIcon}>
                  <Feather name="trending-up" size={19} color={COLORS.primary} />
                </View>
              </View>

              {loading ? (
                <ActivityIndicator color={COLORS.primary} style={styles.loader} />
              ) : (
                <Text style={styles.heroAmount}>{money(totalEarnings)}</Text>
              )}

              <View style={styles.heroFooter}>
                <View style={styles.statusDot} />
                <Text style={styles.heroCaption}>
                  Recorded viewer earnings
                </Text>
              </View>
            </View>

            {/* STATS ROW */}
            <View style={styles.statsRow}>
              <View style={styles.statCard}>
                <View style={styles.statIcon}>
                  <Feather name="briefcase" size={14} color={COLORS.primary} />
                </View>
                <Text style={styles.statLabel}>WALLET BALANCE</Text>
                {loading ? (
                  <ActivityIndicator
                    color={COLORS.primary}
                    size="small"
                    style={styles.statLoader}
                  />
                ) : (
                  <Text
                    style={styles.statValue}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
                    {money(balance)}
                  </Text>
                )}
              </View>

              <View style={styles.statCard}>
                <View style={styles.statIcon}>
                  <Feather name="activity" size={14} color={COLORS.primary} />
                </View>
                <Text style={styles.statLabel}>TRANSACTIONS</Text>
                <Text style={styles.statValue}>
                  {loading ? "—" : earnings.length}
                </Text>
              </View>

              <View style={styles.statCard}>
                <View style={styles.statIcon}>
                  <Feather name="video" size={14} color={COLORS.primary} />
                </View>
                <Text style={styles.statLabel}>ENDED LIVES</Text>
                <Text style={styles.statValue}>
                  {loading ? "—" : endedSessions}
                </Text>
              </View>
            </View>

            {/* SPLIT */}
            <View style={styles.splitCard}>
              <View style={styles.splitHeader}>
                <View style={styles.splitIcon}>
                  <Feather name="pie-chart" size={18} color={COLORS.primary} />
                </View>
                <View style={styles.splitHeading}>
                  <Text style={styles.splitTitle}>Revenue sharing</Text>
                  <Text style={styles.splitSubtitle}>
                    How paid viewer minutes generate earnings
                  </Text>
                </View>
              </View>

              <View style={styles.splitAmounts}>
                <View style={styles.splitAmountItem}>
                  <Text style={styles.splitPercentage}>80%</Text>
                  <Text style={styles.splitName}>YOUR SHARE</Text>
                  <Text style={styles.splitMoney}>KSh 0.80</Text>
                </View>

                <View style={styles.splitDivider} />

                <View style={styles.splitAmountItem}>
                  <Text style={styles.splitPercentageMuted}>20%</Text>
                  <Text style={styles.splitName}>PLATFORM</Text>
                  <Text style={styles.splitMoneyMuted}>KSh 0.20</Text>
                </View>
              </View>

              <View style={styles.splitBar}>
                <View style={styles.creatorBar} />
                <View style={styles.platformBar} />
              </View>

              <Text style={styles.splitFootnote}>
                Every paid viewer-minute generates KSh 1.00 in gross revenue.
                Your share is KSh 0.80. Free viewer minutes do not generate
                creator earnings.
              </Text>
            </View>

            {/* INFO */}
            <View style={styles.infoCard}>
              <View style={styles.infoIcon}>
                <Feather name="shield" size={18} color={COLORS.primary} />
              </View>
              <View style={styles.infoContent}>
                <Text style={styles.infoTitle}>Transparent earnings</Text>
                <Text style={styles.infoText}>
                  Earnings are calculated from actual paid viewer time. Your own
                  broadcasting minutes do not count as viewer earnings. Free
                  minutes are never included in the revenue calculation.
                </Text>
              </View>
            </View>

            {/* HISTORY HEADER */}
            <View style={styles.sectionHeader}>
              <View>
                <Text style={styles.sectionTitle}>Earnings history</Text>
                <Text style={styles.sectionSubtitle}>
                  Your latest paid viewer-minute credits
                </Text>
              </View>

              <Pressable
                style={styles.walletButton}
                onPress={() => router.push("/wallet")}
              >
                <Text style={styles.walletLink}>Wallet</Text>
                <Feather name="arrow-up-right" size={13} color={COLORS.primary} />
              </Pressable>
            </View>

            {error ? (
              <View style={styles.errorBox}>
                <Feather name="alert-circle" size={16} color={COLORS.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}
          </>
        }
        ListEmptyComponent={
          loading ? null : (
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <Feather name="trending-up" size={27} color={COLORS.primary} />
              </View>
              <Text style={styles.emptyTitle}>No earnings yet</Text>
              <Text style={styles.emptyText}>
                When viewers watch your live sessions using paid minutes, your
                80% share will appear here automatically.
              </Text>
            </View>
          )
        }
        ListFooterComponent={
          <View style={styles.footer}>
            <Text style={styles.footerText}>
              Earnings history displays your latest 100 transactions.
            </Text>
          </View>
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },

  // HEADER
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SCREEN.paddingX,
    paddingVertical: SPACING.md,
  },
  backBtn: { padding: 4, marginLeft: -4 },
  headerTitle: {
    ...TYPOGRAPHY.h2,
    fontSize: 22,
    color: COLORS.textPrimary,
    letterSpacing: -0.6,
  },
  headerSpacer: { width: 30 },

  list: {
    paddingHorizontal: SCREEN.paddingX,
    paddingTop: SPACING.sm,
    flexGrow: 1,
  },

  // HERO
  heroCard: {
    minHeight: 165,
    borderRadius: RADIUS.lg,
    padding: SPACING.lg,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: "center",
  },
  heroTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  heroLabel: {
    color: COLORS.primary,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
  heroDescription: {
    color: COLORS.textTertiary,
    fontSize: 9,
    marginTop: 5,
  },
  heroIcon: {
    width: 37,
    height: 37,
    borderRadius: RADIUS.md,
    backgroundColor: `${COLORS.primary}18`,
    borderWidth: 1,
    borderColor: `${COLORS.primary}38`,
    alignItems: "center",
    justifyContent: "center",
  },
  heroAmount: {
    color: COLORS.textPrimary,
    fontSize: 32,
    fontWeight: "800",
    letterSpacing: -0.8,
    marginTop: SPACING.md,
  },
  loader: {
    marginVertical: SPACING.md,
    alignSelf: "flex-start",
  },
  heroFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginTop: SPACING.sm,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 4,
    backgroundColor: COLORS.success || "#35C98A",
  },
  heroCaption: {
    color: COLORS.textTertiary,
    fontSize: 9,
  },

  // STATS
  statsRow: {
    flexDirection: "row",
    gap: SPACING.xs,
    marginTop: SPACING.sm,
  },
  statCard: {
    flex: 1,
    minWidth: 0,
    minHeight: 105,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    padding: SPACING.sm,
    justifyContent: "center",
  },
  statIcon: {
    width: 27,
    height: 27,
    borderRadius: RADIUS.sm,
    backgroundColor: `${COLORS.primary}18`,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: SPACING.sm,
  },
  statLabel: {
    color: COLORS.textTertiary,
    fontSize: 7,
    fontWeight: "800",
    letterSpacing: 0.35,
  },
  statValue: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: "800",
    marginTop: 7,
  },
  statLoader: {
    alignSelf: "flex-start",
    marginTop: SPACING.xs,
  },

  // SPLIT
  splitCard: {
    marginTop: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  splitHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  splitIcon: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.md,
    backgroundColor: `${COLORS.primary}18`,
    alignItems: "center",
    justifyContent: "center",
  },
  splitHeading: { flex: 1 },
  splitTitle: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: "800",
  },
  splitSubtitle: {
    color: COLORS.textTertiary,
    fontSize: 9,
    marginTop: 4,
  },
  splitAmounts: {
    flexDirection: "row",
    marginTop: SPACING.lg,
    marginBottom: SPACING.md,
  },
  splitAmountItem: { flex: 1 },
  splitPercentage: {
    color: COLORS.primary,
    fontSize: 24,
    fontWeight: "800",
  },
  splitPercentageMuted: {
    color: COLORS.textSecondary,
    fontSize: 24,
    fontWeight: "800",
  },
  splitName: {
    color: COLORS.textTertiary,
    fontSize: 8,
    fontWeight: "800",
    letterSpacing: 0.7,
    marginTop: 4,
  },
  splitMoney: {
    color: COLORS.primary,
    fontSize: 11,
    fontWeight: "700",
    marginTop: 5,
  },
  splitMoneyMuted: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: "700",
    marginTop: 5,
  },
  splitDivider: {
    width: 1,
    backgroundColor: COLORS.border,
    marginHorizontal: SPACING.md,
  },
  splitBar: {
    height: 6,
    borderRadius: 5,
    overflow: "hidden",
    flexDirection: "row",
    backgroundColor: COLORS.background,
  },
  creatorBar: { flex: 4, backgroundColor: COLORS.primary },
  platformBar: { flex: 1, backgroundColor: COLORS.textTertiary },
  splitFootnote: {
    color: COLORS.textTertiary,
    fontSize: 9,
    lineHeight: 15,
    marginTop: SPACING.sm,
  },

  // INFO
  infoCard: {
    marginTop: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACING.sm,
  },
  infoIcon: {
    width: 35,
    height: 35,
    borderRadius: RADIUS.md,
    backgroundColor: `${COLORS.primary}18`,
    alignItems: "center",
    justifyContent: "center",
  },
  infoContent: { flex: 1 },
  infoTitle: {
    color: COLORS.textPrimary,
    fontSize: 11,
    fontWeight: "800",
  },
  infoText: {
    color: COLORS.textTertiary,
    fontSize: 9,
    lineHeight: 15,
    marginTop: 5,
  },

  // SECTION HEADER
  sectionHeader: {
    marginTop: SPACING.xl,
    marginBottom: SPACING.sm,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: "800",
  },
  sectionSubtitle: {
    color: COLORS.textTertiary,
    fontSize: 9,
    marginTop: 4,
  },
  walletButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs + 1,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  walletLink: {
    color: COLORS.primary,
    fontSize: 10,
    fontWeight: "800",
  },

  // TRANSACTIONS
  transactionRow: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  transactionIcon: {
    width: 39,
    height: 39,
    borderRadius: RADIUS.md,
    backgroundColor: `${COLORS.primary}18`,
    borderWidth: 1,
    borderColor: `${COLORS.primary}38`,
    alignItems: "center",
    justifyContent: "center",
  },
  transactionInfo: { flex: 1, minWidth: 0 },
  transactionTitle: {
    color: COLORS.textPrimary,
    fontSize: 11,
    fontWeight: "800",
  },
  transactionDate: {
    color: COLORS.textTertiary,
    fontSize: 8,
    marginTop: 5,
  },
  transactionDescription: {
    color: COLORS.textTertiary,
    fontSize: 8,
    marginTop: 4,
  },
  transactionAmount: {
    color: COLORS.success || "#35C98A",
    fontSize: 10,
    fontWeight: "800",
  },

  // EMPTY
  empty: {
    alignItems: "center",
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.xxl,
  },
  emptyIcon: {
    width: 59,
    height: 59,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: "800",
    marginTop: SPACING.md,
  },
  emptyText: {
    color: COLORS.textTertiary,
    fontSize: 10,
    lineHeight: 16,
    textAlign: "center",
    marginTop: 7,
  },

  // ERROR
  errorBox: {
    flexDirection: "row",
    gap: SPACING.xs,
    padding: SPACING.sm,
    backgroundColor: "rgba(255,100,100,0.08)",
    borderWidth: 1,
    borderColor: "rgba(255,100,100,0.25)",
    borderRadius: RADIUS.md,
    marginBottom: SPACING.sm,
  },
  errorText: {
    color: COLORS.danger,
    fontSize: 10,
    flex: 1,
  },

  // FOOTER
  footer: {
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
    alignItems: "center",
  },
  footerText: {
    color: COLORS.textTertiary,
    fontSize: 8,
  },
});