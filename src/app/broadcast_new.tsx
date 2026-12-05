import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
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
import { useRouter } from "expo-router";
import { supabase } from "@/lib/supabase";
import { getLiveSession, clearLiveSession } from "@/lib/liveSession";

const C = {
  black: "#08090B",
  panel: "#111318",
  panel2: "#191C22",
  orange: "#FF861F",
  gold: "#FFB454",
  white: "#FFFFFF",
  muted: "#A0A3AA",
  green: "#36D399",
  border: "rgba(255,255,255,0.12)",
};

const formatDuration = (seconds: number) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;

  return [h, m, s]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
};

function CreatorRoom({
  title,
  category,
  onEnd,
  ending,
}: {
  title: string;
  category: string;
  onEnd: () => void;
  ending: boolean;
}) {
  const insets = useSafeAreaInsets();
  const room = useRoomContext();
  const participants = useParticipants();
  const tracks = useTracks([Track.Source.Camera]);
  const listRef = useRef<FlatList<any>>(null);
  const inputRef = useRef<TextInput>(null);

  const [seconds, setSeconds] = useState(0);
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [cameraFacing, setCameraFacing] = useState<"front" | "environment">(
    "front"
  );
  const [messages, setMessages] = useState<any[]>([]);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [showViewers, setShowViewers] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  const localCamera = tracks.find(
    (t) => t.participant.isLocal && t.publication?.track
  );

  const viewerCount = Math.max(0, participants.length - 1);

  /* --------------------------------------------------------------- */
  /* Broadcast timer                                                   */
  /* --------------------------------------------------------------- */

  useEffect(() => {
    const timer = setInterval(() => {
      setSeconds((v) => v + 1);
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  /* --------------------------------------------------------------- */
  /* Keyboard handling                                                 */
  /* --------------------------------------------------------------- */

  useEffect(() => {
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";

    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

    const showSubscription = Keyboard.addListener(showEvent, () => {
      setKeyboardOpen(true);
    });

    const hideSubscription = Keyboard.addListener(hideEvent, () => {
      setKeyboardOpen(false);
    });

    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, []);

  /* --------------------------------------------------------------- */
  /* LiveKit chat                                                      */
  /* --------------------------------------------------------------- */

  useEffect(() => {
    const handleData = (payload: Uint8Array, participant?: any) => {
      try {
        const parsed = JSON.parse(new TextDecoder().decode(payload));

        if (
          (parsed?.type !== "chat" &&
            parsed?.type !== "entstream-chat") ||
          !parsed?.text
        ) {
          return;
        }

        const cleanText = String(parsed.text).trim().slice(0, 500);

        if (!cleanText) return;

        // Avoid displaying the creator's own message twice.
        if (
          participant?.identity &&
          participant.identity === room.localParticipant.identity
        ) {
          return;
        }

        setMessages((prev) => [
          ...prev.slice(-49),
          {
            id: `${Date.now()}-${Math.random()}`,
            sender:
              parsed.senderName ||
              parsed.sender ||
              participant?.name ||
              participant?.identity ||
              "Viewer",
            text: cleanText,
          },
        ]);
      } catch (error) {
        console.warn("[EntStream Chat] Could not read incoming message:", error);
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

  /* --------------------------------------------------------------- */
  /* Camera and microphone controls                                    */
  /* --------------------------------------------------------------- */

  const toggleMic = async () => {
    try {
      const next = !micEnabled;

      await room.localParticipant.setMicrophoneEnabled(next);
      setMicEnabled(next);
    } catch (error) {
      console.warn("[EntStream] Could not change microphone:", error);
      Alert.alert(
        "Microphone unavailable",
        "Could not change your microphone settings."
      );
    }
  };

  const toggleCamera = async () => {
    try {
      const next = !cameraEnabled;

      await room.localParticipant.setCameraEnabled(next);
      setCameraEnabled(next);
    } catch (error) {
      console.warn("[EntStream] Could not change camera:", error);
      Alert.alert(
        "Camera unavailable",
        "Could not change your camera settings."
      );
    }
  };

  const flipCamera = async () => {
    try {
      const next =
        cameraFacing === "front" ? "environment" : "front";

      await room.localParticipant.setCameraEnabled(false);
      await room.localParticipant.setCameraEnabled(true, {
        facingMode: next,
      });

      setCameraFacing(next);
      setCameraEnabled(true);
    } catch (error) {
      console.warn("[EntStream] Could not switch camera:", error);
      Alert.alert("Camera unavailable", "Could not switch cameras.");
    }
  };

  /* --------------------------------------------------------------- */
  /* Send chat message                                                 */
  /* --------------------------------------------------------------- */

  const sendMessage = async () => {
    const cleanMessage = message.trim().slice(0, 500);

    if (!cleanMessage || sending) return;

    setSending(true);

    try {
      const senderName =
        room.localParticipant.name ||
        room.localParticipant.identity ||
        "Creator";

      const payload = new TextEncoder().encode(
        JSON.stringify({
          type: "entstream-chat",
          text: cleanMessage,
          sender: senderName,
          senderName,
          senderId: room.localParticipant.identity,
          timestamp: Date.now(),
        })
      );

      await room.localParticipant.publishData(payload, {
        reliable: true,
      });

      setMessages((prev) => [
        ...prev.slice(-49),
        {
          id: `${Date.now()}-local`,
          sender: "You",
          text: cleanMessage,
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

  /* --------------------------------------------------------------- */
  /* End broadcast                                                     */
  /* --------------------------------------------------------------- */

  const confirmEnd = () => {
    if (ending) return;

    Alert.alert(
      "End broadcast?",
      "Viewers will no longer be able to watch.",
      [
        { text: "Continue", style: "cancel" },
        {
          text: "End live",
          style: "destructive",
          onPress: onEnd,
        },
      ]
    );
  };

  return (
    <View style={styles.screen}>
      <StatusBar hidden />

      {/* Camera preview */}
      <View style={StyleSheet.absoluteFill}>
        {localCamera ? (
          <VideoTrack
            trackRef={localCamera}
            style={StyleSheet.absoluteFillObject}
          />
        ) : (
          <View style={styles.cameraFallback}>
            <View style={styles.cameraFallbackIcon}>
              <Feather
                name="video-off"
                size={34}
                color={C.orange}
              />
            </View>

            <Text style={styles.cameraFallbackTitle}>
              Camera preview unavailable
            </Text>

            <Text style={styles.cameraFallbackText}>
              Check camera permission
            </Text>
          </View>
        )}
      </View>

      {/* Background gradients */}
      <LinearGradient
        colors={[
          "rgba(0,0,0,0.82)",
          "rgba(0,0,0,0.28)",
          "transparent",
        ]}
        style={styles.topGradient}
        pointerEvents="none"
      />

      <LinearGradient
        colors={[
          "transparent",
          "rgba(0,0,0,0.48)",
          "rgba(0,0,0,0.92)",
        ]}
        style={styles.bottomGradient}
        pointerEvents="none"
      />

      {/* Top controls */}
      <View
        style={[
          styles.topBar,
          { top: Math.max(insets.top, 12) + 5 },
        ]}
      >
        <View style={styles.topLeft}>
          <View style={styles.liveBadge}>
            <View style={styles.liveDot} />
            <Text style={styles.liveBadgeText}>LIVE</Text>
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
            <Feather name="users" size={16} color={C.white} />

            <Text style={styles.viewerCount}>
              {viewerCount}
            </Text>

            <Feather
              name="chevron-down"
              size={14}
              color={C.muted}
            />
          </Pressable>

          <Pressable
            style={styles.endButton}
            onPress={confirmEnd}
            disabled={ending}
          >
            {ending ? (
              <ActivityIndicator color={C.black} size="small" />
            ) : (
              <Text style={styles.endButtonText}>END</Text>
            )}
          </Pressable>
        </View>
      </View>

      {/* Broadcast title */}
      {!keyboardOpen && (
        <View
          style={[
            styles.titleArea,
            { top: Math.max(insets.top, 12) + 60 },
          ]}
        >
          <Text style={styles.streamTitle} numberOfLines={1}>
            {title}
          </Text>

          <Text style={styles.streamCategory}>
            {category}
          </Text>
        </View>
      )}

      {/* Right-side controls */}
      {!keyboardOpen && (
        <View style={styles.rightRail}>
          <Pressable
            style={styles.railButton}
            onPress={flipCamera}
          >
            <Feather
              name="refresh-cw"
              size={23}
              color={C.white}
            />
          </Pressable>

          <Pressable
            style={[
              styles.railButton,
              !micEnabled && styles.railButtonOff,
            ]}
            onPress={toggleMic}
          >
            <Feather
              name={micEnabled ? "mic" : "mic-off"}
              size={22}
              color={micEnabled ? C.white : C.orange}
            />
          </Pressable>

          <Pressable
            style={[
              styles.railButton,
              !cameraEnabled && styles.railButtonOff,
            ]}
            onPress={toggleCamera}
          >
            <Feather
              name={cameraEnabled ? "video" : "video-off"}
              size={22}
              color={cameraEnabled ? C.white : C.orange}
            />
          </Pressable>

          <Pressable
            style={styles.railButton}
            onPress={() => setShowMore(true)}
          >
            <Feather
              name="more-horizontal"
              size={25}
              color={C.white}
            />
          </Pressable>
        </View>
      )}

      {/* ----------------------------------------------------------- */}
      {/* Keyboard-aware chat composer                                */}
      {/* ----------------------------------------------------------- */}

      <KeyboardAvoidingView
        style={styles.bottomLayer}
        behavior="padding"
        enabled
        keyboardVerticalOffset={Platform.OS === "ios" ? insets.top : 0}
      >
        <View
          style={[
            styles.bottomContent,
            {
              paddingBottom: keyboardOpen
                ? 10
                : Math.max(insets.bottom, 12) + 8,
            },
          ]}
        >
          {!keyboardOpen && (
            <View style={styles.rewardPill}>
              <Feather
                name="award"
                size={16}
                color={C.gold}
              />

              <Text style={styles.rewardText}>
                KSh 300 reward at 50 unique viewers
              </Text>
            </View>
          )}

          <View style={styles.chatHeading}>
            <Text style={styles.chatHeadingText}>
              LIVE CHAT
            </Text>

            <Text style={styles.chatMessageCount}>
              {messages.length} messages
            </Text>
          </View>

          <FlatList
            ref={listRef}
            data={messages.slice(-5)}
            keyExtractor={(item) => item.id}
            style={[
              styles.chatList,
              keyboardOpen && styles.chatListKeyboard,
            ]}
            contentContainerStyle={styles.chatListContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <View style={styles.chatBubble}>
                <Text
                  style={styles.chatSender}
                  numberOfLines={1}
                >
                  {item.sender}
                </Text>

                <Text style={styles.chatMessage}>
                  {item.text}
                </Text>
              </View>
            )}
            ListEmptyComponent={
              <Text style={styles.emptyChat}>
                Your viewers' messages will appear here
              </Text>
            }
          />

          {/* Input remains visible and above the keyboard */}
          <View style={styles.composerRow}>
            <TextInput
              ref={inputRef}
              value={message}
              onChangeText={setMessage}
              placeholder="Reply to chat..."
              placeholderTextColor="#A0A3AA"
              style={styles.chatInput}
              maxLength={500}
              returnKeyType="send"
              blurOnSubmit={false}
              multiline={false}
              autoCorrect
              onFocus={() => setKeyboardOpen(true)}
              onSubmitEditing={sendMessage}
              selectionColor={C.orange}
            />

            <Pressable
              style={[
                styles.sendButton,
                (!message.trim() || sending) &&
                  styles.sendButtonDisabled,
              ]}
              onPress={sendMessage}
              disabled={!message.trim() || sending}
            >
              {sending ? (
                <ActivityIndicator
                  color={C.black}
                  size="small"
                />
              ) : (
                <Feather
                  name="send"
                  size={19}
                  color={C.black}
                />
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* Viewers modal */}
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
                  Math.max(insets.bottom, 20) + 20,
              },
            ]}
          >
            <View style={styles.sheetHandle} />

            <View style={styles.sheetHeader}>
              <View>
                <Text style={styles.sheetTitle}>
                  Live viewers
                </Text>

                <Text style={styles.sheetSubtitle}>
                  {viewerCount} connected
                </Text>
              </View>

              <Pressable
                onPress={() => setShowViewers(false)}
                hitSlop={10}
              >
                <Feather
                  name="x"
                  size={23}
                  color={C.white}
                />
              </Pressable>
            </View>

            <FlatList
              data={participants.filter((p) => !p.isLocal)}
              keyExtractor={(p) => p.identity}
              renderItem={({ item }) => (
                <View style={styles.viewerRow}>
                  <View style={styles.viewerAvatar}>
                    <Text style={styles.viewerAvatarText}>
                      {(item.name || "V").charAt(0).toUpperCase()}
                    </Text>
                  </View>

                  <Text
                    style={styles.viewerName}
                    numberOfLines={1}
                  >
                    {item.name || "Viewer"}
                  </Text>

                  <View style={styles.connectedDot} />
                </View>
              )}
              ListEmptyComponent={
                <Text style={styles.emptyViewers}>
                  No viewers connected yet
                </Text>
              }
            />
          </View>
        </View>
      </Modal>

      {/* More options modal */}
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
                  Math.max(insets.bottom, 20) + 20,
              },
            ]}
            onPress={() => {}}
          >
            <View style={styles.sheetHandle} />

            <Text style={styles.sheetTitle}>
              Broadcast options
            </Text>

            <Pressable
              style={styles.menuRow}
              onPress={() => {
                setShowMore(false);
                Share.share({
                  message: `Join my live on EntStream: ${title}`,
                });
              }}
            >
              <Feather
                name="share-2"
                size={20}
                color={C.white}
              />

              <Text style={styles.menuText}>
                Share broadcast
              </Text>

              <Feather
                name="chevron-right"
                size={19}
                color={C.muted}
              />
            </Pressable>

            <Pressable
              style={styles.menuRow}
              onPress={() => {
                setShowMore(false);
                setShowViewers(true);
              }}
            >
              <Feather
                name="users"
                size={20}
                color={C.white}
              />

              <Text style={styles.menuText}>
                View connected viewers
              </Text>

              <Feather
                name="chevron-right"
                size={19}
                color={C.muted}
              />
            </Pressable>

            <Pressable
              style={styles.menuRow}
              onPress={() => {
                setShowMore(false);
                confirmEnd();
              }}
            >
              <Feather
                name="square"
                size={20}
                color={C.orange}
              />

              <Text
                style={[
                  styles.menuText,
                  { color: C.orange },
                ]}
              >
                End broadcast
              </Text>

              <Feather
                name="chevron-right"
                size={19}
                color={C.muted}
              />
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Broadcast screen                                                    */
/* ------------------------------------------------------------------ */

export default function BroadcastScreen() {
  const router = useRouter();

  const [session, setSession] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [ending, setEnding] = useState(false);
  const [connectionError, setConnectionError] = useState("");

  const endingRef = useRef(false);

  useEffect(() => {
    let mounted = true;

    const load = async () => {
      try {
        const current = await getLiveSession();

        if (
          !current?.token ||
          !current?.serverUrl ||
          !current?.sessionId ||
          current?.role !== "creator"
        ) {
          if (mounted) {
            setConnectionError(
              "Your broadcast session could not be found. Return to Go Live and resume your session."
            );
          }

          return;
        }

        if (mounted) {
          setSession(current);
        }
      } catch (err: any) {
        if (mounted) {
          setConnectionError(
            err?.message || "Could not load your broadcast session."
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
      const { data, error } = await supabase.functions.invoke(
        "livekit-end",
        {
          body: {
            sessionId: session.sessionId,
          },
        }
      );

      if (error) {
        let errorMessage = error.message;

        try {
          const details = await error.context?.json?.();

          if (details?.error) {
            errorMessage = details.error;
          }
        } catch {
          // Keep the original error.
        }

        throw new Error(errorMessage);
      }

      if (data?.error) {
        throw new Error(data.error);
      }

      await clearLiveSession();

      router.replace({
        pathname: "/earnings",
        params: {
          sessionId: session.sessionId,
        },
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
        <ActivityIndicator
          color={C.orange}
          size="large"
        />

        <Text style={styles.loadingText}>
          Connecting to your studio...
        </Text>
      </View>
    );
  }

  if (!session) {
    return (
      <View style={styles.loadingScreen}>
        <View style={styles.cameraFallbackIcon}>
          <Feather
            name="video-off"
            size={30}
            color={C.orange}
          />
        </View>

        <Text style={styles.errorTitle}>
          Broadcast unavailable
        </Text>

        <Text style={styles.errorText}>
          {connectionError ||
            "Your broadcast session could not be loaded."}
        </Text>

        <Pressable
          style={styles.returnButton}
          onPress={() => router.replace("/(tabs)/golive")}
        >
          <Text style={styles.returnButtonText}>
            Return to Go Live
          </Text>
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
        onError={(error) => {
          console.error(
            "[EntStream Broadcast] LiveKit error:",
            error
          );
        }}
      >
        <CreatorRoom
          title="Live on EntStream"
          category="Live"
          onEnd={endBroadcast}
          ending={ending}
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
    padding: 28,
  },

  loadingText: {
    color: C.muted,
    fontSize: 14,
    marginTop: 16,
  },

  errorTitle: {
    color: C.white,
    fontSize: 21,
    fontWeight: "800",
    marginBottom: 9,
  },

  errorText: {
    color: C.muted,
    fontSize: 14,
    lineHeight: 21,
    textAlign: "center",
    marginBottom: 25,
  },

  returnButton: {
    backgroundColor: C.orange,
    borderRadius: 24,
    paddingHorizontal: 28,
    paddingVertical: 14,
  },

  returnButtonText: {
    color: C.black,
    fontSize: 14,
    fontWeight: "900",
  },

  cameraFallback: {
    flex: 1,
    backgroundColor: "#101216",
    justifyContent: "center",
    alignItems: "center",
  },

  cameraFallbackIcon: {
    width: 82,
    height: 82,
    borderRadius: 26,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: "rgba(255,134,31,0.25)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 17,
  },

  cameraFallbackTitle: {
    color: C.white,
    fontSize: 17,
    fontWeight: "800",
    marginBottom: 7,
  },

  cameraFallbackText: {
    color: C.muted,
    fontSize: 13,
    textAlign: "center",
  },

  topGradient: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    height: 200,
  },

  bottomGradient: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 350,
  },

  topBar: {
    position: "absolute",
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    zIndex: 10,
  },

  topLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },

  topRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },

  liveBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 17,
    backgroundColor: "rgba(8,9,11,0.85)",
    borderWidth: 1,
    borderColor: "rgba(54,211,153,0.4)",
  },

  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: C.green,
  },

  liveBadgeText: {
    color: C.white,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.8,
  },

  timerBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 17,
    backgroundColor: "rgba(8,9,11,0.85)",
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
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 17,
    backgroundColor: "rgba(8,9,11,0.85)",
    borderWidth: 1,
    borderColor: C.border,
  },

  viewerCount: {
    color: C.white,
    fontSize: 12,
    fontWeight: "800",
  },

  endButton: {
    minWidth: 58,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 17,
    backgroundColor: C.orange,
    alignItems: "center",
    justifyContent: "center",
  },

  endButtonText: {
    color: C.black,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.5,
  },

  titleArea: {
    position: "absolute",
    left: 16,
    right: 80,
    zIndex: 9,
  },

  streamTitle: {
    color: C.white,
    fontSize: 16,
    fontWeight: "800",
    textShadowColor: "rgba(0,0,0,0.8)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },

  streamCategory: {
    color: "rgba(255,255,255,0.8)",
    fontSize: 12,
    marginTop: 2,
    textShadowColor: "rgba(0,0,0,0.8)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },

  rightRail: {
    position: "absolute",
    right: 16,
    top: "35%",
    alignItems: "center",
    gap: 16,
    zIndex: 10,
  },

  railButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "rgba(8,9,11,0.6)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.15)",
    alignItems: "center",
    justifyContent: "center",
  },

  railButtonOff: {
    backgroundColor: "rgba(255,134,31,0.15)",
    borderColor: C.orange,
  },

  /* Keyboard-aware composer */
  bottomLayer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
  },

  bottomContent: {
    paddingHorizontal: 16,
  },

  rewardPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 17,
    backgroundColor: "rgba(8,9,11,0.7)",
    borderWidth: 1,
    borderColor: "rgba(255,180,84,0.3)",
    marginBottom: 12,
  },

  rewardText: {
    color: C.gold,
    fontSize: 11,
    fontWeight: "700",
  },

  chatHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
    paddingHorizontal: 4,
  },

  chatHeadingText: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1,
  },

  chatMessageCount: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 10,
  },

  chatList: {
    maxHeight: 120,
    marginBottom: 12,
  },

  chatListKeyboard: {
    maxHeight: 65,
    marginBottom: 8,
  },

  chatListContent: {
    flexGrow: 1,
    justifyContent: "flex-end",
  },

  chatBubble: {
    alignSelf: "flex-start",
    maxWidth: "85%",
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    backgroundColor: "rgba(8,9,11,0.78)",
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 6,
  },

  chatSender: {
    color: C.gold,
    fontSize: 11,
    fontWeight: "800",
    marginRight: 6,
  },

  chatMessage: {
    color: C.white,
    fontSize: 12,
    flexShrink: 1,
    lineHeight: 16,
  },

  emptyChat: {
    color: "rgba(255,255,255,0.6)",
    fontSize: 12,
    marginBottom: 8,
    paddingHorizontal: 4,
  },

  composerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },

  chatInput: {
    flex: 1,
    height: 52,
    color: C.white,
    fontSize: 16,
    paddingHorizontal: 18,
    paddingVertical: 0,
    includeFontPadding: false,
    textAlignVertical: "center",
    borderRadius: 26,
    backgroundColor: "rgba(18,20,26,0.98)",
    borderWidth: 1,
    borderColor: "rgba(255,180,84,0.55)",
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
    opacity: 0.5,
  },

  modalBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.7)",
  },

  sheet: {
    backgroundColor: C.panel,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 40,
    maxHeight: "70%",
  },

  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#555961",
    alignSelf: "center",
    marginBottom: 16,
  },

  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },

  sheetTitle: {
    color: C.white,
    fontSize: 18,
    fontWeight: "800",
    marginBottom: 4,
  },

  sheetSubtitle: {
    color: C.muted,
    fontSize: 13,
  },

  viewerRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.05)",
    gap: 12,
  },

  viewerAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: C.panel2,
    alignItems: "center",
    justifyContent: "center",
  },

  viewerAvatarText: {
    color: C.orange,
    fontSize: 14,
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
    paddingVertical: 24,
    fontSize: 13,
  },

  menuRow: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.05)",
  },

  menuText: {
    flex: 1,
    color: C.white,
    fontSize: 15,
    fontWeight: "600",
  },
});