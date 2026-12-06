import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_MINUTE_PURCHASE = 150000;

const reply = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

function normalizeKenyanPhone(value: unknown): string | null {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (/^254[17]\d{8}$/.test(digits)) return digits;
  if (/^0[17]\d{8}$/.test(digits)) return `254${digits.slice(1)}`;
  if (/^[17]\d{8}$/.test(digits)) return `254${digits}`;
  return null;
}

function darajaTimestamp(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}${get("month")}${get("day")}${get("hour")}${get("minute")}${get("second")}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);

  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return reply({ error: "Authentication required." }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const consumerKey = Deno.env.get("MPESA_CONSUMER_KEY");
  const consumerSecret = Deno.env.get("MPESA_CONSUMER_SECRET");
  const passkey = Deno.env.get("MPESA_PASSKEY");
  const shortcode = Deno.env.get("MPESA_SHORTCODE");
  const callbackUrl = Deno.env.get("MPESA_CALLBACK_URL");
  const shortcodeType = (Deno.env.get("MPESA_SHORTCODE_TYPE") || "paybill").toLowerCase();
  
  // Read the environment variable
  const mpesaEnvironment = (Deno.env.get("MPESA_ENVIRONMENT") || "sandbox").toLowerCase();
  const isProduction = mpesaEnvironment === "production" || mpesaEnvironment === "prod";
  const baseUrl = isProduction 
    ? "https://api.safaricom.co.ke" 
    : "https://sandbox.safaricom.co.ke";

  // Determine Transaction Type dynamically based on secret
  const transactionType = (shortcodeType === "till" || shortcodeType === "buygoods")
    ? "CustomerBuyGoodsOnline"
    : "CustomerPayBillOnline";

  if (!supabaseUrl || !anonKey || !serviceKey || !consumerKey ||
      !consumerSecret || !passkey || !shortcode || !callbackUrl) {
    return reply({ error: "M-Pesa server configuration is incomplete." }, 500);
  }

  try {
    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: { user }, error: authError } =
      await authClient.auth.getUser(authorization.slice(7));

    if (authError || !user) {
      return reply({ error: "Your session is invalid or expired." }, 401);
    }

    const body = await req.json().catch(() => null);
    const amount = Number(body?.amountKes);
    const phone = normalizeKenyanPhone(body?.phoneNumber);

    if (!Number.isSafeInteger(amount) || amount < 1 || amount > MAX_MINUTE_PURCHASE) {
      return reply({
        error: `Enter a whole-minute amount between 1 and ${MAX_MINUTE_PURCHASE.toLocaleString("en-KE")}.`,
      }, 400);
    }

    if (!phone) {
      return reply({ error: "Enter a valid Kenyan M-Pesa phone number." }, 400);
    }

    const db = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: paymentId, error: createError } = await db.rpc(
      "create_mpesa_minute_payment",
      {
        target_user_id: user.id,
        target_amount_kes: amount,
        target_phone_number: phone,
      },
    );

    if (createError || !paymentId) {
      console.error("Could not create M-Pesa payment:", createError?.message);
      return reply({ error: "Could not create your payment. Please try again." }, 500);
    }

    try {
      const basic = btoa(`${consumerKey}:${consumerSecret}`);
      
      const tokenResponse = await fetch(
        `${baseUrl}/oauth/v1/generate?grant_type=client_credentials`,
        { headers: { Authorization: `Basic ${basic}` } },
      );
      const tokenData = await tokenResponse.json();

      if (!tokenResponse.ok || !tokenData.access_token) {
        throw new Error("Could not authenticate with Safaricom Daraja.");
      }

      const timestamp = darajaTimestamp();
      const password = btoa(`${shortcode}${passkey}${timestamp}`);

      const stkResponse = await fetch(
        `${baseUrl}/mpesa/stkpush/v1/processrequest`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${tokenData.access_token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            BusinessShortCode: shortcode,
            Password: password,
            Timestamp: timestamp,
            TransactionType: transactionType,
            Amount: amount,
            PartyA: phone,
            PartyB: shortcode,
            PhoneNumber: phone,
            CallBackURL: callbackUrl,
            AccountReference: "ENTSTREAM",
            TransactionDesc: `EntStream ${amount} minutes`,
          }),
        },
      );

      const stkData = await stkResponse.json();

      if (!stkResponse.ok || String(stkData.ResponseCode) !== "0" ||
          !stkData.CheckoutRequestID || !stkData.MerchantRequestID) {
        throw new Error(
          typeof stkData.errorMessage === "string"
            ? stkData.errorMessage
            : typeof stkData.ResponseDescription === "string"
              ? stkData.ResponseDescription
              : "Safaricom could not start the payment request.",
        );
      }

      const { error: attachError } = await db.rpc("attach_mpesa_minute_checkout", {
        target_payment_id: paymentId,
        target_merchant_request_id: String(stkData.MerchantRequestID),
        target_checkout_request_id: String(stkData.CheckoutRequestID),
      });

      if (attachError) {
        console.error("Could not attach Daraja checkout:", attachError.message);
        throw new Error("Payment was requested but could not be registered. Contact support before retrying.");
      }

      return reply({
        success: true,
        paymentId,
        checkoutRequestId: stkData.CheckoutRequestID,
        message: "STK Push sent. Enter your M-Pesa PIN on your phone to complete payment.",
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "STK Push failed.";
      await db.rpc("fail_mpesa_minute_initiation", {
        target_payment_id: paymentId,
        target_reason: reason,
      });
      console.error("Daraja STK Push failed:", reason);
      return reply({ error: reason }, 502);
    }
  } catch (error) {
    console.error("mpesa-stk-push error:", error);
    return reply({ error: "Could not start M-Pesa payment. Please try again." }, 500);
  }
});