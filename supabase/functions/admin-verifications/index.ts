import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return response({ error: "Method not allowed." }, 405);
  }

  try {
    const authorization = req.headers.get("Authorization");

    if (!authorization?.startsWith("Bearer ")) {
      return response({ error: "Authentication required." }, 401);
    }

    const token = authorization.slice(7).trim();

    if (!token) {
      return response({ error: "Invalid authentication token." }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return response({ error: "Server configuration is incomplete." }, 500);
    }

    // Validate the caller's actual Supabase session.
    const authClient = createClient(supabaseUrl, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const {
      data: { user },
      error: authError,
    } = await authClient.auth.getUser(token);

    if (authError || !user) {
      return response({ error: "Your session is invalid or expired." }, 401);
    }

    // Only trusted app_metadata can grant administrator privileges.
    // user_metadata is deliberately not accepted.
    if (user.app_metadata?.entstream_admin !== true) {
      return response({ error: "Administrator access required." }, 403);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const body = await req.json().catch(() => null);

    if (!body || typeof body.action !== "string") {
      return response({ error: "Invalid request." }, 400);
    }

    if (body.action === "list") {
      const { data, error } = await adminClient
        .from("creator_verifications")
        .select(
          "user_id, full_name, phone, message, status, rejection_reason, submitted_at, reviewed_at"
        )
        .order("submitted_at", { ascending: false })
        .limit(500);

      if (error) {
        console.error("Verification list error:", error);
        return response({ error: "Could not load applications." }, 500);
      }

      return response({ applications: data ?? [] });
    }

    if (body.action === "review") {
      const userId =
        typeof body.userId === "string" ? body.userId.trim() : "";

      const status = body.status;
      const reason =
        typeof body.reason === "string" ? body.reason.trim() : "";

      const uuidPattern =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

      if (!uuidPattern.test(userId)) {
        return response({ error: "A valid applicant ID is required." }, 400);
      }

      if (userId === user.id) {
        return response(
          { error: "You cannot review your own creator application." },
          403
        );
      }

      if (status !== "approved" && status !== "rejected") {
        return response(
          { error: "Choose approved or rejected." },
          400
        );
      }

      if (status === "rejected" && reason.length < 5) {
        return response(
          { error: "Provide a clear rejection reason." },
          400
        );
      }

      if (reason.length > 1000) {
        return response({ error: "The review reason is too long." }, 400);
      }

      const { data: application, error: updateError } = await adminClient
        .from("creator_verifications")
        .update({
          status,
          rejection_reason: status === "rejected" ? reason : null,
          reviewed_at: new Date().toISOString(),
        })
        .eq("user_id", userId)
        .select(
          "user_id, full_name, phone, message, status, rejection_reason, submitted_at, reviewed_at"
        )
        .maybeSingle();

      if (updateError) {
        console.error("Verification review error:", updateError);
        return response({ error: "Could not update the application." }, 500);
      }

      if (!application) {
        return response({ error: "Application not found." }, 404);
      }

      return response({
        success: true,
        application,
      });
    }

    return response({ error: "Unknown action." }, 400);
  } catch (error) {
    console.error("Admin verification function error:", error);
    return response({ error: "An unexpected server error occurred." }, 500);
  }
});