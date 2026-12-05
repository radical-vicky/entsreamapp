BEGIN;

CREATE TABLE IF NOT EXISTS public.mpesa_minute_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount_kes INTEGER NOT NULL CHECK (amount_kes IN (35, 50, 70, 100, 130, 160)),
  minutes INTEGER NOT NULL CHECK (minutes = amount_kes),
  phone_number TEXT NOT NULL CHECK (phone_number ~ '^254[17][0-9]{8}$'),
  status TEXT NOT NULL DEFAULT 'initiating'
    CHECK (status IN ('initiating', 'pending', 'paid', 'failed')),
  merchant_request_id TEXT,
  checkout_request_id TEXT UNIQUE,
  mpesa_receipt_number TEXT UNIQUE,
  result_code INTEGER,
  result_description TEXT,
  callback_payload JSONB,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS mpesa_minute_payments_user_created_idx
  ON public.mpesa_minute_payments(user_id, created_at DESC);

ALTER TABLE public.mpesa_minute_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mpesa_minute_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mpesa_minute_payments TO authenticated;

DROP POLICY IF EXISTS mpesa_minute_payments_read_own
  ON public.mpesa_minute_payments;
CREATE POLICY mpesa_minute_payments_read_own
  ON public.mpesa_minute_payments
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

GRANT ALL ON public.mpesa_minute_payments TO service_role;

CREATE OR REPLACE FUNCTION public.create_mpesa_minute_payment(
  target_user_id UUID,
  target_amount_kes INTEGER,
  target_phone_number TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_id UUID;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role authorization required.';
  END IF;

  IF target_amount_kes NOT IN (35, 50, 70, 100, 130, 160) THEN
    RAISE EXCEPTION 'Unsupported minute package.';
  END IF;

  IF target_phone_number !~ '^254[17][0-9]{8}$' THEN
    RAISE EXCEPTION 'Invalid Kenyan M-Pesa phone number.';
  END IF;

  INSERT INTO public.mpesa_minute_payments (
    user_id, amount_kes, minutes, phone_number, status
  )
  VALUES (
    target_user_id, target_amount_kes, target_amount_kes,
    target_phone_number, 'initiating'
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.attach_mpesa_minute_checkout(
  target_payment_id UUID,
  target_merchant_request_id TEXT,
  target_checkout_request_id TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role authorization required.';
  END IF;

  UPDATE public.mpesa_minute_payments
  SET merchant_request_id = target_merchant_request_id,
      checkout_request_id = target_checkout_request_id,
      status = 'pending',
      updated_at = NOW()
  WHERE id = target_payment_id
    AND status = 'initiating';

  RETURN FOUND;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fail_mpesa_minute_initiation(
  target_payment_id UUID,
  target_reason TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role authorization required.';
  END IF;

  UPDATE public.mpesa_minute_payments
  SET status = 'failed',
      result_description = LEFT(COALESCE(target_reason, 'STK Push could not be initiated.'), 500),
      updated_at = NOW()
  WHERE id = target_payment_id
    AND status = 'initiating';

  RETURN FOUND;
END;
$function$;

CREATE OR REPLACE FUNCTION public.process_mpesa_minute_callback(
  target_checkout_request_id TEXT,
  target_result_code INTEGER,
  target_result_description TEXT,
  target_amount NUMERIC,
  target_receipt_number TEXT,
  target_phone_number TEXT,
  target_callback_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_payment public.mpesa_minute_payments%ROWTYPE;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role authorization required.';
  END IF;

  SELECT * INTO v_payment
  FROM public.mpesa_minute_payments
  WHERE checkout_request_id = target_checkout_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('accepted', false, 'reason', 'unknown_checkout');
  END IF;

  IF v_payment.status = 'paid' THEN
    RETURN jsonb_build_object('accepted', true, 'duplicate', true);
  END IF;

  IF v_payment.status <> 'pending' THEN
    RETURN jsonb_build_object('accepted', false, 'reason', 'payment_not_pending');
  END IF;

  IF target_result_code <> 0 THEN
    UPDATE public.mpesa_minute_payments
    SET status = 'failed',
        result_code = target_result_code,
        result_description = LEFT(COALESCE(target_result_description, 'Payment failed.'), 500),
        callback_payload = target_callback_payload,
        updated_at = NOW()
    WHERE id = v_payment.id;

    RETURN jsonb_build_object('accepted', true, 'paid', false);
  END IF;

  IF target_amount IS NULL
     OR target_amount <> v_payment.amount_kes
     OR target_receipt_number IS NULL
     OR LENGTH(TRIM(target_receipt_number)) = 0
     OR target_phone_number IS DISTINCT FROM v_payment.phone_number THEN
    RETURN jsonb_build_object('accepted', false, 'reason', 'callback_details_mismatch');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.mpesa_minute_payments
    WHERE mpesa_receipt_number = target_receipt_number
      AND id <> v_payment.id
  ) THEN
    RETURN jsonb_build_object('accepted', false, 'reason', 'receipt_already_used');
  END IF;

  UPDATE public.minute_wallets
  SET paid_seconds = paid_seconds + (v_payment.minutes * 60),
      updated_at = NOW()
  WHERE user_id = v_payment.user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Minute wallet does not exist for payment owner.';
  END IF;

  INSERT INTO public.minute_wallet_transactions (
    user_id, transaction_type, free_seconds_delta,
    paid_seconds_delta, description, reference_id
  )
  VALUES (
    v_payment.user_id, 'purchase', 0,
    v_payment.minutes * 60,
    'M-Pesa purchase: ' || v_payment.minutes || ' EntStream minutes',
    v_payment.id
  );

  UPDATE public.mpesa_minute_payments
  SET status = 'paid',
      result_code = target_result_code,
      result_description = LEFT(COALESCE(target_result_description, 'Payment successful.'), 500),
      mpesa_receipt_number = target_receipt_number,
      callback_payload = target_callback_payload,
      paid_at = NOW(),
      updated_at = NOW()
  WHERE id = v_payment.id;

  RETURN jsonb_build_object(
    'accepted', true,
    'paid', true,
    'minutes_credited', v_payment.minutes
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.create_mpesa_minute_payment(UUID, INTEGER, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.attach_mpesa_minute_checkout(UUID, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fail_mpesa_minute_initiation(UUID, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.process_mpesa_minute_callback(TEXT, INTEGER, TEXT, NUMERIC, TEXT, TEXT, JSONB)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_mpesa_minute_payment(UUID, INTEGER, TEXT)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.attach_mpesa_minute_checkout(UUID, TEXT, TEXT)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_mpesa_minute_initiation(UUID, TEXT)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.process_mpesa_minute_callback(TEXT, INTEGER, TEXT, NUMERIC, TEXT, TEXT, JSONB)
  TO service_role;

COMMIT;
