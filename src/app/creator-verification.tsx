
import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { supabase } from "@/lib/supabase";

type Verification = {
  full_name: string;
  phone: string;
  message: string | null;
  status: "pending" | "approved" | "rejected";
  rejection_reason: string | null;
  submitted_at: string;
};

const C = {
  background: "#08090B",
  panel: "#111317",
  panel2: "#191C21",
  panel3: "#202329",
  border: "#292D34",
  orange: "#FF9626",
  gold: "#F5B94C",
  text: "#FFFFFF",
  muted: "#9297A1",
  subtle: "#646A75",
  green: "#42C987",
  red: "#E58A62",
};

export default function CreatorVerificationScreen() {
  const router = useRouter();

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [application, setApplication] = useState<Verification | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [loadError, setLoadError] = useState("");

  const loadApplication = useCallback(async () => {
    setLoading(true);
    setLoadError("");

    try {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError) throw authError;

      const user = authData.user;

      if (!user) {
        router.replace("/welcome");
        return;
      }

      const { data, error } = await supabase
        .from("creator_verifications")
        .select(
          "full_name, phone, message, status, rejection_reason, submitted_at"
        )
        .eq("user_id", user.id)
        .maybeSingle();

      if (error) throw error;

      if (data) {
        setApplication(data as Verification);
        setFullName(data.full_name || "");
        setPhone(data.phone || "");
        setMessage(data.message || "");
      }
    } catch (error: any) {
      setLoadError(
        error?.message || "Unable to load your verification application."
      );
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    loadApplication();
  }, [loadApplication]);

  const submitApplication = async () => {
    const cleanName = fullName.trim();
    const cleanPhone = phone.trim();
    const cleanMessage = message.trim();

    if (cleanName.length < 3) {
      Alert.alert("Full name required", "Enter your full name.");
      return;
    }

    if (cleanPhone.length < 5) {
      Alert.alert("Phone number required", "Enter a valid contact number.");
      return;
    }

    if (application) {
      Alert.alert(
        "Application already exists",
        "Your existing application must be reviewed before another application can be submitted."
      );
      return;
    }

    setSubmitting(true);

    try {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError) throw authError;
      if (!authData.user) throw new Error("Please sign in again.");

      const { data, error } = await supabase
        .from("creator_verifications")
        .insert({
          user_id: authData.user.id,
          full_name: cleanName,
          phone: cleanPhone,
          message: cleanMessage || null,
          status: "pending",
        })
        .select(
          "full_name, phone, message, status, rejection_reason, submitted_at"
        )
        .single();

      if (error) throw error;

      setApplication(data as Verification);

      Alert.alert(
        "Application submitted",
        "Your creator verification application has been received."
      );
    } catch (error: any) {
      Alert.alert(
        "Submission failed",
        error?.message || "We could not submit your application."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const statusColor =
    application?.status === "approved"
      ? C.green
      : application?.status === "rejected"
        ? C.red
        : C.orange;

  const statusIcon =
    application?.status === "approved"
      ? "check-circle"
      : application?.status === "rejected"
        ? "x-circle"
        : "clock";

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <StatusBar barStyle="light-content" backgroundColor={C.background} />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={styles.topHeader}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => router.back()}
            activeOpacity={0.75}
          >
            <Feather name="arrow-left" size={20} color={C.text} />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>CREATOR VERIFICATION</Text>

          <View style={styles.headerSpacer} />
        </View>

        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.hero}>
            <View style={styles.heroArtwork}>
              <View style={styles.heroArtworkInner}>
                <Feather name="shield" size={37} color={C.orange} />
                <View style={styles.heroCheck}>
                  <Feather name="check" size={12} color={C.background} />
                </View>
              </View>
            </View>

            <View style={styles.heroTag}>
              <View style={styles.heroTagDot} />
              <Text style={styles.heroTagText}>ENTSTREAM CREATOR PROGRAM</Text>
            </View>

            <Text style={styles.heroTitle}>
              Your creator journey{"\n"}
              <Text style={styles.heroTitleAccent}>starts here.</Text>
            </Text>

            <Text style={styles.heroDescription}>
              Get your creator account reviewed and unlock access to
              broadcasting on EntStream.
            </Text>
          </View>

          <View style={styles.benefitsCard}>
            <View style={styles.benefitsHeader}>
              <Text style={styles.benefitsTitle}>CREATOR ACCESS</Text>
              <Feather name="zap" size={16} color={C.gold} />
            </View>

            <View style={styles.benefitsRow}>
              <View style={styles.benefitItem}>
                <View style={styles.benefitIcon}>
                  <Feather name="radio" size={17} color={C.orange} />
                </View>
                <Text style={styles.benefitText}>Go live</Text>
              </View>

              <View style={styles.benefitDivider} />

              <View style={styles.benefitItem}>
                <View style={styles.benefitIcon}>
                  <Feather name="users" size={17} color={C.orange} />
                </View>
                <Text style={styles.benefitText}>Build an audience</Text>
              </View>

              <View style={styles.benefitDivider} />

              <View style={styles.benefitItem}>
                <View style={styles.benefitIcon}>
                  <Feather name="trending-up" size={17} color={C.orange} />
                </View>
                <Text style={styles.benefitText}>Earn</Text>
              </View>
            </View>
          </View>

          {loading ? (
            <View style={styles.loadingCard}>
              <ActivityIndicator color={C.orange} size="large" />
              <Text style={styles.loadingTitle}>
                Checking your application
              </Text>
              <Text style={styles.loadingDescription}>
                Please wait while we retrieve your verification status.
              </Text>
            </View>
          ) : loadError ? (
            <View style={styles.card}>
              <View style={styles.errorIcon}>
                <Feather name="alert-circle" size={23} color={C.red} />
              </View>

              <Text style={styles.statusHeading}>Unable to load application</Text>
              <Text style={styles.errorText}>{loadError}</Text>

              <TouchableOpacity
                style={styles.primaryButton}
                onPress={loadApplication}
                activeOpacity={0.85}
              >
                <Text style={styles.primaryButtonText}>TRY AGAIN</Text>
                <Feather name="refresh-cw" size={16} color={C.background} />
              </TouchableOpacity>
            </View>
          ) : application ? (
            <View style={styles.card}>
              <View style={styles.applicationTop}>
                <View>
                  <Text style={styles.cardEyebrow}>YOUR APPLICATION</Text>
                  <Text style={styles.cardHeading}>Verification status</Text>
                </View>

                <View
                  style={[
                    styles.statusIcon,
                    { backgroundColor: `${statusColor}18` },
                  ]}
                >
                  <Feather
                    name={statusIcon as any}
                    size={22}
                    color={statusColor}
                  />
                </View>
              </View>

              <View
                style={[
                  styles.statusBanner,
                  {
                    borderColor: `${statusColor}55`,
                    backgroundColor: `${statusColor}10`,
                  },
                ]}
              >
                <View
                  style={[
                    styles.statusIndicator,
                    { backgroundColor: statusColor },
                  ]}
                />
                <Text style={[styles.statusBannerText, { color: statusColor }]}>
                  {application.status === "pending"
                    ? "UNDER REVIEW"
                    : application.status === "approved"
                      ? "VERIFIED CREATOR"
                      : "NOT APPROVED"}
                </Text>
              </View>

              <View style={styles.applicantCard}>
                <View style={styles.applicantAvatar}>
                  <Feather name="user" size={22} color={C.orange} />
                </View>

                <View style={styles.applicantInfo}>
                  <Text style={styles.applicantLabel}>APPLICANT</Text>
                  <Text style={styles.applicantName}>
                    {application.full_name}
                  </Text>
                  <Text style={styles.applicantPhone}>
                    {application.phone}
                  </Text>
                </View>
              </View>

              {application.status === "pending" && (
                <View style={styles.statusMessage}>
                  <View style={styles.messageIcon}>
                    <Feather name="clock" size={18} color={C.orange} />
                  </View>
                  <View style={styles.messageContent}>
                    <Text style={styles.messageTitle}>
                      Your application is in review
                    </Text>
                    <Text style={styles.messageDescription}>
                      The EntStream team is reviewing your creator application.
                      You can continue using EntStream while you wait.
                    </Text>
                  </View>
                </View>
              )}

              {application.status === "approved" && (
                <View style={styles.statusMessageSuccess}>
                  <View style={styles.messageIconSuccess}>
                    <Feather name="check-circle" size={18} color={C.green} />
                  </View>
                  <View style={styles.messageContent}>
                    <Text style={styles.successHeading}>
                      You're approved!
                    </Text>
                    <Text style={styles.successDescription}>
                      Your creator account has been approved. You're ready to
                      start your broadcasting journey.
                    </Text>
                  </View>
                </View>
              )}

              {application.status === "rejected" && (
                <View style={styles.rejectionBox}>
                  <View style={styles.rejectionHeader}>
                    <Feather name="alert-circle" size={17} color={C.red} />
                    <Text style={styles.rejectionTitle}>REVIEW FEEDBACK</Text>
                  </View>
                  <Text style={styles.rejectionText}>
                    {application.rejection_reason ||
                      "Your application was not approved. Please contact support for assistance."}
                  </Text>
                </View>
              )}

              <TouchableOpacity
                style={styles.primaryButton}
                onPress={() => router.replace("/(tabs)/golive")}
                activeOpacity={0.85}
              >
                <Text style={styles.primaryButtonText}>
                  {application.status === "approved"
                    ? "GO LIVE"
                    : "BACK TO ENTSTREAM"}
                </Text>
                <Feather name="arrow-right" size={17} color={C.background} />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.refreshButton}
                onPress={loadApplication}
                activeOpacity={0.7}
              >
                <Feather name="refresh-cw" size={14} color={C.muted} />
                <Text style={styles.refreshText}>
                  Refresh application status
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <View style={styles.formHeading}>
                <View style={styles.formHeadingLeft}>
                  <Text style={styles.cardEyebrow}>STEP 01</Text>
                  <Text style={styles.formTitle}>Your creator details</Text>
                  <Text style={styles.formDescription}>
                    Tell us a little about yourself and what you want to create.
                  </Text>
                </View>

                <View style={styles.stepBadge}>
                  <Feather name="edit-3" size={19} color={C.orange} />
                </View>
              </View>

              <View style={styles.card}>
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>FULL LEGAL NAME</Text>
                  <View style={styles.inputWrapper}>
                    <Feather
                      name="user"
                      size={17}
                      color={C.muted}
                      style={styles.inputIcon}
                    />
                    <TextInput
                      value={fullName}
                      onChangeText={setFullName}
                      placeholder="Enter your full name"
                      placeholderTextColor={C.subtle}
                      style={styles.input}
                      autoCapitalize="words"
                      returnKeyType="next"
                    />
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>PHONE NUMBER</Text>
                  <View style={styles.inputWrapper}>
                    <Feather
                      name="phone"
                      size={17}
                      color={C.muted}
                      style={styles.inputIcon}
                    />
                    <TextInput
                      value={phone}
                      onChangeText={setPhone}
                      placeholder="Enter your contact number"
                      placeholderTextColor={C.subtle}
                      style={styles.input}
                      keyboardType="phone-pad"
                    />
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>ABOUT YOUR CONTENT</Text>
                  <View style={[styles.inputWrapper, styles.messageWrapper]}>
                    <Feather
                      name="video"
                      size={17}
                      color={C.muted}
                      style={styles.messageIcon}
                    />
                    <TextInput
                      value={message}
                      onChangeText={setMessage}
                      placeholder="What kind of live content do you plan to create?"
                      placeholderTextColor={C.subtle}
                      style={[styles.input, styles.messageInput]}
                      multiline
                      textAlignVertical="top"
                    />
                  </View>
                  <Text style={styles.fieldHint}>
                    Share your content ideas, interests or streaming plans.
                  </Text>
                </View>

                <View style={styles.divider} />

                <View style={styles.reviewNotice}>
                  <View style={styles.reviewNoticeIcon}>
                    <Feather
                      name="shield"
                      size={19}
                      color={C.orange}
                    />
                  </View>

                  <View style={styles.reviewNoticeContent}>
                    <Text style={styles.reviewNoticeTitle}>
                      Your information is handled securely
                    </Text>
                    <Text style={styles.reviewNoticeText}>
                      Your application is sent to the EntStream team for review.
                      Submission does not automatically grant creator access.
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  style={[
                    styles.primaryButton,
                    submitting && styles.disabledButton,
                  ]}
                  onPress={submitApplication}
                  disabled={submitting}
                  activeOpacity={0.85}
                >
                  {submitting ? (
                    <>
                      <ActivityIndicator color={C.background} />
                      <Text style={styles.primaryButtonText}>
                        SUBMITTING...
                      </Text>
                    </>
                  ) : (
                    <>
                      <Text style={styles.primaryButtonText}>
                        SUBMIT APPLICATION
                      </Text>
                      <Feather
                        name="arrow-right"
                        size={17}
                        color={C.background}
                      />
                    </>
                  )}
                </TouchableOpacity>

                <Text style={styles.formFooter}>
                  By submitting, you confirm that your details are accurate.
                </Text>
              </View>
            </>
          )}

          <View style={styles.bottomTrust}>
            <Feather name="lock" size={13} color={C.subtle} />
            <Text style={styles.bottomTrustText}>
              SECURE CREATOR APPLICATION
            </Text>
          </View>

          <Text style={styles.footer}>
            ENTSTREAM  Â·  LIVE. CONNECT. CREATE.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: C.background,
  },
  flex: {
    flex: 1,
  },
  topHeader: {
    height: 57,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 19,
    borderBottomWidth: 1,
    borderBottomColor: "#17191E",
  },
  backButton: {
    width: 39,
    height: 39,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.panel,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    color: C.text,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.5,
  },
  headerSpacer: {
    width: 39,
  },
  content: {
    paddingHorizontal: 19,
    paddingBottom: 35,
  },
  hero: {
    alignItems: "center",
    paddingTop: 27,
    paddingBottom: 24,
  },
  heroArtwork: {
    width: 91,
    height: 91,
    borderRadius: 29,
    backgroundColor: "#21170F",
    borderWidth: 1,
    borderColor: "#61401F",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 17,
  },
  heroArtworkInner: {
    width: 67,
    height: 67,
    borderRadius: 22,
    backgroundColor: "#302114",
    alignItems: "center",
    justifyContent: "center",
  },
  heroCheck: {
    position: "absolute",
    right: -4,
    bottom: -3,
    width: 23,
    height: 23,
    borderRadius: 9,
    backgroundColor: C.orange,
    borderWidth: 3,
    borderColor: C.background,
    alignItems: "center",
    justifyContent: "center",
  },
  heroTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginBottom: 13,
  },
  heroTagDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: C.orange,
  },
  heroTagText: {
    color: C.gold,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.5,
  },
  heroTitle: {
    color: C.text,
    fontSize: 28,
    fontWeight: "900",
    textAlign: "center",
    lineHeight: 34,
    letterSpacing: -0.8,
  },
  heroTitleAccent: {
    color: C.orange,
  },
  heroDescription: {
    color: C.muted,
    fontSize: 12,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 10,
    maxWidth: 310,
  },
  benefitsCard: {
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 16,
    padding: 15,
    marginBottom: 22,
  },
  benefitsHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  benefitsTitle: {
    color: C.muted,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.3,
  },
  benefitsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  benefitItem: {
    flex: 1,
    alignItems: "center",
    gap: 7,
  },
  benefitIcon: {
    width: 37,
    height: 37,
    borderRadius: 12,
    backgroundColor: "#251A10",
    alignItems: "center",
    justifyContent: "center",
  },
  benefitText: {
    color: "#D5D6DA",
    fontSize: 9,
    fontWeight: "700",
    textAlign: "center",
  },
  benefitDivider: {
    width: 1,
    height: 33,
    backgroundColor: C.border,
  },
  formHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 15,
  },
  formHeadingLeft: {
    flex: 1,
  },
  cardEyebrow: {
    color: C.orange,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.4,
    marginBottom: 7,
  },
  formTitle: {
    color: C.text,
    fontSize: 19,
    fontWeight: "900",
    letterSpacing: -0.4,
  },
  formDescription: {
    color: C.muted,
    fontSize: 11,
    lineHeight: 17,
    marginTop: 5,
  },
  stepBadge: {
    width: 43,
    height: 43,
    borderRadius: 14,
    backgroundColor: "#251A10",
    borderWidth: 1,
    borderColor: "#49301B",
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 12,
  },
  card: {
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 19,
    padding: 17,
  },
  fieldGroup: {
    marginBottom: 19,
  },
  label: {
    color: "#B6BAC2",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.2,
    marginBottom: 9,
  },
  inputWrapper: {
    minHeight: 51,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: C.panel2,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    paddingHorizontal: 13,
  },
  inputIcon: {
    marginRight: 11,
  },
  input: {
    flex: 1,
    minWidth: 0,
    color: C.text,
    fontSize: 12,
    paddingVertical: 12,
  },
  messageWrapper: {
    minHeight: 117,
    alignItems: "flex-start",
    paddingTop: 12,
  },
  messageIcon: {
    marginRight: 11,
    marginTop: 2,
  },
  messageInput: {
    minHeight: 93,
    paddingTop: 0,
  },
  fieldHint: {
    color: C.subtle,
    fontSize: 9,
    marginTop: 7,
    lineHeight: 14,
  },
  divider: {
    height: 1,
    backgroundColor: C.border,
    marginTop: 1,
    marginBottom: 17,
  },
  reviewNotice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 11,
  },
  reviewNoticeIcon: {
    width: 37,
    height: 37,
    borderRadius: 12,
    backgroundColor: "#291D12",
    alignItems: "center",
    justifyContent: "center",
  },
  reviewNoticeContent: {
    flex: 1,
  },
  reviewNoticeTitle: {
    color: C.text,
    fontSize: 11,
    fontWeight: "800",
    marginBottom: 5,
  },
  reviewNoticeText: {
    color: C.muted,
    fontSize: 10,
    lineHeight: 16,
  },
  primaryButton: {
    minHeight: 52,
    borderRadius: 13,
    backgroundColor: C.orange,
    marginTop: 21,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  primaryButtonText: {
    color: C.background,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.9,
  },
  disabledButton: {
    opacity: 0.65,
  },
  formFooter: {
    color: C.subtle,
    fontSize: 9,
    lineHeight: 14,
    textAlign: "center",
    marginTop: 12,
  },
  loadingCard: {
    minHeight: 205,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    padding: 22,
  },
  loadingTitle: {
    color: C.text,
    fontSize: 14,
    fontWeight: "800",
    marginTop: 17,
  },
  loadingDescription: {
    color: C.muted,
    fontSize: 11,
    lineHeight: 17,
    textAlign: "center",
    marginTop: 7,
    maxWidth: 240,
  },
  applicationTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 17,
  },
  cardHeading: {
    color: C.text,
    fontSize: 19,
    fontWeight: "900",
    letterSpacing: -0.4,
  },
  statusIcon: {
    width: 46,
    height: 46,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  statusBanner: {
    minHeight: 39,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    gap: 9,
    marginBottom: 17,
  },
  statusIndicator: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  statusBannerText: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1,
  },
  applicantCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: C.panel2,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 13,
    padding: 13,
  },
  applicantAvatar: {
    width: 45,
    height: 45,
    borderRadius: 14,
    backgroundColor: "#2A1D12",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  applicantInfo: {
    flex: 1,
  },
  applicantLabel: {
    color: C.muted,
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 1,
    marginBottom: 5,
  },
  applicantName: {
    color: C.text,
    fontSize: 14,
    fontWeight: "800",
  },
  applicantPhone: {
    color: C.muted,
    fontSize: 10,
    marginTop: 4,
  },
  statusMessage: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 11,
    backgroundColor: "#21180F",
    borderWidth: 1,
    borderColor: "#4A321C",
    borderRadius: 13,
    padding: 13,
    marginTop: 16,
  },
  messageIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: "#382718",
    alignItems: "center",
    justifyContent: "center",
  },
  messageContent: {
    flex: 1,
  },
  messageTitle: {
    color: C.gold,
    fontSize: 11,
    fontWeight: "800",
    marginBottom: 5,
  },
  messageDescription: {
    color: "#C9B49E",
    fontSize: 10,
    lineHeight: 16,
  },
  statusMessageSuccess: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 11,
    backgroundColor: "#10231B",
    borderWidth: 1,
    borderColor: "#285D43",
    borderRadius: 13,
    padding: 13,
    marginTop: 16,
  },
  messageIconSuccess: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: "#193A2A",
    alignItems: "center",
    justifyContent: "center",
  },
  successHeading: {
    color: C.green,
    fontSize: 11,
    fontWeight: "800",
    marginBottom: 5,
  },
  successDescription: {
    color: "#B6D8C5",
    fontSize: 10,
    lineHeight: 16,
  },
  rejectionBox: {
    backgroundColor: "#241710",
    borderWidth: 1,
    borderColor: "#633A25",
    borderRadius: 12,
    padding: 13,
    marginTop: 16,
  },
  rejectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
  },
  rejectionTitle: {
    color: C.red,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1,
  },
  rejectionText: {
    color: "#E2C9B8",
    fontSize: 11,
    lineHeight: 17,
  },
  errorIcon: {
    width: 43,
    height: 43,
    borderRadius: 14,
    backgroundColor: "#291B16",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 13,
  },
  statusHeading: {
    color: C.text,
    fontSize: 16,
    fontWeight: "800",
  },
  errorText: {
    color: C.red,
    fontSize: 11,
    lineHeight: 17,
    marginTop: 9,
  },
  refreshButton: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
    paddingTop: 19,
  },
  refreshText: {
    color: C.muted,
    fontSize: 10,
    fontWeight: "600",
  },
  bottomTrust: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    marginTop: 22,
  },
  bottomTrustText: {
    color: C.subtle,
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 1.2,
  },
  footer: {
    color: "#555A63",
    textAlign: "center",
    fontSize: 8,
    fontWeight: "800",
    letterSpacing: 1.4,
    marginTop: 14,
  },
});

