import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { supabase } from "../../lib/supabase";
import { COLORS, RADIUS, SCREEN, SPACING, TYPOGRAPHY } from "../../theme";
import Avatar from "../../components/ui/Avatar";

type Message = {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  created_at: string;
};

export default function DirectChatScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const params = useLocalSearchParams<{
    id: string;
    recipientId: string;
    recipientName: string;
    recipientAvatar: string;
  }>();

  const conversationId = Array.isArray(params.id) ? params.id[0] : params.id;

  const recipientName = Array.isArray(params.recipientName)
    ? params.recipientName[0]
    : params.recipientName || "EntStream member";

  const recipientAvatar = Array.isArray(params.recipientAvatar)
    ? params.recipientAvatar[0]
    : params.recipientAvatar;

  const [userId, setUserId] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  const listRef = useRef<FlatList<Message>>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  const loadMessages = useCallback(async () => {
    if (!conversationId) return;

    try {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError) throw authError;

      const currentUser = authData.user;

      if (!currentUser) {
        setLoading(false);
        return;
      }

      setUserId(currentUser.id);

      const { data, error } = await supabase
        .from("direct_messages")
        .select("id,conversation_id,sender_id,body,created_at")
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: true });

      if (error) throw error;

      setMessages((data || []) as Message[]);

      await supabase.rpc("mark_direct_messages_read", {
        target_conversation_id: conversationId,
      });
    } catch (error) {
      console.warn("[EntStream Chat] Load failed:", error);
    } finally {
      setLoading(false);
    }
  }, [conversationId]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  useEffect(() => {
    if (!conversationId) return;

    const channel = supabase
      .channel(`direct-chat-${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "direct_messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const incoming = payload.new as Message;

          setMessages((previous) => {
            if (previous.some((item) => item.id === incoming.id)) {
              return previous;
            }

            return [...previous, incoming];
          });

          if (incoming.sender_id !== userId) {
            void supabase.rpc("mark_direct_messages_read", {
              target_conversation_id: conversationId,
            });
          }
        }
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      void supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [conversationId, userId]);

  const sendMessage = async () => {
    const body = message.trim();

    if (!body || sending || !userId || !conversationId) return;

    setSending(true);

    try {
      const { data, error } = await supabase
        .from("direct_messages")
        .insert({
          conversation_id: conversationId,
          sender_id: userId,
          body,
        })
        .select("id,conversation_id,sender_id,body,created_at")
        .single();

      if (error) throw error;

      setMessages((previous) => {
        if (previous.some((item) => item.id === data.id)) {
          return previous;
        }

        return [...previous, data as Message];
      });

      setMessage("");

      requestAnimationFrame(() => {
        listRef.current?.scrollToEnd({ animated: true });
      });
    } catch (error) {
      console.warn("[EntStream Chat] Send failed:", error);
    } finally {
      setSending(false);
    }
  };

  const renderMessage = ({ item }: { item: Message }) => {
    const mine = item.sender_id === userId;

    return (
      <View style={[styles.messageRow, mine && styles.myMessageRow]}>
        <View style={[styles.bubble, mine ? styles.myBubble : styles.theirBubble]}>
          <Text style={[styles.messageText, mine && styles.myMessageText]}>
            {item.body}
          </Text>
          <Text style={[styles.time, mine && styles.myTime]}>
            {new Date(item.created_at).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </Text>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <StatusBar barStyle="light-content" />

      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} style={styles.backBtn}>
          <Feather name="arrow-left" size={24} color={COLORS.textPrimary} />
        </Pressable>

        <Avatar name={recipientName} uri={recipientAvatar} size={36} />

        <View style={styles.headerInfo}>
          <Text style={styles.headerName} numberOfLines={1}>
            {recipientName}
          </Text>
          <Text style={styles.headerSubtitle}>Private conversation</Text>
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={Platform.OS === "ios" ? 8 : 0}
      >
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={COLORS.primary} />
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(item) => item.id}
            renderItem={renderMessage}
            contentContainerStyle={styles.messageList}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() =>
              listRef.current?.scrollToEnd({ animated: false })
            }
            ListEmptyComponent={
              <View style={styles.empty}>
                <Text style={styles.emptyTitle}>Start the conversation</Text>
                <Text style={styles.emptySubtitle}>
                  Send a message to say hello.
                </Text>
              </View>
            }
          />
        )}

        <View
          style={[
            styles.composer,
            { paddingBottom: Math.max(insets.bottom, SPACING.sm) },
          ]}
        >
          <TextInput
            value={message}
            onChangeText={setMessage}
            placeholder="Write a message..."
            placeholderTextColor={COLORS.textTertiary}
            style={styles.input}
            multiline
            maxLength={2000}
          />

          <Pressable
            onPress={sendMessage}
            disabled={!message.trim() || sending}
            style={[
              styles.sendButton,
              (!message.trim() || sending) && styles.sendDisabled,
            ]}
          >
            {sending ? (
              <ActivityIndicator color={COLORS.textInverse} size="small" />
            ) : (
              <Feather name="send" size={17} color={COLORS.textInverse} />
            )}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  flex: { flex: 1 },

  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    paddingHorizontal: SCREEN.paddingX,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  backBtn: { padding: 4, marginLeft: -4 },
  headerInfo: { flex: 1 },
  headerName: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: "700",
  },
  headerSubtitle: {
    color: COLORS.textTertiary,
    fontSize: 11,
    marginTop: 2,
  },

  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },

  messageList: {
    paddingHorizontal: SCREEN.paddingX,
    paddingVertical: SPACING.md,
    flexGrow: 1,
    justifyContent: "flex-end",
  },
  messageRow: {
    flexDirection: "row",
    marginBottom: SPACING.xs,
    justifyContent: "flex-start",
  },
  myMessageRow: {
    justifyContent: "flex-end",
  },
  bubble: {
    maxWidth: "82%",
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.lg,
  },
  theirBubble: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderBottomLeftRadius: RADIUS.sm,
  },
  myBubble: {
    backgroundColor: COLORS.primary,
    borderBottomRightRadius: RADIUS.sm,
  },
  messageText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    lineHeight: 19,
  },
  myMessageText: {
    color: COLORS.textInverse,
  },
  time: {
    color: COLORS.textTertiary,
    fontSize: 9,
    textAlign: "right",
    marginTop: 5,
  },
  myTime: {
    color: `${COLORS.textInverse}99`,
  },

  empty: {
    alignItems: "center",
    paddingVertical: SPACING.xl,
  },
  emptyTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: "700",
  },
  emptySubtitle: {
    color: COLORS.textTertiary,
    fontSize: 11,
    marginTop: SPACING.xs,
  },

  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: SPACING.xs,
    paddingHorizontal: SCREEN.paddingX,
    paddingVertical: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.background,
  },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 110,
    borderRadius: RADIUS.lg,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    color: COLORS.textPrimary,
    fontSize: 13,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sendButton: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  sendDisabled: {
    opacity: 0.45,
  },
});