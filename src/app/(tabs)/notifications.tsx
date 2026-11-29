
import React, { useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  ScrollView,
  Pressable,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";

type NotificationType =
  | "live"
  | "follow"
  | "gift"
  | "wallet"
  | "system"
  | "comment";

type NotificationItem = {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  time: string;
  unread: boolean;
};

type FilterType = "All" | "Unread";

const INITIAL_NOTIFICATIONS: NotificationItem[] = [
  {
    id: "1",
    type: "live",
    title: "You're live!",
    message: "Your live session is now active. Share it with your audience.",
    time: "Just now",
    unread: true,
  },
  {
    id: "2",
    type: "follow",
    title: "New follower",
    message: "Someone started following your profile.",
    time: "12 min ago",
    unread: true,
  },
  {
    id: "3",
    type: "gift",
    title: "You received a gift",
    message: "A viewer sent you a gift during a live session.",
    time: "35 min ago",
    unread: true,
  },
  {
    id: "4",
    type: "comment",
    title: "New activity",
    message: "Someone interacted with your live session.",
    time: "1 hour ago",
    unread: false,
  },
  {
    id: "5",
    type: "wallet",
    title: "Wallet update",
    message: "Your creator earnings and wallet activity are available to view.",
    time: "Yesterday",
    unread: false,
  },
  {
    id: "6",
    type: "system",
    title: "Welcome to EntStream",
    message:
      "Your account is ready. Explore live sessions and connect with creators.",
    time: "2 days ago",
    unread: false,
  },
];

const FILTERS: FilterType[] = ["All", "Unread"];

const COLORS = {
  background: "#08090B",
  surface: "#111317",
  surfaceLight: "#191C21",
  border: "#24272D",
  orange: "#FF9626",
  orangeDark: "#352414",
  white: "#F7F7F7",
  secondary: "#9297A1",
  muted: "#646A75",
};

function getNotificationIcon(
  type: NotificationType
): keyof typeof Ionicons.glyphMap {
  switch (type) {
    case "live":
      return "radio";
    case "follow":
      return "person-add";
    case "gift":
      return "gift";
    case "wallet":
      return "wallet";
    case "comment":
      return "chatbubble-ellipses";
    case "system":
    default:
      return "notifications";
  }
}

function getNotificationColor(type: NotificationType) {
  switch (type) {
    case "live":
      return "#FF9626";
    case "follow":
      return "#FFB15C";
    case "gift":
      return "#F59B38";
    case "wallet":
      return "#E99A45";
    case "comment":
      return "#D88B39";
    case "system":
    default:
      return "#A8A18F";
  }
}

export default function NotificationsScreen() {
  const router = useRouter();

  const [notifications, setNotifications] =
    useState<NotificationItem[]>(INITIAL_NOTIFICATIONS);

  const [activeFilter, setActiveFilter] =
    useState<FilterType>("All");

  const unreadCount = useMemo(
    () => notifications.filter(item => item.unread).length,
    [notifications]
  );

  const visibleNotifications = useMemo(() => {
    if (activeFilter === "Unread") {
      return notifications.filter(item => item.unread);
    }

    return notifications;
  }, [notifications, activeFilter]);

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/(tabs)");
    }
  };

  const markAllAsRead = () => {
    setNotifications(current =>
      current.map(item => ({
        ...item,
        unread: false,
      }))
    );
  };

  const markAsRead = (id: string) => {
    setNotifications(current =>
      current.map(item =>
        item.id === id
          ? { ...item, unread: false }
          : item
      )
    );
  };

  const handleNotificationPress = (item: NotificationItem) => {
    markAsRead(item.id);

    // Notification destinations can be connected to their
    // respective application routes when those features are ready.
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      <StatusBar
        barStyle="light-content"
        backgroundColor={COLORS.background}
      />

      <View style={styles.container}>
        <View style={styles.header}>
          <Pressable
            onPress={goBack}
            style={styles.backButton}
            hitSlop={10}
          >
            <Ionicons
              name="arrow-back"
              size={22}
              color={COLORS.white}
            />
          </Pressable>

          <View style={styles.headerTitleContainer}>
            <Text style={styles.headerTitle}>
              Notifications
            </Text>
          </View>
        </View>

        <View style={styles.summaryCard}>
          <View style={styles.summaryIcon}>
            <Ionicons
              name="notifications"
              size={23}
              color={COLORS.orange}
            />
          </View>

          <View style={styles.summaryTextContainer}>
            <Text style={styles.summaryTitle}>
              {unreadCount === 0
                ? "You're all caught up"
                : `${unreadCount} new notification${
                    unreadCount === 1 ? "" : "s"
                  }`}
            </Text>

            <Text style={styles.summarySubtitle}>
              {unreadCount === 0
                ? "There is nothing new to review"
                : "Here's what's happening on EntStream"}
            </Text>
          </View>

          <View style={styles.summaryCount}>
            <Text style={styles.summaryCountText}>
              {unreadCount}
            </Text>
          </View>
        </View>

        <View style={styles.filterHeader}>
          <View style={styles.filterTabs}>
            {FILTERS.map(filter => {
              const selected = activeFilter === filter;

              return (
                <Pressable
                  key={filter}
                  onPress={() => setActiveFilter(filter)}
                  style={[
                    styles.filterButton,
                    selected && styles.filterButtonActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.filterText,
                      selected && styles.filterTextActive,
                    ]}
                  >
                    {filter}
                  </Text>

                  {filter === "Unread" && unreadCount > 0 && (
                    <View style={styles.filterBadge}>
                      <Text style={styles.filterBadgeText}>
                        {unreadCount}
                      </Text>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>

          <Pressable
            onPress={markAllAsRead}
            disabled={unreadCount === 0}
            style={styles.markAllButton}
          >
            <Ionicons
              name="checkmark-done"
              size={15}
              color={
                unreadCount === 0
                  ? COLORS.muted
                  : COLORS.orange
              }
            />

            <Text
              style={[
                styles.markAllText,
                unreadCount === 0 && styles.disabledText,
              ]}
            >
              Mark all read
            </Text>
          </Pressable>
        </View>

        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {visibleNotifications.length > 0 ? (
            <>
              <Text style={styles.sectionLabel}>
                RECENT ACTIVITY
              </Text>

              {visibleNotifications.map(item => {
                const iconColor = getNotificationColor(item.type);

                return (
                  <Pressable
                    key={item.id}
                    onPress={() => handleNotificationPress(item)}
                    style={[
                      styles.notificationCard,
                      item.unread && styles.notificationCardUnread,
                    ]}
                  >
                    <View
                      style={[
                        styles.notificationIcon,
                        {
                          backgroundColor: `${iconColor}18`,
                        },
                      ]}
                    >
                      <Ionicons
                        name={getNotificationIcon(item.type)}
                        size={21}
                        color={iconColor}
                      />
                    </View>

                    <View style={styles.notificationContent}>
                      <View style={styles.notificationTitleRow}>
                        <Text
                          style={[
                            styles.notificationTitle,
                            item.unread &&
                              styles.notificationTitleUnread,
                          ]}
                          numberOfLines={1}
                        >
                          {item.title}
                        </Text>

                        {item.unread && (
                          <View style={styles.unreadDot} />
                        )}
                      </View>

                      <Text
                        style={styles.notificationMessage}
                        numberOfLines={2}
                      >
                        {item.message}
                      </Text>

                      <Text style={styles.notificationTime}>
                        {item.time}
                      </Text>
                    </View>

                    <Ionicons
                      name="chevron-forward"
                      size={17}
                      color={COLORS.muted}
                      style={styles.notificationChevron}
                    />
                  </Pressable>
                );
              })}

              <View style={styles.bottomNote}>
                <Ionicons
                  name="shield-checkmark-outline"
                  size={15}
                  color={COLORS.muted}
                />

                <Text style={styles.bottomNoteText}>
                  You're up to date with your EntStream activity
                </Text>
              </View>
            </>
          ) : (
            <View style={styles.emptyState}>
              <View style={styles.emptyIconOuter}>
                <View style={styles.emptyIconInner}>
                  <Ionicons
                    name="notifications-off-outline"
                    size={35}
                    color={COLORS.orange}
                  />
                </View>
              </View>

              <Text style={styles.emptyTitle}>
                {activeFilter === "Unread"
                  ? "No unread notifications"
                  : "No notifications yet"}
              </Text>

              <Text style={styles.emptyDescription}>
                {activeFilter === "Unread"
                  ? "You're all caught up. New activity will appear here."
                  : "When something happens on EntStream, you'll see it here."}
              </Text>

              {activeFilter === "Unread" &&
                notifications.length > 0 && (
                  <Pressable
                    onPress={() => setActiveFilter("All")}
                    style={styles.emptyAction}
                  >
                    <Text style={styles.emptyActionText}>
                      View all notifications
                    </Text>

                    <Ionicons
                      name="arrow-forward"
                      size={16}
                      color={COLORS.background}
                    />
                  </Pressable>
                )}
            </View>
          )}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
    paddingTop: Platform.OS === "android" ? 8 : 0,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 20,
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 13,
  },
  headerTitleContainer: {
    flex: 1,
  },
  headerTitle: {
    color: COLORS.white,
    fontSize: 21,
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  summaryCard: {
    marginHorizontal: 18,
    marginBottom: 22,
    minHeight: 86,
    borderRadius: 18,
    paddingHorizontal: 15,
    paddingVertical: 15,
    backgroundColor: "#17140F",
    borderWidth: 1,
    borderColor: "#4A3019",
    flexDirection: "row",
    alignItems: "center",
  },
  summaryIcon: {
    width: 46,
    height: 46,
    borderRadius: 15,
    backgroundColor: "#352414",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  summaryTextContainer: {
    flex: 1,
  },
  summaryTitle: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: "800",
  },
  summarySubtitle: {
    color: COLORS.secondary,
    fontSize: 11,
    marginTop: 5,
  },
  summaryCount: {
    minWidth: 29,
    height: 29,
    paddingHorizontal: 7,
    borderRadius: 10,
    backgroundColor: COLORS.orange,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 8,
  },
  summaryCountText: {
    color: COLORS.background,
    fontSize: 13,
    fontWeight: "900",
  },
  filterHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    marginBottom: 17,
  },
  filterTabs: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  filterButton: {
    minHeight: 35,
    paddingHorizontal: 15,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  filterButtonActive: {
    backgroundColor: COLORS.orange,
    borderColor: COLORS.orange,
  },
  filterText: {
    color: COLORS.secondary,
    fontSize: 12,
    fontWeight: "700",
  },
  filterTextActive: {
    color: COLORS.background,
  },
  filterBadge: {
    minWidth: 17,
    height: 17,
    borderRadius: 6,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#29221A",
  },
  filterBadgeText: {
    color: COLORS.orange,
    fontSize: 9,
    fontWeight: "900",
  },
  markAllButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 7,
  },
  markAllText: {
    color: COLORS.orange,
    fontSize: 10,
    fontWeight: "700",
  },
  disabledText: {
    color: COLORS.muted,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingBottom: 35,
    flexGrow: 1,
  },
  sectionLabel: {
    color: COLORS.muted,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.3,
    marginBottom: 12,
  },
  notificationCard: {
    minHeight: 91,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 13,
    marginBottom: 9,
    borderRadius: 16,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  notificationCardUnread: {
    backgroundColor: "#15130F",
    borderColor: "#49321C",
  },
  notificationIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  notificationContent: {
    flex: 1,
    minWidth: 0,
  },
  notificationTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 5,
  },
  notificationTitle: {
    flex: 1,
    color: "#D5D6DA",
    fontSize: 13,
    fontWeight: "700",
  },
  notificationTitleUnread: {
    color: COLORS.white,
  },
  unreadDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.orange,
    marginLeft: 8,
  },
  notificationMessage: {
    color: COLORS.secondary,
    fontSize: 11,
    lineHeight: 16,
  },
  notificationTime: {
    color: COLORS.muted,
    fontSize: 10,
    marginTop: 7,
    fontWeight: "600",
  },
  notificationChevron: {
    marginLeft: 7,
  },
  bottomNote: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingTop: 19,
    paddingBottom: 12,
  },
  bottomNoteText: {
    color: COLORS.muted,
    fontSize: 10,
  },
  emptyState: {
    flex: 1,
    minHeight: 390,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
  },
  emptyIconOuter: {
    width: 100,
    height: 100,
    borderRadius: 32,
    backgroundColor: "#1C1711",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 23,
  },
  emptyIconInner: {
    width: 72,
    height: 72,
    borderRadius: 24,
    backgroundColor: "#302216",
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: {
    color: COLORS.white,
    fontSize: 18,
    fontWeight: "800",
    textAlign: "center",
  },
  emptyDescription: {
    color: COLORS.secondary,
    fontSize: 12,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 9,
    maxWidth: 260,
  },
  emptyAction: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: COLORS.orange,
    paddingHorizontal: 17,
    height: 42,
    borderRadius: 12,
    marginTop: 20,
  },
  emptyActionText: {
    color: COLORS.background,
    fontSize: 12,
    fontWeight: "800",
  },
});
