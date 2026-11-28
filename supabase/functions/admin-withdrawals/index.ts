import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return response({ error: "Method not allowed." }, 405);

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return response({ error: "Authentication required." }, 401);

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!url || !anonKey || !serviceKey) {
      return response({ error: "Server configuration is incomplete." }, 500);
    }

    const authClient = createClient(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: userData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !userData.user) {
      return response({ error: "Invalid or expired session." }, 401);
    }

    if (userData.user.app_metadata?.entstream_admin !== true) {
      return response({ error: "Administrator access required." }, 403);
    }

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const body = await req.json();
    const action = body?.action;

    if (action === "list") {
      const { data, error } = await admin
        .from("creator_withdrawal_requests")
        .select("id, creator_id, amount, currency, payout_method, payout_account, status, admin_note, requested_at, reviewed_at, paid_at")
        .order("requested_at", { ascending: false })
        .limit(300);

      if (error) throw error;
      return response({ requests: data ?? [] });
    }

    if (action === "review") {
      const requestId = String(body?.requestId ?? "");
      const decision = body?.decision;
      const note = typeof body?.note === "string" ? body.note.trim().slice(0, 500) : null;

      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) {
        return response({ error: "Invalid withdrawal request ID." }, 400);
      }

      if (decision !== "paid" && decision !== "rejected") {
        return response({ error: "Choose paid or rejected." }, 400);
      }

      if (decision === "rejected" && !note) {
        return response({ error: "Enter a reason before rejecting a request." }, 400);
      }

      const { error } = await admin.rpc("admin_process_withdrawal", {
        target_request_id: requestId,
        decision,
        review_note: note,
      });

      if (error) throw error;
      return response({ success: true });
    }

    return response({ error: "Unsupported action." }, 400);
  } catch (error) {
    console.error("admin-withdrawals:", error);
    return response({
      error: error instanceof Error ? error.message : "Request failed.",
    }, 500);
  }
});
