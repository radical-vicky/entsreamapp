import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { COLORS, RADIUS, SCREEN, SPACING, TYPOGRAPHY } from '../theme';
import { supabase } from '../lib/supabase';

const MIN_WITHDRAWAL = 100;

type Withdrawal = {
  id: string;
  amount: number | string;
  payout_phone: string;
  status: 'pending' | 'paid' | 'rejected';
  requested_at: string;
  reviewed_at?: string | null;
  admin_note?: string | null;
  payout_reference?: string | null;
};

function formatKES(value: number | string | null | undefined) {
  const amount = Number(value ?? 0);

  return `KSh ${amount.toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDate(value: string) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  return date.toLocaleString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function normalizeKenyanPhone(value: string): string | null {
  const digits = value.replace(/\D/g, '');

  if (/^0[17]\d{8}$/.test(digits)) {
    return `254${digits.substring(1)}`;
  }

  if (/^254[17]\d{8}$/.test(digits)) {
    return digits;
  }

  return null;
}

function getStatusColor(status: Withdrawal['status']) {
  switch (status) {
    case 'paid':
      return COLORS.success || '#35C98A';
    case 'rejected':
      return COLORS.danger;
    default:
      return COLORS.primary;
  }
}

export default function WithdrawScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // Fallback = 0 if not inside a tab navigator (e.g. deep-link entry)
  const tabBarHeight = (() => {
    try {
      return useBottomTabBarHeight();
    } catch {
      return 0;
    }
  })();

  const [balance, setBalance] = useState(0);
  const [amount, setAmount] = useState('');
  const [phone, setPhone] = useState('');
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(
    async (showLoader = true) => {
      if (showLoader) {
        setLoading(true);
      }

      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError) throw authError;

        if (!user) {
          setBalance(0);
          setWithdrawals([]);
          Alert.alert(
            'Login required',
            'Please log in to access your creator earnings.'
          );
          router.replace('/login');
          return;
        }

        const [walletResult, historyResult] = await Promise.all([
          supabase
            .from('creator_wallets')
            .select('balance')
            .eq('creator_id', user.id)
            .maybeSingle(),

          supabase
            .from('creator_withdrawal_requests')
            .select(
              'id, amount, payout_phone, status, requested_at, reviewed_at, admin_note, payout_reference'
            )
            .eq('creator_id', user.id)
            .order('requested_at', { ascending: false })
            .limit(30),
        ]);

        if (walletResult.error) throw walletResult.error;
        if (historyResult.error) throw historyResult.error;

        setBalance(Number(walletResult.data?.balance ?? 0));
        setWithdrawals((historyResult.data ?? []) as Withdrawal[]);
      } catch (error: any) {
        console.warn('Withdrawal screen loading error:', error);

        Alert.alert(
          'Unable to load withdrawals',
          error?.message || 'Please check your connection and try again.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [router]
  );

  useFocusEffect(
    useCallback(() => {
      loadData(true);
    }, [loadData])
  );

  const onRefresh = () => {
    setRefreshing(true);
    loadData(false);
  };

  const handleWithdraw = () => {
    if (submitting) return;

    const numericAmount = Number(amount);

    if (!amount.trim() || !Number.isFinite(numericAmount)) {
      Alert.alert('Invalid amount', 'Enter a valid withdrawal amount.');
      return;
    }

    if (numericAmount < MIN_WITHDRAWAL) {
      Alert.alert(
        'Minimum withdrawal',
        'The minimum withdrawal amount is KSh 100.'
      );
      return;
    }

    if (numericAmount > balance) {
      Alert.alert(
        'Insufficient earnings',
        'Your available creator earnings are not enough for this withdrawal.'
      );
      return;
    }

    const normalizedPhone = normalizeKenyanPhone(phone);

    if (!normalizedPhone) {
      Alert.alert(
        'Invalid M-Pesa number',
        'Enter a valid Kenyan M-Pesa number, for example 0712345678 or 254712345678.'
      );
      return;
    }

    Alert.alert(
      'Confirm withdrawal',
      `Withdraw ${formatKES(numericAmount)} to M-Pesa number ${normalizedPhone}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm',
          onPress: () => submitWithdrawal(numericAmount, normalizedPhone),
        },
      ]
    );
  };

  const submitWithdrawal = async (
    numericAmount: number,
    normalizedPhone: string
  ) => {
    if (submitting) return;

    setSubmitting(true);

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) throw authError;

      if (!user) {
        throw new Error('Your session has expired. Please log in again.');
      }

      const { data, error } = await supabase.rpc(
        'request_creator_withdrawal',
        {
          target_creator_id: user.id,
          target_amount: numericAmount,
          target_phone: normalizedPhone,
        }
      );

      if (error) throw error;

      setAmount('');
      setPhone('');

      await loadData(false);

      Alert.alert(
        'Withdrawal requested',
        'Your withdrawal request has been submitted successfully. You can track its status in your withdrawal history.'
      );
    } catch (error: any) {
      console.warn('Withdrawal submission error:', error);

      Alert.alert(
        'Withdrawal unsuccessful',
        error?.message ||
          'We could not submit your withdrawal request. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const renderWithdrawal = (item: Withdrawal) => {
    const statusColor = getStatusColor(item.status);

    return (
      <View key={item.id} style={styles.historyCard}>
        <View style={styles.historyTop}>
          <View style={styles.historyIcon}>
            <Feather name="smartphone" size={18} color={COLORS.primary} />
          </View>

          <View style={styles.historyDetails}>
            <Text style={styles.historyAmount}>{formatKES(item.amount)}</Text>
            <Text style={styles.historyPhone}>
              M-Pesa · {item.payout_phone}
            </Text>
          </View>

          <View
            style={[styles.statusBadge, { backgroundColor: `${statusColor}18` }]}
          >
            <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
            <Text style={[styles.statusText, { color: statusColor }]}>
              {item.status.toUpperCase()}
            </Text>
          </View>
        </View>

        <View style={styles.historyDivider} />

        <View style={styles.historyBottom}>
          <Text style={styles.historyDate}>{formatDate(item.requested_at)}</Text>

          {item.status === 'paid' && item.payout_reference ? (
            <Text style={styles.referenceText}>
              Ref: {item.payout_reference}
            </Text>
          ) : null}
        </View>

        {item.status === 'rejected' && item.admin_note ? (
          <View style={styles.rejectionNote}>
            <Feather name="info" size={14} color={COLORS.danger} />
            <Text style={styles.rejectionText}>{item.admin_note}</Text>
          </View>
        ) : null}
      </View>
    );
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <StatusBar barStyle="light-content" />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.loadingText}>Loading your earnings...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="light-content" />

      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* HEADER */}
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            style={styles.backBtn}
            hitSlop={12}
          >
            <Feather name="arrow-left" size={24} color={COLORS.textPrimary} />
          </Pressable>

          <Text style={styles.headerTitle}>Withdraw</Text>

          <Pressable
            onPress={onRefresh}
            style={styles.backBtn}
            hitSlop={12}
          >
            <Feather name="refresh-cw" size={20} color={COLORS.primary} />
          </Pressable>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.scrollContent,
            // FIX: account for BOTH the gesture safe-area AND the tab bar
            {
              paddingBottom:
                insets.bottom + tabBarHeight + SPACING.xxl,
            },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={COLORS.primary}
              colors={[COLORS.primary]}
            />
          }
        >
          {/* BALANCE CARD */}
          <View style={styles.balanceCard}>
            <View style={styles.balanceCardTop}>
              <View style={styles.balanceLabelRow}>
                <View style={styles.balanceIcon}>
                  <Feather name="trending-up" size={17} color={COLORS.primary} />
                </View>
                <Text style={styles.balanceLabel}>AVAILABLE EARNINGS</Text>
              </View>

              <View style={styles.availableBadge}>
                <View style={styles.availableDot} />
                <Text style={styles.availableText}>Available</Text>
              </View>
            </View>

            <Text style={styles.balanceAmount}>{formatKES(balance)}</Text>
            <Text style={styles.balanceDescription}>
              Your creator earnings available for withdrawal
            </Text>

            <View style={styles.balanceDivider} />

            <View style={styles.balanceFooter}>
              <View>
                <Text style={styles.smallLabel}>Minimum withdrawal</Text>
                <Text style={styles.smallValue}>KSh 100.00</Text>
              </View>

              <View style={styles.balanceFooterRight}>
                <Text style={styles.smallLabel}>Payout method</Text>
                <Text style={styles.smallValue}>M-Pesa</Text>
              </View>
            </View>
          </View>

          {/* FORM */}
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Request a withdrawal</Text>
            <Text style={styles.sectionSubtitle}>
              Enter your payout details below
            </Text>
          </View>

          <View style={styles.formCard}>
            <Text style={styles.inputLabel}>Withdrawal amount</Text>

            <View style={styles.amountInputContainer}>
              <Text style={styles.currencyPrefix}>KSh</Text>
              <TextInput
                value={amount}
                onChangeText={setAmount}
                placeholder="0.00"
                placeholderTextColor={COLORS.textTertiary}
                keyboardType="decimal-pad"
                style={styles.amountInput}
                editable={!submitting}
              />
            </View>

            <Text style={styles.helperText}>
              Minimum KSh 100 · Maximum {formatKES(balance)}
            </Text>

            <View style={styles.quickAmounts}>
              {[100, 500, 1000].map((value) => (
                <Pressable
                  key={value}
                  onPress={() => setAmount(String(value))}
                  disabled={submitting || balance < value}
                  style={[
                    styles.quickAmount,
                    balance < value && styles.quickAmountDisabled,
                    amount === String(value) && styles.quickAmountSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.quickAmountText,
                      amount === String(value) &&
                        styles.quickAmountTextSelected,
                    ]}
                  >
                    {value.toLocaleString('en-KE')}
                  </Text>
                </Pressable>
              ))}
              <Pressable
                onPress={() => setAmount(balance.toFixed(2))}
                disabled={submitting || balance < MIN_WITHDRAWAL}
                style={styles.maxButton}
              >
                <Text style={styles.maxButtonText}>MAX</Text>
              </Pressable>
            </View>

            <View style={styles.inputDivider} />

            <Text style={styles.inputLabel}>M-Pesa phone number</Text>

            <View style={styles.phoneInputContainer}>
              <View style={styles.mpesaPrefix}>
                <Feather name="smartphone" size={17} color={COLORS.primary} />
                <Text style={styles.mpesaPrefixText}>KE</Text>
              </View>

              <TextInput
                value={phone}
                onChangeText={setPhone}
                placeholder="0712 345 678"
                placeholderTextColor={COLORS.textTertiary}
                keyboardType="phone-pad"
                style={styles.phoneInput}
                editable={!submitting}
                maxLength={15}
              />
            </View>

            <Text style={styles.helperText}>
              Enter the Kenyan M-Pesa number where you want to receive payment.
            </Text>

            <Pressable
              onPress={handleWithdraw}
              disabled={submitting || balance < MIN_WITHDRAWAL}
              style={({ pressed }) => [
                styles.withdrawButton,
                (submitting || balance < MIN_WITHDRAWAL) &&
                  styles.withdrawButtonDisabled,
                pressed &&
                  !submitting &&
                  balance >= MIN_WITHDRAWAL &&
                  styles.withdrawButtonPressed,
              ]}
            >
              {submitting ? (
                <ActivityIndicator size="small" color={COLORS.textInverse} />
              ) : (
                <>
                  <Feather
                    name="arrow-up-right"
                    size={19}
                    color={COLORS.textInverse}
                  />
                  <Text style={styles.withdrawButtonText}>
                    Request withdrawal
                  </Text>
                </>
              )}
            </Pressable>

            {balance < MIN_WITHDRAWAL && (
              <View style={styles.minimumNotice}>
                <Feather name="info" size={15} color={COLORS.primary} />
                <Text style={styles.minimumNoticeText}>
                  You need at least KSh 100 in creator earnings before you can
                  withdraw.
                </Text>
              </View>
            )}
          </View>

          {/* INFO */}
          <View style={styles.infoCard}>
            <View style={styles.infoIcon}>
              <Feather name="shield" size={18} color={COLORS.primary} />
            </View>

            <View style={styles.infoContent}>
              <Text style={styles.infoTitle}>Withdrawal information</Text>

              <Text style={styles.infoText}>
                Your request will be recorded and reviewed. Once approved and
                paid, its status will change to Paid.
              </Text>

              <Text style={styles.infoText}>
                Rejected withdrawal requests are refunded to your creator
                earnings balance.
              </Text>
            </View>
          </View>

          {/* HISTORY */}
          <View style={styles.historySection}>
            <View style={styles.historyHeading}>
              <View>
                <Text style={styles.sectionTitle}>Withdrawal history</Text>
                <Text style={styles.sectionSubtitle}>
                  Your recent payout requests
                </Text>
              </View>

              <View style={styles.historyCount}>
                <Text style={styles.historyCountText}>
                  {withdrawals.length}
                </Text>
              </View>
            </View>

            {withdrawals.length === 0 ? (
              <View style={styles.emptyState}>
                <View style={styles.emptyIcon}>
                  <Feather name="inbox" size={24} color={COLORS.textTertiary} />
                </View>

                <Text style={styles.emptyTitle}>No withdrawals yet</Text>

                <Text style={styles.emptyText}>
                  Your withdrawal requests will appear here.
                </Text>
              </View>
            ) : (
              withdrawals.map(renderWithdrawal)
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  keyboardView: { flex: 1 },

  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    color: COLORS.textTertiary,
    fontSize: 13,
    marginTop: SPACING.sm,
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

  scrollContent: {
    paddingHorizontal: SCREEN.paddingX,
    paddingTop: SPACING.sm,
  },

  // BALANCE CARD
  balanceCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.xl,
  },
  balanceCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  balanceLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  balanceIcon: {
    width: 31,
    height: 31,
    borderRadius: RADIUS.md,
    backgroundColor: `${COLORS.primary}18`,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.xs,
  },
  balanceLabel: {
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  availableBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: `${COLORS.success || '#35C98A'}18`,
    paddingHorizontal: SPACING.xs,
    paddingVertical: 6,
    borderRadius: 20,
  },
  availableDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.success || '#35C98A',
    marginRight: 6,
  },
  availableText: {
    color: COLORS.success || '#35C98A',
    fontSize: 10,
    fontWeight: '700',
  },
  balanceAmount: {
    color: COLORS.textPrimary,
    fontSize: 34,
    fontWeight: '900',
    letterSpacing: -1,
    marginTop: SPACING.lg,
  },
  balanceDescription: {
    color: COLORS.textTertiary,
    fontSize: 11,
    marginTop: 5,
  },
  balanceDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: SPACING.lg,
  },
  balanceFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  balanceFooterRight: {
    alignItems: 'flex-end',
  },
  smallLabel: {
    color: COLORS.textTertiary,
    fontSize: 10,
  },
  smallValue: {
    color: COLORS.primary,
    fontSize: 13,
    fontWeight: '800',
    marginTop: 5,
  },

  // SECTION
  sectionHeader: {
    marginBottom: SPACING.sm,
  },
  sectionTitle: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: '800',
  },
  sectionSubtitle: {
    color: COLORS.textTertiary,
    fontSize: 11,
    marginTop: 4,
  },

  // FORM
  formCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
  },
  inputLabel: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: '700',
    marginBottom: SPACING.xs,
  },
  amountInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    height: 56,
  },
  currencyPrefix: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '800',
    marginRight: SPACING.xs,
  },
  amountInput: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 21,
    fontWeight: '800',
    paddingVertical: 0,
  },
  helperText: {
    color: COLORS.textTertiary,
    fontSize: 10,
    marginTop: SPACING.xs,
    lineHeight: 15,
  },
  quickAmounts: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: SPACING.sm,
    gap: SPACING.xs,
  },
  quickAmount: {
    flex: 1,
    height: 35,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickAmountDisabled: { opacity: 0.35 },
  quickAmountSelected: {
    backgroundColor: `${COLORS.primary}18`,
    borderColor: COLORS.primary,
  },
  quickAmountText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '700',
  },
  quickAmountTextSelected: {
    color: COLORS.primary,
  },
  maxButton: {
    height: 35,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADIUS.sm,
    backgroundColor: `${COLORS.primary}18`,
    alignItems: 'center',
    justifyContent: 'center',
  },
  maxButtonText: {
    color: COLORS.primary,
    fontSize: 10,
    fontWeight: '900',
  },
  inputDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: SPACING.lg,
  },
  phoneInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    height: 53,
    paddingHorizontal: SPACING.sm,
  },
  mpesaPrefix: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: SPACING.sm,
    borderRightWidth: 1,
    borderRightColor: COLORS.border,
  },
  mpesaPrefixText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '800',
    marginLeft: 7,
  },
  phoneInput: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 14,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 0,
  },
  withdrawButton: {
    height: 53,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACING.lg,
    gap: SPACING.sm,
  },
  withdrawButtonDisabled: { opacity: 0.4 },
  withdrawButtonPressed: { opacity: 0.85 },
  withdrawButtonText: {
    color: COLORS.textInverse,
    fontSize: 13,
    fontWeight: '900',
  },
  minimumNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: SPACING.sm,
    gap: SPACING.xs,
  },
  minimumNoticeText: {
    flex: 1,
    color: COLORS.primary,
    fontSize: 10,
    lineHeight: 15,
  },

  // INFO
  infoCard: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    marginTop: SPACING.md,
  },
  infoIcon: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.md,
    backgroundColor: `${COLORS.primary}18`,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.sm,
  },
  infoContent: { flex: 1 },
  infoTitle: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: '800',
    marginBottom: 7,
  },
  infoText: {
    color: COLORS.textTertiary,
    fontSize: 10,
    lineHeight: 16,
    marginBottom: 5,
  },

  // HISTORY
  historySection: {
    marginTop: SPACING.xl,
  },
  historyHeading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  historyCount: {
    minWidth: 29,
    height: 29,
    paddingHorizontal: SPACING.xs,
    borderRadius: RADIUS.md,
    backgroundColor: `${COLORS.primary}18`,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyCountText: {
    color: COLORS.primary,
    fontSize: 11,
    fontWeight: '800',
  },
  historyCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
  },
  historyTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  historyIcon: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.md,
    backgroundColor: `${COLORS.primary}18`,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.sm,
  },
  historyDetails: { flex: 1 },
  historyAmount: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '800',
  },
  historyPhone: {
    color: COLORS.textTertiary,
    fontSize: 10,
    marginTop: 4,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    paddingHorizontal: SPACING.xs,
    paddingVertical: 6,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 5,
  },
  statusText: {
    fontSize: 9,
    fontWeight: '900',
  },
  historyDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: SPACING.sm,
  },
  historyBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 5,
  },
  historyDate: {
    color: COLORS.textTertiary,
    fontSize: 10,
  },
  referenceText: {
    color: COLORS.success || '#35C98A',
    fontSize: 10,
    fontWeight: '700',
  },
  rejectionNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    marginTop: SPACING.sm,
    padding: SPACING.sm,
    backgroundColor: `${COLORS.danger}12`,
    borderRadius: RADIUS.sm,
  },
  rejectionText: {
    flex: 1,
    color: COLORS.danger,
    fontSize: 10,
    lineHeight: 15,
  },

  // EMPTY
  emptyState: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.xl,
    alignItems: 'center',
  },
  emptyIcon: {
    width: 52,
    height: 52,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.sm,
  },
  emptyTitle: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '800',
  },
  emptyText: {
    color: COLORS.textTertiary,
    fontSize: 11,
    textAlign: 'center',
    marginTop: 6,
  },
});