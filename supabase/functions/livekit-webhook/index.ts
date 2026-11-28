import { WebhookReceiver } from "npm:livekit-server-sdk@2.20.1";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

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

  try {
    const authorization = req.headers.get("Authorization");

    if (!authorization) {
      return json({ error: "Missing LiveKit signature" }, 401);
    }

    const body = await req.text();
    const receiver = new WebhookReceiver(apiKey, apiSecret);

    // Verify the webhook signature before trusting its event data.
    const event = await receiver.receive(body, authorization);

    if (event.event !== "participant_joined") {
      return json({ received: true, ignored: true });
    }

    const roomName = event.room?.name;
    const identity = event.participant?.identity;

    if (!roomName || !identity) {
      return json({ received: true, ignored: true });
    }

    // Creator and viewer token identities are authenticated Supabase UUIDs.
    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    if (!uuidPattern.test(identity)) {
      return json({ received: true, ignored: true });
    }

    const supabase = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data, error } = await supabase.rpc(
      "record_live_session_viewer",
      {
        target_room_name: roomName,
        target_user_id: identity,
      }
    );

    if (error) {
      console.error("Viewer tracking failed:", error.message);
      return json({ error: "Could not record viewer" }, 500);
    }

    return json({ received: true, recorded: data === true });
  } catch (error) {
    console.error("LiveKit webhook verification failed:", error);
    return json({ error: "Invalid webhook signature or payload" }, 401);
  }
});