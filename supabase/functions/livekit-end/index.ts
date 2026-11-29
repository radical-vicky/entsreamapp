
import { createClient } from "npm:@supabase/supabase-js@2";
import { RoomServiceClient } from "npm:livekit-server-sdk@2.20.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function respond(status: number, data: Record<string, unknown>) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

type MinuteUsage = {
  id: string;
  user_id: string;
  role: string;
  status: "active" | "pending";
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return respond(405, {
      error: "Method not allowed.",
    });
  }

  try {
    // --------------------------------------------------
    // AUTHENTICATION
    // --------------------------------------------------

    const authorization = req.headers.get("Authorization");

    if (!authorization?.startsWith("Bearer ")) {
      return respond(401, {
        error: "Authentication required.",
      });
    }

    const accessToken = authorization.slice(7).trim();

    if (!accessToken) {
      return respond(401, {
        error: "Authentication required.",
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const livekitUrl = Deno.env.get("LIVEKIT_URL");
    const livekitApiKey = Deno.env.get("LIVEKIT_API_KEY");
    const livekitApiSecret = Deno.env.get("LIVEKIT_API_SECRET");

    if (
      !supabaseUrl ||
      !anonKey ||
      !serviceRoleKey ||
      !livekitUrl ||
      !livekitApiKey ||
      !livekitApiSecret
    ) {
      return respond(500, {
        error: "Server configuration is incomplete.",
      });
    }

    const authClient = createClient(supabaseUrl, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const {
      data: { user },
      error: authError,
    } = await authClient.auth.getUser(accessToken);

    if (authError || !user) {
      return respond(401, {
        error: "Your session is invalid or expired.",
      });
    }

    // --------------------------------------------------
    // REQUEST VALIDATION
    // --------------------------------------------------

    const body = await req.json().catch(() => null);

    const sessionId =
      typeof body?.sessionId === "string"
        ? body.sessionId.trim()
        : "";

    if (!sessionId) {
      return respond(400, {
        error: "A valid session ID is required.",
      });
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    // --------------------------------------------------
    // VERIFY SESSION OWNERSHIP
    // --------------------------------------------------

    const { data: session, error: sessionError } = await admin
      .from("live_sessions")
      .select("id, creator_id, room_name, status, ended_at")
      .eq("id", sessionId)
      .maybeSingle();

    if (sessionError) {
      console.error("Session lookup failed:", sessionError);

      return respond(500, {
        error: "Could not retrieve the live session.",
      });
    }

    if (!session) {
      return respond(404, {
        error: "Live session not found.",
      });
    }

    if (session.creator_id !== user.id) {
      return respond(403, {
        error: "You cannot end another creator's session.",
      });
    }

    // --------------------------------------------------
    // CLOSE BILLING ACTIVATION FIRST
    //
    // The activation RPC locks this same live_sessions
    // row and requires status = 'live'.
    //
    // Updating the status here prevents a late
    // participant_joined webhook from activating billing
    // while this end operation is running.
    //
    // This is also safe to retry if the room was already
    // closed or the database session was already ended.
    // --------------------------------------------------

    const endedAt = session.ended_at ?? new Date().toISOString();

    const { data: endedSession, error: endSessionError } = await admin
      .from("live_sessions")
      .update({
        status: "ended",
        ended_at: endedAt,
      })
      .eq("id", session.id)
      .eq("creator_id", user.id)
      .select("id")
      .maybeSingle();

    if (endSessionError) {
      console.error(
        "Could not mark session ended:",
        endSessionError,
      );

      return respond(500, {
        error:
          "Could not stop new billing activations. Please retry ending the broadcast.",
      });
    }

    if (!endedSession) {
      return respond(409, {
        error:
          "The session could not be marked as ended. Please refresh and try again.",
      });
    }

    // --------------------------------------------------
    // CLOSE LIVEKIT ROOM
    // --------------------------------------------------

    const roomService = new RoomServiceClient(
      livekitUrl,
      livekitApiKey,
      livekitApiSecret,
    );

    try {
      const { rooms } = await roomService.listRooms([
        session.room_name,
      ]);

      if (rooms.some((room) => room.name === session.room_name)) {
        // Disconnect broadcaster and every connected viewer.
        await roomService.deleteRoom(session.room_name);
      }
    } catch (roomError) {
      console.error("LiveKit room closure failed:", roomError);

      return respond(500, {
        error:
          "The session is marked ended, but the LiveKit room could not be closed. Please retry ending the broadcast.",
        sessionMarkedEnded: true,
        roomClosed: false,
      });
    }

    // --------------------------------------------------
    // SETTLE ACTIVE AND CANCEL PENDING USAGE
    //
    // Active records are charged for elapsed time.
    // Pending records are ended without any deduction.
    //
    // Both operations go through the same database RPC,
    // so pending records cannot accidentally be charged.
    // --------------------------------------------------

    const { data: usages, error: usageLookupError } = await admin
      .from("live_minute_usage")
      .select("id, user_id, role, status")
      .eq("session_id", session.id)
      .in("status", ["active", "pending"]);

    if (usageLookupError) {
      console.error(
        "Could not retrieve minute usage:",
        usageLookupError,
      );

      return respond(500, {
        error:
          "The room has closed, but outstanding minute usage could not be retrieved. Please retry.",
        sessionMarkedEnded: true,
        roomClosed: true,
        billingSettled: false,
      });
    }

    const settledUsages: Array<{
      usageId: string;
      userId: string;
      role: string;
      previousStatus: string;
      settlement: unknown;
    }> = [];

    let settledCount = 0;
    let cancelledPendingCount = 0;

    for (const usage of (usages || []) as MinuteUsage[]) {
      const { data: settlement, error: settlementError } =
        await admin.rpc("settle_live_minute_usage", {
          target_usage_id: usage.id,
          should_stop: true,
        });

      if (settlementError) {
        console.error(
          "Minute usage settlement failed:",
          usage.id,
          settlementError,
        );

        return respond(500, {
          error:
            "The room has closed, but some minute usage could not be processed. Please retry.",
          sessionMarkedEnded: true,
          roomClosed: true,
          billingSettled: false,
          failedUsageId: usage.id,
          settledCount,
          cancelledPendingCount,
        });
      }

      if (usage.status === "active") {
        settledCount++;
      } else {
        cancelledPendingCount++;
      }

      settledUsages.push({
        usageId: usage.id,
        userId: usage.user_id,
        role: usage.role,
        previousStatus: usage.status,
        settlement,
      });
    }

    // --------------------------------------------------
    // FINAL VERIFICATION
    //
    // Do not report success if any usage record remains
    // active or pending.
    // --------------------------------------------------

    const { data: remainingUsages, error: remainingError } =
      await admin
        .from("live_minute_usage")
        .select("id, status")
        .eq("session_id", session.id)
        .in("status", ["active", "pending"]);

    if (remainingError) {
      console.error(
        "Final usage verification failed:",
        remainingError,
      );

      return respond(500, {
        error:
          "The room is closed, but final billing verification failed. Please retry.",
        sessionMarkedEnded: true,
        roomClosed: true,
        billingSettled: false,
      });
    }

    if (remainingUsages && remainingUsages.length > 0) {
      console.error(
        "Unfinished minute usage remains:",
        remainingUsages,
      );

      return respond(500, {
        error:
          "The room is closed, but some minute usage records remain unfinished. Please retry.",
        sessionMarkedEnded: true,
        roomClosed: true,
        billingSettled: false,
        remainingUsageCount: remainingUsages.length,
      });
    }

    // --------------------------------------------------
    // SUCCESS
    // --------------------------------------------------

    return respond(200, {
      success: true,
      sessionId: session.id,
      sessionMarkedEnded: true,
      roomClosed: true,
      billingSettled: true,
      settledCount,
      cancelledPendingCount,
      settlements: settledUsages,
      message:
        "Broadcast ended. Active usage was settled and pending usage was cancelled without charges.",
    });
  } catch (error) {
    console.error("livekit-end error:", error);

    return respond(500, {
      error:
        error instanceof Error
          ? error.message
          : "Could not end the broadcast.",
    });
  }
});
