
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import { supabase } from "../../lib/supabase";

const C = {
  bg: "#08090B",
  panel: "#111317",
  panel2: "#191C21",
  border: "#282C33",
  orange: "#FF9626",
  orangeLight: "#FFB15C",
  white: "#FFFFFF",
  muted: "#92969F",
  green: "#35C98A",
};

type Conversation = {
  conversation_id: string;
  other_user_id: string;
  display_name: string;
  username: string;
  last_message: string | null;
  last_message_at: string | null;
  unread_count: number;
};

type Person = {
  user_id: string;
  display_name: string;
  username: string;
};

type DirectMessage = {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
};

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "E"
  );
}

function formatTime(value: string | null) {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  const now = new Date();

  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  return date.toLocaleDateString([], {
    day: "numeric",
    month: "short",
  });
}

export default function MessagesScreen() {
  const [userId, setUserId] = useState("");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [search, setSearch] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [messageText, setMessageText] = useState("");
  const [inboxFilter, setInboxFilter] = useState<"all" | "unread">("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searching, setSearching] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const listRef = useRef<FlatList<DirectMessage>>(null);
  const searchInputRef = useRef<TextInput>(null);

  // Keep the latest conversation and callbacks available to Realtime
  // without recreating the subscription every time the screen changes.
  const selectedConversationIdRef = useRef<string | null>(null);
  const loadInboxRef = useRef<() => Promise<void>>(async () => {});
  const loadMessagesRef = useRef<
    (conversationId: string) => Promise<void>
  >(async () => {});

  selectedConversationIdRef.current = selected?.conversation_id ?? null;

  const loadInbox = useCallback(async () => {
    const { data, error: requestError } = await supabase.rpc(
      "list_direct_conversations"
    );

    if (requestError) {
      setError(requestError.message);
      return;
    }

    setError("");
    setConversations((data || []) as Conversation[]);
  }, []);

  const loadMessages = useCallback(
    async (conversationId: string) => {
      const { data, error: requestError } = await supabase
        .from("direct_messages")
        .select("id, conversation_id, sender_id, body, created_at, read_at")
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: true })
        .limit(200);

      if (requestError) {
        setError(requestError.message);
        return;
      }

      setMessages((data || []) as DirectMessage[]);

      const { error: readError } = await supabase.rpc(
        "mark_direct_messages_read",
        {
          target_conversation_id: conversationId,
        }
      );

      if (readError) {
        console.warn("Unable to mark messages as read:", readError.message);
      }

      await loadInbox();
    },
    [loadInbox]
  );

  // Update callback refs whenever the callbacks change.
  loadInboxRef.current = loadInbox;
  loadMessagesRef.current = loadMessages;

  useEffect(() => {
    let active = true;

    const initialise = async () => {
      const { data, error: authError } = await supabase.auth.getUser();

      if (!active) return;

      if (authError || !data.user) {
        setError("Sign in to use EntStream messages.");
        setLoading(false);
        return;
      }

      setUserId(data.user.id);

      await loadInbox();

      if (active) {
        setLoading(false);
      }
    };

    initialise();

    return () => {
      active = false;
    };
  }, [loadInbox]);

  useFocusEffect(
    useCallback(() => {
      if (userId) {
        loadInbox();
      }
    }, [userId, loadInbox])
  );

  // One inbox subscription per authenticated screen lifecycle.
  // Its unique topic prevents reuse of an already-subscribed channel.
  useEffect(() => {
    if (!userId) return;

    let active = true;

    const uniqueChannelName =
      `entstream-inbox-${userId}-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 8)}`;

    const channel = supabase
      .channel(uniqueChannelName)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "direct_messages",
        },
        () => {
          if (!active) return;

          void loadInboxRef.current();

          const conversationId = selectedConversationIdRef.current;

          if (conversationId) {
            void loadMessagesRef.current(conversationId);
          }
        }
      )
      .subscribe((status, subscriptionError) => {
        if (!active) return;

        if (subscriptionError) {
          console.warn(
            "Messages Realtime subscription error:",
            subscriptionError.message
          );
        }

        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.warn(
            "Messages Realtime channel status:",
            status
          );
        }
      });

    return () => {
      active = false;

      // Remove only the channel created by this effect.
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  useEffect(() => {
    const term = search.trim();

    if (term.length < 2) {
      setPeople([]);
      setSearching(false);
      return;
    }

    let cancelled = false;

    setSearching(true);

    const timer = setTimeout(async () => {
      const { data, error: searchError } = await supabase.rpc(
        "search_entstream_users",
        { search_text: term }
      );

      if (cancelled) return;

      if (searchError) {
        setError(searchError.message);
        setPeople([]);
      } else {
        setError("");
        setPeople((data || []) as Person[]);
      }

      setSearching(false);
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search]);

  const openConversation = async (conversation: Conversation) => {
    setSelected(conversation);
    setMessages([]);
    setSearch("");
    setPeople([]);
    setError("");

    await loadMessages(conversation.conversation_id);
  };

  const startConversation = async (person: Person) => {
    setSearching(true);
    setError("");

    const { data, error: createError } = await supabase.rpc(
      "create_direct_conversation",
      { other_user_id: person.user_id }
    );

    setSearching(false);

    if (createError || !data) {
      setError(
        createError?.message || "Could not open this conversation."
      );
      return;
    }

    const conversation: Conversation = {
      conversation_id: String(data),
      other_user_id: person.user_id,
      display_name: person.display_name,
      username: person.username,
      last_message: null,
      last_message_at: null,
      unread_count: 0,
    };

    setSelected(conversation);
    setSearch("");
    setPeople([]);
    setMessages([]);

    await loadMessages(conversation.conversation_id);
    await loadInbox();
  };

  const sendMessage = async () => {
    const body = messageText.trim();

    if (!body || !selected || !userId || sending) return;

    if (body.length > 4000) {
      setError("Messages cannot exceed 4,000 characters.");
      return;
    }

    setSending(true);
    setError("");

    const { error: sendError } = await supabase
      .from("direct_messages")
      .insert({
        conversation_id: selected.conversation_id,
        sender_id: userId,
        body,
      });

    setSending(false);

    if (sendError) {
      setError(sendError.message);
      return;
    }

    setMessageText("");

    await loadMessages(selected.conversation_id);
    await loadInbox();

    setTimeout(() => {
      listRef.current?.scrollToEnd({ animated: true });
    }, 100);
  };

  const goBack = () => {
    setSelected(null);
    setMessages([]);
    setMessageText("");
    setError("");

    void loadInbox();
  };

  const renderConversation = ({
    item,
  }: {
    item: Conversation;
  }) => (
    <Pressable
      style={({ pressed }) => [
        styles.conversationRow,
        pressed && styles.pressed,
      ]}
      onPress={() => openConversation(item)}
    >
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>
          {initials(item.display_name)}
        </Text>
      </View>

      <View style={styles.conversationInfo}>
        <View style={styles.nameLine}>
          <Text style={styles.personName} numberOfLines={1}>
            {item.display_name}
          </Text>

          <Text style={styles.timeText}>
            {formatTime(item.last_message_at)}
          </Text>
        </View>

        <View style={styles.previewLine}>
          <Text style={styles.messagePreview} numberOfLines={1}>
            {item.last_message || "Start a conversation"}
          </Text>

          {Number(item.unread_count) > 0 && (
            <View style={styles.unreadBadge}>
              <Text style={styles.unreadText}>
                {Number(item.unread_count) > 99
                  ? "99+"
                  : item.unread_count}
              </Text>
            </View>
          )}
        </View>

        {item.username ? (
          <Text style={styles.usernameText}>@{item.username}</Text>
        ) : null}
      </View>

      <Feather name="chevron-right" size={17} color="#626770" />
    </Pressable>
  );

  const renderPerson = ({ item }: { item: Person }) => (
    <Pressable
      style={({ pressed }) => [
        styles.personRow,
        pressed && styles.pressed,
      ]}
      onPress={() => startConversation(item)}
    >
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>
          {initials(item.display_name)}
        </Text>
      </View>

      <View style={styles.conversationInfo}>
        <Text style={styles.personName}>{item.display_name}</Text>

        <Text style={styles.usernameText}>
          {item.username ? `@${item.username}` : "EntStream member"}
        </Text>
      </View>

      <View style={styles.messageAction}>
        <Feather name="message-circle" size={16} color={C.orange} />
      </View>
    </Pressable>
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.loadingScreen}>
        <StatusBar barStyle="light-content" />

        <ActivityIndicator color={C.orange} size="large" />

        <Text style={styles.loadingText}>
          Opening your messages...
        </Text>
      </SafeAreaView>
    );
  }

  if (selected) {
    return (
      <SafeAreaView style={styles.container} edges={["top"]}>
        <StatusBar barStyle="light-content" />

        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          keyboardVerticalOffset={Platform.OS === "ios" ? 8 : 0}
        >
          <View style={styles.threadHeader}>
            <Pressable onPress={goBack} style={styles.backButton}>
              <Feather name="arrow-left" size={20} color={C.white} />
            </Pressable>

            <View style={styles.smallAvatar}>
              <Text style={styles.smallAvatarText}>
                {initials(selected.display_name)}
              </Text>
            </View>

            <View style={styles.threadIdentity}>
              <Text style={styles.threadName} numberOfLines={1}>
                {selected.display_name}
              </Text>

              <Text style={styles.threadStatus}>
                EntStream member
              </Text>
            </View>

            <View style={styles.secureIcon}>
              <Feather name="lock" size={15} color={C.green} />
            </View>
          </View>

          {error ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.messageList}
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() =>
              listRef.current?.scrollToEnd({ animated: false })
            }
            ListEmptyComponent={
              <View style={styles.threadEmpty}>
                <View style={styles.emptyIcon}>
                  <Feather
                    name="message-circle"
                    size={25}
                    color={C.orange}
                  />
                </View>

                <Text style={styles.emptyTitle}>
                  Start the conversation
                </Text>

                <Text style={styles.emptySubtitle}>
                  Send a message to {selected.display_name}.
                </Text>
              </View>
            }
            renderItem={({ item }) => {
              const mine = item.sender_id === userId;

              return (
                <View
                  style={[
                    styles.messageLine,
                    mine ? styles.myLine : styles.theirLine,
                  ]}
                >
                  <View
                    style={[
                      styles.bubble,
                      mine ? styles.myBubble : styles.theirBubble,
                    ]}
                  >
                    <Text
                      style={[
                        styles.bubbleText,
                        mine && styles.myBubbleText,
                      ]}
                    >
                      {item.body}
                    </Text>

                    <View style={styles.bubbleFooter}>
                      <Text
                        style={[
                          styles.bubbleTime,
                          mine && styles.myBubbleTime,
                        ]}
                      >
                        {formatTime(item.created_at)}
                      </Text>

                      {mine && (
                        <Feather
                          name={
                            item.read_at
                              ? "check-circle"
                              : "check"
                          }
                          size={11}
                          color={
                            item.read_at
                              ? C.orangeLight
                              : "#D4B18A"
                          }
                        />
                      )}
                    </View>
                  </View>
                </View>
              );
            }}
          />

          <View style={styles.composer}>
            <TextInput
              value={messageText}
              onChangeText={setMessageText}
              placeholder="Write a message..."
              placeholderTextColor={C.muted}
              style={styles.composerInput}
              multiline
              maxLength={4000}
            />

            <Pressable
              onPress={sendMessage}
              disabled={!messageText.trim() || sending}
              style={[
                styles.sendButton,
                (!messageText.trim() || sending) &&
                  styles.sendDisabled,
              ]}
            >
              {sending ? (
                <ActivityIndicator color={C.bg} size="small" />
              ) : (
                <Feather name="send" size={17} color={C.bg} />
              )}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  const searchingPeople = search.trim().length >= 2;

  const visibleConversations =
    inboxFilter === "unread"
      ? conversations.filter(
          (item) => Number(item.unread_count) > 0
        )
      : conversations;

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <StatusBar barStyle="light-content" />

      <View style={styles.header}>
        <View>
          <Text style={styles.heading}>Messages</Text>

          <Text style={styles.headerSubtitle}>
            Your private conversations
          </Text>
        </View>
      </View>

      <View style={styles.searchBox}>
        <Feather name="search" size={18} color={C.muted} />

        <TextInput
          ref={searchInputRef}
          value={search}
          onChangeText={setSearch}
          placeholder="Find people by name or username"
          placeholderTextColor={C.muted}
          style={styles.searchInput}
          autoCapitalize="none"
          autoCorrect={false}
        />

        {search.length > 0 && (
          <Pressable onPress={() => setSearch("")} hitSlop={10}>
            <Feather name="x-circle" size={17} color={C.muted} />
          </Pressable>
        )}
      </View>

      {!searchingPeople && (
        <View style={styles.filterRow}>
          <Pressable
            onPress={() => setInboxFilter("all")}
            style={[
              styles.filterChip,
              inboxFilter === "all" && styles.filterChipActive,
            ]}
          >
            <Text
              style={[
                styles.filterText,
                inboxFilter === "all" && styles.filterTextActive,
              ]}
            >
              All messages
            </Text>

            <Text
              style={[
                styles.filterCount,
                inboxFilter === "all" && styles.filterCountActive,
              ]}
            >
              {conversations.length}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setInboxFilter("unread")}
            style={[
              styles.filterChip,
              inboxFilter === "unread" && styles.filterChipActive,
            ]}
          >
            <Text
              style={[
                styles.filterText,
                inboxFilter === "unread" && styles.filterTextActive,
              ]}
            >
              Unread
            </Text>

            <Text
              style={[
                styles.filterCount,
                inboxFilter === "unread" && styles.filterCountActive,
              ]}
            >
              {conversations.reduce(
                (total, item) =>
                  total + Number(item.unread_count || 0),
                0
              )}
            </Text>
          </Pressable>
        </View>
      )}

      {error ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {searchingPeople ? (
        <>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Find members</Text>
            <Text style={styles.sectionCaption}>PEOPLE</Text>
          </View>

          {searching ? (
            <ActivityIndicator
              color={C.orange}
              style={{ marginTop: 25 }}
            />
          ) : (
            <FlatList
              data={people}
              keyExtractor={(item) => item.user_id}
              renderItem={renderPerson}
              contentContainerStyle={styles.peopleList}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={
                <View style={styles.emptyState}>
                  <Feather name="users" size={28} color={C.orange} />

                  <Text style={styles.emptyTitle}>
                    No members found
                  </Text>

                  <Text style={styles.emptySubtitle}>
                    Try another name or username.
                  </Text>
                </View>
              }
            />
          )}
        </>
      ) : (
        <>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              {inboxFilter === "unread"
                ? "Unread messages"
                : "Your conversations"}
            </Text>

            <Pressable
              onPress={() => void loadInbox()}
              style={styles.refreshButton}
            >
              <Feather
                name="refresh-cw"
                size={15}
                color={C.orange}
              />
            </Pressable>
          </View>

          <FlatList
            data={visibleConversations}
            keyExtractor={(item) => item.conversation_id}
            renderItem={renderConversation}
            contentContainerStyle={styles.inboxList}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={async () => {
                  setRefreshing(true);
                  await loadInbox();
                  setRefreshing(false);
                }}
                tintColor={C.orange}
                colors={[C.orange]}
              />
            }
            ListEmptyComponent={
              <View style={styles.emptyState}>
                <View style={styles.emptyIcon}>
                  <Feather
                    name={
                      inboxFilter === "unread"
                        ? "check-circle"
                        : "message-square"
                    }
                    size={27}
                    color={C.orange}
                  />
                </View>

                <Text style={styles.emptyTitle}>
                  {inboxFilter === "unread"
                    ? "You're all caught up"
                    : "Your inbox is waiting"}
                </Text>

                <Text style={styles.emptySubtitle}>
                  {inboxFilter === "unread"
                    ? "You don't have any unread conversations."
                    : "Search for someone by name or username to start a private conversation."}
                </Text>
              </View>
            }
          />
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: C.bg },

  loadingScreen: {
    flex: 1,
    backgroundColor: C.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  loadingText: {
    color: C.muted,
    fontSize: 12,
    marginTop: 12,
  },

  header: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 17,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  heading: {
    color: C.white,
    fontSize: 28,
    fontWeight: "900",
    letterSpacing: -0.7,
  },
  headerSubtitle: {
    color: C.muted,
    fontSize: 11,
    marginTop: 5,
    letterSpacing: 0.1,
  },

  searchBox: {
    height: 49,
    marginHorizontal: 17,
    paddingHorizontal: 13,
    backgroundColor: C.panel2,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: C.border,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  searchInput: {
    flex: 1,
    color: C.white,
    fontSize: 12,
    height: "100%",
  },

  filterRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 19,
    paddingTop: 15,
    gap: 9,
  },
  filterChip: {
    minHeight: 34,
    paddingHorizontal: 13,
    borderRadius: 11,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  filterChipActive: {
    backgroundColor: "#302216",
    borderColor: "#805126",
  },
  filterText: {
    color: C.muted,
    fontSize: 10,
    fontWeight: "700",
  },
  filterTextActive: { color: C.white },
  filterCount: {
    color: C.muted,
    fontSize: 9,
    fontWeight: "800",
  },
  filterCountActive: { color: C.orange },

  sectionHeader: {
    paddingHorizontal: 19,
    paddingTop: 24,
    paddingBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: {
    color: C.white,
    fontSize: 15,
    fontWeight: "900",
  },
  sectionCaption: {
    color: C.muted,
    fontSize: 8,
    letterSpacing: 1.2,
  },
  refreshButton: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: C.panel2,
    alignItems: "center",
    justifyContent: "center",
  },

  inboxList: {
    paddingHorizontal: 17,
    paddingBottom: 25,
    flexGrow: 1,
  },
  peopleList: {
    paddingHorizontal: 17,
    paddingBottom: 25,
  },
  conversationRow: {
    minHeight: 82,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  personRow: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },

  avatar: {
    width: 51,
    height: 51,
    borderRadius: 18,
    backgroundColor: "#392719",
    borderWidth: 1,
    borderColor: "#77502D",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    color: C.orangeLight,
    fontSize: 16,
    fontWeight: "900",
  },
  conversationInfo: { flex: 1 },
  nameLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  personName: {
    color: C.white,
    fontSize: 13,
    fontWeight: "800",
    flex: 1,
  },
  timeText: {
    color: C.muted,
    fontSize: 10,
    marginLeft: 8,
  },
  previewLine: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 6,
  },
  messagePreview: {
    color: C.muted,
    fontSize: 11,
    flex: 1,
  },
  usernameText: {
    color: C.muted,
    fontSize: 9,
    marginTop: 4,
  },
  unreadBadge: {
    minWidth: 19,
    height: 19,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: C.orange,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 8,
  },
  unreadText: {
    color: C.bg,
    fontSize: 9,
    fontWeight: "900",
  },
  messageAction: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: "#302216",
    alignItems: "center",
    justifyContent: "center",
  },

  emptyState: {
    flex: 1,
    minHeight: 260,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 30,
  },
  emptyIcon: {
    width: 60,
    height: 60,
    borderRadius: 20,
    backgroundColor: "#302216",
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: {
    color: C.white,
    fontSize: 15,
    fontWeight: "900",
    marginTop: 16,
  },
  emptySubtitle: {
    color: C.muted,
    fontSize: 11,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 7,
  },

  errorBanner: {
    marginHorizontal: 17,
    marginTop: 10,
    backgroundColor: "#302016",
    borderWidth: 1,
    borderColor: "#694021",
    borderRadius: 10,
    padding: 10,
  },
  errorText: {
    color: "#F2B77E",
    fontSize: 10,
    lineHeight: 16,
  },
  pressed: { opacity: 0.7 },

  threadHeader: {
    minHeight: 66,
    paddingHorizontal: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: C.panel2,
    alignItems: "center",
    justifyContent: "center",
  },
  smallAvatar: {
    width: 39,
    height: 39,
    borderRadius: 14,
    backgroundColor: "#392719",
    alignItems: "center",
    justifyContent: "center",
  },
  smallAvatarText: {
    color: C.orangeLight,
    fontSize: 13,
    fontWeight: "900",
  },
  threadIdentity: { flex: 1 },
  threadName: {
    color: C.white,
    fontSize: 12,
    fontWeight: "900",
  },
  threadStatus: {
    color: C.green,
    fontSize: 9,
    marginTop: 4,
  },
  secureIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: "#17231D",
    alignItems: "center",
    justifyContent: "center",
  },

  messageList: {
    padding: 15,
    flexGrow: 1,
    justifyContent: "flex-end",
  },
  messageLine: {
    width: "100%",
    marginVertical: 5,
    flexDirection: "row",
  },
  myLine: { justifyContent: "flex-end" },
  theirLine: { justifyContent: "flex-start" },
  bubble: {
    maxWidth: "82%",
    paddingHorizontal: 13,
    paddingTop: 10,
    paddingBottom: 7,
    borderRadius: 15,
  },
  myBubble: {
    backgroundColor: "#59371E",
    borderBottomRightRadius: 4,
  },
  theirBubble: {
    backgroundColor: C.panel2,
    borderWidth: 1,
    borderColor: C.border,
    borderBottomLeftRadius: 4,
  },
  bubbleText: {
    color: C.white,
    fontSize: 12,
    lineHeight: 18,
  },
  myBubbleText: { color: C.white },
  bubbleFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 5,
    marginTop: 5,
  },
  bubbleTime: {
    color: C.muted,
    fontSize: 8,
  },
  myBubbleTime: { color: "#D4B18A" },
  threadEmpty: {
    alignItems: "center",
    paddingVertical: 35,
  },

  composer: {
    minHeight: 62,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: C.border,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: C.bg,
  },
  composerInput: {
    flex: 1,
    minHeight: 43,
    maxHeight: 105,
    backgroundColor: C.panel2,
    borderRadius: 13,
    paddingHorizontal: 13,
    paddingVertical: 11,
    color: C.white,
    fontSize: 12,
  },
  sendButton: {
    width: 43,
    height: 43,
    borderRadius: 14,
    backgroundColor: C.orange,
    alignItems: "center",
    justifyContent: "center",
  },
  sendDisabled: { opacity: 0.4 },
});
