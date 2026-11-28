import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";

import { supabase } from "../lib/supabase";

const C = {
  bg: "#08090B",
  surface: "#111318",
  input: "#17191E",
  border: "#292C33",
  orange: "#FF9626",
  text: "#FFFFFF",
  muted: "#92959E",
  green: "#35C987",
  danger: "#FF6464",
};

type ImageKind = "avatar" | "cover";

type ProfileForm = {
  fullName: string;
  username: string;
  phone: string;
  bio: string;
  email: string;
  avatarUrl: string | null;
  coverUrl: string | null;
  instagramUrl: string;
  tiktokUrl: string;
  youtubeUrl: string;
};

type PendingImage = {
  uri: string;
  mimeType?: string | null;
  fileName?: string | null;
};

const EMPTY_FORM: ProfileForm = {
  fullName: "",
  username: "",
  phone: "",
  bio: "",
  email: "",
  avatarUrl: null,
  coverUrl: null,
  instagramUrl: "",
  tiktokUrl: "",
  youtubeUrl: "",
};


const ProfileField = React.memo(({
  label,
  value,
  onChangeText,
  placeholder,
  multiline = false,
  maxLength,
  keyboardType,
  autoCapitalize = "none",
  helper,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  multiline?: boolean;
  maxLength?: number;
  keyboardType?: "default" | "email-address" | "phone-pad" | "url";
  autoCapitalize?: "none" | "sentences" | "words";
  helper?: string;
}) => (
  <View style={styles.field}>
    <View style={styles.fieldLabelRow}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {maxLength ? (
        <Text style={styles.counter}>
          {value.length}/{maxLength}
        </Text>
      ) : null}
    </View>

    <TextInput
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor="#686C75"
      style={[
        styles.input,
        multiline && styles.multilineInput,
      ]}
      multiline={multiline}
      maxLength={maxLength}
      keyboardType={keyboardType || "default"}
      autoCapitalize={autoCapitalize}
      autoCorrect={false}
      selectionColor={C.orange}
    />

    {helper ? <Text style={styles.helper}>{helper}</Text> : null}
  </View>
));
export default function EditProfileScreen() {
  const router = useRouter();

  const [form, setForm] = useState<ProfileForm>(EMPTY_FORM);
  const [userId, setUserId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [pendingAvatar, setPendingAvatar] = useState<PendingImage | null>(null);
  const [pendingCover, setPendingCover] = useState<PendingImage | null>(null);
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const [removeCover, setRemoveCover] = useState(false);

  const [initialSnapshot, setInitialSnapshot] = useState("");

  const update = (key: keyof ProfileForm, value: string | null) => {
    setForm((previous) => ({ ...previous, [key]: value }));
  };

  const loadProfile = useCallback(async () => {
    setLoading(true);

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) throw authError;

      if (!user) {
        router.replace("/welcome");
        return;
      }

      setUserId(user.id);

      const metadata = user.user_metadata || {};

      const { data: profile, error } = await supabase
        .from("profiles")
        .select(
          "full_name, phone, email, username, bio, avatar_url, cover_url, instagram_url, tiktok_url, youtube_url"
        )
        .eq("id", user.id)
        .maybeSingle();

      if (error) throw error;

      const nextForm: ProfileForm = {
        fullName:
          profile?.full_name ||
          metadata.full_name ||
          metadata.name ||
          metadata.display_name ||
          "",
        username: profile?.username || metadata.username || "",
        phone: profile?.phone || "",
        bio: profile?.bio || metadata.bio || "",
        email: user.email || profile?.email || "",
        avatarUrl:
          profile?.avatar_url ||
          metadata.avatar_url ||
          metadata.picture ||
          null,
        coverUrl: profile?.cover_url || null,
        instagramUrl: profile?.instagram_url || "",
        tiktokUrl: profile?.tiktok_url || "",
        youtubeUrl: profile?.youtube_url || "",
      };

      setForm(nextForm);
      setInitialSnapshot(JSON.stringify(nextForm));
      setPendingAvatar(null);
      setPendingCover(null);
      setRemoveAvatar(false);
      setRemoveCover(false);
    } catch (error: any) {
      Alert.alert(
        "Unable to load profile",
        error?.message || "Please try again."
      );
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const hasChanges =
    JSON.stringify(form) !== initialSnapshot ||
    !!pendingAvatar ||
    !!pendingCover ||
    removeAvatar ||
    removeCover;

  const pickImage = async (kind: ImageKind) => {
    try {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permission.granted) {
        Alert.alert(
          "Photo permission required",
          "Allow EntStream to access your photos so you can select an image."
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: false,
        quality: 0.9,
      });

      if (result.canceled || !result.assets?.length) return;

      const asset = result.assets[0];

      if (asset.fileSize && asset.fileSize > 5 * 1024 * 1024) {
        Alert.alert(
          "Image too large",
          "Choose an image smaller than 5 MB."
        );
        return;
      }

      const image: PendingImage = {
        uri: asset.uri,
        mimeType: asset.mimeType,
        fileName: asset.fileName,
      };

      if (kind === "avatar") {
        setPendingAvatar(image);
        setRemoveAvatar(false);
      } else {
        setPendingCover(image);
        setRemoveCover(false);
      }
    } catch (error: any) {
      Alert.alert(
        "Image selection failed",
        error?.message || "Please try again."
      );
    }
  };

  const getExtension = (image: PendingImage) => {
    const mime = image.mimeType?.toLowerCase();

    if (mime === "image/png") return "png";
    if (mime === "image/webp") return "webp";
    if (mime === "image/jpeg") return "jpg";

    const file = image.fileName || image.uri;
    const match = file.match(/\.(png|webp|jpe?g)(?:\?|$)/i);

    return match ? match[1].toLowerCase().replace("jpeg", "jpg") : "jpg";
  };

  const uploadImage = async (
    image: PendingImage,
    kind: ImageKind
  ): Promise<string> => {
    const extension = getExtension(image);
    const contentType =
      extension === "png"
        ? "image/png"
        : extension === "webp"
          ? "image/webp"
          : "image/jpeg";

    const response = await fetch(image.uri);
    const arrayBuffer = await response.arrayBuffer();

    if (!arrayBuffer.byteLength) {
      throw new Error("The selected image could not be read.");
    }

    if (arrayBuffer.byteLength > 5 * 1024 * 1024) {
      throw new Error("The selected image is larger than 5 MB.");
    }

    const filePath = `${userId}/${kind}-${Date.now()}.${extension}`;

    const { error } = await supabase.storage
      .from("profile-media")
      .upload(filePath, arrayBuffer, {
        contentType,
        upsert: false,
        cacheControl: "3600",
      });

    if (error) throw error;

    const { data } = supabase.storage
      .from("profile-media")
      .getPublicUrl(filePath);

    return data.publicUrl;
  };

  const validateSocialUrl = (value: string, label: string) => {
    if (!value.trim()) return true;

    try {
      const url = new URL(
        value.startsWith("http://") || value.startsWith("https://")
          ? value
          : `https://${value}`
      );

      if (!url.hostname.includes(".")) throw new Error();

      return true;
    } catch {
      Alert.alert("Invalid link", `Enter a valid ${label} profile URL.`);
      return false;
    }
  };

  const handleSave = async () => {
    if (saving || uploading) return;

    const fullName = form.fullName.trim();
    const username = form.username.trim().toLowerCase();
    const phone = form.phone.trim();
    const bio = form.bio.trim();

    if (fullName.length < 2) {
      Alert.alert("Name required", "Enter your full name.");
      return;
    }

    if (!/^[a-z0-9_.]{3,30}$/.test(username)) {
      Alert.alert(
        "Invalid username",
        "Use 3–30 characters: lowercase letters, numbers, dots or underscores."
      );
      return;
    }

    if (bio.length > 160) {
      Alert.alert("Bio too long", "Your bio must be 160 characters or fewer.");
      return;
    }

    if (phone && !/^\+?[0-9\s()-]{7,20}$/.test(phone)) {
      Alert.alert(
        "Invalid phone number",
        "Enter a valid phone number, including country code if needed."
      );
      return;
    }

    if (!validateSocialUrl(form.instagramUrl, "Instagram")) return;
    if (!validateSocialUrl(form.tiktokUrl, "TikTok")) return;
    if (!validateSocialUrl(form.youtubeUrl, "YouTube")) return;

    setSaving(true);

    try {
      let avatarUrl = removeAvatar ? null : form.avatarUrl;
      let coverUrl = removeCover ? null : form.coverUrl;

      if (pendingAvatar || pendingCover) {
        setUploading(true);
      }

      if (pendingAvatar) {
        avatarUrl = await uploadImage(pendingAvatar, "avatar");
      }

      if (pendingCover) {
        coverUrl = await uploadImage(pendingCover, "cover");
      }

      setUploading(false);

      const { error: profileError } = await supabase.rpc(
        "update_my_entstream_profile",
        {
          p_full_name: fullName,
          p_username: username,
          p_phone: phone || null,
          p_bio: bio || null,
          p_avatar_url: avatarUrl,
          p_cover_url: coverUrl,
          p_instagram_url: form.instagramUrl.trim() || null,
          p_tiktok_url: form.tiktokUrl.trim() || null,
          p_youtube_url: form.youtubeUrl.trim() || null,
        }
      );

      if (profileError) throw profileError;

      const { error: metadataError } = await supabase.auth.updateUser({
        data: {
          ...((await supabase.auth.getUser()).data.user?.user_metadata || {}),
          full_name: fullName,
          name: fullName,
          username,
          bio,
          avatar_url: avatarUrl,
          picture: avatarUrl,
        },
      });

      if (metadataError) {
        console.warn("Profile saved, but Auth metadata sync failed:", metadataError.message);
      }

      const savedForm: ProfileForm = {
        ...form,
        fullName,
        username,
        phone,
        bio,
        avatarUrl,
        coverUrl,
      };

      setForm(savedForm);
      setPendingAvatar(null);
      setPendingCover(null);
      setRemoveAvatar(false);
      setRemoveCover(false);
      setInitialSnapshot(JSON.stringify(savedForm));

      Alert.alert("Profile updated", "Your changes have been saved.", [
        {
          text: "Done",
          onPress: () => router.back(),
        },
      ]);
    } catch (error: any) {
      setUploading(false);

      Alert.alert(
        "Could not save profile",
        error?.message || "Something went wrong. Please try again."
      );
    } finally {
      setSaving(false);
    }
  };

  const confirmDiscard = () => {
    if (!hasChanges) {
      router.back();
      return;
    }

    Alert.alert(
      "Discard changes?",
      "Your unsaved profile changes will be lost.",
      [
        { text: "Keep editing", style: "cancel" },
        {
          text: "Discard",
          style: "destructive",
          onPress: () => router.back(),
        },
      ]
    );
  };

  const avatarSource = pendingAvatar?.uri ||
    (!removeAvatar ? form.avatarUrl : null);

  const coverSource = pendingCover?.uri ||
    (!removeCover ? form.coverUrl : null);

  const initials =
    form.fullName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "E";

  if (loading) {
    return (
      <SafeAreaView style={styles.container} edges={["top"]}>
        <StatusBar barStyle="light-content" />
        <View style={styles.loading}>
          <ActivityIndicator color={C.orange} size="large" />
          <Text style={styles.loadingText}>Loading your profile...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <StatusBar barStyle="light-content" />

      <View style={styles.header}>
        <Pressable
          onPress={confirmDiscard}
          hitSlop={12}
          style={styles.headerButton}
        >
          <Feather name="arrow-left" size={22} color={C.text} />
        </Pressable>

        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle}>Edit profile</Text>
          <Text style={styles.headerSubtitle}>Manage your public identity</Text>
        </View>

        <Pressable
          onPress={handleSave}
          disabled={!hasChanges || saving}
          style={[
            styles.headerSave,
            (!hasChanges || saving) && styles.disabledButton,
          ]}
        >
          <Text style={styles.headerSaveText}>
            {saving ? "Saving" : "Save"}
          </Text>
        </Pressable>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
          keyboardDismissMode="none"
          contentContainerStyle={styles.scrollContent}
        >
          <View style={styles.sectionHeading}>
            <Text style={styles.sectionTitle}>PROFILE APPEARANCE</Text>
            <Text style={styles.sectionHint}>What people see on EntStream</Text>
          </View>

          <View style={styles.coverWrap}>
            {coverSource ? (
              <Image
                source={{ uri: coverSource }}
                style={styles.coverImage}
                resizeMode="contain"
              />
            ) : (
              <View style={styles.coverPlaceholder}>
                <Feather name="image" size={30} color="#656A74" />
                <Text style={styles.placeholderTitle}>Add a cover photo</Text>
                <Text style={styles.placeholderSubtitle}>
                  Choose an image for the top of your profile
                </Text>
              </View>
            )}

            <View style={styles.coverActions}>
              <Pressable
                style={styles.imageAction}
                onPress={() => pickImage("cover")}
              >
                <Feather name="camera" size={15} color={C.text} />
                <Text style={styles.imageActionText}>
                  {coverSource ? "Change cover" : "Add cover"}
                </Text>
              </Pressable>

              {coverSource ? (
                <Pressable
                  style={styles.removeImageAction}
                  onPress={() => {
                    setPendingCover(null);
                    setRemoveCover(true);
                  }}
                >
                  <Feather name="trash-2" size={15} color={C.text} />
                </Pressable>
              ) : null}
            </View>
          </View>

          <View style={styles.avatarRow}>
            <View style={styles.avatarPreview}>
              {avatarSource ? (
                <Image
                  source={{ uri: avatarSource }}
                  style={styles.avatarImage}
                />
              ) : (
                <Text style={styles.avatarInitials}>{initials}</Text>
              )}

              <View style={styles.avatarCamera}>
                <Feather name="camera" size={13} color="#08090B" />
              </View>
            </View>

            <View style={styles.avatarInfo}>
              <Text style={styles.avatarTitle}>Profile photo</Text>
              <Text style={styles.avatarDescription}>
                Use a clear image that represents you.
              </Text>

              <View style={styles.avatarActions}>
                <Pressable onPress={() => pickImage("avatar")}>
                  <Text style={styles.textAction}>Change photo</Text>
                </Pressable>

                {avatarSource ? (
                  <Pressable
                    onPress={() => {
                      setPendingAvatar(null);
                      setRemoveAvatar(true);
                    }}
                  >
                    <Text style={styles.removeText}>Remove</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          </View>

          <View style={styles.divider} />

          <View style={styles.sectionHeading}>
            <Text style={styles.sectionTitle}>PERSONAL INFORMATION</Text>
            <Text style={styles.sectionHint}>
              Make it easy for people to recognise you
            </Text>
          </View>

          <ProfileField
            label="FULL NAME"
            value={form.fullName}
            onChangeText={(value) => update("fullName", value)}
            placeholder="Enter your full name"
            autoCapitalize="words"
          />

          <ProfileField
            label="USERNAME"
            value={form.username}
            onChangeText={(value) =>
              update("username", value.toLowerCase().replace(/\s/g, ""))
            }
            placeholder="your_username"
            helper="3–30 characters. Letters, numbers, dots and underscores."
          />

          <ProfileField
            label="BIO"
            value={form.bio}
            onChangeText={(value) => update("bio", value)}
            placeholder="Tell people a little about yourself..."
            multiline
            maxLength={160}
          />

          <ProfileField
            label="PHONE NUMBER"
            value={form.phone}
            onChangeText={(value) => update("phone", value)}
            placeholder="+254 7XX XXX XXX"
            keyboardType="phone-pad"
          />

          <View style={styles.emailField}>
            <Text style={styles.fieldLabel}>EMAIL ADDRESS</Text>
            <View style={styles.emailValue}>
              <Text style={styles.emailText}>
                {form.email || "No email address"}
              </Text>
              <Feather name="lock" size={16} color={C.muted} />
            </View>
            <Text style={styles.helper}>
              Your email is managed through your account settings.
            </Text>
          </View>

          <View style={styles.divider} />

          <View style={styles.sectionHeading}>
            <Text style={styles.sectionTitle}>SOCIAL LINKS</Text>
            <Text style={styles.sectionHint}>
              Let your audience find you elsewhere
            </Text>
          </View>

          <View style={styles.socialField}>
            <View style={styles.socialIcon}>
              <Feather name="instagram" size={19} color={C.orange} />
            </View>
            <View style={styles.socialInputWrap}>
              <Text style={styles.fieldLabel}>INSTAGRAM</Text>
              <TextInput
                value={form.instagramUrl}
                onChangeText={(value) => update("instagramUrl", value)}
                placeholder="https://instagram.com/username"
                placeholderTextColor="#686C75"
                style={styles.socialInput}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
            </View>
          </View>

          <View style={styles.socialField}>
            <View style={styles.socialIcon}>
              <Feather name="music" size={19} color={C.orange} />
            </View>
            <View style={styles.socialInputWrap}>
              <Text style={styles.fieldLabel}>TIKTOK</Text>
              <TextInput
                value={form.tiktokUrl}
                onChangeText={(value) => update("tiktokUrl", value)}
                placeholder="https://tiktok.com/@username"
                placeholderTextColor="#686C75"
                style={styles.socialInput}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
            </View>
          </View>

          <View style={styles.socialField}>
            <View style={styles.socialIcon}>
              <Feather name="youtube" size={19} color={C.orange} />
            </View>
            <View style={styles.socialInputWrap}>
              <Text style={styles.fieldLabel}>YOUTUBE</Text>
              <TextInput
                value={form.youtubeUrl}
                onChangeText={(value) => update("youtubeUrl", value)}
                placeholder="https://youtube.com/@channel"
                placeholderTextColor="#686C75"
                style={styles.socialInput}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
            </View>
          </View>

          <View style={styles.bottomNote}>
            <Feather name="shield" size={15} color={C.green} />
            <Text style={styles.bottomNoteText}>
              Your account email and private account credentials are not shown
              on your public profile.
            </Text>
          </View>

          <Pressable
            onPress={handleSave}
            disabled={!hasChanges || saving}
            style={[
              styles.saveButton,
              (!hasChanges || saving) && styles.disabledButton,
            ]}
          >
            {saving ? (
              <ActivityIndicator color="#08090B" />
            ) : (
              <>
                <Feather name="check" size={18} color="#08090B" />
                <Text style={styles.saveButtonText}>SAVE CHANGES</Text>
              </>
            )}
          </Pressable>

          <Pressable
            onPress={confirmDiscard}
            style={styles.discardButton}
          >
            <Text style={styles.discardText}>Discard changes</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>

      {uploading ? (
        <View style={styles.uploadOverlay}>
          <View style={styles.uploadPanel}>
            <ActivityIndicator color={C.orange} size="large" />
            <Text style={styles.uploadTitle}>Uploading images</Text>
            <Text style={styles.uploadSubtitle}>
              Please keep EntStream open.
            </Text>
          </View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 13,
  },
  loadingText: {
    color: C.muted,
    fontSize: 13,
  },
  header: {
    minHeight: 66,
    paddingHorizontal: 17,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    gap: 12,
  },
  headerButton: {
    width: 34,
    height: 42,
    alignItems: "flex-start",
    justifyContent: "center",
    borderRadius: 8,
  },
  headerTitleWrap: {
    flex: 1,
    gap: 3,
  },
  headerTitle: {
    color: C.text,
    fontSize: 17,
    fontWeight: "800",
  },
  headerSubtitle: {
    color: C.muted,
    fontSize: 11,
  },
  headerSave: {
    backgroundColor: C.orange,
    paddingHorizontal: 15,
    paddingVertical: 9,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
  },
  headerSaveText: {
    color: "#08090B",
    fontWeight: "900",
    fontSize: 12,
  },
  disabledButton: {
    opacity: 0.42,
  },
  scrollContent: {
    paddingHorizontal: 17,
    paddingTop: 20,
    paddingBottom: 45,
  },
  sectionHeading: {
    marginBottom: 15,
    gap: 5,
  },
  sectionTitle: {
    color: C.text,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 1.1,
  },
  sectionHint: {
    color: C.muted,
    fontSize: 12,
  },
  coverWrap: {
    height: 178,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
    overflow: "hidden",
    position: "relative",
  },
  coverImage: {
    width: "100%",
    height: "100%",
    backgroundColor: C.surface,
  },
  coverPlaceholder: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  placeholderTitle: {
    color: C.text,
    fontSize: 13,
    fontWeight: "700",
  },
  placeholderSubtitle: {
    color: C.muted,
    fontSize: 11,
  },
  coverActions: {
    position: "absolute",
    right: 10,
    bottom: 10,
    flexDirection: "row",
    gap: 8,
  },
  imageAction: {
    backgroundColor: "rgba(8,9,11,0.88)",
    paddingHorizontal: 11,
    paddingVertical: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    borderRadius: 8,
  },
  imageActionText: {
    color: C.text,
    fontSize: 11,
    fontWeight: "700",
  },
  removeImageAction: {
    width: 35,
    height: 35,
    backgroundColor: "rgba(8,9,11,0.88)",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
  },
  avatarRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 15,
    paddingVertical: 19,
  },
  avatarPreview: {
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: "#252830",
    borderWidth: 2,
    borderColor: C.orange,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarImage: {
    width: 74,
    height: 74,
    borderRadius: 37,
  },
  avatarInitials: {
    color: C.orange,
    fontSize: 25,
    fontWeight: "900",
  },
  avatarCamera: {
    position: "absolute",
    right: -3,
    bottom: -2,
    width: 25,
    height: 25,
    backgroundColor: C.orange,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: C.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInfo: {
    flex: 1,
    gap: 5,
  },
  avatarTitle: {
    color: C.text,
    fontSize: 14,
    fontWeight: "800",
  },
  avatarDescription: {
    color: C.muted,
    fontSize: 11,
    lineHeight: 16,
  },
  avatarActions: {
    flexDirection: "row",
    gap: 17,
    marginTop: 3,
  },
  textAction: {
    color: C.orange,
    fontSize: 12,
    fontWeight: "800",
  },
  removeText: {
    color: C.danger,
    fontSize: 12,
    fontWeight: "700",
  },
  divider: {
    height: 1,
    backgroundColor: C.border,
    marginVertical: 21,
  },
  field: {
    marginBottom: 17,
  },
  fieldLabelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  fieldLabel: {
    color: "#B7BAC2",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  counter: {
    color: C.muted,
    fontSize: 10,
  },
  input: {
    borderRadius: 12,
    minHeight: 49,
    backgroundColor: C.input,
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 13,
    color: C.text,
    fontSize: 13,
  },
  multilineInput: {
    minHeight: 105,
    paddingTop: 12,
    textAlignVertical: "top",
  },
  helper: {
    color: "#777B85",
    fontSize: 10,
    marginTop: 7,
    lineHeight: 15,
  },
  emailField: {
    borderRadius: 12,
    marginBottom: 17,
  },
  emailValue: {
    borderRadius: 12,
    overflow: "hidden",
    minHeight: 49,
    backgroundColor: "#101216",
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  emailText: {
    color: "#92959E",
    fontSize: 13,
  },
  socialField: {
    minHeight: 67,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    gap: 12,
  },
  socialIcon: {
    width: 37,
    height: 37,
    backgroundColor: "#1B1A18",
    alignItems: "center",
    justifyContent: "center",
  },
  socialInputWrap: {
    flex: 1,
    paddingTop: 10,
  },
  socialInput: {
    color: C.text,
    fontSize: 12,
    minHeight: 29,
    paddingVertical: 3,
  },
  bottomNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
    backgroundColor: "#111713",
    padding: 13,
    marginTop: 22,
    marginBottom: 20,
  },
  bottomNoteText: {
    flex: 1,
    color: "#A5ADA8",
    fontSize: 10,
    lineHeight: 16,
  },
  saveButton: {
    minHeight: 52,
    backgroundColor: C.orange,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    borderRadius: 10,
  },
  saveButtonText: {
    color: "#08090B",
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  discardButton: {
    minHeight: 43,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
  },
  discardText: {
    color: C.muted,
    fontSize: 12,
    fontWeight: "600",
  },
  uploadOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.72)",
    alignItems: "center",
    justifyContent: "center",
    padding: 25,
  },
  uploadPanel: {
    width: "100%",
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
    padding: 27,
    alignItems: "center",
    gap: 12,
  },
  uploadTitle: {
    color: C.text,
    fontSize: 15,
    fontWeight: "800",
  },
  uploadSubtitle: {
    color: C.muted,
    fontSize: 11,
  },
});





