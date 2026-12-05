import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  FlatList,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import {
  LiveKitRoom,
  VideoTrack,
  useParticipants,
  useRoomContext,
  useTracks,
} from "@livekit/react-native";
import { Track, RoomEvent } from "livekit-client";
import { useRouter, useLocalSearchParams } from "expo-router";
import { supabase } from "@/lib/supabase";
import { getLiveSession, clearLiveSession } from "@/lib/liveSession";
import { COLORS, RADIUS, SPACING, TYPOGRAPHY } from "@/theme";

const { width: screenW } = Dimensions.get("window");

// Theme aliases — surgical mapping so the rest of the file (which uses C.x)
// stays byte-identical. Zero risk to LiveKit / billing / chat logic.
const C = {
  black: COLORS.background,
  panel: COLORS.surface,
  panel2: COLORS.border,
  orange: COLORS.primary,
  gold: COLORS.primary,
  white: COLORS.textPrimary,
  text: COLORS.textPrimary,
  muted: COLORS.textTertiary,
  green: COLORS.success || "#36D399",
  glass: "rgba(12,13,17,0.55)",
  glassStrong: "rgba(12,13,17,0.78)",
  border: COLORS.border,
};

type ChatMessage = {
  id: string;
  sender: string;
  text: string;
  timestamp: number;
};

const encodeUtf8 = (value: string): Uint8Array => {
  const encoded = encodeURIComponent(value);
  const bytes: number[] = [];

  for (let index = 0; index < encoded.length; index += 1) {
    if (encoded[index] === "%") {
      bytes.push(parseInt(encoded.slice(index + 1, index + 3), 16));
      index += 2;
    } else {
      bytes.push(encoded.charCodeAt(index));
    }
  }

  return Uint8Array.from(bytes);
};

const decodeUtf8 = (bytes: Uint8Array): string => {
  let encoded = "";

  for (let index = 0; index < bytes.length; index += 1) {
    encoded += `%${bytes[index].toString(16).padStart(2, "0")}`;
  }

  return decodeURIComponent(encoded);
};

const formatDuration = (seconds: number) => {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const secs = safeSeconds % 60;

  return [hours, minutes, secs]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
};

const initialOf = (name: string) => (name || "?").charAt(0).toUpperCase();

