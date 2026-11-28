import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  try {
    const authorization = req.headers.get("Authorization");

    if (!authorization?.startsWith("Bearer ")) {
      return reply({ error: "Authentication required." }, 401);
    }

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!url || !anonKey || !serviceKey) {
      return reply({ error: "Server configuration is incomplete." }, 500);
    }

    const auth = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: { user }, error: authError } =
      await auth.auth.getUser(authorization.slice(7));

    if (authError || !user) {
      return reply({ error: "Your session is invalid or expired." }, 401);
    }

    const db = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const body = await req.json().catch(() => null);

    if (!body || typeof body.action !== "string") {
      return reply({ error: "Invalid request." }, 400);
    }

    if (body.action === "request") {
      const amount = Number(body.amount);
      const phone = typeof body.phone === "string" ? body.phone.trim() : "";

      if (!Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) !== amount * 100) {
        return reply({ error: "Enter a valid amount with no more than two decimal places." }, 400);
      }

      const { data, error } = await db.rpc("request_creator_withdrawal", {
        target_creator_id: user.id,
        target_amount: amount,
        target_phone: phone,
      });

      if (error) {
        return reply({ error: error.message }, 400);
      }

      return reply({ success: true, request: data });
    }

    if (body.action === "mine") {
      const { data, error } = await db
        .from("creator_withdrawal_requests")
        .select("id, amount, currency, payout_method, payout_phone, status, admin_note, payout_reference, requested_at, reviewed_at")
        .eq("creator_id", user.id)
        .order("requested_at", { ascending: false })
        .limit(100);

      if (error) {
        console.error(error);
        return reply({ error: "Could not load your withdrawal history." }, 500);
      }

      return reply({ requests: data ?? [] });
    }

    if (body.action === "admin_list" || body.action === "admin_review") {
      if (user.app_metadata?.entstream_admin !== true) {
        return reply({ error: "Administrator access required." }, 403);
      }

      if (body.action === "admin_list") {
        const { data, error } = await db
          .from("creator_withdrawal_requests")
          .select("id, creator_id, amount, currency, payout_method, payout_phone, status, admin_note, payout_reference, requested_at, reviewed_at")
          .order("requested_at", { ascending: false })
          .limit(500);

        if (error) {
          console.error(error);
          return reply({ error: "Could not load withdrawal requests." }, 500);
        }

        return reply({ requests: data ?? [] });
      }

      const requestId = typeof body.requestId === "string" ? body.requestId : "";
      const status = body.status;
      const note = typeof body.note === "string" ? body.note.trim() : "";
      const reference = typeof body.reference === "string" ? body.reference.trim() : "";

      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) {
        return reply({ error: "Invalid withdrawal request ID." }, 400);
      }

      if (status !== "paid" && status !== "rejected") {
        return reply({ error: "Choose paid or rejected." }, 400);
      }

      const { data, error } = await db.rpc("review_creator_withdrawal", {
        target_request_id: requestId,
        target_status: status,
        target_admin_id: user.id,
        target_note: note || null,
        target_reference: reference || null,
      });

      if (error) {
        return reply({ error: error.message }, 400);
      }

      return reply({ success: true, request: data });
    }

    return reply({ error: "Unknown action." }, 400);
  } catch (error) {
    console.error("Creator withdrawal error:", error);
    return reply({ error: "Unexpected server error." }, 500);
  }
});