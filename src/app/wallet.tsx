
import { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useAlert } from '../lib/alert';

const ORANGE = '#FF9626';
const ORANGE_LIGHT = '#FFB15C';
const ORANGE_MUTED = '#8A572F';
const BG = '#08090B';
const CARD = '#111317';
const MUTED = '#85878D';

type MinuteWallet = {
  freeSeconds: number;
  paidSeconds: number;
};

type MinuteTransaction = {
  id: string;
  transaction_type?: string;
  type?: string;
  description?: string;
  free_seconds_delta?: number;
  paid_seconds_delta?: number;
  seconds_delta?: number;
  amount_seconds?: number;
  created_at?: string;
};

const formatMinutes = (seconds: number) => {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);

  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes} min`;
};

const formatKES = (amount: number) =>
  `KSh ${Number(amount || 0).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatDate = (value?: string) => {
  if (!value) return 'Recently';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Recently';

  return date.toLocaleString([], {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const getWalletValues = (data: any): MinuteWallet => {
  const wallet = Array.isArray(data) ? data[0] : data;
  const source = wallet?.wallet ?? wallet ?? {};

  return {
    freeSeconds: Math.max(
      0,
      Number(
        source.free_seconds ??
        source.freeSeconds ??
        source.free_balance_seconds ??
        0
      )
    ),
    paidSeconds: Math.max(
      0,
      Number(
        source.paid_seconds ??
        source.paidSeconds ??
        source.paid_balance_seconds ??
        0
      )
    ),
  };
};

const getTransactionLabel = (transaction: MinuteTransaction) => {
  if (transaction.description?.trim()) {
    return transaction.description;
  }

  const type = (
    transaction.transaction_type ||
    transaction.type ||
    'wallet_activity'
  ).toLowerCase();

  const labels: Record<string, string> = {
    welcome_grant: 'Welcome minutes',
    signup_bonus: 'Welcome minutes',
    grant: 'Free minutes credited',
    purchase: 'Minutes purchased',
    minute_purchase: 'Minutes purchased',
    usage: 'Live session usage',
    live_usage: 'Live session usage',
    viewer_usage: 'Watching a live session',
    broadcaster_usage: 'Broadcasting usage',
    refund: 'Minutes refunded',
    adjustment: 'Wallet adjustment',
  };

  return labels[type] || type.replace(/_/g, ' ');
};

const getTransactionSeconds = (transaction: MinuteTransaction) => {
  if (typeof transaction.seconds_delta === 'number') {
    return transaction.seconds_delta;
  }

  if (typeof transaction.amount_seconds === 'number') {
    return transaction.amount_seconds;
  }

  return (
    Number(transaction.free_seconds_delta || 0) +
    Number(transaction.paid_seconds_delta || 0)
  );
};

export default function WalletScreen() {
  const router = useRouter();
  const { showAlert } = useAlert();

  const [wallet, setWallet] = useState<MinuteWallet>({
    freeSeconds: 0,
    paidSeconds: 0,
  });

  const [creatorEarnings, setCreatorEarnings] = useState(0);
  const [transactions, setTransactions] = useState<MinuteTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [walletError, setWalletError] = useState('');

  const totalSeconds = wallet.freeSeconds + wallet.paidSeconds;
  const totalMinutes = totalSeconds / 60;

  const loadWallet = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    setWalletError('');

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError || !user) {
        throw new Error('Your session has expired. Please sign in again.');
      }

      const [minuteResult, earningsResult, transactionResult] =
        await Promise.all([
          supabase.rpc('get_minute_wallet'),

          supabase
            .from('creator_wallets')
            .select('balance')
            .eq('creator_id', user.id)
            .maybeSingle(),

          supabase
            .from('minute_wallet_transactions')
            .select('*')
            .eq('user_id', user.id)
            .order('created_at', { ascending: false })
            .limit(10),
        ]);

      if (minuteResult.error) throw minuteResult.error;

      setWallet(getWalletValues(minuteResult.data));

      if (earningsResult.error) {
        console.warn(
          'Creator earnings could not be loaded:',
          earningsResult.error.message
        );
        setCreatorEarnings(0);
      } else {
        setCreatorEarnings(Number(earningsResult.data?.balance || 0));
      }

      if (transactionResult.error) {
        console.warn(
          'Minute transactions could not be loaded:',
          transactionResult.error.message
        );
        setTransactions([]);
      } else {
        setTransactions(
          (transactionResult.data || []) as MinuteTransaction[]
        );
      }
    } catch (error: any) {
      const message =
        error?.message ||
        error?.details ||
        'Unable to load your wallet. Please try again.';

      setWalletError(message);

      showAlert({
        type: 'error',
        title: 'Wallet unavailable',
        message,
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showAlert]);

  useEffect(() => {
    loadWallet();
  }, [loadWallet]);

  useFocusEffect(
    useCallback(() => {
      loadWallet(true);
    }, [loadWallet])
  );

  const handleAddMinutes = () => {
    showAlert({
      type: 'info',
      title: 'Minute purchases',
      message:
        'Minute purchases will become available when verified payment processing is enabled. Your wallet balance cannot be increased manually.',
    });
  };

  const handleEarnings = () => {
    router.push('/earnings');
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={ORANGE} />
          <Text style={styles.loadingText}>Loading your wallet...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.headerButton}
          accessibilityLabel="Go back"
        >
          <Feather name="arrow-left" size={20} color="#E8E8E8" />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>Wallet</Text>
          <Text style={styles.headerSubtitle}>Your balance and earnings</Text>
        </View>

        <TouchableOpacity
          onPress={() => loadWallet(true)}
          style={styles.headerButton}
          accessibilityLabel="Refresh wallet"
        >
          <Feather name="refresh-cw" size={17} color={ORANGE} />
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadWallet(true)}
            tintColor={ORANGE}
            colors={[ORANGE]}
          />
        }
      >
        {walletError ? (
          <TouchableOpacity
            style={styles.errorCard}
            onPress={() => loadWallet(true)}
            activeOpacity={0.8}
          >
            <Feather name="alert-circle" size={17} color={ORANGE_LIGHT} />
            <View style={{ flex: 1 }}>
              <Text style={styles.errorTitle}>Wallet could not refresh</Text>
              <Text style={styles.errorText}>{walletError}</Text>
              <Text style={styles.errorRetry}>Tap to try again</Text>
            </View>
          </TouchableOpacity>
        ) : null}

        <View style={styles.balanceCard}>
          <View style={styles.balanceTop}>
            <View>
              <View style={styles.eyebrowRow}>
                <View style={styles.eyebrowDot} />
                <Text style={styles.eyebrow}>AVAILABLE MINUTES</Text>
              </View>
              <Text style={styles.balanceCaption}>
                Shared watching and broadcasting balance
              </Text>
            </View>

            <View style={styles.clockIcon}>
              <Feather name="clock" size={20} color={ORANGE} />
            </View>
          </View>

          <View style={styles.balanceValueRow}>
            <Text style={styles.balanceValue}>
              {Math.floor(totalMinutes).toLocaleString('en-KE')}
            </Text>
            <Text style={styles.balanceUnit}>MINUTES</Text>
          </View>

          <Text style={styles.balanceExact}>
            {formatMinutes(totalSeconds)} remaining
          </Text>

          <View style={styles.balanceDivider} />

          <View style={styles.breakdown}>
            <View style={styles.breakdownItem}>
              <View style={styles.breakdownHeading}>
                <View style={styles.freeIndicator} />
                <Text style={styles.breakdownLabel}>FREE BALANCE</Text>
              </View>
              <Text style={styles.breakdownValue}>
                {formatMinutes(wallet.freeSeconds)}
              </Text>
            </View>

            <View style={styles.breakdownSeparator} />

            <View style={styles.breakdownItem}>
              <View style={styles.breakdownHeading}>
                <View style={styles.paidIndicator} />
                <Text style={styles.breakdownLabel}>PAID BALANCE</Text>
              </View>
              <Text style={styles.breakdownValue}>
                {formatMinutes(wallet.paidSeconds)}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.usageNote}>
          <Feather name="info" size={16} color={ORANGE_LIGHT} />
          <Text style={styles.usageText}>
            Your minutes work across both watching and broadcasting. Free
            minutes are consumed before paid minutes.
          </Text>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>MINUTE WALLET</Text>
          <Text style={styles.sectionHint}>TIME CREDIT</Text>
        </View>

        <TouchableOpacity
          style={styles.purchaseCard}
          onPress={handleAddMinutes}
          activeOpacity={0.75}
        >
          <View style={styles.purchaseIcon}>
            <Feather name="plus" size={19} color={ORANGE} />
          </View>

          <View style={styles.purchaseContent}>
            <Text style={styles.purchaseTitle}>Get more minutes</Text>
            <Text style={styles.purchaseSubtitle}>
              Add time to your shared wallet
            </Text>
          </View>

          <Feather name="chevron-right" size={19} color="#666970" />
        </TouchableOpacity>

        <View style={[styles.sectionHeader, { marginTop: 27 }]}>
          <Text style={styles.sectionTitle}>CREATOR EARNINGS</Text>
          <TouchableOpacity onPress={handleEarnings}>
            <Text style={styles.sectionAction}>VIEW DETAILS</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={styles.earningsCard}
          onPress={handleEarnings}
          activeOpacity={0.8}
        >
          <View style={styles.earningsHeader}>
            <View style={styles.earningsIcon}>
              <Feather name="trending-up" size={18} color={ORANGE} />
            </View>
            <Text style={styles.earningsLabel}>AVAILABLE TO YOU</Text>
            <View style={styles.earningsSpacer} />
            <Feather name="arrow-up-right" size={17} color="#777A80" />
          </View>

          <Text style={styles.earningsAmount}>
            {formatKES(creatorEarnings)}
          </Text>

          <Text style={styles.earningsDescription}>
            Earnings from paid viewer minutes
          </Text>

          <View style={styles.earningsDivider} />

          <View style={styles.earningsBottom}>
            <Text style={styles.minimumText}>Minimum withdrawal</Text>
            <Text style={styles.minimumAmount}>KSh 100</Text>
          </View>
        </TouchableOpacity>

        <View style={styles.revenueCard}>
          <Text style={styles.revenueTitle}>YOUR CREATOR SHARE</Text>

          <View style={styles.revenueBar}>
            <View style={styles.creatorBar} />
            <View style={styles.platformBar} />
          </View>

          <View style={styles.revenueLegend}>
            <View style={styles.revenueLegendItem}>
              <View style={styles.creatorLegendDot} />
              <View>
                <Text style={styles.revenuePercent}>80%</Text>
                <Text style={styles.revenueLabel}>Creator</Text>
              </View>
            </View>

            <View style={styles.revenueLegendItem}>
              <View style={styles.platformLegendDot} />
              <View>
                <Text style={styles.revenuePercent}>20%</Text>
                <Text style={styles.revenueLabel}>Platform</Text>
              </View>
            </View>
          </View>

          <Text style={styles.revenueNote}>
            Every paid viewer-minute generates KSh 1.00 gross. You receive
            KSh 0.80; EntStream receives KSh 0.20.
          </Text>
        </View>

        <View style={[styles.sectionHeader, { marginTop: 28 }]}>
          <Text style={styles.sectionTitle}>RECENT ACTIVITY</Text>
          <Text style={styles.sectionHint}>
            {transactions.length} TRANSACTIONS
          </Text>
        </View>

        {transactions.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIcon}>
              <Feather name="clock" size={20} color="#85878D" />
            </View>
            <Text style={styles.emptyTitle}>Nothing here yet</Text>
            <Text style={styles.emptyText}>
              Your minute grants, purchases, refunds and live usage will
              appear here.
            </Text>
          </View>
        ) : (
          <View style={styles.transactionList}>
            {transactions.map((transaction) => {
              const seconds = getTransactionSeconds(transaction);
              const isCredit = seconds > 0;

              return (
                <View key={transaction.id} style={styles.transactionRow}>
                  <View
                    style={[
                      styles.transactionIcon,
                      isCredit
                        ? styles.transactionCredit
                        : styles.transactionDebit,
                    ]}
                  >
                    <Feather
                      name={isCredit ? 'plus' : 'minus'}
                      size={15}
                      color={isCredit ? ORANGE : '#B5B6BA'}
                    />
                  </View>

                  <View style={styles.transactionDetails}>
                    <Text
                      style={styles.transactionTitle}
                      numberOfLines={1}
                    >
                      {getTransactionLabel(transaction)}
                    </Text>
                    <Text style={styles.transactionDate}>
                      {formatDate(transaction.created_at)}
                    </Text>
                  </View>

                  <Text
                    style={[
                      styles.transactionAmount,
                      isCredit && styles.creditAmount,
                    ]}
                  >
                    {seconds > 0 ? '+' : ''}
                    {formatMinutes(Math.abs(seconds))}
                  </Text>
                </View>
              );
            })}
          </View>
        )}

        <View style={{ height: 35 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BG,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    color: MUTED,
    fontSize: 12,
    marginTop: 12,
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 9,
    paddingBottom: 30,
  },
  header: {
    height: 62,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#15171B',
    borderWidth: 1,
    borderColor: '#22252A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    alignItems: 'center',
  },
  headerTitle: {
    color: '#F5F5F5',
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  headerSubtitle: {
    color: '#777A80',
    fontSize: 10,
    marginTop: 3,
  },
  errorCard: {
    flexDirection: 'row',
    gap: 11,
    alignItems: 'flex-start',
    backgroundColor: '#1B1510',
    borderColor: '#4A3020',
    borderWidth: 1,
    borderRadius: 13,
    padding: 13,
    marginBottom: 13,
  },
  errorTitle: {
    color: '#FFC18A',
    fontSize: 12,
    fontWeight: '800',
  },
  errorText: {
    color: '#A5A5A5',
    fontSize: 10,
    marginTop: 4,
  },
  errorRetry: {
    color: ORANGE,
    fontSize: 10,
    fontWeight: '800',
    marginTop: 6,
  },
  balanceCard: {
    backgroundColor: '#121416',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#30251D',
    padding: 19,
    marginTop: 8,
  },
  balanceTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  eyebrowDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: ORANGE,
  },
  eyebrow: {
    color: ORANGE_LIGHT,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.3,
  },
  balanceCaption: {
    color: '#777A80',
    fontSize: 10,
    marginTop: 6,
  },
  clockIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: '#291D15',
    borderWidth: 1,
    borderColor: '#49301E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  balanceValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginTop: 23,
    gap: 9,
  },
  balanceValue: {
    color: '#F5F1EC',
    fontSize: 48,
    fontWeight: '800',
    letterSpacing: -2,
  },
  balanceUnit: {
    color: ORANGE,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  balanceExact: {
    color: '#898B90',
    fontSize: 11,
    marginTop: 1,
  },
  balanceDivider: {
    height: 1,
    backgroundColor: '#292B2D',
    marginVertical: 19,
  },
  breakdown: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  breakdownItem: {
    flex: 1,
  },
  breakdownHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  freeIndicator: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#B5B8B4',
  },
  paidIndicator: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: ORANGE,
  },
  breakdownLabel: {
    color: '#85878D',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  breakdownValue: {
    color: '#E7E5DF',
    fontSize: 16,
    fontWeight: '800',
    marginTop: 8,
  },
  breakdownSeparator: {
    width: 1,
    height: 37,
    backgroundColor: '#303236',
    marginHorizontal: 17,
  },
  usageNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 3,
    paddingVertical: 14,
    marginBottom: 15,
  },
  usageText: {
    flex: 1,
    color: '#92949A',
    fontSize: 10,
    lineHeight: 16,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 11,
  },
  sectionTitle: {
    color: '#E5E5E5',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.15,
  },
  sectionHint: {
    color: '#696C72',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  sectionAction: {
    color: ORANGE,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  purchaseCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: CARD,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#24262A',
    padding: 14,
  },
  purchaseIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#291D15',
    borderWidth: 1,
    borderColor: '#3C291C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  purchaseContent: {
    flex: 1,
  },
  purchaseTitle: {
    color: '#F0F0EF',
    fontSize: 12,
    fontWeight: '800',
  },
  purchaseSubtitle: {
    color: '#85878D',
    fontSize: 10,
    marginTop: 4,
  },
  earningsCard: {
    backgroundColor: '#15120F',
    borderWidth: 1,
    borderColor: '#49301E',
    borderRadius: 16,
    padding: 16,
  },
  earningsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  earningsIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: '#291D15',
    borderWidth: 1,
    borderColor: '#49301E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  earningsLabel: {
    color: ORANGE_LIGHT,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  earningsSpacer: {
    flex: 1,
  },
  earningsAmount: {
    color: '#FFE0C2',
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: -0.7,
    marginTop: 17,
  },
  earningsDescription: {
    color: '#85878D',
    fontSize: 10,
    marginTop: 5,
  },
  earningsDivider: {
    height: 1,
    backgroundColor: '#38281D',
    marginVertical: 15,
  },
  earningsBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  minimumText: {
    color: '#85878D',
    fontSize: 10,
  },
  minimumAmount: {
    color: ORANGE_LIGHT,
    fontSize: 11,
    fontWeight: '800',
  },
  revenueCard: {
    backgroundColor: CARD,
    borderWidth: 1,
    borderColor: '#24262A',
    borderRadius: 14,
    padding: 15,
    marginTop: 12,
  },
  revenueTitle: {
    color: '#A9AAAD',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1,
  },
  revenueBar: {
    flexDirection: 'row',
    height: 6,
    borderRadius: 5,
    overflow: 'hidden',
    backgroundColor: '#292B2F',
    marginTop: 14,
  },
  creatorBar: {
    flex: 8,
    backgroundColor: ORANGE,
  },
  platformBar: {
    flex: 2,
    backgroundColor: '#55575B',
  },
  revenueLegend: {
    flexDirection: 'row',
    gap: 32,
    marginTop: 15,
  },
  revenueLegendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  creatorLegendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: ORANGE,
  },
  platformLegendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#66686C',
  },
  revenuePercent: {
    color: '#E7E5DF',
    fontSize: 13,
    fontWeight: '800',
  },
  revenueLabel: {
    color: '#85878D',
    fontSize: 9,
    marginTop: 2,
  },
  revenueNote: {
    color: '#85878D',
    fontSize: 10,
    lineHeight: 16,
    marginTop: 14,
  },
  transactionList: {
    gap: 7,
  },
  transactionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: CARD,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#202226',
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  transactionIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  transactionCredit: {
    backgroundColor: '#291D15',
  },
  transactionDebit: {
    backgroundColor: '#202226',
  },
  transactionDetails: {
    flex: 1,
  },
  transactionTitle: {
    color: '#E8E8E8',
    fontSize: 11,
    fontWeight: '700',
  },
  transactionDate: {
    color: '#777A80',
    fontSize: 9,
    marginTop: 4,
  },
  transactionAmount: {
    color: '#D5D6D8',
    fontSize: 11,
    fontWeight: '800',
  },
  creditAmount: {
    color: ORANGE,
  },
  emptyCard: {
    alignItems: 'center',
    backgroundColor: CARD,
    borderWidth: 1,
    borderColor: '#24262A',
    borderRadius: 14,
    paddingHorizontal: 22,
    paddingVertical: 25,
  },
  emptyIcon: {
    width: 43,
    height: 43,
    borderRadius: 14,
    backgroundColor: '#202226',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 11,
  },
  emptyTitle: {
    color: '#E8E8E8',
    fontSize: 12,
    fontWeight: '800',
  },
  emptyText: {
    color: '#85878D',
    fontSize: 10,
    lineHeight: 16,
    textAlign: 'center',
    marginTop: 6,
  },
});
