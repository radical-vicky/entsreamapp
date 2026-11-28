import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { supabase } from "../lib/supabase";

const C = {
  bg: "#08090B",
  panel: "#121316",
  border: "#292A2F",
  text: "#F5F5F5",
  muted: "#92939A",
  orange: "#FF9626",
  green: "#35C98A",
  red: "#FF6B55",
};

type Withdrawal = {
  id: string;
  creator_id: string;
  amount: number;
  currency: string;
  payout_method: string;
  payout_account: string;
  status: string;
  admin_note: string | null;
  requested_at: string;
};

type Decision = "paid" | "rejected";

const money = (value: number) =>
  `KSh ${Number(value || 0).toLocaleString("en-KE", {
    maximumFractionDigits: 2,
  })}`;

export default function AdminWithdrawalsScreen() {
  const router = useRouter();

  const [rows, setRows] = useState<Withdrawal[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("pending");

  const [selected, setSelected] = useState<Withdrawal | null>(null);
  const [decision, setDecision] = useState<Decision>("paid");
  const [note, setNote] = useState("");
  const [modalVisible, setModalVisible] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const { data, error: invokeError } =
        await supabase.functions.invoke("admin-withdrawals", {
          body: { action: "list" },
        });

      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);

      setRows(data?.requests ?? []);
    } catch (e: any) {
      setError(e?.message ?? "Unable to load withdrawal requests.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openReview = (item: Withdrawal, action: Decision) => {
    setSelected(item);
    setDecision(action);
    setNote("");
    setModalVisible(true);
  };

  const closeReview = () => {
    if (busy) return;
    setModalVisible(false);
    setSelected(null);
    setNote("");
  };

  const confirmReview = async () => {
    if (!selected) return;

    if (decision === "rejected" && !note.trim()) {
      setError("A rejection reason is required.");
      return;
    }

    setBusy(selected.id);
    setError("");

    try {
      const { data, error: invokeError } =
        await supabase.functions.invoke("admin-withdrawals", {
          body: {
            action: "review",
            requestId: selected.id,
            decision,
            note: note.trim() || null,
          },
        });

      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);

      setModalVisible(false);
      setSelected(null);
      setNote("");

      await load();
    } catch (e: any) {
      setError(e?.message ?? "The request could not be processed.");
    } finally {
      setBusy("");
    }
  };

  const visible = rows.filter(
    (item) => filter === "all" || item.status === filter
  );

  const pending = rows.filter((item) => item.status === "pending");
  const pendingTotal = pending.reduce(
    (sum, item) => sum + Number(item.amount),
    0
  );

  return (
    <SafeAreaView style={s.safe} edges={["top", "bottom"]}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      <ScrollView contentContainerStyle={s.content}>
        <TouchableOpacity style={s.back} onPress={() => router.back()}>
          <Feather name="arrow-left" size={20} color={C.text} />
          <Text style={s.backText}>Admin Hub</Text>
        </TouchableOpacity>

        <Text style={s.eyebrow}>FINANCIAL OPERATIONS</Text>
        <Text style={s.heading}>Withdrawals</Text>
        <Text style={s.subtitle}>
          Review creator payout requests.
        </Text>

        <View style={s.summary}>
          <Text style={s.summaryLabel}>PENDING PAYOUT VALUE</Text>
          <Text style={s.summaryValue}>{money(pendingTotal)}</Text>
          <Text style={s.summaryFoot}>
            {pending.length} pending requests in the latest loaded records
          </Text>
        </View>

        <View style={s.filters}>
          {["pending", "paid", "rejected", "all"].map((value) => (
            <TouchableOpacity
              key={value}
              onPress={() => setFilter(value)}
              style={[
                s.filter,
                filter === value && s.filterActive,
              ]}
            >
              <Text
                style={[
                  s.filterText,
                  filter === value && s.filterTextActive,
                ]}
              >
                {value.toUpperCase()}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={s.listHeader}>
          <Text style={s.section}>REQUESTS</Text>
          <TouchableOpacity onPress={load} disabled={loading}>
            <Feather name="refresh-cw" size={17} color={C.orange} />
          </TouchableOpacity>
        </View>

        {!!error && <Text style={s.error}>{error}</Text>}

        {loading && (
          <ActivityIndicator color={C.orange} style={{ margin: 25 }} />
        )}

        {!loading && !error && visible.length === 0 && (
          <Text style={s.empty}>
            No {filter === "all" ? "" : filter + " "}withdrawal requests found.
          </Text>
        )}

        {visible.map((item) => (
          <View key={item.id} style={s.request}>
            <View style={s.requestTop}>
              <Text style={s.amount}>
                {money(Number(item.amount))}
              </Text>

              <Text
                style={[
                  s.status,
                  item.status === "paid"
                    ? s.paid
                    : item.status === "rejected"
                    ? s.rejected
                    : s.pending,
                ]}
              >
                {item.status.toUpperCase()}
              </Text>
            </View>

            <Text style={s.detail}>
              Creator ID: {item.creator_id}
            </Text>
            <Text style={s.detail}>
              Method: {item.payout_method}
            </Text>

            <View style={s.accountRow}>
              <Feather name="smartphone" size={15} color={C.orange} />
              <Text style={s.account}>{item.payout_account}</Text>
            </View>

            <Text style={s.date}>
              Requested {new Date(item.requested_at).toLocaleString()}
            </Text>

            {!!item.admin_note && (
              <Text style={s.note}>Admin note: {item.admin_note}</Text>
            )}

            {item.status === "pending" && (
              <View style={s.actions}>
                <TouchableOpacity
                  style={[s.action, s.rejectButton]}
                  disabled={!!busy}
                  onPress={() => openReview(item, "rejected")}
                >
                  <Text style={s.rejectText}>Reject</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[s.action, s.payButton]}
                  disabled={!!busy}
                  onPress={() => openReview(item, "paid")}
                >
                  {busy === item.id ? (
                    <ActivityIndicator color="#17100A" />
                  ) : (
                    <Text style={s.payText}>Mark paid</Text>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </View>
        ))}

        <Text style={s.footer}>
          Complete the external payout before marking a request paid.
          The server records the decision and updates the creator wallet.
        </Text>
      </ScrollView>

      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={closeReview}
      >
        <View style={s.modalBackdrop}>
          <View style={s.modalCard}>
            <View style={s.modalHeader}>
              <View style={s.modalIcon}>
                <Feather
                  name={decision === "paid" ? "check-circle" : "alert-circle"}
                  size={23}
                  color={decision === "paid" ? C.green : C.red}
                />
              </View>

              <TouchableOpacity onPress={closeReview} disabled={!!busy}>
                <Feather name="x" size={22} color={C.muted} />
              </TouchableOpacity>
            </View>

            <Text style={s.modalTitle}>
              {decision === "paid" ? "Confirm payout" : "Reject withdrawal"}
            </Text>

            <Text style={s.modalDescription}>
              {decision === "paid"
                ? "Confirm only after sending the money to the creator."
                : "Provide a clear reason for rejecting this request."}
            </Text>

            {selected && (
              <View style={s.modalDetails}>
                <View style={s.modalDetailRow}>
                  <Text style={s.modalLabel}>Amount</Text>
                  <Text style={s.modalValue}>
                    {money(Number(selected.amount))}
                  </Text>
                </View>

                <View style={s.modalDetailRow}>
                  <Text style={s.modalLabel}>Payout method</Text>
                  <Text style={s.modalValue}>
                    {selected.payout_method}
                  </Text>
                </View>

                <View style={s.modalDetailRow}>
                  <Text style={s.modalLabel}>Recipient</Text>
                  <Text style={s.modalValue}>
                    {selected.payout_account}
                  </Text>
                </View>
              </View>
            )}

            <Text style={s.inputLabel}>
              {decision === "paid"
                ? "PAYMENT REFERENCE (OPTIONAL)"
                : "REASON FOR REJECTION"}
            </Text>

            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder={
                decision === "paid"
                  ? "Enter M-Pesa transaction code"
                  : "Explain why this request is rejected"
              }
              placeholderTextColor="#696A72"
              style={[s.input, { minHeight: 82 }]}
              multiline
              textAlignVertical="top"
              editable={!busy}
              maxLength={500}
            />

            {decision === "paid" && (
              <Text style={s.warning}>
                This action debits the creator wallet. Do not proceed before
                the payout has actually been sent.
              </Text>
            )}

            <View style={s.modalActions}>
              <TouchableOpacity
                style={s.cancelButton}
                onPress={closeReview}
                disabled={!!busy}
              >
                <Text style={s.cancelText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  s.confirmButton,
                  decision === "rejected" && s.confirmReject,
                  busy && { opacity: 0.6 },
                ]}
                onPress={confirmReview}
                disabled={!!busy}
              >
                {busy ? (
                  <ActivityIndicator color="#17100A" />
                ) : (
                  <Text style={s.confirmText}>
                    {decision === "paid" ? "Confirm paid" : "Confirm rejection"}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  content: { padding: 20, paddingBottom: 45 },
  back: { flexDirection: "row", alignItems: "center", gap: 9, marginBottom: 26 },
  backText: { color: C.text, fontSize: 13, fontWeight: "700" },
  eyebrow: { color: C.orange, fontSize: 10, fontWeight: "900", letterSpacing: 1.6 },
  heading: { color: C.text, fontSize: 29, fontWeight: "900", marginTop: 7 },
  subtitle: { color: C.muted, fontSize: 13, marginTop: 5, marginBottom: 20 },
  summary: { backgroundColor: "#1B140F", borderWidth: 1, borderColor: "#57371F", borderRadius: 17, padding: 18, marginBottom: 20 },
  summaryLabel: { color: "#C7A17D", fontSize: 10, fontWeight: "900", letterSpacing: 1.2 },
  summaryValue: { color: C.text, fontSize: 27, fontWeight: "900", marginTop: 7 },
  summaryFoot: { color: "#C5B6A8", fontSize: 10, marginTop: 6 },
  filters: { flexDirection: "row", gap: 6, marginBottom: 24 },
  filter: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: "center", backgroundColor: C.panel, borderWidth: 1, borderColor: C.border },
  filterActive: { backgroundColor: "#2A1C10", borderColor: "#70451F" },
  filterText: { color: C.muted, fontSize: 8, fontWeight: "900" },
  filterTextActive: { color: C.orange },
  listHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  section: { color: C.muted, fontSize: 10, fontWeight: "900", letterSpacing: 1.3, marginBottom: 12 },
  request: { backgroundColor: C.panel, borderWidth: 1, borderColor: C.border, borderRadius: 16, padding: 15, marginBottom: 11 },
  requestTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  amount: { color: C.text, fontSize: 19, fontWeight: "900" },
  status: { overflow: "hidden", borderRadius: 20, paddingHorizontal: 9, paddingVertical: 5, fontSize: 9, fontWeight: "900", color: C.orange, backgroundColor: "#2B2115" },
  paid: { color: C.green, backgroundColor: "#10251D" },
  rejected: { color: C.red, backgroundColor: "#2B1714" },
  pending: { color: C.orange, backgroundColor: "#2B2115" },
  detail: { color: C.muted, fontSize: 10, marginTop: 5 },
  accountRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 },
  account: { color: C.text, fontSize: 13, fontWeight: "800" },
  date: { color: "#777982", fontSize: 9, marginTop: 8 },
  note: { color: C.muted, fontSize: 10, marginTop: 8 },
  actions: { flexDirection: "row", gap: 9, marginTop: 15 },
  action: { flex: 1, borderRadius: 11, minHeight: 42, alignItems: "center", justifyContent: "center" },
  rejectButton: { borderWidth: 1, borderColor: "#63332C", backgroundColor: "#241613" },
  rejectText: { color: C.red, fontWeight: "900", fontSize: 12 },
  payButton: { backgroundColor: C.orange },
  payText: { color: "#17100A", fontWeight: "900", fontSize: 12 },
  empty: { color: C.muted, fontSize: 12, paddingVertical: 20 },
  error: { color: C.red, fontSize: 12, marginBottom: 15 },
  footer: { color: C.muted, fontSize: 10, lineHeight: 16, marginTop: 13 },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.78)", justifyContent: "center", padding: 20 },
  modalCard: { backgroundColor: "#151619", borderWidth: 1, borderColor: "#34353B", borderRadius: 21, padding: 19 },
  modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  modalIcon: { width: 43, height: 43, borderRadius: 14, backgroundColor: "#24211D", alignItems: "center", justifyContent: "center" },
  modalTitle: { color: C.text, fontSize: 21, fontWeight: "900", marginTop: 15 },
  modalDescription: { color: C.muted, fontSize: 12, lineHeight: 18, marginTop: 7 },
  modalDetails: { backgroundColor: C.bg, borderRadius: 13, padding: 13, marginTop: 17, gap: 12 },
  modalDetailRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  modalLabel: { color: C.muted, fontSize: 11 },
  modalValue: { color: C.text, fontSize: 11, fontWeight: "800", flexShrink: 1, textAlign: "right" },
  inputLabel: { color: C.muted, fontSize: 9, fontWeight: "900", letterSpacing: 1, marginTop: 18, marginBottom: 8 },
  input: { backgroundColor: C.bg, borderWidth: 1, borderColor: C.border, borderRadius: 12, color: C.text, padding: 12, fontSize: 12 },
  warning: { color: "#C6A47F", fontSize: 10, lineHeight: 16, marginTop: 11 },
  modalActions: { flexDirection: "row", gap: 9, marginTop: 20 },
  cancelButton: { flex: 1, minHeight: 46, borderWidth: 1, borderColor: C.border, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  cancelText: { color: C.text, fontSize: 12, fontWeight: "800" },
  confirmButton: { flex: 1.3, minHeight: 46, backgroundColor: C.orange, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  confirmReject: { backgroundColor: C.red },
  confirmText: { color: "#17100A", fontSize: 11, fontWeight: "900" },
});
