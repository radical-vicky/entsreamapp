
import { WebhookReceiver } from "npm:livekit-server-sdk@2.20.1";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type UsageRecord = {
  id: string;
  user_id: string;
  role: "viewer" | "broadcaster";
  status?: "pending" | "active" | "ended";
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  const apiKey = Deno.env.get("LIVEKIT_API_KEY");
  const apiSecret = Deno.env.get("LIVEKIT_API_SECRET");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!apiKey || !apiSecret || !supabaseUrl || !serviceKey) {
    return json({ error: "Server configuration is incomplete" }, 500);
  }

  let event;

  // --------------------------------------------------
  // VERIFY LIVEKIT WEBHOOK SIGNATURE
  // --------------------------------------------------

  try {
    const authorization = req.headers.get("Authorization");

    if (!authorization) {
      return json({ error: "Missing LiveKit signature" }, 401);
    }

    const body = await req.text();
    const receiver = new WebhookReceiver(apiKey, apiSecret);

    event = await receiver.receive(body, authorization);
  } catch (error) {
    console.error("LiveKit webhook signature verification failed:", error);

    return json({
      error: "Invalid webhook signature or payload",
    }, 401);
  }

  const supportedEvents = [
    "participant_joined",
    "participant_left",
    "room_finished",
  ];

  if (!supportedEvents.includes(event.event)) {
    return json({ received: true, ignored: true });
  }

  const roomName = event.room?.name;

  if (!roomName) {
    return json({
      received: true,
      ignored: true,
      reason: "Missing room name",
    });
  }

  try {
    const supabase = createClient(supabaseUrl, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    // --------------------------------------------------
    // FIND LIVE SESSION
    // --------------------------------------------------

    const { data: session, error: sessionError } = await supabase
      .from("live_sessions")
      .select("id, creator_id, status")
      .eq("room_name", roomName)
      .maybeSingle();

    if (sessionError) {
      console.error("Live session lookup failed:", sessionError);

      return json({
        error: "Could not find live session",
      }, 500);
    }

    if (!session) {
      return json({
        received: true,
        ignored: true,
        reason: "Live session not found",
      });
    }

    // --------------------------------------------------
    // PARTICIPANT JOINED
    //
    // Activate the pending usage created by livekit-token.
    // The billing clock starts here, after LiveKit confirms
    // the participant has joined the room.
    // --------------------------------------------------

    if (event.event === "participant_joined") {
      const identity = event.participant?.identity;

      if (!identity || !uuidPattern.test(identity)) {
        return json({
          received: true,
          ignored: true,
          reason: "Invalid participant identity",
        });
      }

      if (session.status !== "live") {
        return json({
          received: true,
          ignored: true,
          reason: "Live session has ended",
        });
      }

      const role: "viewer" | "broadcaster" =
        identity === session.creator_id ? "broadcaster" : "viewer";

      // Record genuine viewer participation.
      if (role === "viewer") {
        const { error: viewerError } = await supabase.rpc(
          "record_live_session_viewer",
          {
            target_room_name: roomName,
            target_user_id: identity,
          },
        );

        if (viewerError) {
          console.error("Viewer tracking failed:", viewerError);

          return json({
            error: "Could not record viewer",
          }, 500);
        }
      }

      // IMPORTANT:
      // Do not call start_live_minute_usage here.
      // The token function has already prepared a pending record.
      // This RPC activates that record without resetting an
      // existing active usage clock on duplicate webhook delivery.
      const { data: usageId, error: usageError } = await supabase.rpc(
        "activate_live_minute_usage",
        {
          target_user_id: identity,
          target_session_id: session.id,
          target_role: role,
        },
      );

      if (usageError || !usageId) {
        console.error("Minute usage activation failed:", usageError);

        return json({
          error: "Could not activate participant minute billing",
          code: "MINUTE_BILLING_ACTIVATION_FAILED",
        }, 500);
      }

      return json({
        received: true,
        event: event.event,
        recorded: role === "viewer",
        billingStarted: true,
        usageId,
        role,
      });
    }

    // --------------------------------------------------
    // PARTICIPANT LEFT
    //
    // Active usage is settled.
    // Pending usage is cancelled without charging.
    // --------------------------------------------------

    if (event.event === "participant_left") {
      const identity = event.participant?.identity;

      if (!identity || !uuidPattern.test(identity)) {
        return json({
          received: true,
          ignored: true,
          reason: "Invalid participant identity",
        });
      }

      const role: "viewer" | "broadcaster" =
        identity === session.creator_id ? "broadcaster" : "viewer";

      const { data: usage, error: usageLookupError } = await supabase
        .from("live_minute_usage")
        .select("id, user_id, role, status")
        .eq("session_id", session.id)
        .eq("user_id", identity)
        .eq("role", role)
        .in("status", ["active", "pending"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (usageLookupError) {
        console.error("Usage lookup failed:", usageLookupError);

        return json({
          error: "Could not find participant billing session",
        }, 500);
      }

      if (!usage) {
        return json({
          received: true,
          event: event.event,
          billingSettled: false,
          reason: "No active or pending usage",
        });
      }

      // The participant left before billing was activated.
      // Cancel without consuming any minutes.
      if (usage.status === "pending") {
        const { error: cancelError } = await supabase
          .from("live_minute_usage")
          .update({
            status: "ended",
            ended_at: new Date().toISOString(),
          })
          .eq("id", usage.id)
          .eq("status", "pending");

        if (cancelError) {
          console.error(
            "Pending usage cancellation failed:",
            cancelError,
          );

          return json({
            error: "Could not cancel pending usage",
          }, 500);
        }

        return json({
          received: true,
          event: event.event,
          billingSettled: false,
          pendingCancelled: true,
        });
      }

      // Settle actual elapsed usage using server timestamps.
      const { data: settlement, error: settlementError } =
        await supabase.rpc("settle_live_minute_usage", {
          target_usage_id: usage.id,
          should_stop: true,
        });

      if (settlementError) {
        console.error("Participant settlement failed:", settlementError);

        return json({
          error: "Could not settle participant minute usage",
        }, 500);
      }

      return json({
        received: true,
        event: event.event,
        billingSettled: true,
        settlement,
      });
    }

    // --------------------------------------------------
    // ROOM FINISHED
    //
    // Settle every active participant and cancel all
    // pending usage records without charging them.
    // --------------------------------------------------

    if (event.event === "room_finished") {
      const { data: activeUsages, error: usagesError } = await supabase
        .from("live_minute_usage")
        .select("id, user_id, role, status")
        .eq("session_id", session.id)
        .eq("status", "active");

      if (usagesError) {
        console.error("Room usage lookup failed:", usagesError);

        return json({
          error: "Could not load outstanding billing sessions",
        }, 500);
      }

      const settlements: Array<{
        usageId: string;
        settlement: unknown;
      }> = [];

      for (const usage of (activeUsages || []) as UsageRecord[]) {
        const { data: settlement, error: settlementError } =
          await supabase.rpc("settle_live_minute_usage", {
            target_usage_id: usage.id,
            should_stop: true,
          });

        if (settlementError) {
          console.error(
            "Room usage settlement failed:",
            usage.id,
            settlementError,
          );

          return json({
            error: "Could not settle all room billing sessions",
            failedUsageId: usage.id,
          }, 500);
        }

        settlements.push({
          usageId: usage.id,
          settlement,
        });
      }

      // Pending records never started billing.
      // End them without settlement or wallet deductions.
      const { error: pendingError } = await supabase
        .from("live_minute_usage")
        .update({
          status: "ended",
          ended_at: new Date().toISOString(),
        })
        .eq("session_id", session.id)
        .eq("status", "pending");

      if (pendingError) {
        console.error("Pending usage cleanup failed:", pendingError);

        return json({
          error: "Could not cancel pending billing sessions",
        }, 500);
      }

      // Mark the live session ended.
      const { error: endError } = await supabase
        .from("live_sessions")
        .update({
          status: "ended",
          ended_at: new Date().toISOString(),
        })
        .eq("id", session.id)
        .eq("status", "live");

      if (endError) {
        console.error("Could not mark room as ended:", endError);

        return json({
          error: "Billing settled, but could not update live session",
        }, 500);
      }

      return json({
        received: true,
        event: event.event,
        roomEnded: true,
        settledCount: settlements.length,
        settlements,
      });
    }

    return json({
      received: true,
      ignored: true,
    });
  } catch (error) {
    console.error("LiveKit webhook processing failed:", error);

    return json({
      error: "Could not process LiveKit webhook",
    }, 500);
  }
});