function PulseDot({ color, size = 8 }: { color: string; size?: number }) {
  const scale = useRef(new Animated.Value(1)).current;
  const fade = useRef(new Animated.Value(0.55)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.timing(scale, {
            toValue: 2.2,
            duration: 1200,
            useNativeDriver: true,
          }),
          Animated.timing(scale, {
            toValue: 1,
            duration: 0,
            useNativeDriver: true,
          }),
        ]),
        Animated.sequence([
          Animated.timing(fade, {
            toValue: 0,
            duration: 1200,
            useNativeDriver: true,
          }),
          Animated.timing(fade, {
            toValue: 0.55,
            duration: 0,
            useNativeDriver: true,
          }),
        ]),
      ])
    );

    loop.start();
    return () => loop.stop();
  }, [scale, fade]);

  return (
    <View
      style={{
        width: size * 2,
        height: size * 2,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Animated.View
        style={{
          position: "absolute",
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
          opacity: fade,
          transform: [{ scale }],
        }}
      />
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
        }}
      />
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Creator room                                                        */
/* ------------------------------------------------------------------ */

function CreatorRoom({
  title,
  category,
  usageId,
  onEnd,
  ending,
  connectionStatus,
  connectionError,
}: {
  title: string;
  category: string;
  usageId: string;
  onEnd: () => void;
  ending: boolean;
  connectionStatus: "connecting" | "connected" | "reconnecting" | "error";
  connectionError: string;
}) {
  const insets = useSafeAreaInsets();
  const room = useRoomContext();
  const participants = useParticipants();
  const tracks = useTracks([Track.Source.Camera], {
    onlySubscribed: false,
  });

  const [seconds, setSeconds] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [cameraFacing, setCameraFacing] = useState<"front" | "environment">("front");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [showViewers, setShowViewers] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  const [likedBy, setLikedBy] = useState<Set<string>>(() => new Set());

  const listRef = useRef<FlatList<ChatMessage>>(null);
  const inputRef = useRef<TextInput>(null);

  const billingStoppedRef = useRef(false);
  const automaticEndTriggeredRef = useRef(false);

  const translateY = useRef(new Animated.Value(0)).current;

  const localCamera = tracks.find(
    (track) =>
      track.participant.isLocal &&
      track.source === Track.Source.Camera &&
      !!track.publication?.track
  );

  const viewerCount = Math.max(0, participants.length - 1);
  const likeCount = likedBy.size;

  useEffect(() => {
    const timer = setInterval(() => {
      setSeconds((value) => value + 1);
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  /* ---------------------------------------------------------------- */
  /* Server-authoritative minute billing                               */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    if (!usageId) {
      console.error("[EntStream Billing] Missing broadcaster usage ID.");

      Alert.alert(
        "Billing session unavailable",
        "Your broadcast billing session could not be verified. The broadcast will be ended.",
        [{ text: "OK", onPress: onEnd }]
      );

      return;
    }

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

    const sendHeartbeat = async () => {
      if (
        !mounted ||
        !connected ||
        requestInProgress ||
        billingStoppedRef.current ||
        automaticEndTriggeredRef.current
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
          let message = error.message;

          try {
            const details = await error.context?.json?.();

            if (details?.error) {
              message = details.error;
            }
          } catch {
            // Keep the original function error.
          }

          throw new Error(message);
        }

        if (data?.error) {
          throw new Error(data.error);
        }

        if (!mounted) return;

        const availableSeconds = Number(
          data?.remainingSeconds ??
            data?.remaining_seconds ??
            -1
        );

        const status = String(data?.status || "").toLowerCase();

        if (
          Number.isFinite(availableSeconds) &&
          availableSeconds >= 0
        ) {
          setRemainingSeconds(availableSeconds);
        }

        const exhausted =
          data?.exhausted === true ||
          data?.shouldDisconnect === true ||
          data?.should_disconnect === true ||
          status === "ended" ||
          (Number.isFinite(availableSeconds) && availableSeconds === 0);

        console.log("[EntStream Billing] Heartbeat:", {
          usageId,
          status,
          remainingSeconds: availableSeconds,
          exhausted,
        });

        if (exhausted && !automaticEndTriggeredRef.current) {
          automaticEndTriggeredRef.current = true;
          billingStoppedRef.current = true;

          stopHeartbeat();

          Alert.alert(
            "Broadcast minutes used up",
            "Your available minutes have been exhausted. Your broadcast is being ended.",
            [
              {
                text: "OK",
                onPress: () => {
                  if (mounted) {
                    onEnd();
                  }
                },
              },
            ],
            { cancelable: false }
          );
        }
      } catch (error: any) {
        console.warn(
          "[EntStream Billing] Heartbeat failed:",
          error?.message || error
        );
      } finally {
        requestInProgress = false;
      }
    };

    const startHeartbeat = () => {
      if (
        !mounted ||
        connected ||
        billingStoppedRef.current ||
        automaticEndTriggeredRef.current
      ) {
        return;
      }

      connected = true;
      void sendHeartbeat();

      heartbeatTimer = setInterval(() => {
        void sendHeartbeat();
      }, 15000);
    };

    const handleDisconnected = () => {
      stopHeartbeat();
    };

    room.on(RoomEvent.Connected, startHeartbeat);
    room.on(RoomEvent.Disconnected, handleDisconnected);

    if (room.state === "connected") {
      startHeartbeat();
    }

    return () => {
      mounted = false;
      stopHeartbeat();

      room.off(RoomEvent.Connected, startHeartbeat);
      room.off(RoomEvent.Disconnected, handleDisconnected);
    };
  }, [room, usageId, onEnd]);

  /* ---------------------------------------------------------------- */
  /* Keyboard layout                                                   */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

    const show = Keyboard.addListener(showEvent, (e) => {
      const height = e.endCoordinates?.height ?? 0;
      setKeyboardOpen(true);

      Animated.timing(translateY, {
        toValue: -height,
        duration: Platform.OS === "ios" ? e.duration || 250 : 160,
        useNativeDriver: true,
      }).start(() => {
        listRef.current?.scrollToEnd({ animated: true });
      });
    });

    const hide = Keyboard.addListener(hideEvent, () => {
      setKeyboardOpen(false);

      Animated.timing(translateY, {
        toValue: 0,
        duration: Platform.OS === "ios" ? 250 : 160,
        useNativeDriver: true,
      }).start();
    });

    return () => {
      show.remove();
      hide.remove();
    };
  }, [translateY]);

  /* ---------------------------------------------------------------- */
  /* Shared LiveKit chat and likes                                     */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    const handleData = (
      payload: Uint8Array,
      participant?: { identity?: string; name?: string }
    ) => {
      try {
        const parsed = JSON.parse(decodeUtf8(payload));

        if (parsed?.type === "entstream-chat" || parsed?.type === "chat") {
          const cleanText = String(parsed?.text || "").trim().slice(0, 500);

          if (!cleanText) return;

          if (
            participant?.identity &&
            participant.identity === room.localParticipant.identity
          ) {
            return;
          }

          const incoming: ChatMessage = {
            id: `${participant?.identity || "viewer"}-${parsed?.timestamp || Date.now()}-${Math.random()}`,
            sender:
              String(parsed?.senderName || parsed?.sender || "").trim() ||
              participant?.name ||
              participant?.identity ||
              String(parsed?.senderId || parsed?.senderIdentity || "") ||
              "Viewer",
            text: cleanText,
            timestamp: Number(parsed?.timestamp) || Date.now(),
          };

          setMessages((previous) => [...previous.slice(-49), incoming]);
          return;
        }

        if (parsed?.type === "entstream-like") {
          const identity =
            participant?.identity ||
            String(
              parsed?.senderId ||
                parsed?.senderIdentity ||
                parsed?.identity ||
                ""
            );

          if (!identity || identity === room.localParticipant.identity) {
            return;
          }

          setLikedBy((previous) => {
            const next = new Set(previous);

            if (parsed?.liked === true) {
              next.add(identity);
            } else if (parsed?.liked === false) {
              next.delete(identity);
            }

            return next;
          });
        }
      } catch (error) {
        console.warn(
          "[EntStream Live Data] Could not decode incoming event:",
          error
        );
      }
    };

    room.on(RoomEvent.DataReceived, handleData);

    return () => {
      room.off(RoomEvent.DataReceived, handleData);
    };
  }, [room]);

  useEffect(() => {
    if (messages.length > 0) {
      listRef.current?.scrollToEnd({ animated: true });
    }
  }, [messages]);

  const toggleMic = async () => {
    try {
      const next = !micEnabled;
      await room.localParticipant.setMicrophoneEnabled(next);
      setMicEnabled(next);
    } catch {
      Alert.alert("Microphone unavailable", "Could not change microphone state.");
    }
  };

  const toggleCamera = async () => {
    try {
      const next = !cameraEnabled;
      await room.localParticipant.setCameraEnabled(next);
      setCameraEnabled(next);
    } catch {
      Alert.alert("Camera unavailable", "Could not change camera state.");
    }
  };

  const flipCamera = async () => {
    try {
      const next = cameraFacing === "front" ? "environment" : "front";

      const publication = room.localParticipant.getTrackPublication(
        Track.Source.Camera
      );

      const cameraTrack = publication?.track as any;

      if (cameraTrack?.restartTrack) {
        await cameraTrack.restartTrack({
          facingMode: next,
        });
      } else {
        await room.localParticipant.setCameraEnabled(false);
        await room.localParticipant.setCameraEnabled(true, {
          facingMode: next,
        });
      }

      setCameraFacing(next);
      setCameraEnabled(true);
    } catch (error: any) {
      Alert.alert(
        "Camera unavailable",
        error?.message || "Could not switch cameras."
      );
    }
  };

  const sendMessage = async () => {
    const clean = message.trim().slice(0, 500);

    if (!clean || sending) return;

    setSending(true);

    try {
      const timestamp = Date.now();
      const senderName =
        room.localParticipant.name ||
        room.localParticipant.identity ||
        "Creator";

      const payload = encodeUtf8(
        JSON.stringify({
          type: "entstream-chat",
          text: clean,
          sender: senderName,
          senderName,
          senderId: room.localParticipant.identity,
          timestamp,
        })
      );

      await room.localParticipant.publishData(payload, {
        reliable: true,
      });

      setMessages((previous) => [
        ...previous.slice(-49),
        {
          id: `${room.localParticipant.identity}-${timestamp}-local`,
          sender: "You",
          text: clean,
          timestamp,
        },
      ]);

      setMessage("");
    } catch (error: any) {
      console.warn(
        "[EntStream Chat] Message send failed:",
        error?.message || error
      );
      Alert.alert("Message not sent", "Please try again.");
    } finally {
      setSending(false);
    }
  };

  const shareStream = async () => {
    try {
      await Share.share({
        message: `Join my live broadcast on EntStream: ${title}`,
      });
    } catch {
      // Share sheet dismissed.
    }
  };

  const confirmEnd = () => {
    if (ending) return;

    Alert.alert(
      "End your broadcast?",
      "Your viewers will no longer be able to watch this live session.",
      [
        { text: "Continue streaming", style: "cancel" },
        {
          text: "End live",
          style: "destructive",
          onPress: onEnd,
        },
      ]
    );
  };

  // Calculate dynamic bottom offset for right rail
  const rightRailBottomOffset = keyboardOpen
    ? Math.max(insets.bottom, 12) + 8 + 50 + 14 + 110
    : Math.max(insets.bottom, 12) + 8 + 50 + 14;

  return (
    <View style={styles.screen}>
      <StatusBar hidden />

      <View style={StyleSheet.absoluteFill}>
        {localCamera ? (
          <VideoTrack
            key={localCamera.publication.trackSid || "local-camera"}
            trackRef={localCamera}
            style={{ flex: 1, width: "100%", height: "100%" }}
            mirror={cameraFacing === "front"}
            objectFit="cover"
          />
        ) : (
          <View style={styles.cameraFallback}>
            <View style={styles.cameraFallbackIcon}>
              {connectionStatus === "connecting" ||
              connectionStatus === "reconnecting" ? (
                <ActivityIndicator color={C.orange} size="large" />
              ) : (
                <Feather name="video-off" size={34} color={C.orange} />
              )}
            </View>
            <Text style={styles.cameraFallbackTitle}>
              {connectionStatus === "connecting"
                ? "Starting your studio..."
                : connectionStatus === "reconnecting"
                  ? "Restoring your connection..."
                  : connectionStatus === "error"
                    ? "Connection interrupted"
                    : "Camera preview unavailable"}
            </Text>
            <Text style={styles.cameraFallbackText}>
              {connectionError ||
                (connectionStatus === "connected"
                  ? "Your camera has not started. Check camera permission and try enabling the camera."
                  : "Please wait while EntStream connects your broadcast.")}
            </Text>
            {connectionStatus === "connected" && (
              <Pressable
                style={styles.cameraRetryButton}
                onPress={async () => {
                  try {
                    await room.localParticipant.setCameraEnabled(true);
                    setCameraEnabled(true);
                  } catch (error: any) {
                    Alert.alert(
                      "Camera unavailable",
                      error?.message ||
                        "Allow EntStream to use your camera, then try again."
                    );
                  }
                }}
              >
                <Feather name="refresh-cw" size={15} color={C.black} />
                <Text style={styles.cameraRetryText}>Start camera</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>

      <LinearGradient
        pointerEvents="none"
        colors={[
          "rgba(0,0,0,0.78)",
          "rgba(0,0,0,0.26)",
          "transparent",
        ]}
        locations={[0, 0.65, 1]}
        style={styles.topGradient}
      />

      <LinearGradient
        pointerEvents="none"
        colors={[
          "transparent",
          "rgba(0,0,0,0.50)",
          "rgba(0,0,0,0.92)",
        ]}
        locations={[0, 0.35, 1]}
        style={styles.bottomGradient}
      />

      <View
        style={[
          styles.topBar,
          { paddingTop: Math.max(insets.top, 12) + 5 },
        ]}
      >
        <View style={styles.topLeft}>
          <View
            style={[
              styles.liveBadge,
              connectionStatus !== "connected" && styles.liveBadgePending,
            ]}
          >
            <PulseDot
              color={connectionStatus === "connected" ? C.green : C.gold}
              size={6}
            />
            <Text style={styles.liveBadgeText}>
              {connectionStatus === "connected"
                ? "LIVE"
                : connectionStatus === "error"
                  ? "CONNECTION ISSUE"
                  : connectionStatus === "reconnecting"
                    ? "RECONNECTING"
                    : "CONNECTING"}
            </Text>
          </View>

          <View style={styles.timerBadge}>
            <Text style={styles.timerText}>
              {formatDuration(seconds)}
            </Text>
          </View>
        </View>

        <View style={styles.topRight}>
          <Pressable
            style={styles.viewerBadge}
            onPress={() => setShowViewers(true)}
          >
            <Feather name="users" size={15} color={C.white} />
            <Text style={styles.viewerCount}>{viewerCount}</Text>
            <Feather name="chevron-down" size={14} color={C.muted} />
          </Pressable>

          <View style={styles.likeBadge}>
            <Feather name="heart" size={14} color={C.orange} />
            <Text style={styles.likeCount}>{likeCount}</Text>
          </View>

          <Pressable
            style={styles.endButton}
            onPress={confirmEnd}
            disabled={ending}
          >
            {ending ? (
              <ActivityIndicator color={C.black} size="small" />
            ) : (
              <Text style={styles.endButtonText}>End</Text>
            )}
          </Pressable>
        </View>
      </View>

      {!keyboardOpen && (
        <View style={[styles.titleArea, { top: Math.max(insets.top, 12) + 62 }]}>
          <Text style={styles.streamTitle} numberOfLines={1}>
            {title}
          </Text>
          <View style={styles.categoryChip}>
            <Text style={styles.streamCategory}>{category}</Text>
          </View>
        </View>
      )}

      <View
        style={[
          styles.rightRail,
          { bottom: rightRailBottomOffset },
        ]}
      >
        <Pressable style={styles.railItem} onPress={flipCamera}>
          <View style={styles.railButton}>
            <Feather name="refresh-cw" size={22} color={C.white} />
          </View>
          <Text style={styles.railLabel}>Flip</Text>
        </Pressable>

        <Pressable style={styles.railItem} onPress={toggleMic}>
          <View
            style={[
              styles.railButton,
              !micEnabled && styles.railButtonOff,
            ]}
          >
            <Feather
              name={micEnabled ? "mic" : "mic-off"}
              size={22}
              color={micEnabled ? C.white : C.orange}
            />
          </View>
          <Text style={[styles.railLabel, !micEnabled && styles.railLabelOff]}>
            {micEnabled ? "Mic" : "Muted"}
          </Text>
        </Pressable>

        <Pressable style={styles.railItem} onPress={toggleCamera}>
          <View
            style={[
              styles.railButton,
              !cameraEnabled && styles.railButtonOff,
            ]}
          >
            <Feather
              name={cameraEnabled ? "video" : "video-off"}
              size={22}
              color={cameraEnabled ? C.white : C.orange}
            />
          </View>
          <Text style={[styles.railLabel, !cameraEnabled && styles.railLabelOff]}>
            {cameraEnabled ? "Camera" : "Cam off"}
          </Text>
        </Pressable>

        <Pressable style={styles.railItem} onPress={() => setShowMore(true)}>
          <View style={styles.railButton}>
            <Feather name="more-horizontal" size={24} color={C.white} />
          </View>
          <Text style={styles.railLabel}>More</Text>
        </Pressable>
      </View>

      <Animated.View
        style={[
          styles.bottomLayer,
          { transform: [{ translateY }] },
        ]}
        pointerEvents="box-none"
      >
        <View
          style={[
            styles.bottomContent,
            {
              paddingBottom: keyboardOpen
                ? Math.max(8, insets.bottom + 4)
                : Math.max(insets.bottom, 12) + 8,
            },
          ]}
        >
          {!keyboardOpen && (
            <View style={styles.billingStatusRow}>
              <View style={styles.billingPill}>
                <View style={styles.billingIcon}>
                  <Feather name="clock" size={13} color={C.black} />
                </View>

                <Text style={styles.billingText} numberOfLines={1}>
                  Broadcast minutes
                </Text>
              </View>

              <View style={styles.remainingMinutesPill}>
                <Feather name="battery" size={13} color={C.gold} />

                <Text style={styles.remainingMinutesText}>
                  {remainingSeconds === null
                    ? "Checking..."
                    : `${Math.ceil(remainingSeconds / 60)} min left`}
                </Text>
              </View>
            </View>
          )}

          <View
            style={[
              styles.chatArea,
              { paddingRight: 64 },
            ]}
          >
            <View style={styles.chatHeading}>
              <Text style={styles.chatHeadingText}>Live chat</Text>
              <Text style={styles.chatMessageCount}>
                {messages.length} {messages.length === 1 ? "message" : "messages"}
              </Text>
            </View>

            <FlatList
              ref={listRef}
              data={messages.slice(-5)}
              keyExtractor={(item) => item.id}
              style={[styles.chatList, keyboardOpen && styles.chatListCompact]}
              contentContainerStyle={styles.chatListContent}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <View style={styles.chatBubble}>
                  <View style={styles.chatAvatar}>
                    <Text style={styles.chatAvatarText}>
                      {initialOf(item.sender)}
                    </Text>
                  </View>
                  <View style={styles.chatBody}>
                    <Text style={styles.chatSender} numberOfLines={1}>
                      {item.sender}
                    </Text>
                    <Text style={styles.chatMessage}>{item.text}</Text>
                  </View>
                </View>
              )}
              ListEmptyComponent={null}
            />
          </View>

          <View
            style={[
              styles.composerRow,
              { paddingRight: 64 },
            ]}
          >
            <TextInput
              ref={inputRef}
              value={message}
              onChangeText={setMessage}
              placeholder="Reply to chat..."
              placeholderTextColor={C.muted}
              style={[
                styles.chatInput,
                keyboardOpen && styles.chatInputFocused,
              ]}
              maxLength={500}
              returnKeyType="send"
              blurOnSubmit={false}
              textAlignVertical="center"
              onSubmitEditing={sendMessage}
              selectionColor={C.orange}
              underlineColorAndroid="transparent"
            />

            <Pressable
              style={[
                styles.sendButton,
                (!message.trim() || sending) && styles.sendButtonDisabled,
              ]}
              onPress={sendMessage}
              disabled={!message.trim() || sending}
            >
              {sending ? (
                <ActivityIndicator color={C.black} size="small" />
              ) : (
                <Feather name="send" size={19} color={C.black} />
              )}
            </Pressable>
          </View>
        </View>
      </Animated.View>

      <Modal
        visible={showViewers}
        transparent
        animationType="slide"
        onRequestClose={() => setShowViewers(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.sheet,
              {
                paddingBottom:
                  Math.max(insets.bottom, Platform.OS === "android" ? 36 : 0) + 20,
              },
            ]}
          >
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <View>
                <Text style={styles.sheetTitle}>Live viewers</Text>
                <Text style={styles.sheetSubtitle}>
                  {viewerCount} connected · {likeCount} likes
                </Text>
              </View>
              <Pressable
                style={styles.sheetClose}
                hitSlop={8}
                onPress={() => setShowViewers(false)}
              >
                <Feather name="x" size={20} color={C.white} />
              </Pressable>
            </View>

            <FlatList
              data={participants.filter((person) => !person.isLocal)}
              keyExtractor={(person) => person.identity}
              renderItem={({ item }) => (
                <View style={styles.viewerRow}>
                  <View style={styles.viewerAvatar}>
                    <Text style={styles.viewerAvatarText}>
                      {(item.name || item.identity || "V")
                        .slice(0, 1)
                        .toUpperCase()}
                    </Text>
                  </View>
                  <Text style={styles.viewerName} numberOfLines={1}>
                    {item.name || item.identity}
                  </Text>
                  <View style={styles.connectedDot} />
                </View>
              )}
              ListEmptyComponent={
                <Text style={styles.emptyViewers}>
                  No viewers are connected yet
                </Text>
              }
            />
          </View>
        </View>
      </Modal>

      <Modal
        visible={showMore}
        transparent
        animationType="slide"
        onRequestClose={() => setShowMore(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setShowMore(false)}
        >
          <Pressable
            style={[
              styles.sheet,
              {
                paddingBottom:
                  Math.max(insets.bottom, Platform.OS === "android" ? 36 : 0) + 20,
              },
            ]}
            onPress={() => {}}
          >
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitleSolo}>Broadcast options</Text>

            <Pressable
              style={styles.menuRow}
              onPress={() => {
                setShowMore(false);
                shareStream();
              }}
            >
              <View style={styles.menuIcon}>
                <Feather name="share-2" size={18} color={C.white} />
              </View>
              <Text style={styles.menuText}>Share live broadcast</Text>
              <Feather name="chevron-right" size={19} color={C.muted} />
            </Pressable>

            <Pressable
              style={styles.menuRow}
              onPress={() => {
                setShowMore(false);
                setShowViewers(true);
              }}
            >
              <View style={styles.menuIcon}>
                <Feather name="users" size={18} color={C.white} />
              </View>
              <Text style={styles.menuText}>View connected viewers</Text>
              <Feather name="chevron-right" size={19} color={C.muted} />
            </Pressable>

            <Pressable
              style={[styles.menuRow, styles.menuRowLast]}
              onPress={() => {
                setShowMore(false);
                confirmEnd();
              }}
            >
              <View style={[styles.menuIcon, styles.menuIconDanger]}>
                <Feather name="square" size={18} color={C.orange} />
              </View>
              <Text style={[styles.menuText, { color: C.orange }]}>
                End broadcast
              </Text>
              <Feather name="chevron-right" size={19} color={C.muted} />
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export default function BroadcastScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    title?: string;
    category?: string;
  }>();

  const [session, setSession] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [ending, setEnding] = useState(false);
  const [connectionError, setConnectionError] = useState("");
  const [connectionStatus, setConnectionStatus] = useState<
    "connecting" | "connected" | "reconnecting" | "error"
  >("connecting");

  const endingRef = useRef(false);

  const title =
    typeof params.title === "string" && params.title.trim()
      ? params.title
      : "Live on EntStream";

  const category =
    typeof params.category === "string" && params.category.trim()
      ? params.category
      : "Live";

  useEffect(() => {
    console.log("[EntStream Broadcast] SCREEN MOUNTED");

    return () => {
      console.log("[EntStream Broadcast] SCREEN UNMOUNTED");
    };
  }, []);

  useEffect(() => {
    if (session?.sessionId) {
      console.log(
        "[EntStream Broadcast] SESSION READY:",
        session.sessionId
      );
    }
  }, [session?.sessionId]);

  useEffect(() => {
    let mounted = true;

    const load = async () => {
      try {
        const current = await getLiveSession();

        if (
          !current?.token ||
          !current?.serverUrl ||
          !current?.sessionId ||
          !current?.usageId ||
          current?.role !== "creator"
        ) {
          if (mounted) {
            setConnectionError(
              "Your broadcast session or minute billing session could not be found. Return to Go Live and resume your session."
            );
          }
          return;
        }

        if (mounted) {
          setSession(current);
        }
      } catch (error: any) {
        if (mounted) {
          setConnectionError(
            error?.message || "Could not load your broadcast session."
          );
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    };

    void load();

    return () => {
      mounted = false;
    };
  }, []);

  const endBroadcast = useCallback(async () => {
    if (!session?.sessionId || endingRef.current) return;

    endingRef.current = true;
    setEnding(true);

    try {
      const { data, error } = await supabase.functions.invoke("livekit-end", {
        body: { sessionId: session.sessionId },
      });

      if (error) {
        let message = error.message;

        try {
          const details = await error.context?.json?.();
          if (details?.error) message = details.error;
        } catch {
          // Keep the original error.
        }

        throw new Error(message);
      }

      if (data?.error) {
        throw new Error(data.error);
      }

      await clearLiveSession();

      router.replace({
        pathname: "/earnings",
        params: { sessionId: session.sessionId },
      });
    } catch (error: any) {
      endingRef.current = false;
      setEnding(false);

      Alert.alert(
        "Unable to end broadcast",
        error?.message || "Please try ending your broadcast again."
      );
    }
  }, [session, router]);

  if (loading) {
    return (
      <View style={styles.loadingScreen}>
        <ActivityIndicator color={C.orange} size="large" />
        <Text style={styles.loadingText}>Connecting to your studio...</Text>
      </View>
    );
  }

  if (!session) {
    return (
      <View style={styles.loadingScreen}>
        <View style={styles.errorIcon}>
          <Feather name="video-off" size={30} color={C.orange} />
        </View>
        <Text style={styles.errorTitle}>Broadcast unavailable</Text>
        <Text style={styles.errorText}>
          {connectionError || "Your broadcast session could not be loaded. Return to Go Live and resume it."}
        </Text>
        <Pressable
          style={styles.returnButton}
          onPress={() => router.replace("/(tabs)/golive")}
        >
          <Text style={styles.returnButtonText}>Return to Go Live</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <LiveKitRoom
        serverUrl={session.serverUrl}
        token={session.token}
        connect={true}
        audio={true}
        video={true}
        onConnected={() => {
          console.log("[EntStream Broadcast] LIVEKIT CONNECTED");
          setConnectionStatus("connected");
          setConnectionError("");
        }}
        onDisconnected={() => {
          console.warn("[EntStream Broadcast] LIVEKIT DISCONNECTED");
          setConnectionStatus("reconnecting");
        }}
        onError={(error) => {
          console.error("[EntStream Broadcast] LiveKit error:", error);
          setConnectionStatus("error");
          setConnectionError(
            error?.message || "The broadcast connection was interrupted."
          );
        }}
      >
        <CreatorRoom
          title={title}
          category={category}
          usageId={session.usageId}
          onEnd={endBroadcast}
          ending={ending}
          connectionStatus={connectionStatus}
          connectionError={connectionError}
        />
      </LiveKitRoom>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: C.black,
  },

  loadingScreen: {
    flex: 1,
    backgroundColor: C.black,
    alignItems: "center",
    justifyContent: "center",
    padding: SPACING.xl,
  },
  loadingText: {
    color: C.muted,
    fontSize: 14,
    marginTop: SPACING.md,
  },
  errorIcon: {
    width: 76,
    height: 76,
    borderRadius: RADIUS.lg,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: `${COLORS.primary}40`,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: SPACING.lg,
  },
  errorTitle: {
    color: C.white,
    fontSize: 21,
    fontWeight: "800",
    marginBottom: SPACING.xs,
  },
  errorText: {
    color: C.muted,
    fontSize: 14,
    lineHeight: 21,
    textAlign: "center",
    marginBottom: SPACING.lg,
  },
  returnButton: {
    backgroundColor: C.orange,
    borderRadius: 24,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.sm,
  },
  returnButtonText: {
    color: C.black,
    fontSize: 14,
    fontWeight: "800",
  },

  cameraFallback: {
    flex: 1,
    backgroundColor: C.black,
    justifyContent: "center",
    alignItems: "center",
    padding: SPACING.xl,
  },
  cameraFallbackIcon: {
    width: 82,
    height: 82,
    borderRadius: RADIUS.lg,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: `${COLORS.primary}40`,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: SPACING.md,
  },
  cameraFallbackTitle: {
    color: C.white,
    fontSize: 17,
    fontWeight: "800",
    marginBottom: SPACING.xs,
  },
  cameraFallbackText: {
    color: C.muted,
    fontSize: 13,
    lineHeight: 20,
    textAlign: "center",
    maxWidth: 300,
  },
  cameraRetryButton: {
    marginTop: SPACING.lg,
    height: 44,
    paddingHorizontal: SPACING.lg,
    borderRadius: 22,
    backgroundColor: C.orange,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACING.xs,
  },
  cameraRetryText: {
    color: C.black,
    fontSize: 13,
    fontWeight: "800",
  },
  topGradient: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    height: 245,
  },
  bottomGradient: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 400,
  },

  topBar: {
    position: "absolute",
    left: 14,
    right: 14,
    top: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  topLeft: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  topRight: {
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  liveBadge: {
    height: 34,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 8,
    paddingRight: 12,
    borderRadius: 17,
    backgroundColor: C.glassStrong,
    borderWidth: 1,
    borderColor: `${COLORS.success || "#36D399"}66`,
  },
  liveBadgeText: {
    color: C.white,
    fontSize: 11.5,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  liveBadgePending: {
    borderColor: `${COLORS.primary}73`,
  },
  timerBadge: {
    height: 34,
    justifyContent: "center",
    paddingHorizontal: 12,
    borderRadius: 17,
    backgroundColor: C.glass,
    borderWidth: 1,
    borderColor: C.border,
  },
  timerText: {
    color: C.white,
    fontSize: 12,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  viewerBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 17,
    backgroundColor: C.glass,
    borderWidth: 1,
    borderColor: C.border,
  },
  viewerCount: {
    color: C.white,
    fontSize: 13,
    fontWeight: "800",
  },
  likeBadge: {
    height: 34,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    borderRadius: 17,
    backgroundColor: C.glass,
    borderWidth: 1,
    borderColor: `${COLORS.primary}59`,
  },
  likeCount: {
    color: C.white,
    fontSize: 12,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  endButton: {
    height: 34,
    minWidth: 58,
    borderRadius: 17,
    backgroundColor: C.orange,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  endButtonText: {
    color: C.black,
    fontSize: 13,
    fontWeight: "900",
  },

  titleArea: {
    position: "absolute",
    left: 16,
    right: 84,
  },
  streamTitle: {
    color: C.white,
    fontSize: 18,
    fontWeight: "800",
    textShadowColor: "rgba(0,0,0,0.6)",
    textShadowRadius: 6,
    textShadowOffset: { width: 0, height: 1 },
  },
  categoryChip: {
    alignSelf: "flex-start",
    marginTop: 7,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.md,
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  streamCategory: {
    color: "rgba(255,255,255,0.86)",
    fontSize: 11.5,
    fontWeight: "600",
  },

  rightRail: {
    position: "absolute",
    right: 10,
    width: 58,
    alignItems: "center",
    gap: 10,
  },
  railItem: {
    width: 58,
    alignItems: "center",
  },
  railButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: C.glass,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  railButtonOff: {
    backgroundColor: `${COLORS.primary}38`,
    borderColor: `${COLORS.primary}a6`,
  },
  railLabel: {
    color: C.white,
    fontSize: 11,
    fontWeight: "700",
    marginTop: 5,
    textShadowColor: "rgba(0,0,0,0.8)",
    textShadowRadius: 5,
    textShadowOffset: { width: 0, height: 1 },
  },
  railLabelOff: {
    color: C.orange,
  },

  bottomLayer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
  },
  bottomContent: {
    paddingHorizontal: 14,
  },

  billingStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 14,
  },
  billingPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 6,
    paddingRight: 13,
    height: 34,
    maxWidth: screenW - 14 - 74,
    borderRadius: 17,
    backgroundColor: C.glassStrong,
    borderWidth: 1,
    borderColor: `${COLORS.primary}66`,
  },
  billingIcon: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: C.gold,
    alignItems: "center",
    justifyContent: "center",
  },
  billingText: {
    flexShrink: 1,
    color: C.gold,
    fontSize: 11.5,
    fontWeight: "700",
  },
  remainingMinutesPill: {
    height: 34,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 12,
    borderRadius: 17,
    backgroundColor: C.glassStrong,
    borderWidth: 1,
    borderColor: `${COLORS.primary}73`,
  },
  remainingMinutesText: {
    color: C.gold,
    fontSize: 11.5,
    fontWeight: "800",
  },

  chatArea: {
    paddingRight: 64,
  },
  chatAreaKeyboard: {
    paddingRight: 0,
  },
  chatHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  chatHeadingText: {
    color: "rgba(255,255,255,0.80)",
    fontSize: 13,
    fontWeight: "700",
  },
  chatMessageCount: {
    color: "rgba(255,255,255,0.55)",
    fontSize: 11.5,
  },
  chatList: {
    maxHeight: 160,
    marginBottom: 10,
  },
  chatListCompact: {
    maxHeight: 72,
    marginBottom: 7,
  },
  chatListContent: {
    flexGrow: 1,
    justifyContent: "flex-end",
  },
  chatBubble: {
    alignSelf: "flex-start",
    maxWidth: "100%",
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: "rgba(0,0,0,0.45)",
    borderRadius: RADIUS.lg,
    paddingLeft: 6,
    paddingRight: 12,
    paddingVertical: 6,
    marginBottom: 6,
  },
  chatAvatar: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: `${COLORS.primary}2E`,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 8,
  },
  chatAvatarText: {
    color: C.gold,
    fontSize: 12,
    fontWeight: "800",
  },
  chatBody: {
    flexShrink: 1,
  },
  chatSender: {
    color: C.gold,
    fontSize: 11.5,
    fontWeight: "800",
  },
  chatMessage: {
    color: C.white,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 1,
  },
  emptyChat: {
    color: "rgba(255,255,255,0.65)",
    fontSize: 12.5,
    paddingVertical: 6,
  },
  composerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  chatInput: {
    flex: 1,
    height: 52,
    minHeight: 52,
    color: C.white,
    fontSize: 16,
    paddingHorizontal: 18,
    paddingVertical: 0,
    includeFontPadding: false,
    textAlignVertical: "center",
    borderRadius: 26,
    backgroundColor: C.panel2,
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.28)",
  },
  chatInputFocused: {
    backgroundColor: C.panel,
    borderColor: C.gold,
  },
  sendButton: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: C.orange,
    alignItems: "center",
    justifyContent: "center",
  },
  sendButtonDisabled: {
    opacity: 0.45,
  },

  modalBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.62)",
  },
  sheet: {
    backgroundColor: C.panel,
    borderTopLeftRadius: RADIUS.lg,
    borderTopRightRadius: RADIUS.lg,
    paddingHorizontal: SPACING.lg,
    paddingTop: 10,
    paddingBottom: SPACING.xl,
    maxHeight: "72%",
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.22)",
    alignSelf: "center",
    marginBottom: SPACING.md,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.md,
  },
  sheetTitle: {
    color: C.white,
    fontSize: 19,
    fontWeight: "800",
    marginBottom: 4,
  },
  sheetTitleSolo: {
    color: C.white,
    fontSize: 19,
    fontWeight: "800",
    marginBottom: SPACING.sm,
  },
  sheetSubtitle: {
    color: C.muted,
    fontSize: 12,
  },
  sheetClose: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.panel2,
  },
  viewerRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: SPACING.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255,255,255,0.10)",
    gap: SPACING.sm,
  },
  viewerAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: `${COLORS.primary}2E`,
    alignItems: "center",
    justifyContent: "center",
  },
  viewerAvatarText: {
    color: C.gold,
    fontSize: 15,
    fontWeight: "800",
  },
  viewerName: {
    flex: 1,
    color: C.white,
    fontSize: 14,
    fontWeight: "600",
  },
  connectedDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: C.green,
  },
  emptyViewers: {
    color: C.muted,
    textAlign: "center",
    paddingVertical: SPACING.xl,
    fontSize: 13,
  },
  menuRow: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255,255,255,0.10)",
  },
  menuRowLast: {
    borderBottomWidth: 0,
  },
  menuIcon: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.panel2,
  },
  menuIconDanger: {
    backgroundColor: `${COLORS.primary}24`,
  },
  menuText: {
    flex: 1,
    color: C.white,
    fontSize: 14.5,
    fontWeight: "600",
  },
});