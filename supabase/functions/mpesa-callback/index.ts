
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

function readMetadata(items: any[]): Record<string, any> {
  const result: Record<string, any> = {};

  for (const item of items ?? []) {
    if (item && typeof item.Name === "string") {
      result[item.Name] = item.Value;
    }
  }

  return result;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return json({ error: "Method not allowed." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !serviceKey) {
    console.error("M-Pesa callback configuration is incomplete.");
    return json(
      { ResultCode: 1, ResultDesc: "Server configuration error." },
      500,
    );
  }

  try {
    const payload = await req.json();
    const callback = payload?.Body?.stkCallback;

    if (
      !callback?.CheckoutRequestID ||
      !Number.isInteger(Number(callback.ResultCode))
    ) {
      console.error("Invalid Safaricom callback structure.");
      return json(
        { ResultCode: 1, ResultDesc: "Invalid callback structure." },
        400,
      );
    }

    const resultCode = Number(callback.ResultCode);
    const metadata = readMetadata(
      callback.CallbackMetadata?.Item ?? [],
    );

    const db = createClient(supabaseUrl, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const { data, error } = await db.rpc(
      "process_mpesa_minute_callback",
      {
        target_checkout_request_id: String(
          callback.CheckoutRequestID,
        ),
        target_result_code: resultCode,
        target_result_description: String(
          callback.ResultDesc ?? "",
        ),
        target_amount:
          metadata.Amount == null ? null : Number(metadata.Amount),
        target_receipt_number:
          metadata.MpesaReceiptNumber == null
            ? null
            : String(metadata.MpesaReceiptNumber),
        target_phone_number:
          metadata.PhoneNumber == null
            ? null
            : String(metadata.PhoneNumber),
        target_callback_payload: payload,
      },
    );

    if (error) {
      console.error(
        "M-Pesa callback database error:",
        error.message,
      );

      return json(
        { ResultCode: 1, ResultDesc: "Payment processing failed." },
        500,
      );
    }

    if (data?.accepted !== true) {
      console.error(
        "M-Pesa callback rejected:",
        data?.reason ?? "unknown_reason",
      );

      return json(
        { ResultCode: 1, ResultDesc: "Payment callback rejected." },
        500,
      );
    }

    console.log("M-Pesa callback processed:", {
      accepted: data.accepted,
      paid: data.paid === true,
      duplicate: data.duplicate === true,
      minutesCredited: data.minutes_credited ?? 0,
    });

    return json({
      ResultCode: 0,
      ResultDesc: "Callback processed.",
    });
  } catch (error) {
    console.error("M-Pesa callback error:", error);

    return json(
      { ResultCode: 1, ResultDesc: "Invalid callback." },
      400,
    );
  }
});
