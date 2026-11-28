CREATE TABLE IF NOT EXISTS public.creator_withdrawal_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    creator_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    currency TEXT NOT NULL DEFAULT 'KES',
    payout_method TEXT NOT NULL,
    payout_account TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'paid', 'rejected')),
    admin_note TEXT,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ,
    paid_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS creator_withdrawal_requests_creator_idx
ON public.creator_withdrawal_requests (creator_id, requested_at DESC);

CREATE INDEX IF NOT EXISTS creator_withdrawal_requests_status_idx
ON public.creator_withdrawal_requests (status, requested_at DESC);

ALTER TABLE public.creator_withdrawal_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.creator_withdrawal_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.creator_withdrawal_requests TO authenticated;
GRANT ALL ON public.creator_withdrawal_requests TO service_role;

DROP POLICY IF EXISTS "Creators can view own withdrawal requests"
ON public.creator_withdrawal_requests;

CREATE POLICY "Creators can view own withdrawal requests"
ON public.creator_withdrawal_requests
FOR SELECT TO authenticated
USING (creator_id = auth.uid());

CREATE OR REPLACE FUNCTION public.request_creator_withdrawal(
    requested_amount NUMERIC,
    requested_method TEXT,
    requested_account TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    current_user_id UUID := auth.uid();
    wallet_balance NUMERIC(12,2);
    pending_amount NUMERIC(12,2);
    available_amount NUMERIC(12,2);
    new_request_id UUID;
BEGIN
    IF current_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    IF requested_amount IS NULL OR requested_amount <= 0 THEN
        RAISE EXCEPTION 'Enter a valid withdrawal amount.';
    END IF;

    IF requested_method IS NULL OR length(trim(requested_method)) = 0
       OR length(requested_method) > 40 THEN
        RAISE EXCEPTION 'Enter a valid payout method.';
    END IF;

    IF requested_account IS NULL OR length(trim(requested_account)) < 5
       OR length(requested_account) > 120 THEN
        RAISE EXCEPTION 'Enter valid payout account details.';
    END IF;

    SELECT balance
    INTO wallet_balance
    FROM public.creator_wallets
    WHERE creator_id = current_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Your wallet is not available yet.';
    END IF;

    SELECT COALESCE(SUM(amount), 0)
    INTO pending_amount
    FROM public.creator_withdrawal_requests
    WHERE creator_id = current_user_id
      AND status = 'pending';

    available_amount := wallet_balance - pending_amount;

    IF requested_amount > available_amount THEN
        RAISE EXCEPTION 'Insufficient available balance. Available: KSh %',
            available_amount;
    END IF;

    INSERT INTO public.creator_withdrawal_requests (
        creator_id, amount, payout_method, payout_account
    )
    VALUES (
        current_user_id,
        round(requested_amount, 2),
        trim(requested_method),
        trim(requested_account)
    )
    RETURNING id INTO new_request_id;

    RETURN new_request_id;
END;
$$;

REVOKE ALL ON FUNCTION public.request_creator_withdrawal(NUMERIC, TEXT, TEXT)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.request_creator_withdrawal(NUMERIC, TEXT, TEXT)
TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_process_withdrawal(
    target_request_id UUID,
    decision TEXT,
    review_note TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    withdrawal_row public.creator_withdrawal_requests%ROWTYPE;
    current_balance NUMERIC(12,2);
BEGIN
    IF decision NOT IN ('paid', 'rejected') THEN
        RAISE EXCEPTION 'Invalid withdrawal decision.';
    END IF;

    SELECT *
    INTO withdrawal_row
    FROM public.creator_withdrawal_requests
    WHERE id = target_request_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Withdrawal request not found.';
    END IF;

    IF withdrawal_row.status <> 'pending' THEN
        RAISE EXCEPTION 'This withdrawal has already been reviewed.';
    END IF;

    IF decision = 'paid' THEN
        SELECT balance
        INTO current_balance
        FROM public.creator_wallets
        WHERE creator_id = withdrawal_row.creator_id
        FOR UPDATE;

        IF NOT FOUND OR current_balance < withdrawal_row.amount THEN
            RAISE EXCEPTION 'Wallet balance is insufficient to pay this request.';
        END IF;

        UPDATE public.creator_wallets
        SET balance = balance - withdrawal_row.amount,
            updated_at = NOW()
        WHERE creator_id = withdrawal_row.creator_id;

        INSERT INTO public.creator_wallet_transactions (
            creator_id,
            session_id,
            amount,
            currency,
            transaction_type,
            description
        )
        VALUES (
            withdrawal_row.creator_id,
            NULL,
            -withdrawal_row.amount,
            withdrawal_row.currency,
            'withdrawal',
            'Creator withdrawal paid'
        );

        UPDATE public.creator_withdrawal_requests
        SET status = 'paid',
            admin_note = review_note,
            reviewed_at = NOW(),
            paid_at = NOW()
        WHERE id = target_request_id;
    ELSE
        UPDATE public.creator_withdrawal_requests
        SET status = 'rejected',
            admin_note = review_note,
            reviewed_at = NOW()
        WHERE id = target_request_id;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_process_withdrawal(UUID, TEXT, TEXT)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_process_withdrawal(UUID, TEXT, TEXT)
TO service_role;
