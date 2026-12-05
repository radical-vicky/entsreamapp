
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

async function sha1(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-1", bytes);

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const authHeader = req.headers.get("Authorization");

    if (!authHeader) {
      return jsonResponse({ error: "Authentication required" }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: {
        headers: {
          Authorization: authHeader,
        },
      },
    });

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return jsonResponse({ error: "Please sign in again." }, 401);
    }

    const body = await req.json();
    const mediaType = body?.mediaType;

    if (mediaType !== "image" && mediaType !== "video") {
      return jsonResponse({ error: "Unsupported media type." }, 400);
    }

    const cloudName = Deno.env.get("CLOUDINARY_CLOUD_NAME");
    const apiKey = Deno.env.get("CLOUDINARY_API_KEY");
    const apiSecret = Deno.env.get("CLOUDINARY_API_SECRET");

    if (!cloudName || !apiKey || !apiSecret) {
      console.error("Cloudinary environment variables are missing.");
      return jsonResponse(
        { error: "Upload service is not configured." },
        500,
      );
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const folder = `entstream/creators/${user.id}`;
    const publicId = crypto.randomUUID();

    const parameters = {
      folder,
      public_id: publicId,
      timestamp: String(timestamp),
    };

    const signatureBase = Object.entries(parameters)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `${key}=${value}`)
      .join("&");

    const signature = await sha1(`${signatureBase}${apiSecret}`);

    return jsonResponse({
      cloudName,
      apiKey,
      timestamp,
      signature,
      folder,
      publicId,
      resourceType: mediaType,
    });
  } catch (error) {
    console.error("Cloudinary signing error:", error);
    return jsonResponse(
      { error: "Unable to prepare your upload." },
      500,
    );
  }
});
