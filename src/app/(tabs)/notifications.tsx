import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Platform,
  ActivityIndicator,
} from 'react-native';
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter, useFocusEffect } from 'expo-router';
import {
  COLORS,
  RADIUS,
  SCREEN,
  SPACING,
  TYPOGRAPHY,
} from '../../theme';
import {
  NotificationItem,
  fetchNotifications,
  markNotificationRead,
  markAllNotificationsRead,
} from '../../lib/notifications';

type FilterType = 'All' | 'Unread';
const FILTERS: FilterType[] = ['All', 'Unread'];

function getNotificationIcon(type: string): keyof typeof Feather.glyphMap {
  switch (type) {
    case 'live': return 'radio';
    case 'follow': return 'user-plus';
    case 'gift': return 'gift';
    case 'wallet': return 'credit-card';
    case 'comment': return 'message-circle';
    default: return 'bell';
  }
}

function getNotificationColor(type: string): string {
  switch (type) {
    case 'live': return COLORS.primary;
    case 'follow': return '#6EB6FF';
    case 'gift': return '#F5B749';
    case 'wallet': return COLORS.success;
    case 'comment': return '#B896E6';
    default: return COLORS.textSecondary;
  }
}

export default function NotificationsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState<FilterType>('All');

  useFocusEffect(
    useCallback(() => {
      let isActive = true;
      
      async function load() {
        setLoading(true);
        const data = await fetchNotifications();
        if (isActive) {
          setNotifications(data);
          setLoading(false);
        }
      }
      
      void load();
      return () => { isActive = false; };
    }, [])
  );

  const unreadCount = useMemo(
    () => notifications.filter((item) => item.unread).length,
    [notifications]
  );

  const visibleNotifications = useMemo(() => {
    if (activeFilter === 'Unread') {
      return notifications.filter((item) => item.unread);
    }
    return notifications;
  }, [notifications, activeFilter]);

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  };

  const handleMarkAll = async () => {
    if (unreadCount === 0) return;
    
    setNotifications((current) =>
      current.map((item) => ({ ...item, unread: false }))
    );
    await markAllNotificationsRead();
  };

  const handlePress = async (item: NotificationItem) => {
    if (item.unread) {
      setNotifications((current) =>
        current.map((n) => (n.id === item.id ? { ...n, unread: false } : n))
      );
      await markNotificationRead(item.id);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View
        style={[
          styles.container,
          Platform.OS === 'android' && { paddingTop: SPACING.sm },
        ]}
      >
        <View style={styles.header}>
          <Pressable
            onPress={goBack}
            style={({ pressed }) => [
              styles.backButton,
              pressed && styles.pressed,
            ]}
            hitSlop={10}
          >
            <Feather name="arrow-left" size={20} color={COLORS.textPrimary} />
          </Pressable>

          <View style={styles.headerTitleContainer}>
            <Text style={styles.headerTitle}>Notifications</Text>
          </View>
        </View>

        <View style={styles.summaryCard}>
          <View style={styles.summaryIcon}>
            <Feather name="bell" size={22} color={COLORS.primary} />
          </View>

          <View style={styles.summaryTextContainer}>
            <Text style={styles.summaryTitle}>
              {unreadCount === 0
                ? "You're all caught up"
                : `${unreadCount} new notification${unreadCount === 1 ? '' : 's'}`}
            </Text>
            <Text style={styles.summarySubtitle}>
              {unreadCount === 0
                ? 'There is nothing new to review'
                : "Here's what's happening on EntStream"}
            </Text>
          </View>

          <View style={styles.summaryCount}>
            <Text style={styles.summaryCountText}>{unreadCount}</Text>
          </View>
        </View>

        <View style={styles.filterHeader}>
          <View style={styles.filterTabs}>
            {FILTERS.map((filter) => {
              const selected = activeFilter === filter;
              return (
                <Pressable
                  key={filter}
                  onPress={() => setActiveFilter(filter)}
                  style={({ pressed }) => [
                    styles.filterButton,
                    selected && styles.filterButtonActive,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.filterText, selected && styles.filterTextActive]}>
                    {filter}
                  </Text>
                  {filter === 'Unread' && unreadCount > 0 && (
                    <View style={[styles.filterBadge, selected && styles.filterBadgeActive]}>
                      <Text style={[styles.filterBadgeText, selected && styles.filterBadgeTextActive]}>
                        {unreadCount}
                      </Text>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>

          <Pressable
            onPress={handleMarkAll}
            disabled={unreadCount === 0}
            style={({ pressed }) => [
              styles.markAllButton,
              pressed && unreadCount > 0 && styles.pressed,
            ]}
            hitSlop={6}
          >
            <Feather
              name="check-circle"
              size={14}
              color={unreadCount === 0 ? COLORS.textTertiary : COLORS.primary}
            />
            <Text style={[styles.markAllText, unreadCount === 0 && styles.disabledText]}>
              Mark all read
            </Text>
          </Pressable>
        </View>

        {loading ? (
          <View style={styles.loadingState}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={styles.loadingText}>Loading notifications...</Text>
          </View>
        ) : (
          <ScrollView
            style={styles.scrollView}
            contentContainerStyle={[
              styles.scrollContent,
              { paddingBottom: insets.bottom + SPACING.xl },
            ]}
            showsVerticalScrollIndicator={false}
          >
            {visibleNotifications.length > 0 ? (
              <>
                <Text style={styles.sectionLabel}>RECENT ACTIVITY</Text>

                {visibleNotifications.map((item) => {
                  const iconColor = getNotificationColor(item.type);

                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => handlePress(item)}
                      style={({ pressed }) => [
                        styles.notificationCard,
                        item.unread && styles.notificationCardUnread,
                        pressed && styles.pressed,
                      ]}
                    >
                      <View
                        style={[
                          styles.notificationIcon,
                          { backgroundColor: `${iconColor}1A` },
                        ]}
                      >
                        <Feather
                          name={getNotificationIcon(item.type)}
                          size={19}
                          color={iconColor}
                        />
                      </View>

                      <View style={styles.notificationContent}>
                        <View style={styles.notificationTitleRow}>
                          <Text
                            style={[
                              styles.notificationTitle,
                              item.unread && styles.notificationTitleUnread,
                            ]}
                            numberOfLines={1}
                          >
                            {item.title}
                          </Text>
                          {item.unread && <View style={styles.unreadDot} />}
                        </View>

                        <Text style={styles.notificationMessage} numberOfLines={2}>
                          {item.message}
                        </Text>
                      </View>

                      <Feather
                        name="chevron-right"
                        size={16}
                        color={COLORS.textTertiary}
                        style={styles.notificationChevron}
                      />
                    </Pressable>
                  );
                })}
              </>
            ) : (
              <View style={styles.emptyState}>
                <View style={styles.emptyIconOuter}>
                  <Feather name="bell-off" size={32} color={COLORS.primary} />
                </View>
                <Text style={styles.emptyTitle}>
                  {activeFilter === 'Unread' ? 'No unread notifications' : 'No notifications yet'}
                </Text>
                <Text style={styles.emptyDescription}>
                  {activeFilter === 'Unread'
                    ? "You're all caught up. New activity will appear here."
                    : "When something happens on EntStream, you'll see it here."}
                </Text>
                {activeFilter === 'Unread' && notifications.length > 0 && (
                  <Pressable
                    onPress={() => setActiveFilter('All')}
                    style={({ pressed }) => [
                      styles.emptyAction,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.emptyActionText}>View all notifications</Text>
                    <Feather name="arrow-right" size={15} color={COLORS.textInverse} />
                  </Pressable>
                )}
              </View>
            )}
          </ScrollView>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  container: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: SCREEN.paddingX,
    paddingTop: SPACING.sm, paddingBottom: SPACING.lg,
  },
  backButton: {
    width: 40, height: 40, borderRadius: RADIUS.md, backgroundColor: COLORS.surface,
    borderWidth: 1, borderColor: COLORS.border, alignItems: 'center',
    justifyContent: 'center', marginRight: SPACING.sm + 2, flexShrink: 0,
  },
  headerTitleContainer: { flex: 1 },
  headerTitle: { ...TYPOGRAPHY.h2, color: COLORS.textPrimary },
  summaryCard: {
    marginHorizontal: SCREEN.paddingX, marginBottom: SPACING.lg, minHeight: 84,
    borderRadius: RADIUS.lg, paddingHorizontal: SPACING.md, paddingVertical: SPACING.md,
    backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.primaryBorder,
    flexDirection: 'row', alignItems: 'center',
  },
  summaryIcon: {
    width: 44, height: 44, borderRadius: 10, backgroundColor: COLORS.primaryMuted,
    alignItems: 'center', justifyContent: 'center', marginRight: SPACING.sm + 2,
    alignSelf: 'center', flexShrink: 0,
  },
  summaryTextContainer: { flex: 1 },
  summaryTitle: { ...TYPOGRAPHY.body, fontWeight: '700', color: COLORS.textPrimary },
  summarySubtitle: { ...TYPOGRAPHY.caption, color: COLORS.textSecondary, marginTop: 4 },
  summaryCount: {
    minWidth: 28, height: 28, paddingHorizontal: SPACING.xs, borderRadius: RADIUS.sm,
    backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center',
    marginLeft: SPACING.sm, alignSelf: 'center', flexShrink: 0,
  },
  summaryCountText: { ...TYPOGRAPHY.label, color: COLORS.textInverse, fontWeight: '800' },
  filterHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: SCREEN.paddingX, marginBottom: SPACING.md,
  },
  filterTabs: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  filterButton: {
    minHeight: 34, paddingHorizontal: SPACING.md, borderRadius: RADIUS.sm,
    borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.xs,
  },
  filterButtonActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  filterText: { ...TYPOGRAPHY.label, color: COLORS.textSecondary },
  filterTextActive: { color: COLORS.textInverse },
  filterBadge: {
    minWidth: 16, height: 16, borderRadius: RADIUS.xs, paddingHorizontal: 3,
    alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.primaryMuted,
  },
  filterBadgeActive: { backgroundColor: 'rgba(11,12,14,0.18)' },
  filterBadgeText: { fontSize: 9, fontWeight: '800', color: COLORS.primary },
  filterBadgeTextActive: { color: COLORS.textInverse },
  markAllButton: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: SPACING.xs },
  markAllText: { ...TYPOGRAPHY.caption, fontWeight: '700', color: COLORS.primary },
  disabledText: { color: COLORS.textTertiary },
  scrollView: { flex: 1 },
  scrollContent: { paddingHorizontal: SCREEN.paddingX, flexGrow: 1 },
  sectionLabel: { ...TYPOGRAPHY.label, color: COLORS.textTertiary, marginBottom: SPACING.sm, letterSpacing: 0.6 },
  notificationCard: {
    minHeight: 88, flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.sm + 2,
    paddingVertical: SPACING.sm + 2, marginBottom: SPACING.xs + 2, borderRadius: RADIUS.md,
    backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border,
  },
  notificationCardUnread: { backgroundColor: COLORS.surfaceRaised, borderColor: COLORS.primaryBorder },
  notificationIcon: {
    width: 42, height: 42, borderRadius: 10, // <--- Changed from RADIUS.md (12) to 10 for a tighter, cleaner square
    alignItems: 'center', justifyContent: 'center', marginRight: SPACING.sm + 2,
    alignSelf: 'center', flexShrink: 0,
  },
  notificationContent: { flex: 1, minWidth: 0 },
  notificationTitleRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  notificationTitle: { flex: 1, ...TYPOGRAPHY.bodySm, color: COLORS.textSecondary, fontWeight: '600' },
  notificationTitleUnread: { color: COLORS.textPrimary, fontWeight: '700' },
  unreadDot: { width: 7, height: 7, borderRadius: RADIUS.pill, backgroundColor: COLORS.primary, marginLeft: SPACING.xs },
  notificationMessage: { ...TYPOGRAPHY.caption, color: COLORS.textSecondary, lineHeight: 16 },
  notificationChevron: { marginLeft: SPACING.xs, alignSelf: 'center', flexShrink: 0 },
  emptyState: {
    flex: 1, minHeight: 380, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SPACING.xl,
  },
  emptyIconOuter: {
    width: 96, height: 96, borderRadius: 24, backgroundColor: COLORS.primaryMuted,
    alignItems: 'center', justifyContent: 'center', marginBottom: SPACING.lg,
  },
  emptyTitle: { ...TYPOGRAPHY.h3, color: COLORS.textPrimary, textAlign: 'center' },
  emptyDescription: {
    ...TYPOGRAPHY.bodySm, color: COLORS.textSecondary, lineHeight: 19,
    textAlign: 'center', marginTop: SPACING.xs, maxWidth: 260,
  },
  emptyAction: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.xs,
    backgroundColor: COLORS.primary, paddingHorizontal: SPACING.md, height: 42,
    borderRadius: RADIUS.md, marginTop: SPACING.lg,
  },
  emptyActionText: { ...TYPOGRAPHY.label, color: COLORS.textInverse, fontWeight: '800' },
  loadingState: { flex: 1, alignItems: 'center', justifyContent: 'center', marginTop: 50 },
  loadingText: { ...TYPOGRAPHY.bodySm, color: COLORS.textSecondary, marginTop: SPACING.sm },
  pressed: { opacity: 0.85 },
});