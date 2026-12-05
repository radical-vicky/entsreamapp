import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";
import { VideoView, useVideoPlayer } from "expo-video";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { supabase } from "../lib/supabase";
import { COLORS, RADIUS, SCREEN, SPACING, TYPOGRAPHY } from "../theme";

const MAX_FILE_SIZE = 100 * 1024 * 1024;
const MAX_VIDEO_DURATION = 300;

type SelectedMedia = {
  uri: string;
  type: "image" | "video";
  fileName?: string | null;
  mimeType?: string | null;
  fileSize?: number;
  duration?: number | null;
};

type CloudinarySignature = {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  publicId: string;
  resourceType: "image" | "video";
};

type CloudinaryUpload = {
  secureUrl: string;
  publicId: string;
};

function VideoPreview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = true;
    instance.muted = true;
    instance.play();
  });

  return (
    <VideoView
      player={player}
      style={styles.previewMedia}
      contentFit="contain"
      nativeControls
    />
  );
}

function getMimeType(media: SelectedMedia) {
  if (media.mimeType) return media.mimeType;

  const name = media.fileName || media.uri;
  const extension = name.split(".").pop()?.toLowerCase();

  if (media.type === "video") {
    switch (extension) {
      case "mov":
        return "video/quicktime";
      case "webm":
        return "video/webm";
      case "mkv":
        return "video/x-matroska";
      default:
        return "video/mp4";
    }
  }

  switch (extension) {
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "heic":
      return "image/heic";
    default:
      return "image/jpeg";
  }
}

/**
 * Translates a raw upload error into a friendly, actionable message.
 * Normal users should NEVER see technical terms like "action is disabled".
 */
function getReadableError(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";

  const lower = raw.toLowerCase();

  // 1. Catch Cloudinary account/configuration errors FIRST
  if (
    lower.includes("action is disabled") ||
    lower.includes("account is disabled") ||
    lower.includes("product environment") ||
    lower.includes("uploads are disabled") ||
    lower.includes("invalid signature") ||
    lower.includes("invalid credentials") ||
    lower.includes("unknown api key") ||
    lower.includes("401") ||
    lower.includes("403")
  ) {
    return "Uploads are temporarily unavailable. Our media service is being reviewed. Please try again later.";
  }

  // 2. Catch Network errors
  if (
    lower.includes("network request failed") ||
    lower.includes("failed to fetch") ||
    lower.includes("socket") ||
    lower.includes("timeout")
  ) {
    return "We couldn't reach the upload service. Please check your internet connection and try again.";
  }

  // 3. Catch Supabase / DB specific errors
  if (
    lower.includes("media_type_check") ||
    lower.includes("violates check constraint")
  ) {
    return "We couldn't add this media to your profile. Please try a different file.";
  }

  // 4. Catch Auth/Permission errors
  if (lower.includes("row-level security") || lower.includes("rls")) {
    return "You don't have permission to upload right now. Please sign in again.";
  }

  // 5. Catch generic sign-in prompts
  if (lower.includes("sign in") || lower.includes("unauthorized")) {
    return "Please sign in again before uploading.";
  }

  // 6. Catch File limits
  if (lower.includes("file too large") || lower.includes("file is empty")) {
    return "The file is too large or empty. Please choose a smaller file.";
  }

  // 7. FINAL FALLBACK: Catch EVERYTHING else.
  // We do NOT return the raw error here. We return a polite generic message.
  console.warn("[EntStream] Unhandled upload error (hidden from user):", raw);
  return "Something went wrong while uploading your content. Please try again.";
}

