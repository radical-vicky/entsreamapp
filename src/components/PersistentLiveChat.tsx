import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import {
  LiveChatMessage,
  loadLiveChat,
  sendLiveChatMessage,
  subscribeToLiveChat,
} from "@/lib/liveChat";
import { supabase } from "@/lib/supabase";

type Props = {
  sessionId: string;
};

export default function PersistentLiveChat({ sessionId }: Props) {
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [message, setMessage] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [displayNames, setDisplayNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const listRef = useRef<FlatList<LiveChatMessage>>(null);
  const mountedRef = useRef(true);

  const addMessage = useCallback((incoming: LiveChatMessage) => {
    setMessages((current) => {
      if (current.some((item) => item.id === incoming.id)) {
        return current;
      }

      return [...current, incoming];
    });
  }, []);

  useEffect(() => {
    mountedRef.current = true;

    let unsubscribe: (() => void) | undefined;

    async function initialize() {
      setLoading(true);
      setError("");

      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (!mountedRef.current) return;

      if (authError || !authData.user) {
        setError("Sign in to participate in the live chat.");
        setLoading(false);
        return;
      }

      setUserId(authData.user.id);

      // Subscribe before loading history so new messages are not missed.
      unsubscribe = subscribeToLiveChat(sessionId, addMessage);

      try {
        const history = await loadLiveChat(sessionId);

        if (!mountedRef.current) return;

        setMessages((current) => {
          const combined = new Map<string, LiveChatMessage>();

          for (const item of history) {
            combined.set(item.id, item);
          }

          for (const item of current) {
            combined.set(item.id, item);
          }

          return Array.from(combined.values()).sort(
            (a, b) =>
              new Date(a.created_at).getTime() -
              new Date(b.created_at).getTime()
          );
        });
      } catch (loadError) {
        if (mountedRef.current) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Could not load chat history."
          );
        }
      } finally {
        if (mountedRef.current) setLoading(false);
      }
    }

    void initialize();

    return () => {
      mountedRef.current = false;
      unsubscribe?.();
    };
  }, [sessionId, addMessage]);

  useEffect(() => {
    if (messages.length > 0) {
      const timer = setTimeout(() => {
        listRef.current?.scrollToEnd({ animated: true });
      }, 100);

      return () => clearTimeout(timer);
    }
  }, [messages.length]);

  useEffect(() => {
    const ids = Array.from(
      new Set(messages.map((item) => item.sender_id))
    ).filter((id) => !displayNames[id]);

    if (ids.length === 0) return;

    let active = true;

    async function loadNames() {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, full_name")
        .in("id", ids);

      if (!active || error || !data) return;

      const names: Record<string, string> = {};

      for (const profile of data) {
        if (profile.full_name?.trim()) {
          names[profile.id] = profile.full_name.trim();
        }
      }

      setDisplayNames((current) => ({ ...current, ...names }));
    }

    void loadNames();

    return () => {
      active = false;
    };
  }, [messages, displayNames]);

  const handleSend = async () => {
    const clean = message.trim();

    if (!clean || sending) return;

    setSending(true);
    setError("");

    const result = await sendLiveChatMessage(sessionId, clean);

    if (!mountedRef.current) return;

    if (result.success) {
      setMessage("");
      addMessage(result.message);
    } else {
      setError(result.error);
    }

    setSending(false);
  };

  const renderMessage = ({ item }: { item: LiveChatMessage }) => {
    const mine = item.sender_id === userId;

    return (
      <View style={[styles.messageRow, mine && styles.myMessageRow]}>
        <View style={[styles.bubble, mine && styles.myBubble]}>
          <Text style={styles.sender}>
            {mine ? "You" : (displayNames[item.sender_id] || `Viewer ${item.sender_id.slice(0, 6)}`)}
          </Text>
          <Text style={styles.messageText}>{item.message}</Text>
          <Text style={styles.timestamp}>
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
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 80 : 0}
    >
      <View style={styles.header}>
        <View style={styles.liveDot} />
        <Text style={styles.headerTitle}>LIVE CHAT</Text>
        <Text style={styles.headerCount}>
          {messages.length} messages
        </Text>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color="#FF9626" />
          <Text style={styles.muted}>Loading conversation...</Text>
        </View>
      ) : (
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          contentContainerStyle={styles.messageList}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              No messages yet. Start the conversation.
            </Text>
          }
        />
      )}

      {!!error && <Text style={styles.error}>{error}</Text>}

      <View style={styles.inputRow}>
        <TextInput
          style={styles.input}
          value={message}
          onChangeText={setMessage}
          placeholder="Say something..."
          placeholderTextColor="#777777"
          maxLength={1000}
          multiline
          editable={!sending}
          returnKeyType="send"
          onSubmitEditing={handleSend}
        />

        <Pressable
          onPress={handleSend}
          disabled={!message.trim() || sending}
          style={[
            styles.sendButton,
            (!message.trim() || sending) && styles.sendDisabled,
          ]}
        >
          {sending ? (
            <ActivityIndicator color="#08090B" size="small" />
          ) : (
            <Text style={styles.sendText}>SEND</Text>
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    width: "100%",
    height: 330,
    backgroundColor: "#101113",
    borderRadius: 16,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#292929",
  },
  header: {
    height: 43,
    paddingHorizontal: 13,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: "#292929",
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: "#FF9626",
    marginRight: 8,
  },
  headerTitle: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.1,
  },
  headerCount: {
    color: "#888888",
    fontSize: 10,
    marginLeft: "auto",
  },
  messageList: {
    padding: 12,
    flexGrow: 1,
  },
  messageRow: {
    alignItems: "flex-start",
    marginBottom: 10,
  },
  myMessageRow: {
    alignItems: "flex-end",
  },
  bubble: {
    maxWidth: "88%",
    backgroundColor: "#202124",
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 12,
  },
  myBubble: {
    backgroundColor: "#382719",
    borderWidth: 1,
    borderColor: "#76502C",
  },
  sender: {
    color: "#FFB15F",
    fontSize: 10,
    fontWeight: "700",
    marginBottom: 4,
  },
  messageText: {
    color: "#F4F4F4",
    fontSize: 13,
    lineHeight: 19,
  },
  timestamp: {
    color: "#858585",
    fontSize: 9,
    marginTop: 4,
    textAlign: "right",
  },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
  },
  muted: {
    color: "#999999",
    fontSize: 11,
  },
  emptyText: {
    color: "#858585",
    fontSize: 12,
    textAlign: "center",
    marginTop: 35,
  },
  error: {
    color: "#FFB15F",
    fontSize: 11,
    paddingHorizontal: 12,
    paddingBottom: 5,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 9,
    borderTopWidth: 1,
    borderTopColor: "#292929",
    gap: 8,
  },
  input: {
    flex: 1,
    minHeight: 39,
    maxHeight: 75,
    color: "#FFFFFF",
    backgroundColor: "#1D1E20",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 12,
  },
  sendButton: {
    minWidth: 57,
    height: 39,
    borderRadius: 10,
    backgroundColor: "#FF9626",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  sendDisabled: {
    opacity: 0.45,
  },
  sendText: {
    color: "#08090B",
    fontSize: 10,
    fontWeight: "900",
  },
});