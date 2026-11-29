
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
  border: "#292D34",
  orange: "#FF9626",
  orangeLight: "#FFB15C",
  orangeMuted: "#8A572F",
  white: "#FFFFFF",
  muted: "#92969F",
  green: "#70C9A1",
  danger: "#D98C82",
};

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
      setEarnings(
        (earningsResult.data || []) as EarningsTransaction[]
      );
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

  const renderEarning = ({
    item,
  }: {
    item: EarningsTransaction;
  }) => (
    <View style={styles.transactionRow}>
      <View style={styles.transactionIcon}>
        <Feather
          name="trending-up"
          size={17}
          color={C.orange}
        />
      </View>

      <View style={styles.transactionInfo}>
        <Text style={styles.transactionTitle}>
          Viewer earnings
        </Text>

        <Text style={styles.transactionDate}>
          {formatDate(item.created_at)}
        </Text>

        {item.description ? (
          <Text
            style={styles.transactionDescription}
            numberOfLines={2}
          >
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

      <View style={styles.header}>
        <Pressable
          style={styles.backButton}
          onPress={() => router.back()}
        >
          <Feather
            name="arrow-left"
            size={20}
            color={C.white}
          />
        </Pressable>

        <View style={styles.headerText}>
          <Text style={styles.heading}>
            Creator earnings
          </Text>
          <Text style={styles.subtitle}>
            Earnings from your live audience
          </Text>
        </View>

        <View style={styles.headerIcon}>
          <Feather
            name="bar-chart-2"
            size={19}
            color={C.orange}
          />
        </View>
      </View>

      <FlatList
        data={earnings}
        keyExtractor={(item) => item.id}
        renderItem={renderEarning}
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
              <View style={styles.heroTop}>
                <View>
                  <Text style={styles.heroLabel}>
                    TOTAL CREATOR EARNINGS
                  </Text>
                  <Text style={styles.heroDescription}>
                    From paid viewer minutes
                  </Text>
                </View>

                <View style={styles.heroIcon}>
                  <Feather
                    name="trending-up"
                    size={19}
                    color={C.orangeLight}
                  />
                </View>
              </View>

              {loading ? (
                <ActivityIndicator
                  color={C.orange}
                  style={styles.loader}
                />
              ) : (
                <Text style={styles.heroAmount}>
                  {money(totalEarnings)}
                </Text>
              )}

              <View style={styles.heroFooter}>
                <View style={styles.statusDot} />
                <Text style={styles.heroCaption}>
                  Recorded viewer earnings
                </Text>
              </View>
            </View>

            <View style={styles.statsRow}>
              <View style={styles.statCard}>
                <View style={styles.statIcon}>
                  <Feather
                    name="briefcase"
                    size={14}
                    color={C.orange}
                  />
                </View>
                <Text style={styles.statLabel}>
                  WALLET BALANCE
                </Text>
                {loading ? (
                  <ActivityIndicator
                    color={C.orange}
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
                  <Feather
                    name="activity"
                    size={14}
                    color={C.orange}
                  />
                </View>
                <Text style={styles.statLabel}>
                  TRANSACTIONS
                </Text>
                <Text style={styles.statValue}>
                  {loading ? "—" : earnings.length}
                </Text>
              </View>

              <View style={styles.statCard}>
                <View style={styles.statIcon}>
                  <Feather
                    name="video"
                    size={14}
                    color={C.orange}
                  />
                </View>
                <Text style={styles.statLabel}>
                  ENDED LIVES
                </Text>
                <Text style={styles.statValue}>
                  {loading ? "—" : endedSessions}
                </Text>
              </View>
            </View>

            <View style={styles.splitCard}>
              <View style={styles.splitHeader}>
                <View style={styles.splitIcon}>
                  <Feather
                    name="pie-chart"
                    size={18}
                    color={C.orange}
                  />
                </View>

                <View style={styles.splitHeading}>
                  <Text style={styles.splitTitle}>
                    Revenue sharing
                  </Text>
                  <Text style={styles.splitSubtitle}>
                    How paid viewer minutes generate earnings
                  </Text>
                </View>
              </View>

              <View style={styles.splitAmounts}>
                <View style={styles.splitAmountItem}>
                  <Text style={styles.splitPercentage}>
                    80%
                  </Text>
                  <Text style={styles.splitName}>
                    YOUR SHARE
                  </Text>
                  <Text style={styles.splitMoney}>
                    KSh 0.80
                  </Text>
                </View>

                <View style={styles.splitDivider} />

                <View style={styles.splitAmountItem}>
                  <Text style={styles.splitPercentageMuted}>
                    20%
                  </Text>
                  <Text style={styles.splitName}>
                    PLATFORM
                  </Text>
                  <Text style={styles.splitMoneyMuted}>
                    KSh 0.20
                  </Text>
                </View>
              </View>

              <View style={styles.splitBar}>
                <View style={styles.creatorBar} />
                <View style={styles.platformBar} />
              </View>

              <Text style={styles.splitFootnote}>
                Every paid viewer-minute generates KSh 1.00
                in gross revenue. Your share is KSh 0.80.
                Free viewer minutes do not generate creator
                earnings.
              </Text>
            </View>

            <View style={styles.infoCard}>
              <View style={styles.infoIcon}>
                <Feather
                  name="shield"
                  size={18}
                  color={C.orange}
                />
              </View>

              <View style={styles.infoContent}>
                <Text style={styles.infoTitle}>
                  Transparent earnings
                </Text>
                <Text style={styles.infoText}>
                  Earnings are calculated from actual paid
                  viewer time. Your own broadcasting minutes
                  do not count as viewer earnings. Free
                  minutes are never included in the revenue
                  calculation.
                </Text>
              </View>
            </View>

            <View style={styles.sectionHeader}>
              <View>
                <Text style={styles.sectionTitle}>
                  Earnings history
                </Text>
                <Text style={styles.sectionSubtitle}>
                  Your latest paid viewer-minute credits
                </Text>
              </View>

              <Pressable
                style={styles.walletButton}
                onPress={() => router.push("/wallet")}
              >
                <Text style={styles.walletLink}>
                  Wallet
                </Text>
                <Feather
                  name="arrow-up-right"
                  size={13}
                  color={C.orange}
                />
              </Pressable>
            </View>

            {error ? (
              <View style={styles.errorBox}>
                <Feather
                  name="alert-circle"
                  size={16}
                  color={C.danger}
                />
                <Text style={styles.errorText}>
                  {error}
                </Text>
              </View>
            ) : null}
          </>
        }
        ListEmptyComponent={
          loading ? null : (
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <Feather
                  name="trending-up"
                  size={27}
                  color={C.orange}
                />
              </View>

              <Text style={styles.emptyTitle}>
                No earnings yet
              </Text>

              <Text style={styles.emptyText}>
                When viewers watch your live sessions using
                paid minutes, your 80% share will appear
                here automatically.
              </Text>
            </View>
          )
        }
        ListFooterComponent={
          <View style={styles.footer}>
            <Text style={styles.footerText}>
              Earnings history displays your latest 100
              transactions.
            </Text>
          </View>
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },

  header: {
    paddingHorizontal: 17,
    paddingTop: 12,
    paddingBottom: 17,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },

  backButton: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: C.panel2,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: "center",
    justifyContent: "center",
  },

  headerText: {
    flex: 1,
  },

  heading: {
    color: C.white,
    fontSize: 19,
    fontWeight: "800",
    letterSpacing: -0.4,
  },

  subtitle: {
    color: C.muted,
    fontSize: 10,
    marginTop: 4,
  },

  headerIcon: {
    width: 41,
    height: 41,
    borderRadius: 13,
    backgroundColor: C.panel2,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: "center",
    justifyContent: "center",
  },

  list: {
    paddingHorizontal: 16,
    paddingBottom: 20,
    flexGrow: 1,
  },

  heroCard: {
    minHeight: 165,
    borderRadius: 18,
    padding: 19,
    backgroundColor: "#17120E",
    borderWidth: 1,
    borderColor: "#49301E",
    justifyContent: "center",
  },

  heroTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },

  heroLabel: {
    color: C.orangeLight,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.2,
  },

  heroDescription: {
    color: C.muted,
    fontSize: 9,
    marginTop: 5,
  },

  heroIcon: {
    width: 37,
    height: 37,
    borderRadius: 12,
    backgroundColor: "#302115",
    borderWidth: 1,
    borderColor: "#604027",
    alignItems: "center",
    justifyContent: "center",
  },

  heroAmount: {
    color: C.white,
    fontSize: 32,
    fontWeight: "800",
    letterSpacing: -0.8,
    marginTop: 17,
  },

  loader: {
    marginVertical: 17,
    alignSelf: "flex-start",
  },

  heroFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginTop: 12,
  },

  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 4,
    backgroundColor: C.green,
  },

  heroCaption: {
    color: "#C49A73",
    fontSize: 9,
  },

  statsRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 11,
  },

  statCard: {
    flex: 1,
    minWidth: 0,
    minHeight: 105,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 13,
    padding: 10,
    justifyContent: "center",
  },

  statIcon: {
    width: 27,
    height: 27,
    borderRadius: 9,
    backgroundColor: "#302115",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },

  statLabel: {
    color: C.muted,
    fontSize: 7,
    fontWeight: "800",
    letterSpacing: 0.35,
  },

  statValue: {
    color: C.white,
    fontSize: 12,
    fontWeight: "800",
    marginTop: 7,
  },

  statLoader: {
    alignSelf: "flex-start",
    marginTop: 8,
  },

  splitCard: {
    marginTop: 13,
    padding: 15,
    borderRadius: 14,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
  },

  splitHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },

  splitIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "#302115",
    alignItems: "center",
    justifyContent: "center",
  },

  splitHeading: {
    flex: 1,
  },

  splitTitle: {
    color: C.white,
    fontSize: 12,
    fontWeight: "800",
  },

  splitSubtitle: {
    color: C.muted,
    fontSize: 9,
    marginTop: 4,
  },

  splitAmounts: {
    flexDirection: "row",
    marginTop: 19,
    marginBottom: 15,
  },

  splitAmountItem: {
    flex: 1,
  },

  splitPercentage: {
    color: C.orangeLight,
    fontSize: 24,
    fontWeight: "800",
  },

  splitPercentageMuted: {
    color: "#A4A09A",
    fontSize: 24,
    fontWeight: "800",
  },

  splitName: {
    color: C.muted,
    fontSize: 8,
    fontWeight: "800",
    letterSpacing: 0.7,
    marginTop: 4,
  },

  splitMoney: {
    color: C.orangeLight,
    fontSize: 11,
    fontWeight: "700",
    marginTop: 5,
  },

  splitMoneyMuted: {
    color: "#B6B1A7",
    fontSize: 11,
    fontWeight: "700",
    marginTop: 5,
  },

  splitDivider: {
    width: 1,
    backgroundColor: C.border,
    marginHorizontal: 15,
  },

  splitBar: {
    height: 6,
    borderRadius: 5,
    overflow: "hidden",
    flexDirection: "row",
    backgroundColor: C.panel2,
  },

  creatorBar: {
    flex: 4,
    backgroundColor: C.orange,
  },

  platformBar: {
    flex: 1,
    backgroundColor: "#77736C",
  },

  splitFootnote: {
    color: C.muted,
    fontSize: 9,
    lineHeight: 15,
    marginTop: 12,
  },

  infoCard: {
    marginTop: 11,
    padding: 13,
    borderRadius: 13,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 11,
  },

  infoIcon: {
    width: 35,
    height: 35,
    borderRadius: 11,
    backgroundColor: "#302115",
    alignItems: "center",
    justifyContent: "center",
  },

  infoContent: {
    flex: 1,
  },

  infoTitle: {
    color: C.white,
    fontSize: 11,
    fontWeight: "800",
  },

  infoText: {
    color: C.muted,
    fontSize: 9,
    lineHeight: 15,
    marginTop: 5,
  },

  sectionHeader: {
    marginTop: 25,
    marginBottom: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },

  sectionTitle: {
    color: C.white,
    fontSize: 15,
    fontWeight: "800",
  },

  sectionSubtitle: {
    color: C.muted,
    fontSize: 9,
    marginTop: 4,
  },

  walletButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 9,
    backgroundColor: C.panel2,
    borderWidth: 1,
    borderColor: C.border,
  },

  walletLink: {
    color: C.orangeLight,
    fontSize: 10,
    fontWeight: "800",
  },

  transactionRow: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },

  transactionIcon: {
    width: 39,
    height: 39,
    borderRadius: 12,
    backgroundColor: "#302115",
    borderWidth: 1,
    borderColor: "#49301E",
    alignItems: "center",
    justifyContent: "center",
  },

  transactionInfo: {
    flex: 1,
    minWidth: 0,
  },

  transactionTitle: {
    color: C.white,
    fontSize: 11,
    fontWeight: "800",
  },

  transactionDate: {
    color: C.muted,
    fontSize: 8,
    marginTop: 5,
  },

  transactionDescription: {
    color: "#777D87",
    fontSize: 8,
    marginTop: 4,
  },

  transactionAmount: {
    color: C.green,
    fontSize: 10,
    fontWeight: "800",
  },

  empty: {
    alignItems: "center",
    paddingHorizontal: 27,
    paddingVertical: 38,
  },

  emptyIcon: {
    width: 59,
    height: 59,
    borderRadius: 19,
    backgroundColor: C.panel2,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: "center",
    justifyContent: "center",
  },

  emptyTitle: {
    color: C.white,
    fontSize: 14,
    fontWeight: "800",
    marginTop: 13,
  },

  emptyText: {
    color: C.muted,
    fontSize: 10,
    lineHeight: 16,
    textAlign: "center",
    marginTop: 7,
  },

  errorBox: {
    flexDirection: "row",
    gap: 8,
    padding: 11,
    backgroundColor: "#241B1A",
    borderWidth: 1,
    borderColor: "#49302C",
    borderRadius: 10,
    marginBottom: 10,
  },

  errorText: {
    color: "#D9A39A",
    fontSize: 10,
    flex: 1,
  },

  footer: {
    paddingTop: 18,
    paddingBottom: 12,
    alignItems: "center",
  },

  footerText: {
    color: "#656A73",
    fontSize: 8,
  },
});
