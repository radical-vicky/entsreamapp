import { createClient } from "npm:@supabase/supabase-js@2";
import { AccessToken } from "npm:livekit-server-sdk@2.20.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function response(status: number, data: Record<string, unknown>) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: cors });
  }

  if (req.method !== "POST") {
    return response(405, { error: "POST required." });
  }

  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) {
      return response(401, { error: "Please sign in again." });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const livekitUrl = Deno.env.get("LIVEKIT_URL");
    const apiKey = Deno.env.get("LIVEKIT_API_KEY");
    const apiSecret = Deno.env.get("LIVEKIT_API_SECRET");

    if (!supabaseUrl || !anonKey || !serviceKey || !livekitUrl || !apiKey || !apiSecret) {
      console.error("Missing Supabase or LiveKit server configuration.");
      return response(500, { error: "Live broadcasting is not configured on the server." });
    }

    const authClient = createClient(supabaseUrl, anonKey);
    const { data: authData, error: authError } =
      await authClient.auth.getUser(authorization.slice(7));

    if (authError || !authData.user) {
      return response(401, { error: "Your login session is invalid. Sign in again." });
    }

    const user = authData.user;
    const admin = createClient(supabaseUrl, serviceKey);

    const body = await req.json().catch(() => ({}));
    const action = body.action;

    if (action !== "start" && action !== "join" && action !== "resume") {
      return response(400, { error: "Invalid broadcast action." });
    }

    let session: {
      id: string;
      room_name: string;
      creator_id: string;
      title: string;
    } | null = null;

    let role: "creator" | "viewer";

    if (action === "start") {
      const title = typeof body.title === "string" ? body.title.trim() : "";

      if (title.length < 3 || title.length > 100) {
        return response(400, { error: "Your live title must be between 3 and 100 characters." });
      }

      const { data: profile, error: profileError } = await admin
        .from("profiles")
        .select("age_verified")
        .eq("id", user.id)
        .maybeSingle();

      if (profileError) {
        console.error("Profile lookup:", profileError);
        return response(500, { error: "Could not check your account eligibility." });
      }

      if (!profile?.age_verified) {
        return response(403, { error: "Complete age verification before broadcasting." });
      }

      const { data: verification, error: verificationError } = await admin
        .from("creator_verifications")
        .select("status")
        .eq("user_id", user.id)
        .maybeSingle();

      if (verificationError) {
        console.error("Verification lookup:", verificationError);
        return response(500, { error: "Could not check creator verification." });
      }

      if (verification?.status !== "approved") {
        return response(403, { error: "Your creator account must be approved before going live." });
      }

      const { data: active, error: activeError } = await admin
        .from("live_sessions")
        .select("id")
        .eq("creator_id", user.id)
        .eq("status", "live")
        .limit(1);

      if (activeError) {
        console.error("Active session lookup:", activeError);
        return response(500, { error: "Could not check your active broadcasts." });
      }

      if (active?.length) {
        return response(409, { error: "You already have an active live session. End it before starting another." });
      }

      const roomName = `entstream-${crypto.randomUUID()}`;

      const { data: created, error: insertError } = await admin
        .from("live_sessions")
        .insert({
          creator_id: user.id,
          title,
          room_name: roomName,
          status: "live",
    thumbnail_url:
      typeof body.thumbnailUrl === "string" &&
      body.thumbnailUrl.length <= 2048
        ? body.thumbnailUrl
        : null,
        })
        .select("id, room_name, creator_id, title")
        .single();

      if (insertError || !created) {
        console.error("Session creation:", insertError);
        return response(500, { error: "Could not create your live session. Please try again." });
      }

      session = created;
      role = "creator";
    } else if (action === "resume") {
      const sessionId =
        typeof body.sessionId === "string" ? body.sessionId : "";

      if (!sessionId) {
        return response(400, { error: "Live session ID is required." });
      }

      // Only the owner can resume their own active broadcast.
      const { data: found, error: findError } = await admin
        .from("live_sessions")
        .select("id, room_name, creator_id, title")
        .eq("id", sessionId)
        .eq("creator_id", user.id)
        .eq("status", "live")
        .maybeSingle();

      if (findError) {
        console.error("Creator resume lookup:", findError);
        return response(500, {
          error: "Could not load your active broadcast.",
        });
      }

      if (!found) {
        return response(404, {
          error: "Your active broadcast could not be found. It may have ended.",
        });
      }

      session = found;
      role = "creator";
    } else {
      const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";

      if (!sessionId) {
        return response(400, { error: "Live session ID is required." });
      }

      const { data: found, error: findError } = await admin
        .from("live_sessions")
        .select("id, room_name, creator_id, title")
        .eq("id", sessionId)
        .eq("status", "live")
        .maybeSingle();

      if (findError) {
        console.error("Viewer session lookup:", findError);
        return response(500, { error: "Could not load this live session." });
      }

      if (!found) {
        return response(404, { error: "This live session has ended or does not exist." });
      }

      session = found;
      role = "viewer";
    }

    try {
      const token = new AccessToken(apiKey, apiSecret, {
        identity: user.id,
        name: user.user_metadata?.full_name || user.email || "EntStream user",
        ttl: "2h",
      });

      token.addGrant({
        roomJoin: true,
        room: session.room_name,
        canSubscribe: true,
        canPublish: role === "creator",
        canPublishData: true,
      });

      const jwt = await token.toJwt();

      return response(200, {
        token: jwt,
        serverUrl: livekitUrl,
        sessionId: session.id,
        roomName: session.room_name,
        role,
        title: session.title,
      });
    } catch (tokenError) {
      console.error("LiveKit token creation:", tokenError);

      if (role === "creator" && action === "start") {
        await admin.from("live_sessions")
          .update({ status: "ended", ended_at: new Date().toISOString() })
          .eq("id", session.id)
          .eq("creator_id", user.id);
      }

      return response(500, { error: "Could not create the broadcast connection." });
    }
  } catch (error) {
    console.error("livekit-token:", error);
    return response(500, {
      error: error instanceof Error ? error.message : "Unexpected server error.",
    });
  }
});