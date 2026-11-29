
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  LiveKitRoom,
  VideoTrack,
  useParticipants,
  useRoomContext,
  useTracks,
} from "@livekit/react-native";
import { RoomEvent, Track } from "livekit-client";
import { supabase } from "@/lib/supabase";

const { width, height } = Dimensions.get("window");

const C = {
  bg: "#08090B",
  orange: "#FF861F",
  gold: "#FFB454",
  white: "#FFFFFF",
  muted: "#A6A8AE",
  green: "#36D399",
};

type ChatMessage = {
  id: string;
  user: string;
  text: string;
  mine?: boolean;
};

type ViewerCredentials = {
  token: string;
  serverUrl: string;
  usageId: string;
};

function ViewerRoom({
  title,
  usageId,
  onLeave,
}: {
  title: string;
  usageId: string;
  onLeave: () => void;
}) {
  const room = useRoomContext();
  const participants = useParticipants();
  const tracks = useTracks([Track.Source.Camera]);
  const insets = useSafeAreaInsets();
  const safeBottom = Math.max(
    insets.bottom,
    Platform.OS === "android" ? 32 : 0
  );
  const { width: winW, height: winH } = useWindowDimensions();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [tipOpen, setTipOpen] = useState(false);
  const [tipAmount, setTipAmount] = useState(100);
  const [liked, setLiked] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  const opacity = useRef(new Animated.Value(1)).current;
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const disconnecting = useRef(false);

  const creatorTrack = tracks.find(
    (track) => !track.participant.isLocal && track.publication?.track
  );

  const viewerCount = Math.max(0, participants.length - 1);
  const creator = participants.find((participant) => !participant.isLocal);
  const creatorName = creator?.name || creator?.identity || "Live creator";

  /*
   * Shared-minute billing.
   *
   * The server calculates elapsed time and performs all deductions.
   * This screen only requests settlement every 15 seconds and displays
   * the remaining balance returned by the server.
   *
   * Billing starts from the connected LiveKit room, not from rendering
   * this screen or requesting the access token.
   */
  useEffect(() => {
    let mounted = true;
    let connected = false;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    let requestInProgress = false;

    const stopHeartbeat = () => {
      connected = false;

      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    };

    const checkMinutes = async () => {
      if (
        !mounted ||
        !connected ||
        disconnecting.current ||
        requestInProgress
      ) {
        return;
      }

      requestInProgress = true;

      try {
        const { data, error } = await supabase.functions.invoke(
          "livekit-minute-heartbeat",
          {
            body: { usageId },
          }
        );

        if (error) {
          // A temporary network failure should not cause a false disconnect.
          // The next heartbeat will retry the server request.
          console.warn("Minute heartbeat failed:", error.message);
          return;
        }

        if (!mounted || !data) return;

        const seconds = Number(data.remainingSeconds);

        if (Number.isFinite(seconds) && seconds >= 0) {
          setRemainingSeconds(seconds);
        }

        if (data.shouldDisconnect === true || data.exhausted === true) {
          disconnecting.current = true;
          stopHeartbeat();

          Alert.alert(
            "Your minutes have run out",
            "Your viewing session has ended. Add more minutes to continue watching live streams.",
            [
              {
                text: "OK",
                onPress: onLeave,
              },
            ],
            { cancelable: false }
          );
        }
      } catch (error: any) {
        console.warn(
          "Minute heartbeat error:",
          error?.message || "Unknown error"
        );
      } finally {
        requestInProgress = false;
      }
    };

    const startHeartbeat = () => {
      if (!mounted || connected || disconnecting.current) return;

      connected = true;

      // Settle once immediately after connecting, then every 15 seconds.
      void checkMinutes();

      heartbeatTimer = setInterval(() => {
        void checkMinutes();
      }, 15000);
    };

    const handleDisconnected = () => {
      stopHeartbeat();
    };

    room.on(RoomEvent.Connected, startHeartbeat);
    room.on(RoomEvent.Disconnected, handleDisconnected);

    // Handles the case where the room connected before this effect ran.
    if (room.state === "connected") {
      startHeartbeat();
    }

    return () => {
      mounted = false;
      stopHeartbeat();
      room.off(RoomEvent.Connected, startHeartbeat);
      room.off(RoomEvent.Disconnected, handleDisconnected);
    };
  }, [room, usageId, onLeave]);

  const showControls = useCallback(() => {
    setControlsVisible(true);
    Animated.timing(opacity, {
      toValue: 1,
      duration: 180,
      useNativeDriver: true,
    }).start();
  }, [opacity]);

  const hideControls = useCallback(() => {
    if (keyboardOpen || chatOpen || viewersOpen || moreOpen || tipOpen) return;

    setControlsVisible(false);
    Animated.timing(opacity, {
      toValue: 0,
      duration: 300,
      useNativeDriver: true,
    }).start();
  }, [chatOpen, keyboardOpen, moreOpen, opacity, tipOpen, viewersOpen]);

  const resetHideTimer = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);

    if (!keyboardOpen && !chatOpen && !viewersOpen && !moreOpen && !tipOpen) {
      hideTimer.current = setTimeout(hideControls, 5500);
    }
  }, [chatOpen, hideControls, keyboardOpen, moreOpen, tipOpen, viewersOpen]);

  const reveal = useCallback(() => {
    showControls();
    resetHideTimer();
  }, [resetHideTimer, showControls]);

  useEffect(() => {
    resetHideTimer();

    const keyboardShow = Keyboard.addListener("keyboardDidShow", () => {
      setKeyboardOpen(true);
      showControls();

      if (hideTimer.current) clearTimeout(hideTimer.current);
    });

    const keyboardHide = Keyboard.addListener("keyboardDidHide", () => {
      setKeyboardOpen(false);
    });

    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      keyboardShow.remove();
      keyboardHide.remove();
    };
  }, [resetHideTimer, showControls]);

  useEffect(() => {
    const handleData = (payload: Uint8Array, participant?: any) => {
      try {
        const decoded = new TextDecoder().decode(payload);
        const data = JSON.parse(decoded);

        if (data?.type !== "entstream-chat" || typeof data.text !== "string") {
          return;
        }

        const sender = participant?.name || participant?.identity || "Viewer";

        setMessages((current) => [
          ...current.slice(-79),
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            user: sender,
            text: data.text,
          },
        ]);
      } catch {
        // Ignore malformed LiveKit data packets.
      }
    };

    room.on(RoomEvent.DataReceived, handleData);

    return () => {
      room.off(RoomEvent.DataReceived, handleData);
    };
  }, [room]);

  useEffect(() => {
    if (messages.length) {
      requestAnimationFrame(() =>
        listRef.current?.scrollToEnd({ animated: true })
      );
    }
  }, [messages.length]);

  const sendMessage = async () => {
    const clean = message.trim();
    if (!clean || sending) return;

    setSending(true);

    try {
      const payload = new TextEncoder().encode(
        JSON.stringify({
          type: "entstream-chat",
          text: clean,
        })
      );

      await room.localParticipant.publishData(payload, { reliable: true });

      setMessages((current) => [
        ...current.slice(-79),
        {
          id: `${Date.now()}-mine`,
          user: "You",
          text: clean,
          mine: true,
        },
      ]);

      setMessage("");
      reveal();
    } catch {
      Alert.alert(
        "Message not sent",
        "Please check your connection and try again."
      );
    } finally {
      setSending(false);
    }
  };

  const shareStream = async () => {
    try {
      await Share.share({
        message: `Watch ${title || "this live stream"} on EntStream.`,
      });
    } catch {
      // The share sheet was dismissed.
    }
  };

  const renderMessage = ({ item }: { item: ChatMessage }) => (
    <View style={styles.chatMessage}>
      <Text style={[styles.chatUser, item.mine && styles.myChatUser]}>
        {item.user}
      </Text>
      <Text style={styles.chatText}>{item.text}</Text>
    </View>
  );

  const displayedMinutes =
    remainingSeconds === null
      ? "..."
      : `${Math.ceil(remainingSeconds / 60)} min`;

  return (
    <View style={[styles.screen, { width: winW, height: winH }]}>
      <StatusBar
        hidden={false}
        translucent={true}
        backgroundColor="transparent"
        barStyle="light-content"
      />

      <Pressable style={StyleSheet.absoluteFill} onPress={reveal}>
        {creatorTrack ? (
          <VideoTrack
            trackRef={creatorTrack}
            style={StyleSheet.absoluteFillObject}
          />
        ) : (
          <View style={styles.waitingVideo}>
            <View style={styles.waitingIcon}>
              <Feather name="radio" size={30} color={C.orange} />
            </View>
            <Text style={styles.waitingTitle}>Connecting to live video</Text>
            <Text style={styles.waitingText}>
              Waiting for the creator's camera...
            </Text>
          </View>
        )}

        <LinearGradient
          colors={["rgba(0,0,0,0.78)", "transparent"]}
          style={styles.topGradient}
          pointerEvents="none"
        />

        <LinearGradient
          colors={["transparent", "rgba(0,0,0,0.90)"]}
          style={styles.bottomGradient}
          pointerEvents="none"
        />
      </Pressable>

      <Animated.View
        pointerEvents={controlsVisible ? "box-none" : "none"}
        style={[styles.overlay, { opacity, width: winW, height: winH }]}
      >
        <View style={[styles.topBar, { top: insets.top + 10 }]}>
          <Pressable style={styles.creatorInfo} onPress={reveal}>
            <View style={styles.creatorTextWrap}>
              <Text style={styles.creatorName} numberOfLines={1}>
                {creatorName}
              </Text>
              <Text style={styles.streamTitle} numberOfLines={1}>
                {title || "Live on EntStream"}
              </Text>
            </View>
          </Pressable>

          <View style={styles.topRight}>
            <View style={styles.liveBadge}>
              <View style={styles.liveDot} />
              <Text style={styles.liveText}>LIVE</Text>
            </View>

            <Pressable
              style={styles.viewerBadge}
              onPress={() => {
                setViewersOpen(true);
                reveal();
              }}
            >
              <Feather name="eye" size={14} color={C.white} />
              <Text style={styles.viewerNumber}>{viewerCount}</Text>
            </Pressable>

            <Pressable style={styles.closeButton} onPress={onLeave}>
              <Feather name="x" size={20} color={C.white} />
            </Pressable>
          </View>
        </View>

        <View style={[styles.rightControls, { bottom: safeBottom + 24 }]}>
          <Pressable
            style={styles.tipFloatingButton}
            onPress={() => {
              setTipAmount(100);
              setTipOpen(true);
              reveal();
            }}
          >
            <Feather name="gift" size={25} color="#65D99A" />
            <Text style={styles.tipFloatingLabel}>Tip</Text>
          </Pressable>

          <Pressable
            style={styles.actionButton}
            onPress={() => setLiked((value) => !value)}
          >
            <Feather
              name="heart"
              size={22}
              color={liked ? C.orange : C.white}
            />
            <Text style={styles.actionLabel}>
              {liked ? "Liked" : "Like"}
            </Text>
          </Pressable>

          <Pressable
            style={styles.actionButton}
            onPress={() => {
              setChatOpen(true);
              reveal();
            }}
          >
            <Feather name="message-circle" size={22} color={C.white} />
            <Text style={styles.actionLabel}>Chat</Text>
          </Pressable>

          <Pressable style={styles.actionButton} onPress={shareStream}>
            <Feather name="share-2" size={21} color={C.white} />
            <Text style={styles.actionLabel}>Share</Text>
          </Pressable>

          <Pressable
            style={styles.actionButton}
            onPress={() => {
              setMoreOpen(true);
              reveal();
            }}
          >
            <Feather name="more-horizontal" size={23} color={C.white} />
            <Text style={styles.actionLabel}>More</Text>
          </Pressable>
        </View>

        <View style={[styles.bottomArea, { bottom: safeBottom + 14 }]}>
          <View style={styles.statusPills}>
            <View style={styles.onAirPill}>
              <View style={styles.onAirDot} />
              <Text style={styles.onAirText}>You're watching live</Text>
            </View>

            <View style={styles.minutePill}>
              <Feather name="clock" size={12} color={C.gold} />
              <Text style={styles.minutePillText}>{displayedMinutes}</Text>
            </View>
          </View>

          <View style={styles.chatPreviewHeader}>
            <Text style={styles.chatPreviewTitle}>LIVE CHAT</Text>
            <Pressable
              onPress={() => {
                setChatOpen(true);
                reveal();
              }}
            >
              <Text style={styles.viewAll}>View all</Text>
            </Pressable>
          </View>

          <View style={styles.previewList}>
            <FlatList
              data={messages.slice(-4)}
              keyExtractor={(item) => item.id}
              renderItem={renderMessage}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={
                <Text style={styles.emptyChat}>
                  Say hello and join the conversation
                </Text>
              }
            />
          </View>

          <View style={styles.composerRow}>
            <Pressable
              style={styles.composer}
              onPress={() => {
                setChatOpen(true);
                reveal();
              }}
            >
              <Text style={styles.composerPlaceholder}>Send a message...</Text>
              <Feather name="message-circle" size={17} color={C.muted} />
            </Pressable>

            <Pressable
              style={[styles.heartButton, liked && styles.heartButtonActive]}
              onPress={() => setLiked((value) => !value)}
            >
              <Feather
                name="heart"
                size={20}
                color={liked ? C.orange : C.white}
              />
            </Pressable>
          </View>
        </View>
      </Animated.View>

      {/* CHAT */}
      <Modal
        visible={chatOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setChatOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalRoot}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          keyboardVerticalOffset={0}
        >
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => {
              setChatOpen(false);
              Keyboard.dismiss();
            }}
          />

          <View
            style={[
              styles.chatSheet,
              {
                paddingBottom:
                  Math.max(insets.bottom, Platform.OS === "android" ? 32 : 0) +
                  (Platform.OS === "ios" ? 25 : 14),
              },
            ]}
          >
            <View style={styles.sheetHandle} />

            <View style={styles.sheetHeader}>
              <View>
                <Text style={styles.sheetTitle}>Live chat</Text>
                <Text style={styles.sheetSubtitle}>
                  Join the conversation
                </Text>
              </View>

              <Pressable
                onPress={() => {
                  setChatOpen(false);
                  Keyboard.dismiss();
                }}
              >
                <Feather name="x" size={22} color={C.white} />
              </Pressable>
            </View>

            <FlatList
              ref={listRef}
              style={styles.fullChatList}
              data={messages}
              keyExtractor={(item) => item.id}
              renderItem={renderMessage}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={
                <Text style={styles.emptySheetChat}>
                  No messages yet. Be the first to say hello.
                </Text>
              }
            />

            <View style={styles.sheetComposerRow}>
              <TextInput
                value={message}
                onChangeText={setMessage}
                placeholder="Write a message..."
                placeholderTextColor="#858890"
                style={styles.sheetInput}
                maxLength={1000}
                returnKeyType="send"
                onSubmitEditing={sendMessage}
              />

              <Pressable
                style={[
                  styles.sheetSendButton,
                  (!message.trim() || sending) && styles.disabledSend,
                ]}
                onPress={sendMessage}
                disabled={!message.trim() || sending}
              >
                {sending ? (
                  <ActivityIndicator size="small" color="#15100A" />
                ) : (
                  <Feather name="send" size={18} color="#15100A" />
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* VIEWERS */}
      <Modal
        visible={viewersOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setViewersOpen(false)}
      >
        <Pressable
          style={styles.modalRoot}
          onPress={() => setViewersOpen(false)}
        >
          <View style={styles.modalBackdrop} />

          <Pressable style={styles.viewerSheet} onPress={() => {}}>
            <View style={styles.sheetHandle} />

            <View style={styles.sheetHeader}>
              <View>
                <Text style={styles.sheetTitle}>Watching now</Text>
                <Text style={styles.sheetSubtitle}>
                  {viewerCount} connected participants
                </Text>
              </View>

              <Pressable onPress={() => setViewersOpen(false)}>
                <Feather name="x" size={22} color={C.white} />
              </Pressable>
            </View>

            <FlatList
              data={participants.filter((participant) => !participant.isLocal)}
              keyExtractor={(item) => item.identity}
              showsVerticalScrollIndicator={false}
              renderItem={({ item }) => {
                const name = item.name || item.identity || "Viewer";

                return (
                  <View style={styles.viewerRow}>
                    <View style={styles.viewerAvatar}>
                      <Text style={styles.viewerInitial}>
                        {name.charAt(0).toUpperCase()}
                      </Text>
                    </View>

                    <Text style={styles.viewerName} numberOfLines={1}>
                      {name}
                    </Text>

                    <View style={styles.watchingTag}>
                      <View style={styles.watchingDot} />
                      <Text style={styles.watchingText}>Watching</Text>
                    </View>
                  </View>
                );
              }}
              ListEmptyComponent={
                <Text style={styles.emptySheetChat}>
                  No other participants are connected yet.
                </Text>
              }
            />
          </Pressable>
        </Pressable>
      </Modal>

      {/* TIPS - SEPARATE FROM MINUTE BILLING */}
      <Modal
        visible={tipOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setTipOpen(false)}
      >
        <View style={styles.tipModal}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setTipOpen(false)}
          />

          <View
            style={[
              styles.tipSheet,
              {
                paddingBottom:
                  Math.max(insets.bottom, Platform.OS === "android" ? 32 : 0) +
                  18,
              },
            ]}
          >
            <View style={styles.tipHandle} />

            <View style={styles.tipHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.tipTitle}>Support the creator</Text>
                <Text style={styles.tipSubtitle}>
                  Send a tip during this live session
                </Text>
              </View>

              <Pressable
                style={styles.tipClose}
                onPress={() => setTipOpen(false)}
              >
                <Feather name="x" size={20} color="#FFFFFF" />
              </Pressable>
            </View>

            <Text style={styles.tipSectionLabel}>CHOOSE YOUR TIP</Text>

            <View style={styles.tipAmounts}>
              {[50, 100, 200, 500, 1000].map((amount) => {
                const selected = tipAmount === amount;

                return (
                  <Pressable
                    key={amount}
                    onPress={() => setTipAmount(amount)}
                    style={[
                      styles.tipAmount,
                      selected && styles.tipAmountActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.tipAmountText,
                        selected && styles.tipAmountTextActive,
                      ]}
                    >
                      KSh {amount.toLocaleString("en-KE")}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.tipCustomLabel}>OR ENTER YOUR OWN AMOUNT</Text>

            <View style={styles.tipCustomAmount}>
              <Text style={styles.tipCurrency}>KSh</Text>
              <TextInput
                style={styles.tipCustomInput}
                value={tipAmount > 0 ? String(tipAmount) : ""}
                onChangeText={(value) => {
                  const digits = value.replace(/\D/g, "");
                  setTipAmount(digits ? Number(digits) : 0);
                }}
                placeholder="Enter amount"
                placeholderTextColor="#777B84"
                keyboardType="number-pad"
                maxLength={7}
                selectionColor="#FF9626"
              />
            </View>

            <View style={styles.tipSplit}>
              <View style={styles.tipSplitRow}>
                <Text style={styles.tipSplitLabel}>Total tip</Text>
                <Text style={styles.tipSplitValue}>
                  KSh {tipAmount.toLocaleString("en-KE")}
                </Text>
              </View>

              <View style={styles.tipSplitDivider} />

              <View style={styles.tipSplitRow}>
                <Text style={styles.tipSplitLabel}>
                  Creator receives (80%)
                </Text>
                <Text style={styles.tipCreatorValue}>
                  KSh {Math.round(tipAmount * 0.8).toLocaleString("en-KE")}
                </Text>
              </View>

              <View style={styles.tipSplitRow}>
                <Text style={styles.tipSplitLabel}>
                  Platform commission (20%)
                </Text>
                <Text style={styles.tipSplitValue}>
                  KSh {Math.round(tipAmount * 0.2).toLocaleString("en-KE")}
                </Text>
              </View>
            </View>

            <View style={styles.tipNotice}>
              <Feather name="info" size={17} color="#FF9626" />
              <Text style={styles.tipNoticeText}>
                Payments are not connected yet. You will not be charged.
              </Text>
            </View>

            <Pressable disabled style={styles.tipPaymentDisabled}>
              <Feather name="lock" size={16} color="#A1A2A8" />
              <Text style={styles.tipPaymentDisabledText}>
                Payments coming soon
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* MORE */}
      <Modal
        visible={moreOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMoreOpen(false)}
      >
        <Pressable
          style={[
            styles.moreModal,
            {
              paddingBottom:
                Math.max(insets.bottom, Platform.OS === "android" ? 32 : 0) +
                12,
            },
          ]}
          onPress={() => setMoreOpen(false)}
        >
          <View style={styles.moreSheet}>
            <View style={styles.sheetHandle} />

            <Pressable
              style={styles.moreRow}
              onPress={() => {
                setMoreOpen(false);
                shareStream();
              }}
            >
              <Feather name="share-2" size={19} color={C.white} />
              <Text style={styles.moreText}>Share this live</Text>
              <Feather name="chevron-right" size={18} color={C.muted} />
            </Pressable>

            <Pressable
              style={styles.moreRow}
              onPress={() => {
                setMoreOpen(false);
                Alert.alert(
                  "Report live stream",
                  "Reporting will be available here when the report workflow is connected."
                );
              }}
            >
              <Feather name="flag" size={19} color={C.white} />
              <Text style={styles.moreText}>Report live stream</Text>
              <Feather name="chevron-right" size={18} color={C.muted} />
            </Pressable>

            <Pressable
              style={styles.moreRow}
              onPress={() => {
                setMoreOpen(false);
                onLeave();
              }}
            >
              <Feather name="log-out" size={19} color={C.orange} />
              <Text style={[styles.moreText, { color: C.orange }]}>
                Leave live stream
              </Text>
              <Feather name="chevron-right" size={18} color={C.muted} />
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

export default function StreamScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const sessionId = Array.isArray(params.id) ? params.id[0] : params.id;

  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  const [credentials, setCredentials] = useState<ViewerCredentials | null>(
    null
  );
  const [streamTitle, setStreamTitle] = useState("Live on EntStream");

  useEffect(() => {
    let active = true;

    const joinStream = async () => {
      if (!sessionId) {
        setError("This live stream link is invalid.");
        setLoading(false);
        return;
      }

      setJoining(true);

      try {
        const { data: liveSession, error: sessionError } = await supabase
          .from("live_sessions")
          .select("*")
          .eq("id", sessionId)
          .eq("status", "live")
          .maybeSingle();

        if (sessionError) throw sessionError;

        if (!liveSession) {
          throw new Error(
            "This live stream has ended or is no longer available."
          );
        }

        if (active) {
          setStreamTitle(liveSession.title || "Live on EntStream");
        }

        const { data, error: tokenError } =
          await supabase.functions.invoke("livekit-token", {
            body: {
              action: "join",
              sessionId: liveSession.id,
            },
          });

        if (tokenError) throw tokenError;

        if (!data?.token || !data?.serverUrl || !data?.usageId) {
          if (data?.code === "INSUFFICIENT_MINUTES") {
            throw new Error(
              "You do not have enough minutes to watch this live stream. Add minutes to your wallet and try again."
            );
          }

          throw new Error(
            data?.error ||
              "Could not connect to this live stream. The minute session could not be started."
          );
        }

        if (active) {
          setCredentials({
            token: data.token,
            serverUrl: data.serverUrl,
            usageId: data.usageId,
          });
          setError("");
        }
      } catch (err: any) {
        if (active) {
          setError(
            err?.message || "Unable to join this live stream. Please try again."
          );
        }
      } finally {
        if (active) {
          setLoading(false);
          setJoining(false);
        }
      }
    };

    void joinStream();

    return () => {
      active = false;
    };
  }, [sessionId]);

  const leaveStream = useCallback(() => {
    router.back();
  }, [router]);

  if (loading || joining) {
    return (
      <View style={styles.loadingScreen}>
        <StatusBar
          hidden={false}
          translucent={true}
          backgroundColor="transparent"
          barStyle="light-content"
        />
        <ActivityIndicator size="large" color={C.orange} />
        <Text style={styles.loadingTitle}>Joining live stream</Text>
        <Text style={styles.loadingSubtitle}>
          Connecting you to the broadcast...
        </Text>
      </View>
    );
  }

  if (error || !credentials) {
    return (
      <View style={styles.errorScreen}>
        <StatusBar
          hidden={false}
          translucent={true}
          backgroundColor="transparent"
          barStyle="light-content"
        />
        <View style={styles.errorIcon}>
          <Feather name="radio" size={30} color={C.orange} />
        </View>
        <Text style={styles.errorTitle}>Unable to open live</Text>
        <Text style={styles.errorText}>
          {error || "This live stream is unavailable."}
        </Text>

        <Pressable style={styles.backButton} onPress={leaveStream}>
          <Text style={styles.backButtonText}>Go back</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <LiveKitRoom
        serverUrl={credentials.serverUrl}
        token={credentials.token}
        connect={true}
        audio={false}
        video={false}
        onError={(err) => {
          setError(err?.message || "The live connection was interrupted.");
        }}
      >
        <ViewerRoom
          title={streamTitle}
          usageId={credentials.usageId}
          onLeave={leaveStream}
        />
      </LiveKitRoom>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#000",
  },
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
  },
  topGradient: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 210,
  },
  bottomGradient: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: 440,
  },
  waitingVideo: {
    flex: 1,
    backgroundColor: "#101216",
    justifyContent: "center",
    alignItems: "center",
  },
  waitingIcon: {
    width: 72,
    height: 72,
    borderRadius: 23,
    backgroundColor: "#1B1D22",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 17,
  },
  waitingTitle: {
    color: C.white,
    fontSize: 17,
    fontWeight: "800",
  },
  waitingText: {
    color: C.muted,
    fontSize: 12,
    marginTop: 8,
  },

  topBar: {
    position: "absolute",
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    gap: 8,
    zIndex: 20,
  },
  creatorInfo: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
  },
  creatorTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  creatorName: {
    color: C.white,
    fontSize: 13,
    fontWeight: "900",
  },
  streamTitle: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 10,
    marginTop: 3,
  },
  topRight: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 7,
    flexShrink: 0,
  },
  liveBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(0,0,0,0.58)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.15)",
    paddingHorizontal: 9,
    paddingVertical: 8,
    borderRadius: 10,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: C.green,
  },
  liveText: {
    color: C.white,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  viewerBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(0,0,0,0.58)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.15)",
    paddingHorizontal: 9,
    paddingVertical: 8,
    borderRadius: 10,
  },
  viewerNumber: {
    color: C.white,
    fontSize: 11,
    fontWeight: "800",
  },
  closeButton: {
    width: 35,
    height: 35,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.58)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.15)",
  },

  rightControls: {
    position: "absolute",
    right: 10,
    width: 56,
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 16,
    zIndex: 30,
  },
  actionButton: {
    width: 56,
    alignItems: "center",
    justifyContent: "center",
  },
  actionLabel: {
    color: C.white,
    fontSize: 10,
    fontWeight: "700",
    marginTop: 5,
    textShadowColor: "#000",
    textShadowRadius: 5,
  },

  bottomArea: {
    position: "absolute",
    left: 0,
    right: 0,
    paddingLeft: 14,
    paddingRight: 76,
    zIndex: 25,
  },
  statusPills: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 10,
  },
  onAirPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: "rgba(0,0,0,0.54)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
  },
  onAirDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: C.green,
  },
  onAirText: {
    color: C.white,
    fontSize: 10,
    fontWeight: "700",
  },
  minutePill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: "rgba(0,0,0,0.66)",
    borderWidth: 1,
    borderColor: "rgba(255,180,84,0.38)",
  },
  minutePillText: {
    color: C.gold,
    fontSize: 10,
    fontWeight: "900",
  },
  chatPreviewHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 7,
  },
  chatPreviewTitle: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.2,
  },
  viewAll: {
    color: C.gold,
    fontSize: 11,
    fontWeight: "800",
  },
  previewList: {
    width: "100%",
    maxHeight: 108,
    marginBottom: 10,
    overflow: "hidden",
  },
  chatMessage: {
    alignSelf: "flex-start",
    flexDirection: "row",
    flexWrap: "wrap",
    maxWidth: width - 90,
    backgroundColor: "rgba(0,0,0,0.55)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 12,
    marginBottom: 5,
  },
  chatUser: {
    color: C.gold,
    fontSize: 11,
    fontWeight: "900",
    marginRight: 5,
  },
  myChatUser: {
    color: C.orange,
  },
  chatText: {
    color: C.white,
    fontSize: 11,
    lineHeight: 16,
  },
  emptyChat: {
    color: "rgba(255,255,255,0.68)",
    fontSize: 11,
    paddingVertical: 7,
  },
  composerRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  composer: {
    flex: 1,
    minWidth: 0,
    height: 46,
    borderRadius: 24,
    paddingHorizontal: 15,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
  },
  composerPlaceholder: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 12,
  },
  heartButton: {
    width: 45,
    height: 45,
    borderRadius: 23,
    backgroundColor: "rgba(0,0,0,0.52)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  heartButtonActive: {
    borderColor: "rgba(255,134,31,0.65)",
    backgroundColor: "rgba(255,134,31,0.16)",
  },

  modalRoot: {
    flex: 1,
    justifyContent: "flex-end",
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.65)",
  },
  chatSheet: {
    height: height * 0.68,
    backgroundColor: "#13151A",
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
    paddingTop: 12,
    paddingHorizontal: 17,
    paddingBottom: Platform.OS === "ios" ? 25 : 14,
  },
  sheetHandle: {
    width: 39,
    height: 4,
    borderRadius: 3,
    backgroundColor: "#555961",
    alignSelf: "center",
    marginBottom: 17,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 15,
  },
  sheetTitle: {
    color: C.white,
    fontSize: 18,
    fontWeight: "900",
  },
  sheetSubtitle: {
    color: C.muted,
    fontSize: 11,
    marginTop: 4,
  },
  fullChatList: {
    flex: 1,
  },
  emptySheetChat: {
    color: C.muted,
    textAlign: "center",
    fontSize: 12,
    paddingVertical: 28,
  },
  sheetComposerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingTop: 10,
  },
  sheetInput: {
    flex: 1,
    height: 46,
    borderRadius: 23,
    paddingHorizontal: 15,
    color: C.white,
    backgroundColor: "#24272E",
    fontSize: 13,
  },
  sheetSendButton: {
    width: 45,
    height: 45,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.orange,
  },
  disabledSend: {
    opacity: 0.45,
  },
  viewerSheet: {
    maxHeight: "70%",
    backgroundColor: "#14161B",
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
    paddingTop: 12,
    paddingHorizontal: 19,
    paddingBottom: 25,
  },
  viewerRow: {
    minHeight: 57,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.07)",
  },
  viewerAvatar: {
    width: 37,
    height: 37,
    borderRadius: 13,
    backgroundColor: "rgba(255,134,31,0.18)",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 11,
  },
  viewerInitial: {
    color: C.orange,
    fontSize: 15,
    fontWeight: "900",
  },
  viewerName: {
    flex: 1,
    color: C.white,
    fontSize: 12,
    fontWeight: "700",
  },
  watchingTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 15,
    backgroundColor: "rgba(54,211,153,0.1)",
  },
  watchingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: C.green,
  },
  watchingText: {
    color: C.green,
    fontSize: 10,
    fontWeight: "700",
  },

  tipFloatingButton: {
    width: 54,
    minHeight: 58,
    backgroundColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    marginBottom: 10,
  },
  tipFloatingLabel: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "900",
  },
  tipModal: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.68)",
  },
  tipSheet: {
    backgroundColor: "#14161B",
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  tipHandle: {
    width: 38,
    height: 4,
    borderRadius: 4,
    backgroundColor: "#555861",
    alignSelf: "center",
    marginBottom: 19,
  },
  tipHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 24,
  },
  tipTitle: {
    color: "#FFFFFF",
    fontSize: 20,
    fontWeight: "800",
  },
  tipSubtitle: {
    color: "#92949B",
    fontSize: 12,
    marginTop: 5,
  },
  tipClose: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#252830",
    alignItems: "center",
    justifyContent: "center",
  },
  tipSectionLabel: {
    color: "#92949B",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.3,
    marginBottom: 12,
  },
  tipAmounts: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 9,
    marginBottom: 20,
  },
  tipAmount: {
    minWidth: "30%",
    flexGrow: 1,
    paddingVertical: 14,
    paddingHorizontal: 8,
    borderRadius: 13,
    backgroundColor: "#20232A",
    borderWidth: 1,
    borderColor: "#30333B",
    alignItems: "center",
  },
  tipAmountActive: {
    backgroundColor: "rgba(255,134,31,0.13)",
    borderColor: "#FF861F",
  },
  tipAmountText: {
    color: "#D5D6DA",
    fontSize: 12,
    fontWeight: "700",
  },
  tipAmountTextActive: {
    color: "#FF9626",
  },
  tipCustomLabel: {
    color: "#9296A0",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.1,
    marginBottom: 9,
  },
  tipCustomAmount: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#20232A",
    borderWidth: 1,
    borderColor: "#FF9626",
    borderRadius: 13,
    paddingHorizontal: 16,
    marginBottom: 18,
  },
  tipCurrency: {
    color: "#FF9626",
    fontSize: 15,
    fontWeight: "800",
    marginRight: 12,
  },
  tipCustomInput: {
    flex: 1,
    color: "#FFFFFF",
    fontSize: 17,
    fontWeight: "700",
    paddingVertical: 12,
  },
  tipSplit: {
    backgroundColor: "#1D2027",
    borderRadius: 15,
    padding: 15,
    gap: 12,
    marginBottom: 15,
  },
  tipSplitRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  tipSplitDivider: {
    height: 1,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  tipSplitLabel: {
    color: "#A6A8AF",
    fontSize: 12,
    flex: 1,
  },
  tipSplitValue: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
  tipCreatorValue: {
    color: "#65D99A",
    fontSize: 13,
    fontWeight: "800",
  },
  tipNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: "rgba(255,150,38,0.08)",
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  tipNoticeText: {
    color: "#C5C6CA",
    fontSize: 11,
    lineHeight: 16,
    flex: 1,
  },
  tipPaymentDisabled: {
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: "#34363D",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
  },
  tipPaymentDisabledText: {
    color: "#A1A2A8",
    fontSize: 13,
    fontWeight: "800",
  },

  moreModal: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.62)",
    paddingHorizontal: 12,
    paddingBottom: 25,
  },
  moreSheet: {
    backgroundColor: "#17191F",
    borderRadius: 21,
    paddingHorizontal: 17,
    paddingTop: 13,
    paddingBottom: 9,
  },
  moreRow: {
    minHeight: 57,
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.07)",
  },
  moreText: {
    flex: 1,
    color: C.white,
    fontSize: 13,
    fontWeight: "700",
  },

  loadingScreen: {
    flex: 1,
    backgroundColor: C.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  loadingTitle: {
    color: C.white,
    fontSize: 17,
    fontWeight: "800",
    marginTop: 18,
  },
  loadingSubtitle: {
    color: C.muted,
    fontSize: 12,
    marginTop: 7,
  },
  errorScreen: {
    flex: 1,
    backgroundColor: C.bg,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
  },
  errorIcon: {
    width: 70,
    height: 70,
    borderRadius: 23,
    backgroundColor: "#1A1D22",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 17,
  },
  errorTitle: {
    color: C.white,
    fontSize: 19,
    fontWeight: "900",
  },
  errorText: {
    color: C.muted,
    textAlign: "center",
    fontSize: 13,
    lineHeight: 20,
    marginTop: 9,
  },
  backButton: {
    marginTop: 23,
    paddingHorizontal: 24,
    paddingVertical: 13,
    borderRadius: 22,
    backgroundColor: C.orange,
  },
  backButtonText: {
    color: "#17100A",
    fontSize: 13,
    fontWeight: "900",
  },
});
