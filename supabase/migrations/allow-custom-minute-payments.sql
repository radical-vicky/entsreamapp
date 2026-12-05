BEGIN;

ALTER TABLE public.mpesa_minute_payments
  DROP CONSTRAINT IF EXISTS mpesa_minute_payments_amount_kes_check;

ALTER TABLE public.mpesa_minute_payments
  ADD CONSTRAINT mpesa_minute_payments_amount_kes_check
  CHECK (amount_kes BETWEEN 1 AND 150000);

CREATE OR REPLACE FUNCTION public.create_mpesa_minute_payment(
  target_user_id uuid,
  target_amount_kes integer,
  target_phone_number text
)
RETURNS uuid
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

  IF target_user_id IS NULL THEN
    RAISE EXCEPTION 'Invalid user.';
  END IF;

  IF target_amount_kes IS NULL
     OR target_amount_kes < 1
     OR target_amount_kes > 150000 THEN
    RAISE EXCEPTION 'Enter a whole-minute amount between 1 and 150000.';
  END IF;

  IF target_phone_number !~ '^254[17][0-9]{8}$' THEN
    RAISE EXCEPTION 'Invalid Kenyan M-Pesa phone number.';
  END IF;

  INSERT INTO public.mpesa_minute_payments (
    user_id,
    amount_kes,
    minutes,
    phone_number,
    status
  )
  VALUES (
    target_user_id,
    target_amount_kes,
    target_amount_kes,
    target_phone_number,
    'initiating'
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

COMMIT;
