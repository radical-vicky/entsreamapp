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

type NotificationItem = {
  id: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, any> | null;
  read_at: string | null;
  created_at: string;
};

function notificationIcon(type: string): React.ComponentProps<typeof Feather>["name"] {
  switch (type.toLowerCase()) {
    case "live":
    case "live_started":
      return "radio";
    case "reward":
    case "earning":
      return "award";
    case "wallet":
    case "payment":
      return "credit-card";
    case "verification":
      return "shield";
    case "message":
      return "message-circle";
    case "security":
      return "lock";
    case "system":
      return "bell";
    default:
      return "bell";
  }
}

function notificationColor(type: string) {
  switch (type.toLowerCase()) {
    case "reward":
    case "earning":
    case "wallet":
    case "payment":
      return C.gold;
    case "verification":
      return C.green;
    case "security":
      return "#C5A2FF";
    default:
      return C.orange;
  }
}

function timeAgo(value: string) {
  const date = new Date(value);
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));

  if (Number.isNaN(date.getTime())) return "";

  if (seconds < 60) return "Just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;

  return date.toLocaleDateString();
}

export default function NotificationsScreen() {
  const router = useRouter();

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState("");

  const loadNotifications = useCallback(async () => {
    try {
      setError("");

      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError) throw authError;

      const user = authData.user;

      if (!user) {
        router.replace("/welcome");
        return;
      }

      const { data, error: queryError } = await supabase
        .from("entstream_notifications")
        .select("id, type, title, body, data, read_at, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(100);

      if (queryError) throw queryError;

      setItems((data || []) as NotificationItem[]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load your notifications."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      loadNotifications();
    }, [loadNotifications])
  );

  React.useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;

    let active = true;

    async function subscribe() {
      const { data } = await supabase.auth.getUser();
      if (!active || !data.user) return;

      channel = supabase
        .channel(`entstream-notifications-${data.user.id}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "entstream_notifications",
            filter: `user_id=eq.${data.user.id}`,
          },
          () => {
            loadNotifications();
          }
        )
        .subscribe();
    }

    subscribe();

    return () => {
      active = false;
      if (channel) supabase.removeChannel(channel);
    };
  }, [loadNotifications]);

  const unreadCount = items.filter((item) => !item.read_at).length;

  const markRead = async (item: NotificationItem) => {
    if (item.read_at) return;

    const timestamp = new Date().toISOString();

    setItems((current) =>
      current.map((notification) =>
        notification.id === item.id
          ? { ...notification, read_at: timestamp }
          : notification
      )
    );

    const { error: updateError } = await supabase
      .from("entstream_notifications")
      .update({ read_at: timestamp })
      .eq("id", item.id)
      .is("read_at", null);

    if (updateError) {
      setItems((current) =>
        current.map((notification) =>
          notification.id === item.id
            ? { ...notification, read_at: null }
            : notification
        )
      );
      setError(updateError.message);
    }
  };

  const markAllRead = async () => {
    if (unreadCount === 0 || markingAll) return;

    setMarkingAll(true);
    setError("");

    const timestamp = new Date().toISOString();

    try {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError) throw authError;
      if (!authData.user) throw new Error("You are not signed in.");

      const { error: updateError } = await supabase
        .from("entstream_notifications")
        .update({ read_at: timestamp })
        .eq("user_id", authData.user.id)
        .is("read_at", null);

      if (updateError) throw updateError;

      setItems((current) =>
        current.map((item) =>
          item.read_at ? item : { ...item, read_at: timestamp }
        )
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update notifications."
      );
    } finally {
      setMarkingAll(false);
    }
  };

  const openNotification = async (item: NotificationItem) => {
    await markRead(item);

    const data = item.data || {};

    if (data.session_id && typeof data.session_id === "string") {
      router.push({
        pathname: "/stream/[id]",
        params: { id: data.session_id },
      } as any);
      return;
    }

    const allowedRoutes = [
      "/wallet",
      "/earnings",
      "/messages",
      "/profile",
      "/settings",
      "/golive",
      "/notifications",
    ];

    if (
      typeof data.route === "string" &&
      allowedRoutes.includes(data.route)
    ) {
      router.push(data.route as any);
    }
  };

  const renderItem = ({ item }: { item: NotificationItem }) => {
    const color = notificationColor(item.type);

    return (
      <Pressable
        onPress={() => openNotification(item)}
        style={({ pressed }) => [
          styles.notification,
          !item.read_at && styles.unreadNotification,
          pressed && { opacity: 0.72 },
        ]}
      >
        <View style={[styles.iconBox, { backgroundColor: `${color}18` }]}>
          <Feather
            name={notificationIcon(item.type)}
            size={19}
            color={color}
          />
        </View>

        <View style={styles.notificationContent}>
          <View style={styles.notificationHeading}>
            <Text style={styles.notificationTitle} numberOfLines={2}>
              {item.title}
            </Text>
            {!item.read_at ? <View style={styles.unreadDot} /> : null}
          </View>

          {item.body ? (
            <Text style={styles.notificationBody}>{item.body}</Text>
          ) : null}

          <Text style={styles.notificationTime}>
            {timeAgo(item.created_at)}
          </Text>
        </View>

        <Feather name="chevron-right" size={16} color="#656A73" />
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <StatusBar barStyle="light-content" />

      <View style={styles.header}>
        <View>
          <Text style={styles.heading}>Notifications</Text>
          <Text style={styles.subtitle}>
            Updates about your EntStream account
          </Text>
        </View>
      </View>

      <View style={styles.toolbar}>
        <View style={styles.countPill}>
          <Text style={styles.countText}>
            {unreadCount} unread
          </Text>
        </View>

        <Pressable
          onPress={markAllRead}
          disabled={unreadCount === 0 || markingAll}
          style={({ pressed }) => [
            styles.markAllButton,
            pressed && { opacity: 0.7 },
            unreadCount === 0 && { opacity: 0.4 },
          ]}
        >
          {markingAll ? (
            <ActivityIndicator size="small" color={C.orange} />
          ) : (
            <Feather name="check-circle" size={13} color={C.orange} />
          )}
          <Text style={styles.markAllText}>Mark all as read</Text>
        </Pressable>
      </View>

      {error ? (
        <View style={styles.errorBox}>
          <Feather name="alert-circle" size={15} color={C.orange} />
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={loadNotifications}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator color={C.orange} size="large" />
          <Text style={styles.loadingText}>Loading notifications...</Text>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={[
            styles.list,
            items.length === 0 && styles.emptyList,
          ]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={async () => {
                setRefreshing(true);
                await loadNotifications();
              }}
              tintColor={C.orange}
              colors={[C.orange]}
            />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <Feather name="bell-off" size={27} color={C.orange} />
              </View>
              <Text style={styles.emptyTitle}>You're all caught up</Text>
              <Text style={styles.emptyText}>
                New account updates, creator rewards and live activity
                notifications will appear here.
              </Text>
            </View>
          }
          ListFooterComponent={<View style={{ height: 30 }} />}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: {
    paddingHorizontal: 17,
    paddingTop: 17,
    paddingBottom: 20,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  eyebrow: {
    color: C.orange,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 2,
  },
  heading: {
    color: C.white,
    fontSize: 25,
    fontWeight: "900",
    marginTop: 6,
  },
  subtitle: { color: C.muted, fontSize: 9, marginTop: 5 },
  headerIcon: {
    width: 46,
    height: 46,
    borderRadius: 15,
    backgroundColor: "#302216",
    borderWidth: 1,
    borderColor: "#604021",
    alignItems: "center",
    justifyContent: "center",
  },
  headerDot: {
    position: "absolute",
    right: 9,
    top: 8,
    width: 7,
    height: 7,
    borderRadius: 5,
    backgroundColor: C.green,
    borderWidth: 1,
    borderColor: "#302216",
  },
  toolbar: {
    marginHorizontal: 16,
    marginBottom: 12,
    paddingVertical: 11,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: C.border,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  countPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 7,
    backgroundColor: C.panel2,
  },
  countText: { color: C.muted, fontSize: 9, fontWeight: "800" },
  markAllButton: { flexDirection: "row", alignItems: "center", gap: 6 },
  markAllText: { color: C.orange, fontSize: 9, fontWeight: "800" },
  list: { paddingHorizontal: 16, paddingTop: 3 },
  notification: {
    minHeight: 83,
    padding: 12,
    marginBottom: 9,
    borderRadius: 13,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  unreadNotification: {
    backgroundColor: "#17140F",
    borderColor: "#50351F",
  },
  iconBox: {
    width: 41,
    height: 41,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  notificationContent: { flex: 1 },
  notificationHeading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  notificationTitle: {
    color: C.white,
    fontSize: 10,
    fontWeight: "900",
    flex: 1,
  },
  unreadDot: {
    width: 7,
    height: 7,
    borderRadius: 5,
    backgroundColor: C.orange,
  },
  notificationBody: {
    color: C.muted,
    fontSize: 9,
    lineHeight: 15,
    marginTop: 5,
  },
  notificationTime: {
    color: "#747983",
    fontSize: 8,
    marginTop: 7,
  },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: 11 },
  loadingText: { color: C.muted, fontSize: 10 },
  emptyList: { flexGrow: 1 },
  empty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    paddingVertical: 65,
  },
  emptyIcon: {
    width: 62,
    height: 62,
    borderRadius: 20,
    backgroundColor: "#302216",
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: {
    color: C.white,
    fontSize: 15,
    fontWeight: "900",
    marginTop: 17,
  },
  emptyText: {
    color: C.muted,
    fontSize: 10,
    lineHeight: 17,
    textAlign: "center",
    marginTop: 8,
  },
  errorBox: {
    marginHorizontal: 16,
    marginBottom: 10,
    padding: 11,
    borderRadius: 10,
    backgroundColor: "#302016",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  errorText: { color: "#F2B77E", fontSize: 9, flex: 1 },
  retryText: { color: C.orange, fontSize: 9, fontWeight: "900" },
});
