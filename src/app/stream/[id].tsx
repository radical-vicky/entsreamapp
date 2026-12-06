import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  FlatList,
  Image,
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
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";
import { VideoView, useVideoPlayer } from "expo-video";
import {
  LiveKitRoom,
  VideoTrack,
  useParticipants,
  useRoomContext,
  useTracks,
} from "@livekit/react-native";
import { RoomEvent, Track } from "livekit-client";
import { supabase } from "@/lib/supabase";
import { COLORS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme";
import Avatar from "../../components/ui/Avatar";

const { width, height } = Dimensions.get("window");

const C = {
  bg: COLORS.background,
  orange: COLORS.primary,
  gold: COLORS.primary,
  white: COLORS.textPrimary,
  muted: COLORS.textTertiary,
  green: COLORS.success || "#36D399",
};

type ChatMessage = {
  id: string;
  user: string;
  senderId: string;
  senderAvatar?: string | null;
  text: string;
  mine?: boolean;
  isMedia?: boolean;
  mediaType?: "image" | "video";
  mediaUrl?: string;
};

type ViewerCredentials = {
  token: string;
  serverUrl: string;
  usageId: string;
};

function ChatVideo({ url }: { url: string }) {
  const player = useVideoPlayer(url, (instance) => {
    instance.loop = true;
    instance.muted = true;
    instance.play();
  });

  return (
    <VideoView
      player={player}
      style={styles.chatVideo}
      contentFit="cover"
      nativeControls
    />
  );
}

function encodeUtf8(value: string): Uint8Array {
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

  return new Uint8Array(bytes);
}

function decodeUtf8(bytes: Uint8Array): string {
  let encoded = "";

  for (const byte of bytes) {
    encoded += `%${byte.toString(16).padStart(2, "0")}`;
  }

  try {
    return decodeURIComponent(encoded);
  } catch {
    return "";
  }
}

function createMessageId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function isValidUserId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value
  );
}

function getExtensionAndType(mimeType?: string | null, uri?: string) {
  const mime = mimeType?.toLowerCase();
  if (mime === "image/png") return { ext: "png", type: "image", mime: "image/png" };
  if (mime === "image/webp") return { ext: "webp", type: "image", mime: "image/webp" };
  if (mime === "image/heic" || mime === "image/heif") return { ext: "heic", type: "image", mime: "image/heic" };
  if (mime?.includes("video")) return { ext: "mp4", type: "video", mime: "video/mp4" };

  const name = uri || "";
  if (name.match(/\.(mp4|mov|webm|mkv)(?:\?|$)/i)) {
    return { ext: "mp4", type: "video", mime: "video/mp4" };
  }
  if (name.match(/\.png(?:\?|$)/i)) return { ext: "png", type: "image", mime: "image/png" };
  if (name.match(/\.webp(?:\?|$)/i)) return { ext: "webp", type: "image", mime: "image/webp" };

  return { ext: "jpg", type: "image", mime: "image/jpeg" };
}

