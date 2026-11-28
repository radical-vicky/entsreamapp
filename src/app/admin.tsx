import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "../lib/supabase";

type Application = {
  user_id: string;
  full_name: string;
  phone: string;
  message: string | null;
  status: "pending" | "approved" | "rejected";
  rejection_reason: string | null;
  submitted_at: string;
  reviewed_at: string | null;
};

type Filter = "pending" | "approved" | "rejected" | "all";

const COLORS = {
  background: "#090A0C",
  surface: "#121417",
  surfaceLight: "#191C20",
  border: "#272B30",
  primary: "#FF982B",
  primaryDark: "#2A1C10",
  text: "#F5F5F5",
  muted: "#92979E",
  green: "#36C98F",
  greenDark: "#10291F",
  red: "#F06B6B",
  redDark: "#301819",
  white: "#FFFFFF",
};

const formatDate = (value: string | null) => {
  if (!value) return "Not available";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Not available";

  return date.toLocaleDateString("en-KE", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

const getInitials = (name: string) => {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("") || "U";
};

export default function AdminScreen() {
  const [applications, setApplications] = useState<Application[]>([]);
  const [filter, setFilter] = useState<Filter>("pending");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const [selectedApplication, setSelectedApplication] =
    useState<Application | null>(null);

  const [rejectionApplication, setRejectionApplication] =
    useState<Application | null>(null);

  const [approvalApplication, setApprovalApplication] =
    useState<Application | null>(null);

  const [rejectionReason, setRejectionReason] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);

  const loadApplications = useCallback(async (showLoader = true) => {
    if (showLoader) setLoading(true);

    setError("");

    try {
      const { data, error: functionError } =
        await supabase.functions.invoke("admin-verifications", {
          body: { action: "list" },
        });

      if (functionError) {
        throw new Error(
          functionError.message || "Unable to contact the admin service."
        );
      }

      if (data?.error) {
        throw new Error(data.error);
      }

      setApplications(
        Array.isArray(data?.applications) ? data.applications : []
      );
    } catch (err: any) {
      setError(err?.message || "Unable to load creator applications.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  const counts = useMemo(() => {
    return {
      all: applications.length,
      pending: applications.filter((item) => item.status === "pending").length,
      approved: applications.filter((item) => item.status === "approved").length,
      rejected: applications.filter((item) => item.status === "rejected").length,
    };
  }, [applications]);

  const filteredApplications = useMemo(() => {
    const query = search.trim().toLowerCase();

    return applications.filter((item) => {
      const matchesFilter =
        filter === "all" || item.status === filter;

      const matchesSearch =
        !query ||
        item.full_name?.toLowerCase().includes(query) ||
        item.phone?.toLowerCase().includes(query) ||
        item.user_id?.toLowerCase().includes(query);

      return matchesFilter && matchesSearch;
    });
  }, [applications, filter, search]);

  const refresh = () => {
    setRefreshing(true);
    loadApplications(false);
  };

  const submitReview = async (
    application: Application,
    status: "approved" | "rejected",
    reason = ""
  ) => {
    setSubmittingReview(true);

    try {
      const { data, error: functionError } =
        await supabase.functions.invoke("admin-verifications", {
          body: {
            action: "review",
            userId: application.user_id,
            status,
            reason,
          },
        });

      if (functionError) {
        throw new Error(
          functionError.message || "The review request failed."
        );
      }

      if (data?.error || data?.success !== true) {
        throw new Error(data?.error || "The review could not be completed.");
      }

      setSelectedApplication(null);
      setRejectionApplication(null);
      setApprovalApplication(null);
      setRejectionReason("");

      Alert.alert(
        status === "approved" ? "Creator approved" : "Application rejected",
        status === "approved"
          ? `${application.full_name} has been approved as a creator.`
          : `${application.full_name}'s application has been rejected.`
      );

      await loadApplications(false);
    } catch (err: any) {
      Alert.alert(
        "Review failed",
        err?.message || "Something went wrong. Please try again."
      );
    } finally {
      setSubmittingReview(false);
    }
  };

  const confirmApproval = (application: Application) => {
    setSelectedApplication(null);
    setApprovalApplication(application);
  };

  const openRejection = (application: Application) => {
    setRejectionReason("");
    setRejectionApplication(application);
  };

  const confirmRejection = () => {
    if (!rejectionApplication) return;

    if (rejectionReason.trim().length < 5) {
      Alert.alert(
        "Reason required",
        "Please provide a rejection reason of at least 5 characters."
      );
      return;
    }

    submitReview(
      rejectionApplication,
      "rejected",
      rejectionReason.trim()
    );
  };

  const renderStat = (
    label: string,
    value: number,
    icon: keyof typeof Feather.glyphMap,
    color: string,
    background: string
  ) => (
    <View style={styles.statCard}>
      <View style={[styles.statIcon, { backgroundColor: background }]}>
        <Feather name={icon} size={17} color={color} />
      </View>
      <Text style={styles.statValue}>{value.toLocaleString()}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );

  const renderApplication = ({ item }: { item: Application }) => {
    const pending = item.status === "pending";

    return (
      <TouchableOpacity
        activeOpacity={0.85}
        style={styles.applicationCard}
        onPress={() => setSelectedApplication(item)}
      >
        <View style={styles.applicationTop}>
          <View style={styles.applicantIdentity}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>
                {getInitials(item.full_name || "User")}
              </Text>
            </View>

            <View style={styles.applicantInfo}>
              <Text style={styles.applicantName} numberOfLines={1}>
                {item.full_name || "Unnamed applicant"}
              </Text>
              <Text style={styles.applicantPhone}>
                {item.phone || "No phone provided"}
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.statusBadge,
              item.status === "pending" && styles.pendingBadge,
              item.status === "approved" && styles.approvedBadge,
              item.status === "rejected" && styles.rejectedBadge,
            ]}
          >
            <View
              style={[
                styles.statusDot,
                item.status === "pending" && { backgroundColor: COLORS.primary },
                item.status === "approved" && { backgroundColor: COLORS.green },
                item.status === "rejected" && { backgroundColor: COLORS.red },
              ]}
            />
            <Text
              style={[
                styles.statusText,
                item.status === "pending" && { color: COLORS.primary },
                item.status === "approved" && { color: COLORS.green },
                item.status === "rejected" && { color: COLORS.red },
              ]}
            >
              {item.status.charAt(0).toUpperCase() + item.status.slice(1)}
            </Text>
          </View>
        </View>

        {item.message ? (
          <Text style={styles.applicationMessage} numberOfLines={2}>
            {item.message}
          </Text>
        ) : (
          <Text style={styles.noMessage}>No application message supplied.</Text>
        )}

        <View style={styles.applicationFooter}>
          <View style={styles.dateInfo}>
            <Feather name="calendar" size={13} color={COLORS.muted} />
            <Text style={styles.dateText}>
              Submitted {formatDate(item.submitted_at)}
            </Text>
          </View>

          <View style={styles.viewDetails}>
            <Text style={styles.viewDetailsText}>Details</Text>
            <Feather name="arrow-up-right" size={14} color={COLORS.primary} />
          </View>
        </View>

        {pending && (
          <View style={styles.cardActions}>
            <TouchableOpacity
              style={styles.rejectButton}
              onPress={() => openRejection(item)}
              disabled={submittingReview}
            >
              <Feather name="x" size={16} color={COLORS.red} />
              <Text style={styles.rejectButtonText}>Reject</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.approveButton}
              onPress={() => confirmApproval(item)}
              disabled={submittingReview}
            >
              <Feather name="check" size={16} color="#111111" />
              <Text style={styles.approveButtonText}>Approve creator</Text>
            </TouchableOpacity>
          </View>
        )}

        {item.status === "rejected" && item.rejection_reason ? (
          <View style={styles.rejectionNote}>
            <Text style={styles.rejectionNoteLabel}>REJECTION REASON</Text>
            <Text style={styles.rejectionNoteText}>
              {item.rejection_reason}
            </Text>
          </View>
        ) : null}
      </TouchableOpacity>
    );
  };

  const renderFilter = (key: Filter, label: string, count: number) => {
    const active = filter === key;

    return (
      <TouchableOpacity
        key={key}
        onPress={() => setFilter(key)}
        style={[styles.filterButton, active && styles.filterButtonActive]}
      >
        <Text
          style={[
            styles.filterText,
            active && styles.filterTextActive,
          ]}
        >
          {label}
        </Text>
        <View style={[styles.filterCount, active && styles.filterCountActive]}>
          <Text
            style={[
              styles.filterCountText,
              active && styles.filterCountTextActive,
            ]}
          >
            {count}
          </Text>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      <StatusBar barStyle="light-content" />

      <View style={styles.header}>
        <View>
          <View style={styles.eyebrow}>
            <View style={styles.eyebrowLine} />
            <Text style={styles.eyebrowText}>ENTSTREAM MANAGEMENT</Text>
          </View>

          <Text style={styles.headerTitle}>Control Center</Text>
          <Text style={styles.headerSubtitle}>
            Manage your platform and creators
          </Text>
        </View>

        <TouchableOpacity
          style={styles.refreshButton}
          onPress={refresh}
          disabled={refreshing || loading}
        >
          <Feather
            name="refresh-cw"
            size={19}
            color={COLORS.primary}
          />
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refresh}
            tintColor={COLORS.primary}
            colors={[COLORS.primary]}
          />
        }
      >
        <View style={styles.welcomeCard}>
          <View style={styles.welcomeContent}>
            <View style={styles.adminLabel}>
              <Feather name="shield" size={13} color={COLORS.primary} />
              <Text style={styles.adminLabelText}>ADMINISTRATOR</Text>
            </View>

            <Text style={styles.welcomeTitle}>Your platform,{'\n'}your control.</Text>
            <Text style={styles.welcomeDescription}>
              Review creator applications and manage platform activity.
            </Text>
          </View>

          <View style={styles.welcomeIcon}>
            <Feather name="shield" size={43} color={COLORS.primary} />
          </View>
          <View style={styles.welcomeGlow} />
        </View>

        <View style={styles.sectionHeading}>
          <View>
            <Text style={styles.sectionTitle}>Platform overview</Text>
            <Text style={styles.sectionSubtitle}>
              Creator verification statistics
            </Text>
          </View>
          <View style={styles.liveIndicator}>
            <View style={styles.liveDot} />
            <Text style={styles.liveIndicatorText}>UPDATED</Text>
          </View>
        </View>

        <View style={styles.statsGrid}>
          {renderStat(
            "Total applications",
            counts.all,
            "users",
            COLORS.primary,
            COLORS.primaryDark
          )}
          {renderStat(
            "Pending review",
            counts.pending,
            "clock",
            COLORS.primary,
            COLORS.primaryDark
          )}
          {renderStat(
            "Approved creators",
            counts.approved,
            "check-circle",
            COLORS.green,
            COLORS.greenDark
          )}
          {renderStat(
            "Rejected",
            counts.rejected,
            "x-circle",
            COLORS.red,
            COLORS.redDark
          )}
        </View>

        <View style={styles.sectionHeading}>
          <View>
            <Text style={styles.sectionTitle}>Creator verification</Text>
            <Text style={styles.sectionSubtitle}>
              Review and manage applications
            </Text>
          </View>
          <View style={styles.queueCount}>
            <Text style={styles.queueCountText}>
              {counts.pending} pending
            </Text>
          </View>
        </View>

        <View style={styles.searchContainer}>
          <Feather name="search" size={18} color={COLORS.muted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search name, phone or user ID..."
            placeholderTextColor="#666C73"
            style={styles.searchInput}
            autoCapitalize="none"
          />
          {search.length > 0 && (
            <TouchableOpacity onPress={() => setSearch("")}>
              <Feather name="x-circle" size={17} color={COLORS.muted} />
            </TouchableOpacity>
          )}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filters}
        >
          {renderFilter("pending", "Pending", counts.pending)}
          {renderFilter("approved", "Approved", counts.approved)}
          {renderFilter("rejected", "Rejected", counts.rejected)}
          {renderFilter("all", "All", counts.all)}
        </ScrollView>

        {loading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={styles.loadingText}>
              Loading creator applications...
            </Text>
          </View>
        ) : error ? (
          <View style={styles.errorCard}>
            <View style={styles.emptyIcon}>
              <Feather name="alert-circle" size={27} color={COLORS.red} />
            </View>
            <Text style={styles.emptyTitle}>Unable to load dashboard</Text>
            <Text style={styles.emptyDescription}>{error}</Text>
            <TouchableOpacity
              style={styles.retryButton}
              onPress={() => loadApplications()}
            >
              <Feather name="refresh-cw" size={15} color="#111111" />
              <Text style={styles.retryButtonText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : filteredApplications.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIcon}>
              <Feather
                name={search ? "search" : "inbox"}
                size={27}
                color={COLORS.primary}
              />
            </View>
            <Text style={styles.emptyTitle}>
              {search ? "No matching applications" : "Nothing here yet"}
            </Text>
            <Text style={styles.emptyDescription}>
              {search
                ? "Try another name, phone number or user ID."
                : filter === "pending"
                  ? "There are no creator applications waiting for review."
                  : `No ${filter === "all" ? "" : filter + " "}applications to display.`}
            </Text>
          </View>
        ) : (
          <FlatList
            data={filteredApplications}
            renderItem={renderApplication}
            keyExtractor={(item) => item.user_id}
            scrollEnabled={false}
            contentContainerStyle={styles.applicationList}
          />
        )}

        <View style={styles.footer}>
          <Feather name="lock" size={13} color={COLORS.muted} />
          <Text style={styles.footerText}>
            EntStream administrator workspace
          </Text>
        </View>
      </ScrollView>

      <Modal
        visible={!!selectedApplication}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedApplication(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />

            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Application details</Text>
              <TouchableOpacity
                style={styles.modalClose}
                onPress={() => setSelectedApplication(null)}
              >
                <Feather name="x" size={20} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            {selectedApplication && (
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={styles.detailIdentity}>
                  <View style={styles.detailAvatar}>
                    <Text style={styles.detailAvatarText}>
                      {getInitials(selectedApplication.full_name)}
                    </Text>
                  </View>
                  <Text style={styles.detailName}>
                    {selectedApplication.full_name}
                  </Text>
                  <Text style={styles.detailPhone}>
                    {selectedApplication.phone}
                  </Text>
                  <View
                    style={[
                      styles.statusBadge,
                      selectedApplication.status === "pending" && styles.pendingBadge,
                      selectedApplication.status === "approved" && styles.approvedBadge,
                      selectedApplication.status === "rejected" && styles.rejectedBadge,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusText,
                        selectedApplication.status === "pending" && { color: COLORS.primary },
                        selectedApplication.status === "approved" && { color: COLORS.green },
                        selectedApplication.status === "rejected" && { color: COLORS.red },
                      ]}
                    >
                      {selectedApplication.status.toUpperCase()}
                    </Text>
                  </View>
                </View>

                <Text style={styles.detailSectionLabel}>APPLICATION MESSAGE</Text>
                <View style={styles.detailMessageBox}>
                  <Text style={styles.detailMessage}>
                    {selectedApplication.message || "No message was provided."}
                  </Text>
                </View>

                <Text style={styles.detailSectionLabel}>APPLICATION INFORMATION</Text>
                <View style={styles.detailInfoBox}>
                  <Text style={styles.detailInfoLabel}>User ID</Text>
                  <Text selectable style={styles.detailInfoValue}>
                    {selectedApplication.user_id}
                  </Text>
                  <View style={styles.detailDivider} />
                  <Text style={styles.detailInfoLabel}>Submitted</Text>
                  <Text style={styles.detailInfoValue}>
                    {formatDate(selectedApplication.submitted_at)}
                  </Text>
                  <View style={styles.detailDivider} />
                  <Text style={styles.detailInfoLabel}>Reviewed</Text>
                  <Text style={styles.detailInfoValue}>
                    {formatDate(selectedApplication.reviewed_at)}
                  </Text>
                </View>

                {selectedApplication.rejection_reason ? (
                  <>
                    <Text style={styles.detailSectionLabel}>REJECTION REASON</Text>
                    <View style={styles.detailMessageBox}>
                      <Text style={styles.detailMessage}>
                        {selectedApplication.rejection_reason}
                      </Text>
                    </View>
                  </>
                ) : null}

                {selectedApplication.status === "pending" && (
                  <View style={styles.modalActions}>
                    <TouchableOpacity
                      style={styles.rejectButton}
                      onPress={() => {
                        const application = selectedApplication;
                        setSelectedApplication(null);
                        openRejection(application);
                      }}
                    >
                      <Text style={styles.rejectButtonText}>Reject</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.approveButton}
                      onPress={() => confirmApproval(selectedApplication)}
                    >
                      <Feather name="check" size={16} color="#111111" />
                      <Text style={styles.approveButtonText}>Approve creator</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      <Modal
        visible={!!rejectionApplication}
        transparent
        animationType="fade"
        onRequestClose={() => setRejectionApplication(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.rejectModal}>
            <View style={styles.rejectModalIcon}>
              <Feather name="alert-triangle" size={23} color={COLORS.red} />
            </View>

            <Text style={styles.rejectModalTitle}>Reject application</Text>
            <Text style={styles.rejectModalDescription}>
              Explain why this creator application is being rejected.
            </Text>

            <Text style={styles.inputLabel}>REJECTION REASON</Text>
            <TextInput
              value={rejectionReason}
              onChangeText={setRejectionReason}
              placeholder="Enter a clear reason..."
              placeholderTextColor="#696F76"
              style={styles.reasonInput}
              multiline
              textAlignVertical="top"
              maxLength={500}
            />

            <Text style={styles.characterCount}>
              {rejectionReason.length}/500
            </Text>

            <View style={styles.rejectModalActions}>
              <TouchableOpacity
                style={styles.cancelButton}
                onPress={() => setRejectionApplication(null)}
                disabled={submittingReview}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.confirmRejectButton,
                  submittingReview && { opacity: 0.6 },
                ]}
                onPress={confirmRejection}
                disabled={submittingReview}
              >
                {submittingReview ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.confirmRejectText}>Confirm rejection</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={!!approvalApplication}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {
          if (!submittingReview) setApprovalApplication(null);
        }}
      >
        <View style={styles.approvalOverlay}>
          <View style={styles.approvalModal}>
            <View style={styles.approvalIcon}>
              <Feather name="shield" size={27} color={COLORS.primary} />
              <View style={styles.approvalCheck}>
                <Feather name="check" size={11} color="#111111" />
              </View>
            </View>

            <Text style={styles.approvalEyebrow}>CREATOR VERIFICATION</Text>

            <Text style={styles.approvalTitle}>Approve creator?</Text>

            <Text style={styles.approvalDescription}>
              You are about to approve this application and grant the user
              creator status on EntStream.
            </Text>

            <View style={styles.approvalApplicant}>
              <View style={styles.approvalAvatar}>
                <Text style={styles.approvalAvatarText}>
                  {getInitials(approvalApplication?.full_name || "User")}
                </Text>
              </View>

              <View style={styles.approvalApplicantInfo}>
                <Text style={styles.approvalApplicantName} numberOfLines={1}>
                  {approvalApplication?.full_name || "Creator"}
                </Text>
                <Text style={styles.approvalApplicantPhone}>
                  {approvalApplication?.phone || "No phone provided"}
                </Text>
              </View>

              <View style={styles.approvalPending}>
                <Text style={styles.approvalPendingText}>PENDING</Text>
              </View>
            </View>

            <View style={styles.approvalNotice}>
              <Feather name="info" size={15} color={COLORS.primary} />
              <Text style={styles.approvalNoticeText}>
                This action will mark the creator application as approved.
              </Text>
            </View>

            <View style={styles.approvalActions}>
              <TouchableOpacity
                style={styles.approvalCancelButton}
                onPress={() => setApprovalApplication(null)}
                disabled={submittingReview}
                activeOpacity={0.8}
              >
                <Text style={styles.approvalCancelText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.approvalConfirmButton,
                  submittingReview && { opacity: 0.65 },
                ]}
                onPress={() => {
                  if (approvalApplication) {
                    submitReview(approvalApplication, "approved");
                  }
                }}
                disabled={submittingReview || !approvalApplication}
                activeOpacity={0.85}
              >
                {submittingReview ? (
                  <ActivityIndicator size="small" color="#111111" />
                ) : (
                  <>
                    <Feather name="check" size={16} color="#111111" />
                    <Text style={styles.approvalConfirmText}>
                      Approve creator
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      {submittingReview && (
        <View style={styles.submittingOverlay}>
          <View style={styles.submittingCard}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={styles.submittingText}>Updating application...</Text>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    paddingHorizontal: 21,
    paddingTop: 10,
    paddingBottom: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  eyebrow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginBottom: 8,
  },
  eyebrowLine: {
    width: 17,
    height: 2,
    backgroundColor: COLORS.primary,
    borderRadius: 2,
  },
  eyebrowText: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.5,
    color: COLORS.primary,
  },
  headerTitle: {
    color: COLORS.text,
    fontSize: 27,
    fontWeight: "800",
    letterSpacing: -0.8,
  },
  headerSubtitle: {
    color: COLORS.muted,
    fontSize: 12,
    marginTop: 4,
  },
  refreshButton: {
    width: 43,
    height: 43,
    borderRadius: 14,
    backgroundColor: COLORS.surfaceLight,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingBottom: 35,
  },
  welcomeCard: {
    backgroundColor: "#17130F",
    borderWidth: 1,
    borderColor: "#3B2919",
    borderRadius: 21,
    padding: 19,
    minHeight: 174,
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  welcomeContent: {
    flex: 1,
    zIndex: 2,
  },
  adminLabel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 13,
  },
  adminLabelText: {
    fontSize: 10,
    letterSpacing: 1.3,
    fontWeight: "800",
    color: COLORS.primary,
  },
  welcomeTitle: {
    fontSize: 25,
    lineHeight: 29,
    fontWeight: "800",
    color: COLORS.white,
    letterSpacing: -0.6,
  },
  welcomeDescription: {
    color: "#A69C92",
    fontSize: 11,
    lineHeight: 17,
    marginTop: 9,
    maxWidth: 230,
  },
  welcomeIcon: {
    width: 75,
    height: 75,
    borderRadius: 23,
    borderWidth: 1,
    borderColor: "#5A3B20",
    backgroundColor: "#261B12",
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 8,
    zIndex: 2,
  },
  welcomeGlow: {
    position: "absolute",
    width: 160,
    height: 160,
    borderRadius: 80,
    right: -55,
    top: -65,
    backgroundColor: "#392313",
    opacity: 0.5,
  },
  sectionHeading: {
    marginTop: 26,
    marginBottom: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: "800",
  },
  sectionSubtitle: {
    color: COLORS.muted,
    fontSize: 11,
    marginTop: 4,
  },
  liveIndicator: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.green,
  },
  liveIndicatorText: {
    fontSize: 9,
    letterSpacing: 1,
    fontWeight: "800",
    color: COLORS.muted,
  },
  statsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  statCard: {
    width: "48%",
    flexGrow: 1,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 13,
    minHeight: 119,
  },
  statIcon: {
    width: 31,
    height: 31,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 9,
  },
  statValue: {
    color: COLORS.text,
    fontSize: 23,
    fontWeight: "800",
  },
  statLabel: {
    color: COLORS.muted,
    fontSize: 10,
    marginTop: 3,
  },
  queueCount: {
    backgroundColor: COLORS.primaryDark,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  queueCountText: {
    color: COLORS.primary,
    fontSize: 10,
    fontWeight: "700",
  },
  searchContainer: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 13,
    paddingHorizontal: 13,
    gap: 10,
  },
  searchInput: {
    flex: 1,
    color: COLORS.text,
    fontSize: 12,
    paddingVertical: 12,
  },
  filters: {
    gap: 8,
    paddingTop: 13,
    paddingBottom: 5,
  },
  filterButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 11,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  filterButtonActive: {
    backgroundColor: COLORS.primaryDark,
    borderColor: "#75451F",
  },
  filterText: {
    color: COLORS.muted,
    fontSize: 11,
    fontWeight: "700",
  },
  filterTextActive: {
    color: COLORS.primary,
  },
  filterCount: {
    minWidth: 19,
    height: 19,
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: "#292D32",
    alignItems: "center",
    justifyContent: "center",
  },
  filterCountActive: {
    backgroundColor: "#59371D",
  },
  filterCountText: {
    color: COLORS.muted,
    fontSize: 9,
    fontWeight: "800",
  },
  filterCountTextActive: {
    color: COLORS.primary,
  },
  applicationList: {
    paddingTop: 13,
    gap: 12,
  },
  applicationCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 17,
    padding: 14,
  },
  applicationTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  applicantIdentity: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  avatar: {
    width: 43,
    height: 43,
    borderRadius: 14,
    backgroundColor: "#302114",
    borderWidth: 1,
    borderColor: "#55381F",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: "800",
  },
  applicantInfo: {
    flex: 1,
  },
  applicantName: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: "800",
  },
  applicantPhone: {
    color: COLORS.muted,
    fontSize: 11,
    marginTop: 4,
  },
  statusBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 20,
  },
  pendingBadge: {
    backgroundColor: COLORS.primaryDark,
  },
  approvedBadge: {
    backgroundColor: COLORS.greenDark,
  },
  rejectedBadge: {
    backgroundColor: COLORS.redDark,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusText: {
    fontSize: 9,
    fontWeight: "800",
  },
  applicationMessage: {
    color: "#B5BAC0",
    fontSize: 11,
    lineHeight: 18,
    marginTop: 14,
  },
  noMessage: {
    color: "#727880",
    fontSize: 11,
    fontStyle: "italic",
    marginTop: 14,
  },
  applicationFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    marginTop: 13,
    paddingTop: 12,
  },
  dateInfo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  dateText: {
    color: COLORS.muted,
    fontSize: 10,
  },
  viewDetails: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  viewDetailsText: {
    color: COLORS.primary,
    fontSize: 10,
    fontWeight: "700",
  },
  cardActions: {
    flexDirection: "row",
    gap: 9,
    marginTop: 14,
  },
  rejectButton: {
    flex: 0.8,
    minHeight: 43,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: "#603034",
    backgroundColor: COLORS.redDark,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 6,
  },
  rejectButtonText: {
    color: COLORS.red,
    fontSize: 11,
    fontWeight: "800",
  },
  approveButton: {
    flex: 1.3,
    minHeight: 43,
    borderRadius: 11,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 7,
  },
  approveButtonText: {
    color: "#111111",
    fontSize: 11,
    fontWeight: "900",
  },
  rejectionNote: {
    marginTop: 13,
    padding: 11,
    borderRadius: 10,
    backgroundColor: COLORS.redDark,
  },
  rejectionNoteLabel: {
    color: COLORS.red,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1,
    marginBottom: 5,
  },
  rejectionNoteText: {
    color: "#E5B7B7",
    fontSize: 11,
    lineHeight: 17,
  },
  loadingContainer: {
    minHeight: 180,
    alignItems: "center",
    justifyContent: "center",
    gap: 13,
  },
  loadingText: {
    color: COLORS.muted,
    fontSize: 12,
  },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 27,
    alignItems: "center",
    marginTop: 14,
  },
  errorCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: "#633035",
    padding: 24,
    alignItems: "center",
    marginTop: 14,
  },
  emptyIcon: {
    width: 55,
    height: 55,
    borderRadius: 18,
    backgroundColor: COLORS.primaryDark,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  emptyTitle: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: "800",
  },
  emptyDescription: {
    color: COLORS.muted,
    fontSize: 11,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 7,
  },
  retryButton: {
    backgroundColor: COLORS.primary,
    borderRadius: 10,
    paddingHorizontal: 17,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginTop: 17,
  },
  retryButtonText: {
    color: "#111111",
    fontSize: 11,
    fontWeight: "800",
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingTop: 25,
    paddingBottom: 10,
  },
  footerText: {
    color: COLORS.muted,
    fontSize: 10,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.78)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    backgroundColor: COLORS.background,
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 35,
    maxHeight: "88%",
  },
  modalHandle: {
    width: 39,
    height: 4,
    borderRadius: 3,
    backgroundColor: "#555B62",
    alignSelf: "center",
    marginBottom: 18,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 20,
  },
  modalTitle: {
    color: COLORS.text,
    fontSize: 19,
    fontWeight: "800",
  },
  modalClose: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceLight,
    alignItems: "center",
    justifyContent: "center",
  },
  detailIdentity: {
    alignItems: "center",
    paddingVertical: 12,
  },
  detailAvatar: {
    width: 69,
    height: 69,
    borderRadius: 23,
    backgroundColor: "#302114",
    borderWidth: 1,
    borderColor: "#684522",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  detailAvatarText: {
    color: COLORS.primary,
    fontSize: 23,
    fontWeight: "900",
  },
  detailName: {
    color: COLORS.text,
    fontSize: 19,
    fontWeight: "800",
  },
  detailPhone: {
    color: COLORS.muted,
    fontSize: 12,
    marginTop: 5,
    marginBottom: 12,
  },
  detailSectionLabel: {
    color: COLORS.primary,
    fontSize: 10,
    letterSpacing: 1.2,
    fontWeight: "800",
    marginTop: 20,
    marginBottom: 9,
  },
  detailMessageBox: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 13,
    padding: 14,
  },
  detailMessage: {
    color: "#C8CDD2",
    fontSize: 12,
    lineHeight: 20,
  },
  detailInfoBox: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 13,
    padding: 14,
  },
  detailInfoLabel: {
    color: COLORS.muted,
    fontSize: 10,
    marginBottom: 5,
  },
  detailInfoValue: {
    color: COLORS.text,
    fontSize: 12,
    marginBottom: 10,
  },
  detailDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: 9,
  },
  modalActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 20,
    marginBottom: 15,
  },
  approvalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.82)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 22,
  },
  approvalModal: {
    width: "100%",
    maxWidth: 430,
    backgroundColor: COLORS.surface,
    borderRadius: 23,
    borderWidth: 1,
    borderColor: "#34302A",
    padding: 21,
  },
  approvalIcon: {
    width: 57,
    height: 57,
    borderRadius: 18,
    backgroundColor: COLORS.primaryDark,
    borderWidth: 1,
    borderColor: "#60401F",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 19,
    position: "relative",
  },
  approvalCheck: {
    position: "absolute",
    right: -5,
    bottom: -4,
    width: 21,
    height: 21,
    borderRadius: 11,
    backgroundColor: COLORS.primary,
    borderWidth: 2,
    borderColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  approvalEyebrow: {
    color: COLORS.primary,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.5,
    marginBottom: 8,
  },
  approvalTitle: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: "900",
    letterSpacing: -0.5,
  },
  approvalDescription: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 19,
    marginTop: 8,
  },
  approvalApplicant: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 12,
    marginTop: 20,
    gap: 10,
  },
  approvalAvatar: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: "#302114",
    borderWidth: 1,
    borderColor: "#55381F",
    alignItems: "center",
    justifyContent: "center",
  },
  approvalAvatarText: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: "900",
  },
  approvalApplicantInfo: {
    flex: 1,
  },
  approvalApplicantName: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: "800",
  },
  approvalApplicantPhone: {
    color: COLORS.muted,
    fontSize: 10,
    marginTop: 4,
  },
  approvalPending: {
    backgroundColor: COLORS.primaryDark,
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  approvalPendingText: {
    color: COLORS.primary,
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  approvalNotice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
    backgroundColor: "#211A13",
    borderWidth: 1,
    borderColor: "#46321F",
    borderRadius: 11,
    padding: 11,
    marginTop: 13,
  },
  approvalNoticeText: {
    flex: 1,
    color: "#C9B9A8",
    fontSize: 10,
    lineHeight: 16,
  },
  approvalActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 21,
  },
  approvalCancelButton: {
    flex: 0.8,
    minHeight: 47,
    borderRadius: 12,
    backgroundColor: "#25292E",
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  approvalCancelText: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: "800",
  },
  approvalConfirmButton: {
    flex: 1.35,
    minHeight: 47,
    borderRadius: 12,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  approvalConfirmText: {
    color: "#111111",
    fontSize: 11,
    fontWeight: "900",
  },  rejectModal: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 22,
    padding: 21,
    margin: 20,
  },
  rejectModalIcon: {
    width: 47,
    height: 47,
    borderRadius: 15,
    backgroundColor: COLORS.redDark,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 15,
  },
  rejectModalTitle: {
    color: COLORS.text,
    fontSize: 19,
    fontWeight: "800",
  },
  rejectModalDescription: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 6,
    marginBottom: 20,
  },
  inputLabel: {
    color: COLORS.primary,
    fontSize: 10,
    letterSpacing: 1,
    fontWeight: "800",
    marginBottom: 9,
  },
  reasonInput: {
    minHeight: 110,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 13,
    color: COLORS.text,
    fontSize: 12,
  },
  characterCount: {
    color: COLORS.muted,
    textAlign: "right",
    fontSize: 10,
    marginTop: 6,
  },
  rejectModalActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 18,
  },
  cancelButton: {
    flex: 1,
    minHeight: 45,
    borderRadius: 11,
    backgroundColor: "#25292E",
    alignItems: "center",
    justifyContent: "center",
  },
  cancelButtonText: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: "700",
  },
  confirmRejectButton: {
    flex: 1.5,
    minHeight: 45,
    borderRadius: 11,
    backgroundColor: "#A83D42",
    alignItems: "center",
    justifyContent: "center",
  },
  confirmRejectText: {
    color: COLORS.white,
    fontSize: 11,
    fontWeight: "800",
  },
  submittingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  submittingCard: {
    backgroundColor: COLORS.surfaceLight,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 22,
    alignItems: "center",
    gap: 12,
  },
  submittingText: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: "700",
  },
});


