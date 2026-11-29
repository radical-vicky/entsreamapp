
import { createClient } from "npm:@supabase/supabase-js@2";
import { RoomServiceClient } from "npm:livekit-server-sdk@2.20.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const jsonResponse = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });

const requiredEnv = (name: string) => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
};

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse(405, { error: "Method not allowed." });
  }

  try {
    // --------------------------------------------------
    // AUTHENTICATION
    // --------------------------------------------------

    const authorization = req.headers.get("Authorization");

    if (!authorization?.startsWith("Bearer ")) {
      return jsonResponse(401, {
        error: "Authentication required.",
      });
    }

    const accessToken = authorization.slice(7).trim();

    if (!accessToken) {
      return jsonResponse(401, {
        error: "Authentication required.",
      });
    }

    const supabaseUrl = requiredEnv("SUPABASE_URL");
    const anonKey = requiredEnv("SUPABASE_ANON_KEY");
    const serviceRoleKey = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");

    const authClient = createClient(supabaseUrl, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const { data: authData, error: authError } =
      await authClient.auth.getUser(accessToken);

    if (authError || !authData.user) {
      return jsonResponse(401, {
        error: "Your session is invalid or expired.",
      });
    }

    // --------------------------------------------------
    // REQUEST VALIDATION
    // --------------------------------------------------

    let body: { usageId?: unknown };

    try {
      body = await req.json();
    } catch {
      return jsonResponse(400, {
        error: "Invalid request body.",
      });
    }

    const usageId =
      typeof body.usageId === "string" ? body.usageId.trim() : "";

    if (!uuidPattern.test(usageId)) {
      return jsonResponse(400, {
        error: "A valid usageId is required.",
      });
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    // --------------------------------------------------
    // LOAD AUTHENTICATED USER'S USAGE
    // --------------------------------------------------

    const { data: usage, error: usageError } = await admin
      .from("live_minute_usage")
      .select(
        "id, session_id, user_id, creator_id, role, status, last_settled_at",
      )
      .eq("id", usageId)
      .eq("user_id", authData.user.id)
      .maybeSingle();

    if (usageError) {
      console.error("Usage lookup failed:", usageError);

      return jsonResponse(500, {
        error: "Could not verify minute usage.",
      });
    }

    if (!usage) {
      return jsonResponse(404, {
        error: "Minute usage record not found.",
      });
    }

    if (!["viewer", "broadcaster"].includes(usage.role)) {
      return jsonResponse(400, {
        error: "Invalid minute usage role.",
      });
    }

    // --------------------------------------------------
    // PENDING USAGE
    //
    // The participant has a token but LiveKit has not yet
    // confirmed participant_joined.
    //
    // Never charge or disconnect while the record is pending.
    // The webhook is responsible for activating billing.
    // --------------------------------------------------

    if (usage.status === "pending") {
      return jsonResponse(200, {
        ok: true,
        usageId,
        sessionId: usage.session_id,
        role: usage.role,
        status: "pending",
        pending: true,
        exhausted: false,
        shouldDisconnect: false,
        remainingSeconds: null,
        remainingFreeSeconds: null,
        remainingPaidSeconds: null,
        chargedFreeSeconds: 0,
        chargedPaidSeconds: 0,
        freeAmount: 0,
        creatorAmount: 0,
        platformAmount: 0,
      });
    }

    // --------------------------------------------------
    // ENDED USAGE
    // --------------------------------------------------

    if (usage.status !== "active") {
      return jsonResponse(200, {
        ok: true,
        usageId,
        sessionId: usage.session_id,
        status: usage.status,
        exhausted: true,
        shouldDisconnect: true,
        role: usage.role,
        remainingSeconds: 0,
        remainingFreeSeconds: 0,
        remainingPaidSeconds: 0,
        chargedFreeSeconds: 0,
        chargedPaidSeconds: 0,
        freeAmount: 0,
        creatorAmount: 0,
        platformAmount: 0,
      });
    }

    // --------------------------------------------------
    // VERIFY LIVE SESSION
    // --------------------------------------------------

    const { data: session, error: sessionError } = await admin
      .from("live_sessions")
      .select("id, creator_id, room_name, status")
      .eq("id", usage.session_id)
      .maybeSingle();

    if (sessionError) {
      console.error("Live session lookup failed:", sessionError);

      return jsonResponse(500, {
        error: "Could not verify the live session.",
      });
    }

    if (
      !session ||
      session.creator_id !== usage.creator_id ||
      session.status !== "live"
    ) {
      return jsonResponse(409, {
        error: "The live session is no longer valid.",
      });
    }

    if (
      usage.role === "broadcaster" &&
      usage.user_id !== session.creator_id
    ) {
      return jsonResponse(403, {
        error: "Invalid broadcaster usage record.",
      });
    }

    if (
      usage.role === "viewer" &&
      usage.user_id === session.creator_id
    ) {
      return jsonResponse(403, {
        error: "The broadcaster cannot use viewer billing.",
      });
    }

    // --------------------------------------------------
    // SERVER-AUTHORITATIVE SETTLEMENT
    // --------------------------------------------------

    const { data: settlement, error: settlementError } = await admin.rpc(
      "settle_live_minute_usage",
      {
        target_usage_id: usageId,
        should_stop: false,
      },
    );

    if (settlementError) {
      console.error("Minute settlement failed:", settlementError);

      return jsonResponse(500, {
        error: "Could not settle your minute usage. Please retry.",
      });
    }

    if (!settlement || typeof settlement !== "object") {
      console.error("Unexpected settlement response:", settlement);

      return jsonResponse(500, {
        error: "The billing service returned an invalid response.",
      });
    }

    const result = settlement as Record<string, unknown>;

    const status =
      typeof result.status === "string" ? result.status : "active";

    // A pending result can occur if the webhook and heartbeat
    // overlap. Never disconnect while activation is pending.
    if (status === "pending") {
      return jsonResponse(200, {
        ok: true,
        usageId,
        sessionId: usage.session_id,
        role: usage.role,
        status: "pending",
        pending: true,
        exhausted: false,
        shouldDisconnect: false,
        remainingSeconds: null,
        remainingFreeSeconds: null,
        remainingPaidSeconds: null,
        chargedFreeSeconds: 0,
        chargedPaidSeconds: 0,
        freeAmount: 0,
        creatorAmount: 0,
        platformAmount: 0,
      });
    }

    const remainingFreeSeconds = Number(
      result.remaining_free_seconds ?? 0,
    );

    const remainingPaidSeconds = Number(
      result.remaining_paid_seconds ?? 0,
    );

    const remainingSeconds = Number(
      result.remaining_seconds ??
        remainingFreeSeconds + remainingPaidSeconds,
    );

    if (
      !Number.isFinite(remainingFreeSeconds) ||
      !Number.isFinite(remainingPaidSeconds) ||
      !Number.isFinite(remainingSeconds)
    ) {
      console.error("Invalid remaining balance from settlement:", result);

      return jsonResponse(500, {
        error: "The billing service returned an invalid balance.",
      });
    }

    const exhausted =
      result.exhausted === true || status === "ended";

    const shouldDisconnect = exhausted || status !== "active";

    // --------------------------------------------------
    // HANDLE EXHAUSTED MINUTES
    // --------------------------------------------------

    if (shouldDisconnect) {
      const livekitUrl = requiredEnv("LIVEKIT_URL");
      const livekitApiKey = requiredEnv("LIVEKIT_API_KEY");
      const livekitApiSecret = requiredEnv("LIVEKIT_API_SECRET");

      const roomService = new RoomServiceClient(
        livekitUrl,
        livekitApiKey,
        livekitApiSecret,
      );

      if (usage.role === "viewer") {
        try {
          await roomService.removeParticipant(
            session.room_name,
            authData.user.id,
          );
        } catch (error) {
          console.warn(
            "Viewer removal request did not complete:",
            error,
          );
        }
      } else {
        // Broadcaster has exhausted their available minutes.
        // Close the entire room so viewers are disconnected too.
        try {
          const { rooms } = await roomService.listRooms([
            session.room_name,
          ]);

          if (rooms.some((room) => room.name === session.room_name)) {
            await roomService.deleteRoom(session.room_name);
          }
        } catch (error) {
          console.error(
            "Could not close exhausted broadcaster room:",
            error,
          );

          return jsonResponse(500, {
            error:
              "Your minutes are exhausted, but the broadcast room could not be closed. Please retry.",
            exhausted: true,
            shouldDisconnect: true,
            role: usage.role,
            usageId,
          });
        }

        const { error: endSessionError } = await admin
          .from("live_sessions")
          .update({
            status: "ended",
            ended_at: new Date().toISOString(),
          })
          .eq("id", session.id)
          .eq("creator_id", authData.user.id)
          .eq("status", "live");

        if (endSessionError) {
          console.error(
            "Could not mark exhausted session as ended:",
            endSessionError,
          );

          return jsonResponse(500, {
            error:
              "The room was closed, but the session status needs updating.",
            exhausted: true,
            shouldDisconnect: true,
            role: usage.role,
            usageId,
          });
        }
      }
    }

    // --------------------------------------------------
    // RETURN SETTLEMENT RESULT
    // --------------------------------------------------

    return jsonResponse(200, {
      ok: true,
      usageId,
      sessionId: usage.session_id,
      role: usage.role,
      status,
      exhausted,
      shouldDisconnect,
      remainingSeconds,
      remainingFreeSeconds,
      remainingPaidSeconds,
      chargedFreeSeconds: Number(
        result.free_seconds_charged ??
          result.charged_free_seconds ??
          0,
      ),
      chargedPaidSeconds: Number(
        result.paid_seconds_charged ??
          result.charged_paid_seconds ??
          0,
      ),
      freeAmount: Number(
        result.gross_amount ?? result.free_amount ?? 0,
      ),
      creatorAmount: Number(result.creator_amount ?? 0),
      platformAmount: Number(result.platform_amount ?? 0),
    });
  } catch (error) {
    console.error("Minute heartbeat error:", error);

    return jsonResponse(500, {
      error:
        error instanceof Error
          ? error.message
          : "Unexpected minute heartbeat error.",
    });
  }
});