function ViewerRoom({
  title,
  usageId,
  creatorId,
  onLeave,
  connectionError,
}: {
  title: string;
  usageId: string;
  creatorId: string;
  onLeave: () => void;
  connectionError?: string;
}) {
  const room = useRoomContext();
  const participants = useParticipants();
  const roomRouter = useRouter();

  const tracks = useTracks([Track.Source.Camera], {
    onlySubscribed: false,
  });

  const insets = useSafeAreaInsets();
  const safeBottom = Math.max(
    insets.bottom,
    Platform.OS === "android" ? 32 : 0
  );
  const { width: winW, height: winH } = useWindowDimensions();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [tipOpen, setTipOpen] = useState(false);
  const [tipAmount, setTipAmount] = useState(100);
  const [sendingTip, setSendingTip] = useState(false);

  // M-Pesa states
  const [tipPaymentMethod, setTipPaymentMethod] = useState<"wallet" | "mpesa">("wallet");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [mpesaBusy, setMpesaBusy] = useState(false);
  const [mpesaStatus, setMpesaStatus] = useState<"idle" | "pending" | "paid" | "failed">("idle");
  const [mpesaMessage, setMpesaMessage] = useState("");

  const [likedIdentities, setLikedIdentities] = useState<Set<string>>(
    () => new Set()
  );

  const [myAvatar, setMyAvatar] = useState<string | null>(null);

  const [controlsVisible, setControlsVisible] = useState(true);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(
    null
  );
  const [roomConnected, setRoomConnected] = useState(room.state === "connected");
  const [cameraWaitExpired, setCameraWaitExpired] = useState(false);

  const opacity = useRef(new Animated.Value(1)).current;
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const disconnecting = useRef(false);

  const localIdentity = room.localParticipant.identity;
  const liked = likedIdentities.has(localIdentity);
  const likeCount = likedIdentities.size;

  const creatorTrack = tracks.find(
    (track) =>
      !track.participant.isLocal &&
      track.source === Track.Source.Camera &&
      !!track.publication?.track &&
      !track.publication.track.isMuted
  );

  const viewerCount = Math.max(0, participants.length - 1);
  const creator = participants.find((participant) => !participant.isLocal);
  const creatorName = creator?.name || creator?.identity || "Live creator";

  useEffect(() => {
    const fetchMyProfile = async () => {
      const { data } = await supabase.auth.getUser();
      if (!data.user) return;
      const { data: profile } = await supabase
        .from("profiles")
        .select("avatar_url")
        .eq("id", data.user.id)
        .maybeSingle();
      if (profile?.avatar_url) {
        setMyAvatar(profile.avatar_url);
      }
    };
    void fetchMyProfile();
  }, []);

  useEffect(() => {
    const subscribeCamera = (participant: any, publication?: any) => {
      if (participant?.isLocal) return;
      const publications = publication
        ? [publication]
        : Array.from(participant?.trackPublications?.values?.() || []);
      publications.forEach((item: any) => {
        if (item?.source === Track.Source.Camera && !item.isSubscribed) {
          try {
            item.setSubscribed(true);
          } catch (error) {
            console.warn("[EntStream] Camera subscription request failed:", error);
          }
        }
      });
    };
    const subscribeExisting = () => {
      room.remoteParticipants.forEach((participant: any) =>
        subscribeCamera(participant)
      );
    };
    const handleTrackPublished = (publication: any, participant: any) => {
      subscribeCamera(participant, publication);
    };
    room.on(RoomEvent.TrackPublished, handleTrackPublished);
    room.on(RoomEvent.ParticipantConnected, subscribeExisting);
    subscribeExisting();
    return () => {
      room.off(RoomEvent.TrackPublished, handleTrackPublished);
      room.off(RoomEvent.ParticipantConnected, subscribeExisting);
    };
  }, [room, participants]);

  useEffect(() => {
    const connected = () => setRoomConnected(true);
    const disconnected = () => setRoomConnected(false);
    const reconnecting = () => setRoomConnected(false);
    room.on(RoomEvent.Connected, connected);
    room.on(RoomEvent.Reconnected, connected);
    room.on(RoomEvent.Disconnected, disconnected);
    room.on(RoomEvent.Reconnecting, reconnecting);
    setRoomConnected(room.state === "connected");
    return () => {
      room.off(RoomEvent.Connected, connected);
      room.off(RoomEvent.Reconnected, connected);
      room.off(RoomEvent.Disconnected, disconnected);
      room.off(RoomEvent.Reconnecting, reconnecting);
    };
  }, [room]);

  useEffect(() => {
    if (creatorTrack) {
      setCameraWaitExpired(false);
      return;
    }
    const timer = setTimeout(() => setCameraWaitExpired(true), 9000);
    return () => clearTimeout(timer);
  }, [creatorTrack, roomConnected]);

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
        const decoded = decodeUtf8(payload);
        if (!decoded) return;

        const data = JSON.parse(decoded);
        if (!data || typeof data !== "object") return;

        const senderIdentity =
          participant?.identity ||
          data.senderId ||
          data.senderIdentity ||
          data.identity ||
          "";

        if (senderIdentity && senderIdentity === localIdentity) return;

        const senderName =
          data.senderName ||
          data.sender ||
          participant?.name ||
          participant?.identity ||
          "Viewer";

        if (
          (data.type === "chat" || data.type === "entstream-chat") &&
          typeof data.text === "string"
        ) {
          const cleanText = data.text.trim().slice(0, 1000);
          if (!cleanText) return;

          setMessages((current) => [
            ...current.slice(-79),
            {
              id: createMessageId(),
              user: String(senderName).slice(0, 40),
              senderId: senderIdentity,
              senderAvatar: data.senderAvatar || null,
              text: cleanText,
            },
          ]);

          return;
        }

        if (
          data.type === "entstream-media" &&
          typeof data.mediaUrl === "string"
        ) {
          setMessages((current) => [
            ...current.slice(-79),
            {
              id: createMessageId(),
              user: String(senderName).slice(0, 40),
              senderId: senderIdentity,
              senderAvatar: data.senderAvatar || null,
              text: "",
              isMedia: true,
              mediaType: data.mediaType || "image",
              mediaUrl: data.mediaUrl,
            },
          ]);

          return;
        }

        if (
          data.type === "entstream-tip" &&
          typeof data.amount === "number"
        ) {
          setMessages((current) => [
            ...current.slice(-79),
            {
              id: createMessageId(),
              user: "System",
              senderId: "system",
              text: `${senderName} tipped KSh ${data.amount.toLocaleString("en-KE")} 🎁`,
            },
          ]);
          return;
        }

        if (
          data.type === "entstream-like" &&
          typeof data.liked === "boolean" &&
          senderIdentity
        ) {
          setLikedIdentities((current) => {
            const next = new Set(current);

            if (data.liked) {
              next.add(senderIdentity);
            } else {
              next.delete(senderIdentity);
            }

            return next;
          });
        }
      } catch {
        // Ignore malformed LiveKit data packets.
      }
    };

    const handleParticipantDisconnected = (participant: any) => {
      if (!participant?.identity) return;

      setLikedIdentities((current) => {
        if (!current.has(participant.identity)) return current;

        const next = new Set(current);
        next.delete(participant.identity);
        return next;
      });
    };

    room.on(RoomEvent.DataReceived, handleData);
    room.on(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);

    return () => {
      room.off(RoomEvent.DataReceived, handleData);
      room.off(
        RoomEvent.ParticipantDisconnected,
        handleParticipantDisconnected
      );
    };
  }, [localIdentity, room]);

  useEffect(() => {
    if (messages.length) {
      requestAnimationFrame(() =>
        listRef.current?.scrollToEnd({ animated: true })
      );
    }
  }, [messages.length]);

  const sendMessage = async () => {
    const clean = message.trim().slice(0, 1000);
    if (!clean || sending) return;

    if (room.state !== "connected") {
      Alert.alert(
        "Not connected",
        "Your live connection is interrupted. Please wait and try again."
      );
      return;
    }

    setSending(true);

    try {
      const payload = encodeUtf8(
        JSON.stringify({
          type: "entstream-chat",
          text: clean,
          sender: room.localParticipant.name || "Viewer",
          senderName: room.localParticipant.name || "Viewer",
          senderId: localIdentity,
          senderAvatar: myAvatar,
          timestamp: Date.now(),
        })
      );

      await room.localParticipant.publishData(payload, {
        reliable: true,
      });

      setMessages((current) => [
        ...current.slice(-79),
        {
          id: createMessageId(),
          user: "You",
          senderId: localIdentity,
          senderAvatar: myAvatar,
          text: clean,
          mine: true,
        },
      ]);

      setMessage("");
      reveal();
    } catch (error: any) {
      Alert.alert(
        "Message not sent",
        error?.message ||
          "Please check your connection and try sending the message again."
      );
    } finally {
      setSending(false);
    }
  };

  const pickMedia = async () => {
    if (room.state !== "connected") {
      Alert.alert(
        "Not connected",
        "Please wait until you are connected to the live stream."
      );
      return;
    }

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert("Permission required", "Allow EntStream to access your gallery.");
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images", "videos"],
      allowsEditing: false,
      quality: 0.8,
      videoMaxDuration: 60,
    });

    if (result.canceled || !result.assets?.length) return;

    const asset = result.assets[0];
    const { ext, type, mime } = getExtensionAndType(asset.mimeType, asset.uri);

    setUploading(true);

    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) {
        throw new Error("Please sign in again to send media.");
      }

      const filePath = `${authData.user.id}/chat-${Date.now()}.${ext}`;
      const response = await fetch(asset.uri);
      const arrayBuffer = await response.arrayBuffer();
      
      const { error: uploadError } = await supabase.storage
        .from("profile-media")
        .upload(filePath, arrayBuffer, {
          contentType: mime,
          upsert: false,
        });

      if (uploadError) throw new Error("Could not upload file.");

      const { data: publicData } = supabase.storage
        .from("profile-media")
        .getPublicUrl(filePath);

      const mediaUrl = publicData?.publicUrl;
      if (!mediaUrl) throw new Error("Could not generate URL.");

      const payload = encodeUtf8(
        JSON.stringify({
          type: "entstream-media",
          mediaType: type,
          mediaUrl,
          sender: room.localParticipant.name || "Viewer",
          senderName: room.localParticipant.name || "Viewer",
          senderId: localIdentity,
          senderAvatar: myAvatar,
          timestamp: Date.now(),
        })
      );

      await room.localParticipant.publishData(payload, {
        reliable: true,
      });

      setMessages((current) => [
        ...current.slice(-79),
        {
          id: createMessageId(),
          user: "You",
          senderId: localIdentity,
          senderAvatar: myAvatar,
          text: "",
          mine: true,
          isMedia: true,
          mediaType: type,
          mediaUrl,
        },
      ]);

      reveal();
    } catch (error: any) {
      Alert.alert(
        "Media not sent",
        error?.message || "Could not send the media file."
      );
    } finally {
      setUploading(false);
    }
  };

  const handleSendTip = async () => {
    if (tipAmount <= 0) {
      Alert.alert("Invalid amount", "Please enter a valid tip amount.");
      return;
    }
    
    if (room.state !== "connected") {
      Alert.alert("Not connected", "Wait for the connection to stabilize.");
      return;
    }

    setSendingTip(true);

    try {
      const { error } = await supabase.rpc("send_live_tip", {
        p_creator_id: creatorId,
        p_session_id: usageId,
        p_amount_minutes: tipAmount,
      });

      if (error) throw error;

      const payload = encodeUtf8(
        JSON.stringify({
          type: "entstream-tip",
          amount: tipAmount,
          sender: room.localParticipant.name || "Viewer",
          senderName: room.localParticipant.name || "Viewer",
          senderId: localIdentity,
          timestamp: Date.now(),
        })
      );

      await room.localParticipant.publishData(payload, { reliable: true });

      setMessages((current) => [
        ...current.slice(-79),
        {
          id: createMessageId(),
          user: "System",
          senderId: "system",
          text: `You tipped KSh ${tipAmount.toLocaleString("en-KE")} 🎁`,
        },
      ]);

      setTipOpen(false);
      Alert.alert("Thank you!", `You sent a KSh ${tipAmount} tip.`);
    } catch (err: any) {
      Alert.alert(
        "Tip failed",
        err?.message || "You might not have enough minutes in your wallet."
      );
    } finally {
      setSendingTip(false);
    }
  };

  // M-Pesa STK Push Logic
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const handleMpesaTip = async () => {
    if (!phoneNumber.trim()) {
      Alert.alert("Phone number required", "Enter the M-Pesa phone number.");
      return;
    }

    setMpesaBusy(true);
    setMpesaStatus("idle");
    setMpesaMessage("");

    try {
      const { data, error } = await supabase.functions.invoke("mpesa-stk-push", {
        body: { amountKes: tipAmount, phoneNumber: phoneNumber.trim() },
      });

      if (error) throw new Error(error.message || "Unable to start the M-Pesa payment.");

      const checkoutId = data?.checkoutRequestId || data?.checkout_request_id || data?.CheckoutRequestID;
      if (!checkoutId) throw new Error("M-Pesa did not return a checkout reference.");

      setMpesaStatus("pending");
      setMpesaMessage("STK Push sent. Enter your M-Pesa PIN to complete the tip.");

      // Poll for status
      let paid = false;
      for (let attempt = 0; attempt < 12; attempt++) {
        await wait(5000);
        const { data: statusData } = await supabase
          .from("mpesa_minute_payments")
          .select("status")
          .eq("checkout_request_id", checkoutId)
          .maybeSingle();

        if (statusData?.status === "paid") {
          paid = true;
          break;
        }
        if (statusData?.status === "failed") {
          throw new Error("The M-Pesa payment failed or was cancelled.");
        }
      }

      if (!paid) {
        throw new Error("Payment is still pending. Check your M-Pesa messages and try again.");
      }

      // Payment succeeded! Now execute the tip in the database
      setMpesaMessage("Payment received. Transferring tip to creator...");
      
      const { error: tipError } = await supabase.rpc("send_live_tip", {
        p_creator_id: creatorId,
        p_session_id: usageId,
        p_amount_minutes: tipAmount,
      });

      if (tipError) throw tipError;

      // Broadcast to chat
      const payload = encodeUtf8(
        JSON.stringify({
          type: "entstream-tip",
          amount: tipAmount,
          sender: room.localParticipant.name || "Viewer",
          senderName: room.localParticipant.name || "Viewer",
          senderId: localIdentity,
          timestamp: Date.now(),
        })
      );
      await room.localParticipant.publishData(payload, { reliable: true });

      setMessages((current) => [
        ...current.slice(-79),
        {
          id: createMessageId(),
          user: "System",
          senderId: "system",
          text: `You tipped KSh ${tipAmount.toLocaleString("en-KE")} 🎁`,
        },
      ]);

      setMpesaStatus("paid");
      setMpesaMessage(`Success! You tipped KSh ${tipAmount}.`);
      setTimeout(() => setTipOpen(false), 2000);

    } catch (err: any) {
      setMpesaStatus("failed");
      setMpesaMessage(err?.message || "Payment failed. Please try again.");
    } finally {
      setMpesaBusy(false);
    }
  };

  const toggleLike = async () => {
    if (room.state !== "connected") {
      Alert.alert(
        "Not connected",
        "Please wait until you are connected to the live stream."
      );
      return;
    }

    const nextLiked = !liked;

    setLikedIdentities((current) => {
      const next = new Set(current);

      if (nextLiked) {
        next.add(localIdentity);
      } else {
        next.delete(localIdentity);
      }

      return next;
    });

    try {
      const payload = encodeUtf8(
        JSON.stringify({
          type: "entstream-like",
          liked: nextLiked,
          senderId: localIdentity,
          senderIdentity: localIdentity,
          timestamp: Date.now(),
        })
      );

      await room.localParticipant.publishData(payload, {
        reliable: true,
      });
    } catch {
      setLikedIdentities((current) => {
        const next = new Set(current);

        if (nextLiked) {
          next.delete(localIdentity);
        } else {
          next.add(localIdentity);
        }

        return next;
      });

      Alert.alert(
        "Like not sent",
        "Your connection interrupted the like. Please try again."
      );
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

  const renderMessage = ({ item }: { item: ChatMessage }) => {
    const isSystem = item.senderId === "system";
    return (
      <View style={styles.chatMessageWrapper}>
        <Avatar name={item.user} uri={item.senderAvatar} size={28} />
        <View style={[styles.chatMessageBubble, isSystem && styles.systemBubble]}>
          <Text style={[styles.chatUser, item.mine && styles.myChatUser, isSystem && styles.systemUser]}>
            {item.user}
          </Text>
          {item.isMedia ? (
            <View style={styles.mediaContainer}>
              {item.mediaType === "video" ? (
                <ChatVideo url={item.mediaUrl!} />
              ) : (
                <Image
                  source={{ uri: item.mediaUrl }}
                  style={styles.chatImage}
                  resizeMode="cover"
                />
              )}
            </View>
          ) : (
            <Text style={[styles.chatText, isSystem && styles.systemText]}>{item.text}</Text>
          )}
        </View>
      </View>
    );
  };

  const displayedMinutes =
    remainingSeconds === null
      ? "..."
      : `${Math.ceil(remainingSeconds / 60)} min`;

  const openParticipantProfile = useCallback(
    (participant: any) => {
      const userId = String(participant?.identity || "").trim();
      if (!isValidUserId(userId)) {
        Alert.alert(
          "Profile unavailable",
          "We couldn't open this participant's profile right now."
        );
        return;
      }
      setViewersOpen(false);
      roomRouter.push({ pathname: "/user/[id]", params: { id: userId } });
    },
    [roomRouter]
  );

  const messageParticipant = useCallback(
    (participant: any) => {
      const userId = String(participant?.identity || "").trim();
      const participantName = String(participant?.name || "EntStream user");
      if (!isValidUserId(userId)) {
        Alert.alert(
          "Unable to message",
          "We couldn't identify this participant's account. Please try again later."
        );
        return;
      }
      setViewersOpen(false);
      roomRouter.push({
        pathname: "/(tabs)/messages",
        params: {
          recipientId: userId,
          recipientName: participantName,
          recipientUsername: "",
        },
      });
    },
    [roomRouter]
  );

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
            key={creatorTrack.publication.trackSid}
            trackRef={creatorTrack}
            style={StyleSheet.absoluteFillObject}
            objectFit="cover"
          />
        ) : (
          <View style={styles.waitingVideo}>
            <View style={styles.waitingIcon}>
              {roomConnected && !cameraWaitExpired ? (
                <ActivityIndicator color={C.orange} size="large" />
              ) : (
                <Feather
                  name={roomConnected ? "video-off" : "wifi-off"}
                  size={30}
                  color={C.orange}
                />
              )}
            </View>
            <Text style={styles.waitingTitle}>
              {!roomConnected
                ? "Restoring your connection"
                : cameraWaitExpired
                  ? "Creator video is not available"
                  : "Connecting to live video"}
            </Text>
            <Text style={styles.waitingText}>
              {!roomConnected
                ? "Your live session is reconnecting. Please wait."
                : cameraWaitExpired
                  ? "The creator is connected, but their camera has not started yet."
                  : "Joining the creator's camera..."}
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
              <Text style={styles.liveText}>
                {!roomConnected ? "RECONNECTING" : "LIVE"}
              </Text>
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
            <Feather
              name="gift"
              size={25}
              color={COLORS.success || "#36D399"}
            />
            <Text style={styles.tipFloatingLabel}>Tip</Text>
          </Pressable>

          <Pressable style={styles.actionButton} onPress={toggleLike}>
            <Feather
              name="heart"
              size={22}
              color={liked ? C.orange : C.white}
              fill={liked ? C.orange : "transparent"}
            />
            <Text style={styles.actionLabel}>
              {liked ? "Liked" : "Like"} {likeCount}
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
            {connectionError && !roomConnected ? (
              <View style={styles.connectionNotice}>
                <Feather name="alert-circle" size={12} color={C.gold} />
                <Text style={styles.connectionNoticeText} numberOfLines={1}>
                  Connection is recovering
                </Text>
              </View>
            ) : null}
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
              onPress={toggleLike}
            >
              <Feather
                name="heart"
                size={20}
                color={liked ? C.orange : C.white}
                fill={liked ? C.orange : "transparent"}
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
          behavior="padding"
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
                paddingTop:
                  Math.max(insets.top, Platform.OS === "android" ? 24 : 0) + 10,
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
              contentContainerStyle={{ paddingBottom: 20 }}
              ListEmptyComponent={
                <Text style={styles.emptySheetChat}>
                  No messages yet. Be the first to say hello.
                </Text>
              }
            />

            <View style={styles.sheetComposerRow}>
              <Pressable
                style={styles.attachButton}
                onPress={pickMedia}
                disabled={uploading}
              >
                {uploading ? (
                  <ActivityIndicator size="small" color={C.orange} />
                ) : (
                  <Feather name="image" size={20} color={C.muted} />
                )}
              </Pressable>

              <TextInput
                value={message}
                onChangeText={setMessage}
                placeholder="Write a message..."
                placeholderTextColor={COLORS.textTertiary}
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
                  <ActivityIndicator size="small" color={COLORS.textInverse} />
                ) : (
                  <Feather name="send" size={18} color={COLORS.textInverse} />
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
                    <Pressable
                      style={styles.viewerProfileButton}
                      onPress={() => openParticipantProfile(item)}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${name}'s profile`}
                    >
                      <View style={styles.viewerAvatar}>
                        <Text style={styles.viewerInitial}>
                          {name.charAt(0).toUpperCase()}
                        </Text>
                      </View>

                      <Text style={styles.viewerName} numberOfLines={1}>
                        {name}
                      </Text>
                    </Pressable>

                    <Pressable
                      style={styles.viewerMessageButton}
                      onPress={() => messageParticipant(item)}
                      accessibilityRole="button"
                      accessibilityLabel={`Message ${name}`}
                    >
                      <Text style={styles.viewerMessageText}>Message</Text>
                    </Pressable>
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

      {/* TIPS */}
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
                <Feather name="x" size={20} color={COLORS.textPrimary} />
              </Pressable>
            </View>

            {/* Payment Method Toggle */}
            <View style={styles.paymentToggle}>
              <Pressable
                style={[styles.toggleBtn, tipPaymentMethod === "wallet" && styles.toggleBtnActive]}
                onPress={() => setTipPaymentMethod("wallet")}
              >
                <Text style={[styles.toggleText, tipPaymentMethod === "wallet" && styles.toggleTextActive]}>Use Wallet</Text>
              </Pressable>
              <Pressable
                style={[styles.toggleBtn, tipPaymentMethod === "mpesa" && styles.toggleBtnActive]}
                onPress={() => setTipPaymentMethod("mpesa")}
              >
                <Text style={[styles.toggleText, tipPaymentMethod === "mpesa" && styles.toggleTextActive]}>Pay with M-Pesa</Text>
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

            <Text style={styles.tipCustomLabel}>
              OR ENTER YOUR OWN AMOUNT
            </Text>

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
                placeholderTextColor={COLORS.textTertiary}
                keyboardType="number-pad"
                maxLength={7}
                selectionColor={COLORS.primary}
              />
            </View>

            {/* Show Phone input ONLY if M-Pesa is selected */}
            {tipPaymentMethod === "mpesa" && (
              <>
                <Text style={styles.tipCustomLabel}>M-PESA PHONE NUMBER</Text>
                <View style={[styles.tipCustomAmount, { borderColor: COLORS.border }]}>
                  <Feather name="phone" size={16} color={COLORS.textTertiary} style={{ marginRight: 8 }} />
                  <TextInput
                    style={styles.tipCustomInput}
                    value={phoneNumber}
                    onChangeText={setPhoneNumber}
                    placeholder="e.g. 0712345678"
                    placeholderTextColor={COLORS.textTertiary}
                    keyboardType="phone-pad"
                    maxLength={15}
                  />
                </View>
              </>
            )}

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

            {/* M-Pesa Status Message */}
            {mpesaMessage ? (
              <View style={[
                styles.mpesaNotice,
                mpesaStatus === "paid" && styles.mpesaNoticeSuccess,
                mpesaStatus === "failed" && styles.mpesaNoticeFailed,
              ]}>
                <Text style={styles.mpesaNoticeText}>{mpesaMessage}</Text>
              </View>
            ) : null}

            {/* Action Button */}
            <Pressable
              disabled={(sendingTip || mpesaBusy || tipAmount <= 0) || (tipPaymentMethod === "mpesa" && !phoneNumber.trim())}
              style={[
                styles.tipPaymentButton,
                ((sendingTip || mpesaBusy || tipAmount <= 0) || (tipPaymentMethod === "mpesa" && !phoneNumber.trim())) && { opacity: 0.5 },
              ]}
              onPress={tipPaymentMethod === "wallet" ? handleSendTip : handleMpesaTip}
            >
              {sendingTip || mpesaBusy ? (
                <ActivityIndicator color={COLORS.textInverse} size="small" />
              ) : (
                <Text style={styles.tipPaymentButtonText}>
                  {tipPaymentMethod === "wallet" 
                    ? `SEND TIP (KSh ${tipAmount.toLocaleString("en-KE")})`
                    : `PAY KSh ${tipAmount.toLocaleString("en-KE")} WITH M-PESA`
                  }
                </Text>
              )}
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
  const [connectionError, setConnectionError] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const [credentials, setCredentials] = useState<ViewerCredentials | null>(
    null
  );
  const [streamTitle, setStreamTitle] = useState("Live on EntStream");
  const [creatorId, setCreatorId] = useState("");

  useEffect(() => {
    let active = true;

    const joinStream = async () => {
      if (!sessionId) {
        setError("This live stream link is invalid.");
        setLoading(false);
        return;
      }

      setJoining(true);
      let redirectingToOwnerStudio = false;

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
          setCreatorId(liveSession.creator_id);
        }

        const { data: authData, error: authError } =
          await supabase.auth.getSession();
        if (authError) throw authError;

        const currentUserId = authData.session?.user?.id;
        if (currentUserId && currentUserId === liveSession.creator_id) {
          redirectingToOwnerStudio = true;
          if (active) {
            router.replace({
              pathname: "/broadcast",
              params: { sessionId: liveSession.id, resume: "true" },
            });
          }
          return;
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

          if (data?.code === "PENDING_USAGE") {
             throw new Error(
              "Your previous viewing session is still closing. Please wait a few seconds and try again."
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
          let raw = [err?.message, err?.details, err?.hint, err?.code]
            .filter(Boolean)
            .join(" ");

          try {
            const response = err?.context;
            if (response && typeof response.clone === "function") {
              const body = await response.clone().json();
              raw += ` ${body?.error || ""} ${body?.message || ""} ${body?.code || ""}`;
            }
          } catch {
            // The response body is optional; use the safe fallback below.
          }

          const normalized = raw.toLowerCase();
          let friendly =
            "We couldn't connect to this live stream right now. Please try again.";

          if (
            /insufficient_minutes|not enough minutes|wallet|balance/i.test(
              normalized
            )
          ) {
            friendly =
              "You need available EntStream minutes to watch this live. Add minutes to your balance and try again.";
          } else if (
            /ended|no longer available|not found|session is not live/i.test(
              normalized
            )
          ) {
            friendly =
              "This live has ended. Refresh your feed to find another live stream.";
          } else if (
            /pending|already have a pending/i.test(normalized)
          ) {
            friendly =
              "Your previous viewing session is still closing. Please wait a few seconds and try again.";
          } else if (
            /network|fetch failed|failed to fetch|timeout|connection|enotfound|econn/i.test(
              normalized
            )
          ) {
            friendly =
              "Your internet connection seems unstable. Check your connection and try again.";
          } else if (
            /unauthorized|jwt|token expired|not authenticated/i.test(normalized)
          ) {
            friendly =
              "Your sign-in session has expired. Please sign in again.";
          }

          console.warn("[EntStream Viewer] Join failed:", raw);
          setError(friendly);
        }
      } finally {
        if (active && !redirectingToOwnerStudio) {
          setLoading(false);
          setJoining(false);
        }
      }
    };

    void joinStream();

    return () => {
      active = false;
    };
  }, [sessionId, retryCount]);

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

        <Pressable
          style={styles.retryJoinButton}
          onPress={() => {
            setError("");
            setLoading(true);
            setJoining(true);
            setRetryCount((value) => value + 1);
          }}
        >
          <Feather name="refresh-cw" size={16} color={COLORS.textInverse} />
          <Text style={styles.retryJoinText}>Try again</Text>
        </Pressable>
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
          console.warn(
            "[EntStream Viewer] LiveKit connection issue:",
            err?.message || err
          );
          setConnectionError("Connection is recovering");
        }}
      >
        <ViewerRoom
          title={streamTitle}
          usageId={credentials.usageId}
          creatorId={creatorId}
          onLeave={leaveStream}
          connectionError={connectionError}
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
    backgroundColor: COLORS.surface,
    justifyContent: "center",
    alignItems: "center",
  },
  waitingIcon: {
    width: 72,
    height: 72,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: SPACING.md,
  },
  waitingTitle: {
    color: C.white,
    fontSize: 17,
    fontWeight: "800",
  },
  waitingText: {
    color: C.muted,
    fontSize: 12,
    marginTop: SPACING.xs,
    textAlign: "center",
    paddingHorizontal: SPACING.xl,
  },
  retryVideoButton: {
    marginTop: SPACING.md,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: 22,
    backgroundColor: C.orange,
  },
  retryVideoText: {
    color: COLORS.textInverse,
    fontSize: 12,
    fontWeight: "900",
  },
  connectionNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: `${COLORS.primary}18`,
    borderWidth: 1,
    borderColor: `${COLORS.primary}38`,
  },
  connectionNoticeText: {
    color: C.gold,
    fontSize: 10,
    fontWeight: "800",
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
    borderRadius: RADIUS.sm,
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
    borderRadius: RADIUS.sm,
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
    borderColor: `${COLORS.primary}62`,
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
  chatMessageWrapper: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 8,
    maxWidth: "90%",
  },
  chatMessageBubble: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: RADIUS.md,
    marginLeft: 8,
  },
  systemBubble: {
    backgroundColor: "rgba(53, 201, 138, 0.15)",
    borderColor: "rgba(53, 201, 138, 0.3)",
  },
  chatUser: {
    color: C.gold,
    fontSize: 11,
    fontWeight: "900",
    marginBottom: 2,
  },
  myChatUser: {
    color: C.orange,
  },
  systemUser: {
    color: COLORS.success || "#36D399",
  },
  chatText: {
    color: C.white,
    fontSize: 11,
    lineHeight: 16,
  },
  systemText: {
    color: COLORS.success || "#36D399",
    fontWeight: "700",
  },
  mediaContainer: {
    marginTop: 4,
    borderRadius: RADIUS.sm,
    overflow: "hidden",
  },
  chatImage: {
    width: 200,
    height: 200,
    borderRadius: RADIUS.sm,
  },
  chatVideo: {
    width: 200,
    height: 200,
    borderRadius: RADIUS.sm,
    backgroundColor: "#111",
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
    borderColor: `${COLORS.primary}a6`,
    backgroundColor: `${COLORS.primary}28`,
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
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: RADIUS.lg,
    borderTopRightRadius: RADIUS.lg,
    paddingTop: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingBottom: Platform.OS === "ios" ? SPACING.lg : SPACING.sm,
  },
  sheetHandle: {
    width: 39,
    height: 4,
    borderRadius: 3,
    backgroundColor: COLORS.textTertiary,
    alignSelf: "center",
    marginBottom: SPACING.md,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.sm,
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
    paddingVertical: SPACING.xl,
  },
  sheetComposerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingTop: 10,
  },
  attachButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.border,
  },
  sheetInput: {
    flex: 1,
    height: 46,
    borderRadius: 23,
    paddingHorizontal: 15,
    color: C.white,
    backgroundColor: COLORS.border,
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
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: RADIUS.lg,
    borderTopRightRadius: RADIUS.lg,
    paddingTop: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingBottom: SPACING.lg,
  },
  viewerRow: {
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 10,
  },
  viewerProfileButton: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
  },
  viewerMessageButton: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: C.orange,
  },
  viewerMessageText: {
    color: COLORS.textInverse,
    fontSize: 11,
    fontWeight: "900",
  },
  viewerAvatar: {
    width: 37,
    height: 37,
    borderRadius: RADIUS.md,
    backgroundColor: `${COLORS.primary}28`,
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
    color: C.white,
    fontSize: 10,
    fontWeight: "900",
  },
  tipModal: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.68)",
  },
  tipSheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: RADIUS.lg,
    borderTopRightRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.sm,
  },
  tipHandle: {
    width: 38,
    height: 4,
    borderRadius: 4,
    backgroundColor: COLORS.textTertiary,
    alignSelf: "center",
    marginBottom: SPACING.md,
  },
  tipHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.md,
  },
  tipTitle: {
    color: C.white,
    fontSize: 20,
    fontWeight: "800",
  },
  tipSubtitle: {
    color: C.muted,
    fontSize: 12,
    marginTop: 5,
  },
  tipClose: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  paymentToggle: {
    flexDirection: "row",
    backgroundColor: COLORS.background,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: SPACING.lg,
    padding: 3,
  },
  toggleBtn: {
    flex: 1,
    paddingVertical: 10,
    alignItems: "center",
    borderRadius: RADIUS.sm,
  },
  toggleBtnActive: {
    backgroundColor: COLORS.surfaceRaised || COLORS.surface,
  },
  toggleText: {
    color: COLORS.textTertiary,
    fontSize: 12,
    fontWeight: "700",
  },
  toggleTextActive: {
    color: COLORS.textPrimary,
  },
  tipSectionLabel: {
    color: C.muted,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.3,
    marginBottom: SPACING.sm,
  },
  tipAmounts: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 9,
    marginBottom: SPACING.lg,
  },
  tipAmount: {
    minWidth: "30%",
    flexGrow: 1,
    paddingVertical: 14,
    paddingHorizontal: 8,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
  },
  tipAmountActive: {
    backgroundColor: `${COLORS.primary}22`,
    borderColor: COLORS.primary,
  },
  tipAmountText: {
    color: C.muted,
    fontSize: 12,
    fontWeight: "700",
  },
  tipAmountTextActive: {
    color: C.orange,
  },
  tipCustomLabel: {
    color: C.muted,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.1,
    marginBottom: 9,
  },
  tipCustomAmount: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.md,
  },
  tipCurrency: {
    color: C.orange,
    fontSize: 15,
    fontWeight: "800",
    marginRight: SPACING.sm,
  },
  tipCustomInput: {
    flex: 1,
    color: C.white,
    fontSize: 17,
    fontWeight: "700",
    paddingVertical: 12,
  },
  tipSplit: {
    backgroundColor: COLORS.background,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  tipSplitRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  tipSplitDivider: {
    height: 1,
    backgroundColor: COLORS.border,
  },
  tipSplitLabel: {
    color: C.muted,
    fontSize: 12,
    flex: 1,
  },
  tipSplitValue: {
    color: C.white,
    fontSize: 13,
    fontWeight: "700",
  },
  tipCreatorValue: {
    color: COLORS.success || "#36D399",
    fontSize: 13,
    fontWeight: "800",
  },
  mpesaNotice: {
    backgroundColor: `${COLORS.primary}10`,
    borderWidth: 1,
    borderColor: `${COLORS.primary}30`,
    borderRadius: RADIUS.md,
    padding: SPACING.sm,
    marginBottom: SPACING.md,
  },
  mpesaNoticeSuccess: {
    backgroundColor: `${COLORS.success || '#35C98A'}10`,
    borderColor: `${COLORS.success || '#35C98A'}38`,
  },
  mpesaNoticeFailed: {
    backgroundColor: `${COLORS.danger}10`,
    borderColor: `${COLORS.danger}38`,
  },
  mpesaNoticeText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    lineHeight: 16,
  },
  tipPaymentButton: {
    minHeight: 54,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.success || "#36D399",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginTop: SPACING.sm,
  },
  tipPaymentButtonText: {
    color: "#000",
    fontSize: 13,
    fontWeight: "900",
  },

  moreModal: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.62)",
    paddingHorizontal: 12,
    paddingBottom: SPACING.lg,
  },
  moreSheet: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.xs,
  },
  moreRow: {
    minHeight: 57,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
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
    marginTop: SPACING.md,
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
    padding: SPACING.xl,
  },
  errorIcon: {
    width: 70,
    height: 70,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: SPACING.md,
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
  retryJoinButton: {
    minWidth: 150,
    height: 46,
    borderRadius: 23,
    backgroundColor: C.orange,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: SPACING.lg,
    paddingHorizontal: SPACING.lg,
  },
  retryJoinText: {
    color: COLORS.textInverse,
    fontSize: 13,
    fontWeight: "900",
  },
  backButton: {
    marginTop: SPACING.lg,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: 22,
    backgroundColor: C.orange,
  },
  backButtonText: {
    color: COLORS.textInverse,
    fontSize: 13,
    fontWeight: "900",
  },
});