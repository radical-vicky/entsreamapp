import { createClient } from "npm:@supabase/supabase-js@2";
import { RoomServiceClient } from "npm:livekit-server-sdk@2.20.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function respond(status: number, data: Record<string, unknown>) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return respond(405, { error: "Method not allowed." });
  }

  try {
    const authorization = req.headers.get("Authorization");

    if (!authorization?.startsWith("Bearer ")) {
      return respond(401, { error: "Authentication required." });
    }

    const accessToken = authorization.slice(7);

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
      return respond(500, { error: "Server configuration is incomplete." });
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
      return respond(401, { error: "Your session is invalid or expired." });
    }

    const body = await req.json().catch(() => null);
    const sessionId =
      typeof body?.sessionId === "string" ? body.sessionId.trim() : "";

    if (!sessionId) {
      return respond(400, { error: "A valid session ID is required." });
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const { data: session, error: sessionError } = await admin
      .from("live_sessions")
      .select("id, creator_id, room_name, status")
      .eq("id", sessionId)
      .maybeSingle();

    if (sessionError) {
      console.error("Session lookup failed:", sessionError);
      return respond(500, { error: "Could not retrieve the live session." });
    }

    if (!session) {
      return respond(404, { error: "Live session not found." });
    }

    if (session.creator_id !== user.id) {
      return respond(403, { error: "You cannot end another creator's session." });
    }

    if (session.status === "ended") {
      return respond(200, {
        success: true,
        alreadyEnded: true,
        sessionId: session.id,
      });
    }

    const roomService = new RoomServiceClient(
      livekitUrl,
      livekitApiKey,
      livekitApiSecret,
    );

    // Close the room if it still exists. This disconnects everyone in it.
    const rooms = await roomService.listRooms([session.room_name]);

    if (rooms.length > 0) {
      await roomService.deleteRoom(session.room_name);
    }

    const { error: updateError } = await admin
      .from("live_sessions")
      .update({
        status: "ended",
        ended_at: new Date().toISOString(),
      })
      .eq("id", session.id)
      .eq("creator_id", user.id)
      .eq("status", "live");

    if (updateError) {
      console.error("Session update failed:", updateError);
      return respond(500, { error: "The live room closed, but the session status could not be updated." });
    }

    return respond(200, {
      success: true,
      sessionId: session.id,
      message: "Broadcast ended successfully.",
    });
  } catch (error) {
    console.error("livekit-end error:", error);
    return respond(500, {
      error: error instanceof Error ? error.message : "Could not end the broadcast.",
    });
  }
});
