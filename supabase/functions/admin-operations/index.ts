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
      return reply({ error: "Invalid or expired session." }, 401);
    }

    if (user.app_metadata?.entstream_admin !== true) {
      return reply({ error: "Administrator access required." }, 403);
    }

    const db = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const body = await req.json().catch(() => null);

    if (body?.action !== "overview") {
      return reply({ error: "Unknown action." }, 400);
    }

    const [
      sessionsResult,
      walletsResult,
      transactionsResult,
      viewerCountResult,
      rewardCountResult,
    ] = await Promise.all([
      db.from("live_sessions")
        .select("id, creator_id, title, room_name, status, started_at, ended_at")
        .order("started_at", { ascending: false })
        .limit(100),

      db.from("creator_wallets")
        .select("creator_id, balance, currency, updated_at")
        .order("balance", { ascending: false })
        .limit(100),

      db.from("creator_wallet_transactions")
        .select("id, creator_id, session_id, amount, currency, transaction_type, description, created_at")
        .order("created_at", { ascending: false })
        .limit(100),

      db.from("live_session_viewers")
        .select("user_id", { count: "exact", head: true }),

      db.from("creator_wallet_transactions")
        .select("id", { count: "exact", head: true })
        .eq("transaction_type", "live_reward"),
    ]);

    const errors = [
      sessionsResult.error,
      walletsResult.error,
      transactionsResult.error,
      viewerCountResult.error,
      rewardCountResult.error,
    ].filter(Boolean);

    if (errors.length) {
      console.error("Admin overview query error:", errors);
      return reply({ error: "Could not load the admin overview. Check that the reward and session migrations have been applied." }, 500);
    }

    const sessions = sessionsResult.data ?? [];
    const wallets = walletsResult.data ?? [];
    const transactions = transactionsResult.data ?? [];

    const activeSessions = sessions.filter(s => s.status === "live");

    const sessionIds = sessions.map(s => s.id);

    let viewerRows: { session_id: string; user_id: string }[] = [];

    if (sessionIds.length) {
      const { data, error } = await db
        .from("live_session_viewers")
        .select("session_id, user_id")
        .in("session_id", sessionIds)
        .limit(10000);

      if (error) {
        console.error("Viewer count query error:", error);
        return reply({ error: "Could not load viewer counts." }, 500);
      }

      viewerRows = data ?? [];
    }

    const viewerCounts: Record<string, number> = {};

    for (const viewer of viewerRows) {
      viewerCounts[viewer.session_id] =
        (viewerCounts[viewer.session_id] ?? 0) + 1;
    }

    const enrichedSessions = sessions.map(session => ({
      ...session,
      unique_viewers: viewerCounts[session.id] ?? 0,
    }));

    const recentRewardAmount = transactions
      .filter(t => t.transaction_type === "live_reward")
      .reduce((total, t) => total + Number(t.amount || 0), 0);

    const walletBalance = wallets.reduce(
      (total, wallet) => total + Number(wallet.balance || 0),
      0
    );

    return reply({
      overview: {
        active_sessions: activeSessions.length,
        sessions_loaded: sessions.length,
        viewer_records_total: viewerCountResult.count ?? 0,
        reward_transactions_total: rewardCountResult.count ?? 0,
        wallet_balances_loaded: wallets.length,
        wallet_balance_total_loaded: walletBalance,
        recent_reward_amount_loaded: recentRewardAmount,
        currency: "KES",
        generated_at: new Date().toISOString(),
      },
      sessions: enrichedSessions,
      wallets,
      transactions,
    });
  } catch (error) {
    console.error("Admin operations error:", error);
    return reply({ error: "Unexpected server error." }, 500);
  }
});