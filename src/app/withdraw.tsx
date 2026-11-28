import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator, Alert, ScrollView, StatusBar, StyleSheet,
  Text, TextInput, TouchableOpacity, View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { supabase } from "../lib/supabase";

const C = {
  bg: "#08090B", panel: "#121316", border: "#292A2F",
  text: "#F5F5F5", muted: "#92939A", orange: "#FF9626",
  green: "#35C98A", red: "#FF6B55",
};

type RequestRow = {
  id: string;
  amount: number;
  payout_method: string;
  status: string;
  requested_at: string;
  admin_note: string | null;
};

const money = (value: number) =>
  `KSh ${Number(value || 0).toLocaleString("en-KE", { maximumFractionDigits: 2 })}`;

export default function WithdrawScreen() {
  const router = useRouter();
  const [balance, setBalance] = useState(0);
  const [reserved, setReserved] = useState(0);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [amount, setAmount] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Please sign in again.");

      const [walletResult, requestResult] = await Promise.all([
        supabase.from("creator_wallets").select("balance").eq("creator_id", auth.user.id).maybeSingle(),
        supabase.from("creator_withdrawal_requests")
          .select("id,amount,payout_method,status,requested_at,admin_note")
          .eq("creator_id", auth.user.id)
          .order("requested_at", { ascending: false })
          .limit(50),
      ]);

      if (walletResult.error) throw walletResult.error;
      if (requestResult.error) throw requestResult.error;

      const rows = (requestResult.data ?? []) as RequestRow[];
      setBalance(Number(walletResult.data?.balance ?? 0));
      setRequests(rows);
      setReserved(rows.filter((r) => r.status === "pending").reduce((sum, r) => sum + Number(r.amount), 0));
    } catch (e: any) {
      setError(e?.message ?? "Unable to load your withdrawal details.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const available = Math.max(0, balance - reserved);

  const submit = async () => {
    const value = Number(amount.replace(/,/g, "").trim());
    const account = phone.trim();

    if (!Number.isFinite(value) || value <= 0) {
      Alert.alert("Invalid amount", "Enter a valid withdrawal amount.");
      return;
    }
    if (value > available) {
      Alert.alert("Insufficient balance", `Your available balance is ${money(available)}.`);
      return;
    }
    if (account.length < 5) {
      Alert.alert("M-Pesa number required", "Enter the number that should receive your payout.");
      return;
    }

    setSubmitting(true);
    try {
      const { error: rpcError } = await supabase.rpc("request_creator_withdrawal", {
        requested_amount: value,
        requested_method: "M-Pesa",
        requested_account: account,
      });
      if (rpcError) throw rpcError;

      setAmount("");
      Alert.alert("Request submitted", "Your withdrawal request is awaiting administrator review.");
      await load();
    } catch (e: any) {
      Alert.alert("Request failed", e?.message ?? "Unable to submit your request.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={s.safe} edges={["top", "bottom"]}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <TouchableOpacity style={s.back} onPress={() => router.back()}>
          <Feather name="arrow-left" size={20} color={C.text} />
          <Text style={s.backText}>Back</Text>
        </TouchableOpacity>

        <Text style={s.eyebrow}>CREATOR WALLET</Text>
        <Text style={s.heading}>Withdraw funds</Text>
        <Text style={s.subtitle}>Request a payout from your earned balance.</Text>

        <View style={s.balanceCard}>
          <Text style={s.balanceLabel}>AVAILABLE TO WITHDRAW</Text>
          <Text style={s.balance}>{money(available)}</Text>
          <View style={s.balanceDivider} />
          <View style={s.balanceRow}>
            <Text style={s.balanceSmall}>Wallet balance</Text>
            <Text style={s.balanceSmall}>{money(balance)}</Text>
          </View>
          <View style={s.balanceRow}>
            <Text style={s.balanceSmall}>Pending requests</Text>
            <Text style={s.balanceSmall}>{money(reserved)}</Text>
          </View>
        </View>

        <Text style={s.section}>NEW WITHDRAWAL</Text>
        <View style={s.card}>
          <Text style={s.label}>PAYOUT METHOD</Text>
          <View style={s.method}>
            <Feather name="smartphone" size={19} color={C.orange} />
            <Text style={s.methodText}>M-Pesa</Text>
            <Text style={s.methodTag}>KENYA</Text>
          </View>

          <Text style={s.label}>AMOUNT (KES)</Text>
          <TextInput
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            placeholder="e.g. 1000"
            placeholderTextColor="#666870"
            style={s.input}
          />

          <Text style={s.label}>M-PESA PHONE NUMBER</Text>
          <TextInput
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            placeholder="07XXXXXXXX or 2547XXXXXXXX"
            placeholderTextColor="#666870"
            style={s.input}
          />

          <TouchableOpacity
            style={[s.submit, (submitting || loading || available <= 0) && { opacity: 0.5 }]}
            onPress={submit}
            disabled={submitting || loading || available <= 0}
          >
            {submitting ? <ActivityIndicator color="#17100A" /> : (
              <>
                <Text style={s.submitText}>Submit withdrawal request</Text>
                <Feather name="arrow-up-right" size={18} color="#17100A" />
              </>
            )}
          </TouchableOpacity>
          <Text style={s.disclaimer}>
            Requests are reviewed by EntStream administrators. Submitting a request does not send an instant payment.
          </Text>
        </View>

        <View style={s.historyHeader}>
          <Text style={s.section}>WITHDRAWAL HISTORY</Text>
          <TouchableOpacity onPress={load}><Feather name="refresh-cw" size={16} color={C.orange} /></TouchableOpacity>
        </View>

        {loading ? <ActivityIndicator color={C.orange} style={{ margin: 20 }} /> : null}
        {!!error && <Text style={s.error}>{error}</Text>}
        {!loading && requests.length === 0 && (
          <Text style={s.empty}>Your withdrawal requests will appear here.</Text>
        )}

        {requests.map((item) => (
          <View key={item.id} style={s.request}>
            <View style={{ flex: 1 }}>
              <Text style={s.requestAmount}>{money(Number(item.amount))}</Text>
              <Text style={s.requestDate}>{new Date(item.requested_at).toLocaleString()}</Text>
              {!!item.admin_note && <Text style={s.note}>{item.admin_note}</Text>}
            </View>
            <View style={[
              s.status,
              item.status === "paid" ? s.paid : item.status === "rejected" ? s.rejected : s.pending,
            ]}>
              <Text style={s.statusText}>{item.status.toUpperCase()}</Text>
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  content: { padding: 20, paddingBottom: 45 },
  back: { flexDirection: "row", alignItems: "center", gap: 9, marginBottom: 26 },
  backText: { color: C.text, fontSize: 13, fontWeight: "700" },
  eyebrow: { color: C.orange, fontSize: 10, fontWeight: "900", letterSpacing: 1.7 },
  heading: { color: C.text, fontSize: 29, fontWeight: "900", marginTop: 7 },
  subtitle: { color: C.muted, fontSize: 13, marginTop: 6, marginBottom: 22 },
  balanceCard: { backgroundColor: "#1B140F", borderWidth: 1, borderColor: "#57371F", borderRadius: 19, padding: 20, marginBottom: 27 },
  balanceLabel: { color: "#C7A17D", fontSize: 10, fontWeight: "900", letterSpacing: 1.3 },
  balance: { color: C.text, fontSize: 32, fontWeight: "900", marginTop: 8, marginBottom: 18 },
  balanceDivider: { height: 1, backgroundColor: "#49301E", marginBottom: 12 },
  balanceRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 7 },
  balanceSmall: { color: "#C5B6A8", fontSize: 12 },
  section: { color: C.muted, fontSize: 10, fontWeight: "900", letterSpacing: 1.4, marginBottom: 12 },
  card: { backgroundColor: C.panel, borderWidth: 1, borderColor: C.border, borderRadius: 17, padding: 16, marginBottom: 27 },
  label: { color: C.muted, fontSize: 10, fontWeight: "800", marginTop: 12, marginBottom: 9 },
  method: { flexDirection: "row", alignItems: "center", gap: 10, padding: 13, backgroundColor: C.bg, borderRadius: 12 },
  methodText: { color: C.text, fontSize: 14, fontWeight: "800", flex: 1 },
  methodTag: { color: C.orange, fontSize: 9, fontWeight: "900" },
  input: { backgroundColor: C.bg, borderWidth: 1, borderColor: C.border, color: C.text, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 13, fontSize: 14 },
  submit: { backgroundColor: C.orange, minHeight: 49, borderRadius: 13, marginTop: 20, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  submitText: { color: "#17100A", fontSize: 13, fontWeight: "900" },
  disclaimer: { color: C.muted, fontSize: 10, lineHeight: 16, marginTop: 12 },
  historyHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  request: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.panel, borderWidth: 1, borderColor: C.border, borderRadius: 14, padding: 14, marginBottom: 9 },
  requestAmount: { color: C.text, fontSize: 15, fontWeight: "900" },
  requestDate: { color: C.muted, fontSize: 10, marginTop: 5 },
  note: { color: C.muted, fontSize: 10, marginTop: 5 },
  status: { borderRadius: 20, paddingHorizontal: 9, paddingVertical: 6 },
  paid: { backgroundColor: "#10251D" },
  rejected: { backgroundColor: "#2B1714" },
  pending: { backgroundColor: "#2B2115" },
  statusText: { color: C.text, fontSize: 9, fontWeight: "900" },
  empty: { color: C.muted, fontSize: 12, paddingVertical: 18 },
  error: { color: C.red, fontSize: 12, marginBottom: 12 },
});