export default function UploadMediaScreen() {
  const router = useRouter();

  const [media, setMedia] = useState<SelectedMedia | null>(null);
  const [caption, setCaption] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadStage, setUploadStage] = useState<
    "preparing" | "uploading" | "saving"
  >("preparing");

  const chooseMedia = useCallback(async () => {
    try {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permission.granted) {
        Alert.alert(
          "Permission required",
          "Allow EntStream to access your photos and videos."
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"] as any,
        allowsEditing: false,
        quality: 0.85,
        videoMaxDuration: MAX_VIDEO_DURATION,
      });

      if (result.canceled || !result.assets?.length) return;

      const asset = result.assets[0];
      const type = asset.type === "video" ? "video" : "image";

      if (
        type === "video" &&
        asset.duration != null &&
        asset.duration > MAX_VIDEO_DURATION * 1000
      ) {
        Alert.alert(
          "Video too long",
          "Please choose a video that is five minutes or shorter."
        );
        return;
      }

      if (asset.fileSize && asset.fileSize > MAX_FILE_SIZE) {
        Alert.alert(
          "File too large",
          "Please choose a file smaller than 100 MB."
        );
        return;
      }

      setMedia({
        uri: asset.uri,
        type,
        fileName: asset.fileName,
        mimeType: asset.mimeType,
        fileSize: asset.fileSize,
        duration: asset.duration,
      });
    } catch (error) {
      console.warn("[EntStream] Media picker failed:", error);
      Alert.alert(
        "Unable to open gallery",
        "Please try opening your photos and videos again."
      );
    }
  }, []);

  const getCloudinarySignature = useCallback(
    async (
      mediaType: "image" | "video"
    ): Promise<CloudinarySignature> => {
      const { data, error } = await supabase.functions.invoke(
        "cloudinary-sign-upload",
        {
          body: { mediaType },
        }
      );

      if (error) {
        console.warn(
          "[EntStream] Cloudinary signing function failed:",
          error
        );
        throw new Error(
          "We couldn't prepare your upload. Please try again."
        );
      }

      if (
        !data?.cloudName ||
        !data?.apiKey ||
        !data?.timestamp ||
        !data?.signature ||
        !data?.folder ||
        !data?.publicId
      ) {
        console.warn(
          "[EntStream] Invalid Cloudinary signing response:",
          data
        );
        throw new Error(
          "The upload service is not configured correctly."
        );
      }

      return data as CloudinarySignature;
    },
    []
  );

  const uploadToCloudinary = useCallback(
    async (
      selectedMedia: SelectedMedia
    ): Promise<CloudinaryUpload> => {
      const signature = await getCloudinarySignature(
        selectedMedia.type
      );

      const resourceType =
        selectedMedia.type === "video" ? "video" : "image";

      const uploadUrl =
        `https://api.cloudinary.com/v1_1/` +
        `${signature.cloudName}/${resourceType}/upload`;

      const result = await FileSystem.uploadAsync(
        uploadUrl,
        selectedMedia.uri,
        {
          httpMethod: "POST",
          uploadType: FileSystem.FileSystemUploadType.MULTIPART,
          fieldName: "file",
          mimeType: getMimeType(selectedMedia),
          parameters: {
            api_key: signature.apiKey,
            timestamp: String(signature.timestamp),
            signature: signature.signature,
            folder: signature.folder,
            public_id: signature.publicId,
          },
        }
      );

      console.log(
        "[EntStream] Cloudinary HTTP status:",
        result.status
      );

      let response: any;

      try {
        response = JSON.parse(result.body || "");
      } catch {
        console.warn(
          "[EntStream] Unexpected Cloudinary response:",
          String(result.body || "").slice(0, 1500)
        );
        throw new Error(
          `The upload service returned an unexpected response (HTTP ${result.status}).`
        );
      }

      if (
        result.status < 200 ||
        result.status >= 300 ||
        !response?.secure_url
      ) {
        console.warn(
          "[EntStream] Cloudinary upload rejected:",
          response
        );

        // Throw raw message; getReadableError translates it for the user.
        throw new Error(
          response?.error?.message ||
            `Upload failed (HTTP ${result.status}). Please try again.`
        );
      }

      return {
        secureUrl: response.secure_url,
        publicId: response.public_id,
      };
    },
    [getCloudinarySignature]
  );

  const handleUpload = useCallback(async () => {
    if (!media || uploading) return;

    setUploading(true);
    setUploadStage("preparing");

    try {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        throw new Error(
          "Please sign in again before uploading."
        );
      }

      setUploadStage("uploading");

      const uploaded = await uploadToCloudinary(media);

      setUploadStage("saving");

      const { error: insertError } = await supabase
        .from("creator_media")
        .insert({
          creator_id: user.id,
          // FIX: Map UI type "image" -> DB type "photo"
          media_type: media.type === "image" ? "photo" : "video",
          storage_path: uploaded.secureUrl,
          caption: caption.trim() || null,
        });

      if (insertError) {
        console.warn(
          "[EntStream] Could not save uploaded media:",
          insertError
        );

        throw new Error(
          "Your media uploaded, but we couldn't add it to your profile. Please try again."
        );
      }

      router.replace(`/user/${user.id}` as any);
    } catch (error) {
      console.warn(
        "[EntStream] Media upload failed:",
        error instanceof Error ? error.message : error
      );

      Alert.alert(
        "Upload failed",
        getReadableError(error)
      );
    } finally {
      setUploading(false);
    }
  }, [
    caption,
    media,
    router,
    uploading,
    uploadToCloudinary,
  ]);

  const clearMedia = () => {
    if (uploading) return;
    setMedia(null);
  };

  const stageLabel =
    uploadStage === "preparing"
      ? "Preparing upload..."
      : uploadStage === "uploading"
        ? "Uploading your content..."
        : "Adding to your profile...";

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={styles.header}>
          <Pressable
            style={styles.backBtn}
            onPress={() => router.back()}
            disabled={uploading}
            hitSlop={12}
          >
            <Feather name="arrow-left" size={24} color={COLORS.textPrimary} />
          </Pressable>

          <Text style={styles.headerTitle}>Upload content</Text>

          <View style={styles.headerSpacer} />
        </View>

        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.intro}>
            <Text style={styles.heading}>Share with your audience</Text>
            <Text style={styles.description}>
              Add photos and videos to your creator profile.
            </Text>
          </View>

          {!media ? (
            <Pressable
              style={styles.emptyPicker}
              onPress={chooseMedia}
              disabled={uploading}
            >
              <View style={styles.uploadIcon}>
                <Feather name="plus" size={26} color={COLORS.primary} />
              </View>

              <Text style={styles.emptyTitle}>Select your content</Text>
              <Text style={styles.emptyDescription}>
                Choose a photo or video from your gallery
              </Text>

              <View style={styles.chooseButton}>
                <Feather name="image" size={16} color={COLORS.textInverse} />
                <Text style={styles.chooseButtonText}>
                  Choose from gallery
                </Text>
              </View>
            </Pressable>
          ) : (
            <View style={styles.previewContainer}>
              <View style={styles.previewHeader}>
                <View>
                  <Text style={styles.previewLabel}>
                    Your selected content
                  </Text>
                  <Text style={styles.previewSubLabel}>
                    {media.type === "video" ? "VIDEO" : "PHOTO"}
                    {media.fileSize
                      ? `  •  ${(media.fileSize / (1024 * 1024)).toFixed(1)} MB`
                      : ""}
                  </Text>
                </View>

                <Pressable
                  onPress={clearMedia}
                  disabled={uploading}
                  style={styles.removeButton}
                  hitSlop={8}
                >
                  <Feather name="x" size={16} color={COLORS.textPrimary} />
                </Pressable>
              </View>

              {media.type === "image" ? (
                <Image
                  source={{ uri: media.uri }}
                  style={styles.previewMedia}
                  resizeMode="contain"
                />
              ) : (
                <VideoPreview uri={media.uri} />
              )}

              <Pressable
                style={styles.changeButton}
                onPress={chooseMedia}
                disabled={uploading}
              >
                <Feather name="refresh-cw" size={14} color={COLORS.primary} />
                <Text style={styles.changeButtonText}>
                  Change content
                </Text>
              </Pressable>
            </View>
          )}

          <View style={styles.captionSection}>
            <View style={styles.captionHeading}>
              <Text style={styles.inputLabel}>Caption</Text>
              <Text style={styles.optionalLabel}>OPTIONAL</Text>
            </View>

            <TextInput
              style={styles.captionInput}
              placeholder="Tell your audience about this..."
              placeholderTextColor={COLORS.textTertiary}
              value={caption}
              onChangeText={setCaption}
              multiline
              maxLength={500}
              textAlignVertical="top"
              editable={!uploading}
            />

            <Text style={styles.characterCount}>{caption.length}/500</Text>
          </View>

          <View style={styles.infoRow}>
            <Feather name="info" size={14} color={COLORS.textTertiary} />
            <Text style={styles.infoText}>
              Videos can be up to 5 minutes. Maximum file size is 100 MB.
            </Text>
          </View>

          <Pressable
            style={[
              styles.uploadButton,
              (!media || uploading) && styles.uploadButtonDisabled,
            ]}
            onPress={handleUpload}
            disabled={!media || uploading}
          >
            {uploading ? (
              <>
                <ActivityIndicator size="small" color={COLORS.textInverse} />
                <Text style={styles.uploadButtonText}>{stageLabel}</Text>
              </>
            ) : (
              <>
                <Feather name="upload-cloud" size={18} color={COLORS.textInverse} />
                <Text style={styles.uploadButtonText}>Upload content</Text>
              </>
            )}
          </Pressable>

          {uploading && (
            <Text style={styles.uploadHint}>
              Please keep EntStream open until the upload finishes.
            </Text>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1, backgroundColor: COLORS.background },

  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SCREEN.paddingX,
    paddingVertical: SPACING.md,
  },
  backBtn: {
    padding: 4,
    marginLeft: -4,
  },
  headerTitle: {
    ...TYPOGRAPHY.h2,
    fontSize: 22,
    color: COLORS.textPrimary,
    letterSpacing: -0.6,
  },
  headerSpacer: {
    width: 30,
  },

  content: {
    paddingHorizontal: SCREEN.paddingX,
    paddingBottom: SPACING.xxl,
  },

  intro: {
    marginTop: SPACING.sm,
    marginBottom: SPACING.lg,
  },
  heading: {
    color: COLORS.textPrimary,
    fontSize: 23,
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  description: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginTop: SPACING.xs,
  },

  emptyPicker: {
    minHeight: 245,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderStyle: "dashed",
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center",
    padding: SPACING.lg,
  },
  uploadIcon: {
    width: 58,
    height: 58,
    borderRadius: RADIUS.md,
    backgroundColor: `${COLORS.primary}18`,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: SPACING.md,
  },
  emptyTitle: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: "700",
  },
  emptyDescription: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: SPACING.xs,
    textAlign: "center",
  },
  chooseButton: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm + 2,
    borderRadius: RADIUS.md,
    marginTop: SPACING.md,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  chooseButtonText: {
    color: COLORS.textInverse,
    fontSize: 13,
    fontWeight: "800",
  },

  previewContainer: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
  },
  previewHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.md,
  },
  previewLabel: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: "700",
  },
  previewSubLabel: {
    color: COLORS.textTertiary,
    fontSize: 10,
    marginTop: 4,
    letterSpacing: 0.5,
  },
  removeButton: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.background,
    alignItems: "center",
    justifyContent: "center",
  },
  previewMedia: {
    width: "100%",
    height: 260,
    backgroundColor: "#000000",
    borderRadius: RADIUS.md,
  },
  changeButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACING.xs,
    paddingVertical: SPACING.sm + 2,
  },
  changeButtonText: {
    color: COLORS.primary,
    fontSize: 12,
    fontWeight: "700",
  },

  captionSection: {
    marginTop: SPACING.lg,
  },
  captionHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.sm,
  },
  inputLabel: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: "700",
  },
  optionalLabel: {
    color: COLORS.textTertiary,
    fontSize: 9,
    fontWeight: "700",
    letterSpacing: 0.8,
  },
  captionInput: {
    minHeight: 105,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    color: COLORS.textPrimary,
    fontSize: 13,
    lineHeight: 20,
  },
  characterCount: {
    color: COLORS.textTertiary,
    fontSize: 10,
    textAlign: "right",
    marginTop: 7,
  },

  infoRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACING.xs,
    marginTop: SPACING.md,
  },
  infoText: {
    flex: 1,
    color: COLORS.textTertiary,
    fontSize: 11,
    lineHeight: 17,
  },

  uploadButton: {
    minHeight: 53,
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: SPACING.sm,
    marginTop: SPACING.lg,
    paddingHorizontal: SPACING.md,
  },
  uploadButtonDisabled: {
    opacity: 0.45,
  },
  uploadButtonText: {
    color: COLORS.textInverse,
    fontSize: 14,
    fontWeight: "800",
  },
  uploadHint: {
    color: COLORS.textTertiary,
    fontSize: 11,
    textAlign: "center",
    marginTop: SPACING.sm,
  },
});