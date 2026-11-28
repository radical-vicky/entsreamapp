import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { supabase } from "../lib/supabase";

const C = {
  bg: "#08090B",
  panel: "#111317",
  panel2: "#191C22",
  border: "#292D36",
  orange: "#FF9626",
  white: "#FFFFFF",
  muted: "#9298A3",
  green: "#35C98A",
  red: "#EF705F",
  yellow: "#E9B34C",
};

type Status = "pending" | "approved" | "rejected";

type Application = {
  user_id: string;
  full_name: string;
  phone: string;
  message: string | null;
  status: Status;
  rejection_reason: string | null;
  submitted_at: string;
  reviewed_at: string | null;
};

type Filter = "all" | Status;

export default function AdminVerificationsScreen() {
  const router = useRouter();

  const [applications, setApplications] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [workingId, setWorkingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("pending");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Application | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");

  const loadApplications = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError || !user) {
        router.replace("/welcome");
        return;
      }

      if (user.app_metadata?.entstream_admin !== true) {
        Alert.alert(
          "Access denied",
          "Your account does not have administrator privileges.",
          [{ text: "OK", onPress: () => router.replace("/") }]
        );
        return;
      }

      const { data, error } = await supabase.functions.invoke(
        "admin-verifications",
        { body: { action: "list" } }
      );

      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      setApplications(data?.applications ?? []);
    } catch (error: any) {
      Alert.alert(
        "Unable to load applications",
        error?.message ?? "Please try again."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [router]);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  const counts = useMemo(() => ({
    all: applications.length,
    pending: applications.filter((item) => item.status === "pending").length,
    approved: applications.filter((item) => item.status === "approved").length,
    rejected: applications.filter((item) => item.status === "rejected").length,
  }), [applications]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();

    return applications.filter((item) => {
      const matchesStatus = filter === "all" || item.status === filter;
      const matchesSearch =
        !query ||
        item.full_name.toLowerCase().includes(query) ||
        item.phone.toLowerCase().includes(query) ||
        item.user_id.toLowerCase().includes(query);

      return matchesStatus && matchesSearch;
    });
  }, [applications, filter, search]);

  const reviewApplication = async (
    application: Application,
    status: "approved" | "rejected",
    reason = ""
  ) => {
    if (workingId) return;

    if (status === "rejected" && reason.trim().length < 5) {
      Alert.alert(
        "Reason required",
        "Enter a rejection reason of at least five characters."
      );
      return;
    }

    setWorkingId(application.user_id);

    try {
      const { data, error } = await supabase.functions.invoke(
        "admin-verifications",
        {
          body: {
            action: "review",
            userId: application.user_id,
            status,
            reason: reason.trim(),
          },
        }
      );

      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      setSelected(null);
      setRejectionReason("");

      await loadApplications(true);

      Alert.alert(
        status === "approved" ? "Creator approved" : "Application rejected",
        status === "approved"
          ? `${application.full_name} is now an approved creator.`
          : `${application.full_name}'s application has been rejected.`
      );
    } catch (error: any) {
      Alert.alert(
        "Review failed",
        error?.message ?? "The application could not be updated."
      );
    } finally {
      setWorkingId(null);
    }
  };

  const statusColor = (status: Status) => {
    if (status === "approved") return C.green;
    if (status === "rejected") return C.red;
    return C.yellow;
  };

  const formatDate = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Unknown date";
    return date.toLocaleString();
  };

  const renderApplication = ({ item }: { item: Application }) => {
    const color = statusColor(item.status);
    const isWorking = workingId === item.user_id;

    return (
      <TouchableOpacity
        style={styles.applicationCard}
        activeOpacity={0.85}
        onPress={() => {
          setSelected(item);
          setRejectionReason("");
        }}
      >
        <View style={styles.cardTop}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {(item.full_name || "U").trim().charAt(0).toUpperCase()}
            </Text>
          </View>

          <View style={styles.applicantInfo}>
            <Text style={styles.applicantName} numberOfLines={1}>
              {item.full_name}
            </Text>
            <Text style={styles.phone}>{item.phone}</Text>
          </View>

          <View
            style={[
              styles.statusPill,
              { backgroundColor: `${color}18` },
            ]}
          >
            <View style={[styles.statusDot, { backgroundColor: color }]} />
            <Text style={[styles.statusText, { color }]}>
              {item.status.toUpperCase()}
            </Text>
          </View>
        </View>

        <Text style={styles.submitted}>
          Submitted {formatDate(item.submitted_at)}
        </Text>

        {item.message ? (
          <Text style={styles.messagePreview} numberOfLines={2}>
            {item.message}
          </Text>
        ) : (
          <Text style={styles.noMessage}>No additional message provided</Text>
        )}

        <View style={styles.cardBottom}>
          <Text style={styles.viewDetails}>View application details</Text>
          {isWorking ? (
            <ActivityIndicator color={C.orange} size="small" />
          ) : (
            <Feather name="chevron-right" color={C.muted} size={17} />
          )}
        </View>
      </TouchableOpacity>
    );
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.loadingScreen}>
        <ActivityIndicator size="large" color={C.orange} />
        <Text style={styles.loadingText}>Loading applications...</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => router.back()}
        >
          <Feather name="arrow-left" color={C.white} size={21} />
        </TouchableOpacity>

        <View style={styles.headerInfo}>
          <Text style={styles.headerTitle}>Creator applications</Text>
          <Text style={styles.headerSubtitle}>EntStream administration</Text>
        </View>

        <TouchableOpacity
          style={styles.refreshButton}
          onPress={() => loadApplications(true)}
          disabled={refreshing}
        >
          <Feather name="refresh-cw" color={C.orange} size={18} />
        </TouchableOpacity>
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.user_id}
        renderItem={renderApplication}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadApplications(true)}
            tintColor={C.orange}
            colors={[C.orange]}
          />
        }
        ListHeaderComponent={
          <View>
            <View style={styles.overview}>
              <Text style={styles.overviewTitle}>Verification overview</Text>
              <Text style={styles.overviewSubtitle}>
                Review and manage creator applications.
              </Text>

              <View style={styles.statsRow}>
                <Stat label="TOTAL" value={counts.all} color={C.white} />
                <Stat label="PENDING" value={counts.pending} color={C.yellow} />
                <Stat label="APPROVED" value={counts.approved} color={C.green} />
                <Stat label="REJECTED" value={counts.rejected} color={C.red} />
              </View>
            </View>

            <View style={styles.searchBox}>
              <Feather name="search" size={17} color={C.muted} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search name, phone or user ID"
                placeholderTextColor="#686E78"
                style={styles.searchInput}
              />
              {search.length > 0 && (
                <TouchableOpacity onPress={() => setSearch("")}>
                  <Feather name="x-circle" size={17} color={C.muted} />
                </TouchableOpacity>
              )}
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filters}
            >
              {(["pending", "all", "approved", "rejected"] as Filter[]).map(
                (value) => (
                  <TouchableOpacity
                    key={value}
                    style={[
                      styles.filterButton,
                      filter === value && styles.filterButtonActive,
                    ]}
                    onPress={() => setFilter(value)}
                  >
                    <Text
                      style={[
                        styles.filterText,
                        filter === value && styles.filterTextActive,
                      ]}
                    >
                      {value.charAt(0).toUpperCase() + value.slice(1)}
                    </Text>
                    <Text
                      style={[
                        styles.filterCount,
                        filter === value && styles.filterTextActive,
                      ]}
                    >
                      {counts[value]}
                    </Text>
                  </TouchableOpacity>
                )
              )}
            </ScrollView>

            <View style={styles.sectionHeading}>
              <Text style={styles.sectionTitle}>
                {filter === "all"
                  ? "All applications"
                  : `${filter.charAt(0).toUpperCase()}${filter.slice(1)} applications`}
              </Text>
              <Text style={styles.resultCount}>{filtered.length} results</Text>
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Feather name="inbox" size={34} color={C.muted} />
            <Text style={styles.emptyTitle}>No applications found</Text>
            <Text style={styles.emptyText}>
              Applications matching your current filter will appear here.
            </Text>
          </View>
        }
      />

      {selected && (
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Application details</Text>
              <TouchableOpacity
                style={styles.closeButton}
                onPress={() => setSelected(null)}
              >
                <Feather name="x" color={C.white} size={20} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.modalScroll}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={styles.detailLabel}>FULL LEGAL NAME</Text>
              <Text style={styles.detailValue}>{selected.full_name}</Text>

              <Text style={styles.detailLabel}>PHONE NUMBER</Text>
              <Text style={styles.detailValue}>{selected.phone}</Text>

              <Text style={styles.detailLabel}>USER ID</Text>
              <Text selectable style={styles.userId}>
                {selected.user_id}
              </Text>

              <Text style={styles.detailLabel}>APPLICATION MESSAGE</Text>
              <Text style={styles.detailMessage}>
                {selected.message || "No additional message provided."}
              </Text>

              <Text style={styles.detailLabel}>SUBMITTED</Text>
              <Text style={styles.detailValue}>
                {formatDate(selected.submitted_at)}
              </Text>

              {selected.reviewed_at ? (
                <>
                  <Text style={styles.detailLabel}>LAST REVIEWED</Text>
                  <Text style={styles.detailValue}>
                    {formatDate(selected.reviewed_at)}
                  </Text>
                </>
              ) : null}

              {selected.rejection_reason ? (
                <>
                  <Text style={styles.detailLabel}>PREVIOUS REVIEW FEEDBACK</Text>
                  <Text style={styles.detailMessage}>
                    {selected.rejection_reason}
                  </Text>
                </>
              ) : null}

              {selected.status !== "approved" && (
                <>
                  <Text style={styles.detailLabel}>
                    REJECTION REASON (REQUIRED WHEN REJECTING)
                  </Text>
                  <TextInput
                    value={rejectionReason}
                    onChangeText={setRejectionReason}
                    placeholder="Explain why this application is not approved..."
                    placeholderTextColor="#686E78"
                    multiline
                    textAlignVertical="top"
                    maxLength={1000}
                    style={styles.reasonInput}
                  />

                  <TouchableOpacity
                    style={styles.approveButton}
                    disabled={!!workingId}
                    onPress={() => {
                      Alert.alert(
                        "Approve creator?",
                        `Approve ${selected.full_name} as an EntStream creator?`,
                        [
                          { text: "Cancel", style: "cancel" },
                          {
                            text: "Approve",
                            onPress: () =>
                              reviewApplication(selected, "approved"),
                          },
                        ]
                      );
                    }}
                  >
                    {workingId === selected.user_id ? (
                      <ActivityIndicator color="#111111" />
                    ) : (
                      <>
                        <Feather name="check-circle" size={17} color="#111111" />
                        <Text style={styles.actionButtonText}>
                          Approve creator
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.rejectButton}
                    disabled={!!workingId}
                    onPress={() =>
                      reviewApplication(
                        selected,
                        "rejected",
                        rejectionReason
                      )
                    }
                  >
                    <Feather name="x-circle" size={17} color={C.white} />
                    <Text style={styles.rejectButtonText}>
                      Reject application
                    </Text>
                  </TouchableOpacity>
                </>
              )}

              {selected.status === "approved" && (
                <View style={styles.approvedNotice}>
                  <Feather name="check-circle" color={C.green} size={19} />
                  <Text style={styles.approvedNoticeText}>
                    This creator is already approved.
                  </Text>
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

function Stat({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: string;
}) {
  return (
    <View style={styles.stat}>
      <Text style={[styles.statValue, { color }]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  loadingScreen: {
    flex: 1,
    backgroundColor: C.bg,
    justifyContent: "center",
    alignItems: "center",
  },
  loadingText: { color: C.muted, marginTop: 12, fontSize: 12 },

  header: {
    minHeight: 65,
    paddingHorizontal: 17,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    gap: 12,
  },
  backButton: {
    width: 39,
    height: 39,
    borderRadius: 12,
    backgroundColor: C.panel2,
    alignItems: "center",
    justifyContent: "center",
  },
  headerInfo: { flex: 1 },
  headerTitle: { color: C.white, fontSize: 16, fontWeight: "900" },
  headerSubtitle: { color: C.muted, fontSize: 10, marginTop: 3 },
  refreshButton: {
    width: 39,
    height: 39,
    borderRadius: 12,
    backgroundColor: C.panel2,
    alignItems: "center",
    justifyContent: "center",
  },

  listContent: { padding: 16, paddingBottom: 35 },
  overview: {
    padding: 17,
    borderRadius: 17,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
  },
  overviewTitle: { color: C.white, fontSize: 16, fontWeight: "900" },
  overviewSubtitle: { color: C.muted, fontSize: 11, marginTop: 5 },
  statsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 21,
  },
  stat: { flex: 1 },
  statValue: { fontSize: 23, fontWeight: "900" },
  statLabel: {
    color: C.muted,
    fontSize: 8,
    fontWeight: "800",
    letterSpacing: 0.5,
    marginTop: 4,
  },

  searchBox: {
    height: 47,
    backgroundColor: C.panel,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.border,
    marginTop: 15,
    paddingHorizontal: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  searchInput: { flex: 1, color: C.white, fontSize: 12 },

  filters: { gap: 8, paddingVertical: 15 },
  filterButton: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.border,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  filterButtonActive: {
    backgroundColor: "#352313",
    borderColor: "#87501F",
  },
  filterText: { color: C.muted, fontSize: 11, fontWeight: "700" },
  filterTextActive: { color: C.orange },
  filterCount: { color: "#737984", fontSize: 10, fontWeight: "800" },

  sectionHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 11,
  },
  sectionTitle: { color: C.white, fontSize: 14, fontWeight: "900" },
  resultCount: { color: C.muted, fontSize: 10 },

  applicationCard: {
    backgroundColor: C.panel,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: C.border,
    padding: 14,
    marginBottom: 11,
  },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 11 },
  avatar: {
    width: 43,
    height: 43,
    borderRadius: 14,
    backgroundColor: "#332313",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: C.orange, fontSize: 18, fontWeight: "900" },
  applicantInfo: { flex: 1 },
  applicantName: { color: C.white, fontSize: 13, fontWeight: "800" },
  phone: { color: C.muted, fontSize: 11, marginTop: 4 },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 8, fontWeight: "900" },
  submitted: { color: C.muted, fontSize: 10, marginTop: 13 },
  messagePreview: {
    color: "#C7CBD2",
    fontSize: 11,
    lineHeight: 17,
    marginTop: 10,
  },
  noMessage: { color: "#686F79", fontSize: 10, marginTop: 10 },
  cardBottom: {
    borderTopWidth: 1,
    borderTopColor: C.border,
    marginTop: 13,
    paddingTop: 11,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  viewDetails: { color: C.orange, fontSize: 11, fontWeight: "800" },

  emptyState: {
    alignItems: "center",
    paddingHorizontal: 25,
    paddingVertical: 45,
  },
  emptyTitle: {
    color: C.white,
    fontSize: 15,
    fontWeight: "800",
    marginTop: 13,
  },
  emptyText: {
    color: C.muted,
    fontSize: 11,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 7,
  },

  modalOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.82)",
    justifyContent: "center",
    padding: 15,
  },
  modalCard: {
    maxHeight: "88%",
    backgroundColor: C.panel,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: C.border,
    padding: 17,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 13,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  modalTitle: { color: C.white, fontSize: 16, fontWeight: "900" },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: C.panel2,
    alignItems: "center",
    justifyContent: "center",
  },
  modalScroll: { marginTop: 12 },
  detailLabel: {
    color: C.muted,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.8,
    marginTop: 15,
    marginBottom: 6,
  },
  detailValue: { color: C.white, fontSize: 13, fontWeight: "600" },
  userId: { color: C.orange, fontSize: 10 },
  detailMessage: {
    color: "#C8CDD5",
    fontSize: 12,
    lineHeight: 19,
  },
  reasonInput: {
    minHeight: 85,
    backgroundColor: C.panel2,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 11,
    padding: 12,
    color: C.white,
    fontSize: 12,
    lineHeight: 18,
  },
  approveButton: {
    minHeight: 47,
    backgroundColor: C.orange,
    borderRadius: 11,
    marginTop: 17,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
  },
  actionButtonText: { color: "#111111", fontSize: 12, fontWeight: "900" },
  rejectButton: {
    minHeight: 46,
    backgroundColor: "#30201D",
    borderWidth: 1,
    borderColor: "#654039",
    borderRadius: 11,
    marginTop: 9,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
  },
  rejectButtonText: { color: C.white, fontSize: 12, fontWeight: "800" },
  approvedNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: "#14271F",
    borderRadius: 11,
    padding: 13,
    marginTop: 17,
  },
  approvedNoticeText: { color: C.green, fontSize: 11, fontWeight: "700" },
});
