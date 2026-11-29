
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
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { COLORS, SPACING } from '../theme';
import { supabase } from '../lib/supabase';

const ORANGE = '#FF9626';
const ORANGE_LIGHT = '#FFB15C';
const SURFACE = '#141414';
const SURFACE_LIGHT = '#1B1B1B';
const MUTED = '#858585';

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
      return '#36C98F';
    case 'rejected':
      return '#FF6262';
    default:
      return ORANGE_LIGHT;
  }
}

export default function WithdrawScreen() {
  const router = useRouter();

  const [balance, setBalance] = useState(0);
  const [amount, setAmount] = useState('');
  const [phone, setPhone] = useState('');
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async (showLoader = true) => {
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

      if (walletResult.error) {
        throw walletResult.error;
      }

      if (historyResult.error) {
        throw historyResult.error;
      }

      setBalance(Number(walletResult.data?.balance ?? 0));
      setWithdrawals((historyResult.data ?? []) as Withdrawal[]);
    } catch (error: any) {
      console.error('Withdrawal screen loading error:', error);

      Alert.alert(
        'Unable to load withdrawals',
        error?.message ||
          'Please check your connection and try again.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [router]);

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
      Alert.alert(
        'Invalid amount',
        'Enter a valid withdrawal amount.'
      );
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
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Confirm',
          onPress: () => submitWithdrawal(
            numericAmount,
            normalizedPhone
          ),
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
      console.error('Withdrawal submission error:', error);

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
            <Feather
              name="smartphone"
              size={18}
              color={ORANGE}
            />
          </View>

          <View style={styles.historyDetails}>
            <Text style={styles.historyAmount}>
              {formatKES(item.amount)}
            </Text>

            <Text style={styles.historyPhone}>
              M-Pesa · {item.payout_phone}
            </Text>
          </View>

          <View
            style={[
              styles.statusBadge,
              { backgroundColor: `${statusColor}18` },
            ]}
          >
            <View
              style={[
                styles.statusDot,
                { backgroundColor: statusColor },
              ]}
            />
            <Text
              style={[
                styles.statusText,
                { color: statusColor },
              ]}
            >
              {item.status.toUpperCase()}
            </Text>
          </View>
        </View>

        <View style={styles.historyDivider} />

        <View style={styles.historyBottom}>
          <Text style={styles.historyDate}>
            {formatDate(item.requested_at)}
          </Text>

          {item.status === 'paid' && item.payout_reference ? (
            <Text style={styles.referenceText}>
              Ref: {item.payout_reference}
            </Text>
          ) : null}
        </View>

        {item.status === 'rejected' && item.admin_note ? (
          <View style={styles.rejectionNote}>
            <Feather
              name="info"
              size={14}
              color="#FF7777"
            />
            <Text style={styles.rejectionText}>
              {item.admin_note}
            </Text>
          </View>
        ) : null}
      </View>
    );
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="light-content" />

        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={ORANGE} />
          <Text style={styles.loadingText}>
            Loading your earnings...
          </Text>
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
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            style={styles.backButton}
            hitSlop={10}
          >
            <Feather
              name="arrow-left"
              size={21}
              color="#FFFFFF"
            />
          </Pressable>

          <View style={styles.headerTitleContainer}>
            <Text style={styles.headerTitle}>
              Withdraw earnings
            </Text>
            <Text style={styles.headerSubtitle}>
              Get paid for your live sessions
            </Text>
          </View>

          <Pressable
            onPress={onRefresh}
            style={styles.refreshButton}
            hitSlop={10}
          >
            <Feather
              name="refresh-cw"
              size={18}
              color={ORANGE}
            />
          </Pressable>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={ORANGE}
              colors={[ORANGE]}
            />
          }
        >
          {/* Available earnings */}
          <View style={styles.balanceCard}>
            <View style={styles.balanceCardTop}>
              <View style={styles.balanceLabelRow}>
                <View style={styles.balanceIcon}>
                  <Feather
                    name="trending-up"
                    size={17}
                    color={ORANGE}
                  />
                </View>

                <Text style={styles.balanceLabel}>
                  AVAILABLE EARNINGS
                </Text>
              </View>

              <View style={styles.availableBadge}>
                <View style={styles.availableDot} />
                <Text style={styles.availableText}>
                  Available
                </Text>
              </View>
            </View>

            <Text style={styles.balanceAmount}>
              {formatKES(balance)}
            </Text>

            <Text style={styles.balanceDescription}>
              Your creator earnings available for withdrawal
            </Text>

            <View style={styles.balanceDivider} />

            <View style={styles.balanceFooter}>
              <View>
                <Text style={styles.smallLabel}>
                  Minimum withdrawal
                </Text>
                <Text style={styles.smallValue}>
                  KSh 100.00
                </Text>
              </View>

              <View style={styles.balanceFooterRight}>
                <Text style={styles.smallLabel}>
                  Payout method
                </Text>
                <Text style={styles.smallValue}>
                  M-Pesa
                </Text>
              </View>
            </View>
          </View>

          {/* Withdrawal form */}
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              Request a withdrawal
            </Text>
            <Text style={styles.sectionSubtitle}>
              Enter your payout details below
            </Text>
          </View>

          <View style={styles.formCard}>
            <Text style={styles.inputLabel}>
              Withdrawal amount
            </Text>

            <View style={styles.amountInputContainer}>
              <Text style={styles.currencyPrefix}>KSh</Text>

              <TextInput
                value={amount}
                onChangeText={setAmount}
                placeholder="0.00"
                placeholderTextColor="#666666"
                keyboardType="decimal-pad"
                style={styles.amountInput}
                editable={!submitting}
              />
            </View>

            <Text style={styles.helperText}>
              Minimum KSh 100 · Maximum {formatKES(balance)}
            </Text>

            <View style={styles.quickAmounts}>
              {[100, 500, 1000].map(value => (
                <Pressable
                  key={value}
                  onPress={() => setAmount(String(value))}
                  disabled={submitting || balance < value}
                  style={[
                    styles.quickAmount,
                    balance < value && styles.quickAmountDisabled,
                    amount === String(value) &&
                      styles.quickAmountSelected,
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
                <Text style={styles.maxButtonText}>
                  MAX
                </Text>
              </Pressable>
            </View>

            <View style={styles.inputDivider} />

            <Text style={styles.inputLabel}>
              M-Pesa phone number
            </Text>

            <View style={styles.phoneInputContainer}>
              <View style={styles.mpesaPrefix}>
                <Feather
                  name="smartphone"
                  size={17}
                  color={ORANGE}
                />
                <Text style={styles.mpesaPrefixText}>
                  KE
                </Text>
              </View>

              <TextInput
                value={phone}
                onChangeText={setPhone}
                placeholder="0712 345 678"
                placeholderTextColor="#666666"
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
              disabled={
                submitting ||
                balance < MIN_WITHDRAWAL
              }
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
                <ActivityIndicator
                  size="small"
                  color="#111111"
                />
              ) : (
                <>
                  <Feather
                    name="arrow-up-right"
                    size={19}
                    color="#111111"
                  />
                  <Text style={styles.withdrawButtonText}>
                    Request withdrawal
                  </Text>
                </>
              )}
            </Pressable>

            {balance < MIN_WITHDRAWAL && (
              <View style={styles.minimumNotice}>
                <Feather
                  name="info"
                  size={15}
                  color={ORANGE_LIGHT}
                />
                <Text style={styles.minimumNoticeText}>
                  You need at least KSh 100 in creator earnings before you can withdraw.
                </Text>
              </View>
            )}
          </View>

          {/* Payout information */}
          <View style={styles.infoCard}>
            <View style={styles.infoIcon}>
              <Feather
                name="shield"
                size={18}
                color={ORANGE}
              />
            </View>

            <View style={styles.infoContent}>
              <Text style={styles.infoTitle}>
                Withdrawal information
              </Text>

              <Text style={styles.infoText}>
                Your request will be recorded and reviewed. Once approved and paid, its status will change to Paid.
              </Text>

              <Text style={styles.infoText}>
                Rejected withdrawal requests are refunded to your creator earnings balance.
              </Text>
            </View>
          </View>

          {/* History */}
          <View style={styles.historySection}>
            <View style={styles.historyHeading}>
              <View>
                <Text style={styles.sectionTitle}>
                  Withdrawal history
                </Text>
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
                  <Feather
                    name="inbox"
                    size={24}
                    color={MUTED}
                  />
                </View>

                <Text style={styles.emptyTitle}>
                  No withdrawals yet
                </Text>

                <Text style={styles.emptyText}>
                  Your withdrawal requests will appear here.
                </Text>
              </View>
            ) : (
              withdrawals.map(renderWithdrawal)
            )}
          </View>

          <View style={styles.bottomSpace} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#08090B',
  },

  keyboardView: {
    flex: 1,
  },

  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },

  loadingText: {
    color: '#999999',
    fontSize: 13,
    marginTop: 14,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#1B1B1B',
  },

  backButton: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: SURFACE,
    alignItems: 'center',
    justifyContent: 'center',
  },

  headerTitleContainer: {
    flex: 1,
    marginLeft: 12,
  },

  headerTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },

  headerSubtitle: {
    color: MUTED,
    fontSize: 11,
    marginTop: 3,
  },

  refreshButton: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: '#21170F',
    alignItems: 'center',
    justifyContent: 'center',
  },

  scrollContent: {
    padding: SPACING.lg,
    paddingBottom: 30,
  },

  balanceCard: {
    backgroundColor: '#17130F',
    borderWidth: 1,
    borderColor: '#49301D',
    borderRadius: 20,
    padding: 19,
    marginBottom: 27,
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
    borderRadius: 10,
    backgroundColor: '#302014',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 9,
  },

  balanceLabel: {
    color: '#C6B8AA',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },

  availableBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#183024',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 20,
  },

  availableDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#36C98F',
    marginRight: 6,
  },

  availableText: {
    color: '#55D9A1',
    fontSize: 10,
    fontWeight: '700',
  },

  balanceAmount: {
    color: '#FFFFFF',
    fontSize: 34,
    fontWeight: '900',
    letterSpacing: -1,
    marginTop: 19,
  },

  balanceDescription: {
    color: '#99918A',
    fontSize: 11,
    marginTop: 5,
  },

  balanceDivider: {
    height: 1,
    backgroundColor: '#3A2A1D',
    marginVertical: 19,
  },

  balanceFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },

  balanceFooterRight: {
    alignItems: 'flex-end',
  },

  smallLabel: {
    color: '#92877E',
    fontSize: 10,
  },

  smallValue: {
    color: ORANGE_LIGHT,
    fontSize: 13,
    fontWeight: '800',
    marginTop: 5,
  },

  sectionHeader: {
    marginBottom: 13,
  },

  sectionTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },

  sectionSubtitle: {
    color: MUTED,
    fontSize: 11,
    marginTop: 4,
  },

  formCard: {
    backgroundColor: SURFACE,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#252525',
    padding: 16,
  },

  inputLabel: {
    color: '#E8E8E8',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 10,
  },

  amountInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0C0C0C',
    borderWidth: 1,
    borderColor: '#303030',
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 56,
  },

  currencyPrefix: {
    color: ORANGE,
    fontSize: 16,
    fontWeight: '800',
    marginRight: 10,
  },

  amountInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 21,
    fontWeight: '800',
    paddingVertical: 0,
  },

  helperText: {
    color: MUTED,
    fontSize: 10,
    marginTop: 8,
    lineHeight: 15,
  },

  quickAmounts: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
    gap: 8,
  },

  quickAmount: {
    flex: 1,
    height: 35,
    borderRadius: 9,
    backgroundColor: SURFACE_LIGHT,
    borderWidth: 1,
    borderColor: '#303030',
    alignItems: 'center',
    justifyContent: 'center',
  },

  quickAmountDisabled: {
    opacity: 0.35,
  },

  quickAmountSelected: {
    backgroundColor: '#392415',
    borderColor: ORANGE,
  },

  quickAmountText: {
    color: '#BBBBBB',
    fontSize: 11,
    fontWeight: '700',
  },

  quickAmountTextSelected: {
    color: ORANGE_LIGHT,
  },

  maxButton: {
    height: 35,
    paddingHorizontal: 13,
    borderRadius: 9,
    backgroundColor: '#2A1B10',
    alignItems: 'center',
    justifyContent: 'center',
  },

  maxButtonText: {
    color: ORANGE_LIGHT,
    fontSize: 10,
    fontWeight: '900',
  },

  inputDivider: {
    height: 1,
    backgroundColor: '#292929',
    marginVertical: 19,
  },

  phoneInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0C0C0C',
    borderWidth: 1,
    borderColor: '#303030',
    borderRadius: 12,
    height: 53,
    paddingHorizontal: 12,
  },

  mpesaPrefix: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 13,
    borderRightWidth: 1,
    borderRightColor: '#333333',
  },

  mpesaPrefixText: {
    color: '#BBBBBB',
    fontSize: 11,
    fontWeight: '800',
    marginLeft: 7,
  },

  phoneInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14,
    paddingHorizontal: 12,
    paddingVertical: 0,
  },

  withdrawButton: {
    height: 53,
    borderRadius: 13,
    backgroundColor: ORANGE,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 22,
    gap: 9,
  },

  withdrawButtonDisabled: {
    opacity: 0.4,
  },

  withdrawButtonPressed: {
    backgroundColor: ORANGE_LIGHT,
  },

  withdrawButtonText: {
    color: '#17110B',
    fontSize: 13,
    fontWeight: '900',
  },

  minimumNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 13,
    gap: 8,
  },

  minimumNoticeText: {
    flex: 1,
    color: ORANGE_LIGHT,
    fontSize: 10,
    lineHeight: 15,
  },

  infoCard: {
    flexDirection: 'row',
    backgroundColor: '#17130F',
    borderWidth: 1,
    borderColor: '#3B2A1C',
    borderRadius: 15,
    padding: 14,
    marginTop: 16,
  },

  infoIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#302014',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 11,
  },

  infoContent: {
    flex: 1,
  },

  infoTitle: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    marginBottom: 7,
  },

  infoText: {
    color: '#A69A8F',
    fontSize: 10,
    lineHeight: 16,
    marginBottom: 5,
  },

  historySection: {
    marginTop: 29,
  },

  historyHeading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },

  historyCount: {
    minWidth: 29,
    height: 29,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: '#26190F',
    alignItems: 'center',
    justifyContent: 'center',
  },

  historyCountText: {
    color: ORANGE_LIGHT,
    fontSize: 11,
    fontWeight: '800',
  },

  historyCard: {
    backgroundColor: SURFACE,
    borderWidth: 1,
    borderColor: '#252525',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
  },

  historyTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  historyIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#2B1D12',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 11,
  },

  historyDetails: {
    flex: 1,
  },

  historyAmount: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },

  historyPhone: {
    color: MUTED,
    fontSize: 10,
    marginTop: 4,
  },

  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    paddingHorizontal: 9,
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
    backgroundColor: '#292929',
    marginVertical: 12,
  },

  historyBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 5,
  },

  historyDate: {
    color: MUTED,
    fontSize: 10,
  },

  referenceText: {
    color: '#55D9A1',
    fontSize: 10,
    fontWeight: '700',
  },

  rejectionNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    marginTop: 12,
    padding: 10,
    backgroundColor: '#301818',
    borderRadius: 9,
  },

  rejectionText: {
    flex: 1,
    color: '#FF9999',
    fontSize: 10,
    lineHeight: 15,
  },

  emptyState: {
    backgroundColor: SURFACE,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: '#252525',
    padding: 25,
    alignItems: 'center',
  },

  emptyIcon: {
    width: 52,
    height: 52,
    borderRadius: 17,
    backgroundColor: SURFACE_LIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },

  emptyTitle: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },

  emptyText: {
    color: MUTED,
    fontSize: 11,
    textAlign: 'center',
    marginTop: 6,
  },

  bottomSpace: {
    height: 35,
  },
});
