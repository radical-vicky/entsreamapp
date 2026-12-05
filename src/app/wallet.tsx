import { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useAlert } from '../lib/alert';
import { COLORS, RADIUS, SCREEN, SPACING, TYPOGRAPHY } from '../theme';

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
  const insets = useSafeAreaInsets();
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
  const [minuteAmount, setMinuteAmount] = useState('100');
  const requestedMinutes = Number(minuteAmount);
  const validMinuteAmount =
    Number.isSafeInteger(requestedMinutes) &&
    requestedMinutes >= 1 &&
    requestedMinutes <= 150000;
  const [phoneNumber, setPhoneNumber] = useState('');
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState<
    'idle' | 'pending' | 'paid' | 'failed'
  >('idle');
  const [paymentMessage, setPaymentMessage] = useState('');
  const [pendingCheckoutId, setPendingCheckoutId] = useState('');

  const totalSeconds = wallet.freeSeconds + wallet.paidSeconds;
  const totalMinutes = totalSeconds / 60;

  const loadWallet = useCallback(
    async (isRefresh = false) => {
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
    },
    [showAlert]
  );

  useEffect(() => {
    loadWallet();
  }, [loadWallet]);

  useFocusEffect(
    useCallback(() => {
      loadWallet(true);
    }, [loadWallet])
  );

  const wait = (milliseconds: number) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds));

  const checkPaymentStatus = async (checkoutId: string) => {
    for (let attempt = 0; attempt < 18; attempt += 1) {
      await wait(5000);

      const { data, error } = await supabase
        .from('mpesa_minute_payments')
        .select('status, mpesa_receipt_number, minutes, amount_kes')
        .eq('checkout_request_id', checkoutId)
        .maybeSingle();

      if (error) {
        console.warn('M-Pesa payment status check failed:', error.message);
        continue;
      }

      if (data?.status === 'paid') {
        setPaymentStatus('paid');
        setPaymentMessage(
          data.mpesa_receipt_number
            ? `Payment confirmed. Receipt: ${data.mpesa_receipt_number}`
            : 'Payment confirmed. Your minutes have been added.'
        );
        setPendingCheckoutId('');
        await loadWallet(true);
        return;
      }

      if (data?.status === 'failed') {
        setPaymentStatus('failed');
        setPaymentMessage(
          'The M-Pesa payment was not completed. You can try again.'
        );
        setPendingCheckoutId('');
        return;
      }
    }

    setPaymentStatus('pending');
    setPaymentMessage(
      'The request is still awaiting confirmation. Check your M-Pesa messages, then refresh your wallet in a moment.'
    );
  };

  const handleAddMinutes = async () => {
    if (paymentBusy) return;

    const trimmedPhone = phoneNumber.trim();
    if (!validMinuteAmount) {
      showAlert({
        type: 'error',
        title: 'Invalid minute amount',
        message: 'Enter a whole number from 1 to 150,000 minutes.',
      });
      return;
    }

    if (!trimmedPhone) {
      showAlert({
        type: 'error',
        title: 'Phone number required',
        message:
          'Enter the M-Pesa phone number that should receive the payment prompt.',
      });
      return;
    }

    setPaymentBusy(true);
    setPaymentStatus('idle');
    setPaymentMessage('');

    try {
      const { data, error } = await supabase.functions.invoke(
        'mpesa-stk-push',
        {
          body: {
            amountKes: requestedMinutes,
            phoneNumber: trimmedPhone,
          },
        }
      );

      if (error) {
        let detail = error.message || 'Unable to start the M-Pesa payment.';
        try {
          const context = (error as any).context;
          if (context && typeof context.json === 'function') {
            const payload = await context.json();
            detail = payload?.error || payload?.message || detail;
          }
        } catch {
          // Keep the original function error when its response is not JSON.
        }
        throw new Error(detail);
      }

      const checkoutId =
        data?.checkoutRequestId ||
        data?.checkout_request_id ||
        data?.CheckoutRequestID;

      if (!checkoutId) {
        throw new Error(
          data?.message ||
            'M-Pesa did not return a checkout reference. Please refresh your wallet before trying again.'
        );
      }

      setPendingCheckoutId(String(checkoutId));
      setPaymentStatus('pending');
      setPaymentMessage(
        data?.message ||
          'STK Push sent. Enter your M-Pesa PIN on your phone to complete the payment.'
      );

      await checkPaymentStatus(String(checkoutId));
    } catch (error: any) {
      const message =
        error?.message ||
        'Unable to start the M-Pesa payment. Please check your connection and try again.';

      setPaymentStatus('failed');
      setPaymentMessage(message);
      showAlert({
        type: 'error',
        title: 'Payment could not start',
        message,
      });
    } finally {
      setPaymentBusy(false);
    }
  };

  const handleEarnings = () => {
    router.push('/earnings');
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.loadingText}>Loading your wallet...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* HEADER (matches profile / settings / earnings) */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backBtn}
          accessibilityLabel="Go back"
          hitSlop={12}
        >
          <Feather name="arrow-left" size={24} color={COLORS.textPrimary} />
        </TouchableOpacity>

        <Text style={styles.headerTitle}>Wallet</Text>

        <TouchableOpacity
          onPress={() => loadWallet(true)}
          style={styles.backBtn}
          accessibilityLabel="Refresh wallet"
          hitSlop={12}
        >
          <Feather name="refresh-cw" size={20} color={COLORS.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + SPACING.xxl },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadWallet(true)}
            tintColor={COLORS.primary}
            colors={[COLORS.primary]}
          />
        }
      >
        {walletError ? (
          <TouchableOpacity
            style={styles.errorCard}
            onPress={() => loadWallet(true)}
            activeOpacity={0.8}
          >
            <Feather name="alert-circle" size={17} color={COLORS.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.errorTitle}>Wallet could not refresh</Text>
              <Text style={styles.errorText}>{walletError}</Text>
              <Text style={styles.errorRetry}>Tap to try again</Text>
            </View>
          </TouchableOpacity>
        ) : null}

        {/* BALANCE CARD */}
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
          <Text style={styles.usageText}>
            Your minutes work across both watching and broadcasting. Free
            minutes are consumed before paid minutes.
          </Text>
        </View>

        {/* MINUTE WALLET */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>MINUTE WALLET</Text>
          <Text style={styles.sectionHint}>TIME CREDIT</Text>
        </View>

        <View style={styles.purchaseCard}>
          <View style={styles.purchaseHeading}>
            <View style={styles.purchaseContent}>
              <Text style={styles.purchaseTitle}>Get more minutes</Text>
              <Text style={styles.purchaseSubtitle}>
                Pay securely with M-Pesa STK Push
              </Text>
            </View>
          </View>

          <Text style={styles.packageLabel}>
            HOW MANY MINUTES DO YOU WANT?
          </Text>
          <TextInput
            value={minuteAmount}
            onChangeText={(value) =>
              setMinuteAmount(value.replace(/[^0-9]/g, ''))
            }
            placeholder="Enter minutes"
            placeholderTextColor={COLORS.textTertiary}
            keyboardType="number-pad"
            maxLength={6}
            editable={!paymentBusy}
            style={styles.minuteInput}
          />
          <View style={styles.amountPreview}>
            <Text style={styles.amountPreviewLabel}>YOU WILL PAY</Text>
            <Text style={styles.amountPreviewValue}>
              {validMinuteAmount
                ? `KSh ${requestedMinutes.toLocaleString('en-KE')}`
                : 'Enter 1–150,000'}
            </Text>
          </View>

          <Text style={styles.packageLabel}>M-PESA PHONE NUMBER</Text>
          <TextInput
            value={phoneNumber}
            onChangeText={setPhoneNumber}
            placeholder="e.g. 0712345678"
            placeholderTextColor={COLORS.textTertiary}
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            maxLength={15}
            editable={!paymentBusy}
            style={styles.phoneInput}
          />

          <TouchableOpacity
            style={[styles.payButton, paymentBusy && styles.payButtonDisabled]}
            onPress={handleAddMinutes}
            activeOpacity={0.85}
            disabled={paymentBusy || !validMinuteAmount}
          >
            {paymentBusy ? (
              <ActivityIndicator color={COLORS.textInverse} size="small" />
            ) : null}
            <Text style={styles.payButtonText}>
              {paymentBusy
                ? 'WAITING FOR M-PESA...'
                : validMinuteAmount
                  ? `PAY KSh ${requestedMinutes.toLocaleString('en-KE')} · GET ${requestedMinutes.toLocaleString('en-KE')} MIN`
                  : 'ENTER A VALID MINUTE AMOUNT'}
            </Text>
          </TouchableOpacity>

          {paymentMessage ? (
            <View
              style={[
                styles.paymentNotice,
                paymentStatus === 'paid' && styles.paymentNoticeSuccess,
                paymentStatus === 'failed' && styles.paymentNoticeFailed,
              ]}
            >
              <Text style={styles.paymentNoticeText}>{paymentMessage}</Text>
            </View>
          ) : null}

          {pendingCheckoutId && paymentStatus === 'pending' ? (
            <TouchableOpacity
              onPress={() => checkPaymentStatus(pendingCheckoutId)}
              style={styles.checkPaymentButton}
              disabled={paymentBusy}
            >
              <Text style={styles.checkPaymentText}>CHECK PAYMENT STATUS</Text>
            </TouchableOpacity>
          ) : null}

          <Text style={styles.paymentFootnote}>
            Minutes are added only after M-Pesa confirms the payment.
          </Text>
        </View>

        {/* CREATOR EARNINGS */}
        <View style={[styles.sectionHeader, { marginTop: SPACING.lg }]}>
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
            <Text style={styles.earningsLabel}>AVAILABLE TO YOU</Text>
            <View style={styles.earningsSpacer} />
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
            Every paid viewer-minute generates KSh 1.00 gross. You receive KSh
            0.80; EntStream receives KSh 0.20.
          </Text>
        </View>

        {/* ACTIVITY */}
        <View style={[styles.sectionHeader, { marginTop: SPACING.lg }]}>
          <Text style={styles.sectionTitle}>RECENT ACTIVITY</Text>
          <Text style={styles.sectionHint}>
            {transactions.length} TRANSACTIONS
          </Text>
        </View>

        {transactions.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Nothing here yet</Text>
            <Text style={styles.emptyText}>
              Your minute grants, purchases, refunds and live usage will appear
              here.
            </Text>
          </View>
        ) : (
          <View style={styles.transactionList}>
            {transactions.map((transaction) => {
              const seconds = getTransactionSeconds(transaction);
              const isCredit = seconds > 0;

              return (
                <View key={transaction.id} style={styles.transactionRow}>
                  <View style={styles.transactionDetails}>
                    <Text style={styles.transactionTitle} numberOfLines={1}>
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
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },

  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    color: COLORS.textTertiary,
    fontSize: 12,
    marginTop: SPACING.sm,
  },

  scrollContent: {
    paddingHorizontal: SCREEN.paddingX,
    paddingTop: SPACING.xs,
  },

  // HEADER
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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

  // ERROR
  errorCard: {
    flexDirection: 'row',
    gap: SPACING.sm,
    alignItems: 'flex-start',
    backgroundColor: `${COLORS.primary}12`,
    borderColor: `${COLORS.primary}38`,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.md,
  },
  errorTitle: {
    color: COLORS.primary,
    fontSize: 12,
    fontWeight: '800',
  },
  errorText: {
    color: COLORS.textSecondary,
    fontSize: 10,
    marginTop: 4,
  },
  errorRetry: {
    color: COLORS.primary,
    fontSize: 10,
    fontWeight: '800',
    marginTop: 6,
  },

  // BALANCE
  balanceCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.lg,
    marginTop: SPACING.xs,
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
    backgroundColor: COLORS.primary,
  },
  eyebrow: {
    color: COLORS.primary,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.3,
  },
  balanceCaption: {
    color: COLORS.textTertiary,
    fontSize: 10,
    marginTop: 6,
  },
  balanceValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginTop: SPACING.lg,
    gap: SPACING.xs,
  },
  balanceValue: {
    color: COLORS.textPrimary,
    fontSize: 48,
    fontWeight: '800',
    letterSpacing: -2,
  },
  balanceUnit: {
    color: COLORS.primary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  balanceExact: {
    color: COLORS.textTertiary,
    fontSize: 11,
    marginTop: 1,
  },
  balanceDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: SPACING.md,
  },
  breakdown: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  breakdownItem: { flex: 1 },
  breakdownHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  freeIndicator: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: COLORS.textTertiary,
  },
  paidIndicator: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: COLORS.primary,
  },
  breakdownLabel: {
    color: COLORS.textTertiary,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  breakdownValue: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: '800',
    marginTop: 8,
  },
  breakdownSeparator: {
    width: 1,
    height: 37,
    backgroundColor: COLORS.border,
    marginHorizontal: SPACING.md,
  },

  usageNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    paddingHorizontal: 3,
    paddingVertical: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  usageText: {
    flex: 1,
    color: COLORS.textTertiary,
    fontSize: 10,
    lineHeight: 16,
  },

  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  sectionTitle: {
    color: COLORS.textPrimary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.15,
  },
  sectionHint: {
    color: COLORS.textTertiary,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  sectionAction: {
    color: COLORS.primary,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.6,
  },

  purchaseCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
  },
  purchaseHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  purchaseContent: { flex: 1 },
  purchaseTitle: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: '800',
  },
  purchaseSubtitle: {
    color: COLORS.textTertiary,
    fontSize: 10,
    marginTop: 4,
  },
  packageLabel: {
    color: COLORS.textTertiary,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginTop: SPACING.md,
    marginBottom: SPACING.sm,
  },
  minuteInput: {
    height: 54,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    color: COLORS.textPrimary,
    paddingHorizontal: SPACING.md,
    fontSize: 20,
    fontWeight: '800',
  },
  amountPreview: {
    minHeight: 48,
    borderRadius: RADIUS.md,
    backgroundColor: `${COLORS.success || '#35C98A'}10`,
    borderWidth: 1,
    borderColor: `${COLORS.success || '#35C98A'}38`,
    paddingHorizontal: SPACING.md,
    marginTop: SPACING.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  amountPreviewLabel: {
    color: COLORS.textTertiary,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  amountPreviewValue: {
    color: COLORS.success || '#35C98A',
    fontSize: 15,
    fontWeight: '900',
  },
  phoneInput: {
    height: 47,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    color: COLORS.textPrimary,
    paddingHorizontal: SPACING.md,
    fontSize: 13,
  },
  payButton: {
    minHeight: 47,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    marginTop: SPACING.md,
    paddingHorizontal: SPACING.md,
  },
  payButtonDisabled: { opacity: 0.65 },
  payButtonText: {
    color: COLORS.textInverse,
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.35,
  },
  paymentNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    backgroundColor: `${COLORS.primary}10`,
    borderWidth: 1,
    borderColor: `${COLORS.primary}30`,
    borderRadius: RADIUS.md,
    padding: SPACING.sm,
    marginTop: SPACING.sm,
  },
  paymentNoticeSuccess: {
    backgroundColor: `${COLORS.success || '#35C98A'}10`,
    borderColor: `${COLORS.success || '#35C98A'}38`,
  },
  paymentNoticeFailed: {
    backgroundColor: `${COLORS.danger}10`,
    borderColor: `${COLORS.danger}38`,
  },
  paymentNoticeText: {
    flex: 1,
    color: COLORS.textSecondary,
    fontSize: 10,
    lineHeight: 15,
  },
  checkPaymentButton: {
    alignSelf: 'flex-start',
    paddingVertical: SPACING.xs,
    paddingRight: SPACING.xs,
  },
  checkPaymentText: {
    color: COLORS.primary,
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  paymentFootnote: {
    color: COLORS.textTertiary,
    fontSize: 9,
    lineHeight: 14,
    marginTop: SPACING.sm,
  },

  // EARNINGS
  earningsCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
  },
  earningsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  earningsLabel: {
    color: COLORS.primary,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  earningsSpacer: { flex: 1 },
  earningsAmount: {
    color: COLORS.textPrimary,
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: -0.7,
    marginTop: SPACING.md,
  },
  earningsDescription: {
    color: COLORS.textTertiary,
    fontSize: 10,
    marginTop: 5,
  },
  earningsDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: SPACING.sm,
  },
  earningsBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  minimumText: {
    color: COLORS.textTertiary,
    fontSize: 10,
  },
  minimumAmount: {
    color: COLORS.primary,
    fontSize: 11,
    fontWeight: '800',
  },

  // REVENUE
  revenueCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    marginTop: SPACING.sm,
  },
  revenueTitle: {
    color: COLORS.textTertiary,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1,
  },
  revenueBar: {
    flexDirection: 'row',
    height: 6,
    borderRadius: 5,
    overflow: 'hidden',
    backgroundColor: COLORS.background,
    marginTop: SPACING.sm,
  },
  creatorBar: {
    flex: 8,
    backgroundColor: COLORS.primary,
  },
  platformBar: {
    flex: 2,
    backgroundColor: COLORS.textTertiary,
  },
  revenueLegend: {
    flexDirection: 'row',
    gap: SPACING.xl,
    marginTop: SPACING.sm,
  },
  revenueLegendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  creatorLegendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.primary,
  },
  platformLegendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.textTertiary,
  },
  revenuePercent: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '800',
  },
  revenueLabel: {
    color: COLORS.textTertiary,
    fontSize: 9,
    marginTop: 2,
  },
  revenueNote: {
    color: COLORS.textTertiary,
    fontSize: 10,
    lineHeight: 16,
    marginTop: SPACING.sm,
  },

  // TRANSACTIONS
  transactionList: { gap: 7 },
  transactionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
  },
  transactionDetails: { flex: 1 },
  transactionTitle: {
    color: COLORS.textPrimary,
    fontSize: 11,
    fontWeight: '700',
  },
  transactionDate: {
    color: COLORS.textTertiary,
    fontSize: 9,
    marginTop: 4,
  },
  transactionAmount: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '800',
  },
  creditAmount: {
    color: COLORS.primary,
  },

  // EMPTY
  emptyCard: {
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.xl,
  },
  emptyTitle: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: '800',
  },
  emptyText: {
    color: COLORS.textTertiary,
    fontSize: 10,
    lineHeight: 16,
    textAlign: 'center',
    marginTop: 6,
  },
});