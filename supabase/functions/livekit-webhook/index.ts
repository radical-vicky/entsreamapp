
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
  status: "pending" | "active" | "ended";
};

function parseParticipantIdentity(identity: string | undefined) {
  if (!identity) return null;

  // New format: Supabase user UUID + unique connection UUID.
  const separator = identity.indexOf(":");

  if (separator > 0) {
    const userId = identity.slice(0, separator);
    const connectionId = identity.slice(separator + 1);

    if (
      uuidPattern.test(userId) &&
      uuidPattern.test(connectionId)
    ) {
      return {
        userId,
        connectionId,
        legacy: false,
      };
    }

    return null;
  }

  // Support participants that connected using the previous
  // user-UUID-only identity format.
  if (uuidPattern.test(identity)) {
    return {
      userId: identity,
      connectionId: null,
      legacy: true,
    };
  }

  return null;
}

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

    const { data: session, error: sessionError } = await supabase
      .from("live_sessions")
      .select("id, creator_id, status")
      .eq("room_name", roomName)
      .maybeSingle();

    if (sessionError) {
      console.error("Live session lookup failed:", sessionError);
      return json({ error: "Could not find live session" }, 500);
    }

    if (!session) {
      return json({
        received: true,
        ignored: true,
        reason: "Live session not found",
      });
    }

    // PARTICIPANT JOINED
    if (event.event === "participant_joined") {
      const parsed = parseParticipantIdentity(
        event.participant?.identity,
      );

      if (!parsed) {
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

      const userId = parsed.userId;

      const role: "viewer" | "broadcaster" =
        userId === session.creator_id ? "broadcaster" : "viewer";

      if (role === "viewer") {
        const { error: viewerError } = await supabase.rpc(
          "record_live_session_viewer",
          {
            target_room_name: roomName,
            target_user_id: userId,
          },
        );

        if (viewerError) {
          console.error("Viewer tracking failed:", viewerError);
          return json({ error: "Could not record viewer" }, 500);
        }
      }

      let { data: usageId, error: usageError } = await supabase.rpc(
        "activate_live_minute_usage",
        {
          target_user_id: userId,
          target_session_id: session.id,
          target_role: role,
        },
      );

      // A reconnect can race with the previous connection's
      // participant_left event. If that event already ended the
      // previous usage, prepare a fresh pending record and activate it.
      if (usageError || !usageId) {
        const { data: preparedUsage, error: prepareError } =
          await supabase.rpc("prepare_live_minute_usage", {
            target_user_id: userId,
            target_session_id: session.id,
            target_role: role,
          });

        if (prepareError || !preparedUsage) {
          console.error(
            "Reconnect usage preparation failed:",
            prepareError,
          );

          return json({
            error: "Could not prepare participant minute billing",
            code: "MINUTE_BILLING_PREPARATION_FAILED",
          }, 500);
        }

        const preparedId =
          typeof preparedUsage === "string"
            ? preparedUsage
            : String(
                (preparedUsage as { id?: unknown })?.id || "",
              );

        if (!preparedId) {
          return json({
            error: "Invalid reconnect billing response",
          }, 500);
        }

        const activation = await supabase.rpc(
          "activate_live_minute_usage",
          {
            target_user_id: userId,
            target_session_id: session.id,
            target_role: role,
          },
        );

        usageId = activation.data;
        usageError = activation.error;

        if (usageError || !usageId) {
          console.error(
            "Reconnect usage activation failed:",
            usageError,
          );

          return json({
            error: "Could not activate reconnect minute billing",
            code: "MINUTE_BILLING_ACTIVATION_FAILED",
          }, 500);
        }
      }

      const resolvedUsageId =
        typeof usageId === "string"
          ? usageId
          : String((usageId as { id?: unknown })?.id || "");

      if (!resolvedUsageId) {
        return json({
          error: "Invalid minute usage activation response",
        }, 500);
      }

      if (!parsed.legacy) {
        const participantIdentity = event.participant?.identity;

        const { error: connectionError } = await supabase
          .from("livekit_participant_connections")
          .upsert(
            {
              participant_identity: participantIdentity,
              session_id: session.id,
              user_id: userId,
              usage_id: resolvedUsageId,
              role,
              status: "active",
              joined_at: new Date().toISOString(),
              left_at: null,
            },
            {
              onConflict: "participant_identity",
            },
          );

        if (connectionError) {
          console.error(
            "Participant connection tracking failed:",
            connectionError,
          );

          return json({
            error: "Could not record participant connection",
          }, 500);
        }
      }

      return json({
        received: true,
        event: event.event,
        recorded: role === "viewer",
        billingStarted: true,
        usageId: resolvedUsageId,
        role,
      });
    }

    // PARTICIPANT LEFT
    if (event.event === "participant_left") {
      const parsed = parseParticipantIdentity(
        event.participant?.identity,
      );

      if (!parsed) {
        return json({
          received: true,
          ignored: true,
          reason: "Invalid participant identity",
        });
      }

      const userId = parsed.userId;

      const role: "viewer" | "broadcaster" =
        userId === session.creator_id ? "broadcaster" : "viewer";

      let usage: UsageRecord | null = null;

      if (!parsed.legacy) {
        const participantIdentity = event.participant?.identity;

        const { data: connection, error: connectionError } =
          await supabase
            .from("livekit_participant_connections")
            .update({
              status: "left",
              left_at: new Date().toISOString(),
            })
            .eq("participant_identity", participantIdentity)
            .eq("status", "active")
            .select("usage_id, user_id, role")
            .maybeSingle();

        if (connectionError) {
          console.error(
            "Participant connection update failed:",
            connectionError,
          );

          return json({
            error: "Could not update participant connection",
          }, 500);
        }

        if (!connection) {
          return json({
            received: true,
            event: event.event,
            billingSettled: false,
            reason: "Connection already processed or not recorded",
          });
        }

        // Do not settle this user's shared usage while another
        // connection for the same user and session remains active.
        const { count: remainingConnections, error: remainingError } =
          await supabase
            .from("livekit_participant_connections")
            .select("participant_identity", {
              count: "exact",
              head: true,
            })
            .eq("session_id", session.id)
            .eq("user_id", userId)
            .eq("role", role)
            .eq("status", "active");

        if (remainingError) {
          console.error(
            "Remaining connection lookup failed:",
            remainingError,
          );

          return json({
            error: "Could not verify remaining participant connections",
          }, 500);
        }

        if ((remainingConnections || 0) > 0) {
          return json({
            received: true,
            event: event.event,
            billingSettled: false,
            reason: "Another connection for this user is still active",
          });
        }

        const { data: foundUsage, error: usageLookupError } =
          await supabase
            .from("live_minute_usage")
            .select("id, user_id, role, status")
            .eq("id", connection.usage_id)
            .eq("user_id", userId)
            .maybeSingle();

        if (usageLookupError) {
          console.error("Usage lookup failed:", usageLookupError);
          return json({ error: "Could not find participant usage" }, 500);
        }

        usage = foundUsage as UsageRecord | null;
      } else {
        // Backward compatibility for participants that joined
        // before unique connection identities were deployed.
        const { data: foundUsage, error: usageLookupError } =
          await supabase
            .from("live_minute_usage")
            .select("id, user_id, role, status")
            .eq("session_id", session.id)
            .eq("user_id", userId)
            .eq("role", role)
            .in("status", ["active", "pending"])
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();

        if (usageLookupError) {
          console.error("Legacy usage lookup failed:", usageLookupError);
          return json({
            error: "Could not find participant billing session",
          }, 500);
        }

        usage = foundUsage as UsageRecord | null;
      }

      if (!usage || usage.status === "ended") {
        return json({
          received: true,
          event: event.event,
          billingSettled: false,
          reason: "No active or pending usage",
        });
      }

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
          console.error("Pending usage cancellation failed:", cancelError);
          return json({ error: "Could not cancel pending usage" }, 500);
        }

        return json({
          received: true,
          event: event.event,
          billingSettled: false,
          pendingCancelled: true,
        });
      }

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

    // ROOM FINISHED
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

      const { error: connectionsError } = await supabase
        .from("livekit_participant_connections")
        .update({
          status: "left",
          left_at: new Date().toISOString(),
        })
        .eq("session_id", session.id)
        .eq("status", "active");

      if (connectionsError) {
        console.error("Connection cleanup failed:", connectionsError);
        return json({
          error: "Billing settled, but connection cleanup failed",
        }, 500);
      }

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

    return json({ received: true, ignored: true });
  } catch (error) {
    console.error("LiveKit webhook processing failed:", error);

    return json({
      error: "Could not process LiveKit webhook",
    }, 500);
  }
});
