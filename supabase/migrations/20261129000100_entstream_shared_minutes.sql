
BEGIN;

-- ============================================================
-- 1. SHARED MINUTE WALLETS
-- ============================================================

CREATE TABLE IF NOT EXISTS public.minute_wallets (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    free_seconds BIGINT NOT NULL DEFAULT 0 CHECK (free_seconds >= 0),
    paid_seconds BIGINT NOT NULL DEFAULT 0 CHECK (paid_seconds >= 0),
    welcome_granted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- 2. MINUTE TRANSACTION LEDGER
-- ============================================================

CREATE TABLE IF NOT EXISTS public.minute_wallet_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    transaction_type TEXT NOT NULL CHECK (
        transaction_type IN (
            'welcome_grant', 'purchase', 'viewer_usage',
            'broadcast_usage', 'adjustment', 'refund'
        )
    ),
    free_seconds_delta BIGINT NOT NULL DEFAULT 0,
    paid_seconds_delta BIGINT NOT NULL DEFAULT 0,
    description TEXT,
    reference_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (free_seconds_delta <> 0 OR paid_seconds_delta <> 0)
);

CREATE INDEX IF NOT EXISTS minute_wallet_transactions_user_created_idx
ON public.minute_wallet_transactions(user_id, created_at DESC);

-- ============================================================
-- 3. LIVE MINUTE USAGE
-- ============================================================

CREATE TABLE IF NOT EXISTS public.live_minute_usage (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID REFERENCES public.live_sessions(id) ON DELETE SET NULL,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    creator_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    role TEXT NOT NULL CHECK (role IN ('viewer', 'broadcaster')),
    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'ended')),
    started_at TIMESTAMPTZ NOT NULL DEFAULT CLOCK_TIMESTAMP(),
    last_settled_at TIMESTAMPTZ NOT NULL DEFAULT CLOCK_TIMESTAMP(),
    ended_at TIMESTAMPTZ,
    free_seconds_used BIGINT NOT NULL DEFAULT 0 CHECK (free_seconds_used >= 0),
    paid_seconds_used BIGINT NOT NULL DEFAULT 0 CHECK (paid_seconds_used >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS live_minute_usage_one_active_per_user
ON public.live_minute_usage(user_id)
WHERE status = 'active' AND user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS live_minute_usage_session_idx
ON public.live_minute_usage(session_id);

CREATE INDEX IF NOT EXISTS live_minute_usage_user_status_idx
ON public.live_minute_usage(user_id, status);

-- ============================================================
-- 4. USAGE SETTLEMENTS
-- ============================================================

CREATE TABLE IF NOT EXISTS public.minute_usage_settlements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usage_id UUID REFERENCES public.live_minute_usage(id) ON DELETE SET NULL,
    session_id UUID REFERENCES public.live_sessions(id) ON DELETE SET NULL,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    creator_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    role TEXT NOT NULL CHECK (role IN ('viewer', 'broadcaster')),
    settled_from TIMESTAMPTZ NOT NULL,
    settled_to TIMESTAMPTZ NOT NULL,
    free_seconds BIGINT NOT NULL DEFAULT 0 CHECK (free_seconds >= 0),
    paid_seconds BIGINT NOT NULL DEFAULT 0 CHECK (paid_seconds >= 0),
    gross_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (gross_amount >= 0),
    creator_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (creator_amount >= 0),
    platform_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (platform_amount >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (settled_to >= settled_from),
    UNIQUE (usage_id, settled_from, settled_to)
);

CREATE INDEX IF NOT EXISTS minute_usage_settlements_creator_idx
ON public.minute_usage_settlements(creator_id, created_at DESC);

CREATE INDEX IF NOT EXISTS minute_usage_settlements_session_idx
ON public.minute_usage_settlements(session_id);

-- ============================================================
-- 5. PLATFORM REVENUE
-- ============================================================

CREATE TABLE IF NOT EXISTS public.entstream_minute_revenue (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    settlement_id UUID UNIQUE
        REFERENCES public.minute_usage_settlements(id) ON DELETE SET NULL,
    session_id UUID REFERENCES public.live_sessions(id) ON DELETE SET NULL,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    creator_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    revenue_type TEXT NOT NULL CHECK (
        revenue_type IN ('viewer_minutes', 'broadcast_minutes')
    ),
    gross_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (gross_amount >= 0),
    creator_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (creator_amount >= 0),
    platform_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (platform_amount >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS entstream_minute_revenue_created_idx
ON public.entstream_minute_revenue(created_at DESC);

-- ============================================================
-- 6. REMOVE OLD FIXED REWARD AND UNIQUE SESSION CONSTRAINT
-- ============================================================

DROP TRIGGER IF EXISTS entstream_live_reward_on_end
ON public.live_sessions;

ALTER TABLE public.creator_wallet_transactions
DROP CONSTRAINT IF EXISTS creator_reward_once_per_session;

ALTER TABLE public.creator_wallet_transactions
ADD COLUMN IF NOT EXISTS minute_settlement_id UUID;

ALTER TABLE public.creator_wallet_transactions
DROP CONSTRAINT IF EXISTS creator_wallet_transactions_transaction_type_check;

ALTER TABLE public.creator_wallet_transactions
ADD CONSTRAINT creator_wallet_transactions_transaction_type_check
CHECK (
    transaction_type IN (
        'live_reward', 'viewer_earnings', 'withdrawal', 'adjustment'
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS creator_wallet_transactions_minute_settlement_unique
ON public.creator_wallet_transactions(minute_settlement_id)
WHERE minute_settlement_id IS NOT NULL;

-- ============================================================
-- 7. NEW USER PROFILE AND 50-MINUTE WELCOME GRANT
-- ============================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    INSERT INTO public.profiles (id, email, full_name, phone)
    VALUES (
        NEW.id,
        NEW.email,
        NEW.raw_user_meta_data->>'full_name',
        NEW.raw_user_meta_data->>'phone'
    )
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.minute_wallets (
        user_id, free_seconds, paid_seconds, welcome_granted_at
    )
    VALUES (NEW.id, 3000, 0, CLOCK_TIMESTAMP())
    ON CONFLICT (user_id) DO NOTHING;

    INSERT INTO public.minute_wallet_transactions (
        user_id, transaction_type, free_seconds_delta,
        paid_seconds_delta, description
    )
    SELECT
        NEW.id, 'welcome_grant', 3000, 0,
        'One-time welcome grant of 50 free minutes'
    WHERE EXISTS (
        SELECT 1
        FROM public.minute_wallets
        WHERE user_id = NEW.id
          AND welcome_granted_at IS NOT NULL
          AND free_seconds = 3000
          AND paid_seconds = 0
    )
    AND NOT EXISTS (
        SELECT 1
        FROM public.minute_wallet_transactions
        WHERE user_id = NEW.id
          AND transaction_type = 'welcome_grant'
    );

    RETURN NEW;
END;
$function$;

-- ============================================================
-- 8. START MINUTE USAGE
-- ============================================================

CREATE OR REPLACE FUNCTION public.start_live_minute_usage(
    target_user_id UUID,
    target_session_id UUID,
    target_role TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
    v_session public.live_sessions%ROWTYPE;
    v_wallet public.minute_wallets%ROWTYPE;
    v_existing public.live_minute_usage%ROWTYPE;
    v_usage_id UUID;
BEGIN
    IF COALESCE(auth.role(), '') <> 'service_role' THEN
        RAISE EXCEPTION 'Service role authorization required.';
    END IF;

    IF target_user_id IS NULL OR target_session_id IS NULL THEN
        RAISE EXCEPTION 'User and live session are required.';
    END IF;

    IF target_role NOT IN ('viewer', 'broadcaster') THEN
        RAISE EXCEPTION 'Invalid usage role.';
    END IF;

    SELECT * INTO v_session
    FROM public.live_sessions
    WHERE id = target_session_id AND status = 'live'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Live session is not active.';
    END IF;

    IF target_role = 'broadcaster'
       AND v_session.creator_id IS DISTINCT FROM target_user_id THEN
        RAISE EXCEPTION 'Only the session creator can start broadcaster usage.';
    END IF;

    IF target_role = 'viewer'
       AND v_session.creator_id = target_user_id THEN
        RAISE EXCEPTION 'The broadcaster cannot join their own session as a viewer.';
    END IF;

    SELECT * INTO v_wallet
    FROM public.minute_wallets
    WHERE user_id = target_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Minute wallet does not exist.';
    END IF;

    IF v_wallet.free_seconds + v_wallet.paid_seconds <= 0 THEN
        RAISE EXCEPTION 'Your minute balance is exhausted.';
    END IF;

    SELECT * INTO v_existing
    FROM public.live_minute_usage
    WHERE user_id = target_user_id AND status = 'active'
    FOR UPDATE;

    IF FOUND THEN
        IF v_existing.session_id = target_session_id
           AND v_existing.role = target_role THEN
            RETURN v_existing.id;
        END IF;

        RAISE EXCEPTION 'You already have an active minute usage session.';
    END IF;

    INSERT INTO public.live_minute_usage (
        session_id, user_id, creator_id, role, status,
        started_at, last_settled_at
    )
    VALUES (
        target_session_id, target_user_id, v_session.creator_id,
        target_role, 'active', CLOCK_TIMESTAMP(), CLOCK_TIMESTAMP()
    )
    RETURNING id INTO v_usage_id;

    RETURN v_usage_id;
END;
$function$;

-- ============================================================
-- 9. SETTLE MINUTE USAGE
-- ============================================================

CREATE OR REPLACE FUNCTION public.settle_live_minute_usage(
    target_usage_id UUID,
    should_stop BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
    v_usage public.live_minute_usage%ROWTYPE;
    v_wallet public.minute_wallets%ROWTYPE;
    v_now TIMESTAMPTZ;
    v_elapsed BIGINT;
    v_settle_to TIMESTAMPTZ;
    v_free_charge BIGINT := 0;
    v_paid_charge BIGINT := 0;
    v_free_remaining BIGINT;
    v_paid_remaining BIGINT;
    v_gross NUMERIC(12,2) := 0;
    v_creator_amount NUMERIC(12,2) := 0;
    v_platform_amount NUMERIC(12,2) := 0;
    v_previous_paid BIGINT := 0;
    v_previous_gross NUMERIC(12,2) := 0;
    v_previous_creator NUMERIC(12,2) := 0;
    v_new_paid BIGINT := 0;
    v_new_gross NUMERIC(12,2) := 0;
    v_new_creator NUMERIC(12,2) := 0;
    v_settlement_id UUID;
    v_exhausted BOOLEAN := FALSE;
    v_final_status TEXT;
BEGIN
    IF COALESCE(auth.role(), '') <> 'service_role' THEN
        RAISE EXCEPTION 'Service role authorization required.';
    END IF;

    SELECT * INTO v_usage
    FROM public.live_minute_usage
    WHERE id = target_usage_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Minute usage record not found.';
    END IF;

    IF v_usage.status = 'ended' THEN
        RETURN jsonb_build_object(
            'usage_id', v_usage.id,
            'status', 'ended',
            'free_seconds_used', v_usage.free_seconds_used,
            'paid_seconds_used', v_usage.paid_seconds_used,
            'remaining_seconds', 0,
            'exhausted', TRUE
        );
    END IF;

    v_now := CLOCK_TIMESTAMP();

    v_elapsed := GREATEST(
        0,
        FLOOR(EXTRACT(EPOCH FROM (v_now - v_usage.last_settled_at)))::BIGINT
    );

    v_settle_to := v_usage.last_settled_at
        + make_interval(secs => v_elapsed::DOUBLE PRECISION);

    SELECT * INTO v_wallet
    FROM public.minute_wallets
    WHERE user_id = v_usage.user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Minute wallet not found.';
    END IF;

    v_free_remaining := v_wallet.free_seconds;
    v_paid_remaining := v_wallet.paid_seconds;

    v_free_charge := LEAST(v_elapsed, v_free_remaining);
    v_paid_charge := LEAST(
        GREATEST(v_elapsed - v_free_charge, 0),
        v_paid_remaining
    );

    v_exhausted :=
        (v_free_charge + v_paid_charge < v_elapsed)
        OR (
            v_free_remaining - v_free_charge
            + v_paid_remaining - v_paid_charge = 0
        );

    v_free_remaining := v_free_remaining - v_free_charge;
    v_paid_remaining := v_paid_remaining - v_paid_charge;

    IF v_elapsed > 0 THEN
        UPDATE public.minute_wallets
        SET free_seconds = v_free_remaining,
            paid_seconds = v_paid_remaining,
            updated_at = v_now
        WHERE user_id = v_usage.user_id;

        INSERT INTO public.minute_wallet_transactions (
            user_id, transaction_type, free_seconds_delta,
            paid_seconds_delta, description, reference_id
        )
        VALUES (
            v_usage.user_id,
            CASE WHEN v_usage.role = 'viewer'
                THEN 'viewer_usage' ELSE 'broadcast_usage' END,
            -v_free_charge,
            -v_paid_charge,
            CASE WHEN v_usage.role = 'viewer'
                THEN 'Live stream viewing usage'
                ELSE 'Live broadcast usage' END,
            v_usage.id
        );

        IF v_usage.role = 'viewer' AND v_paid_charge > 0 THEN
            SELECT
                COALESCE(SUM(paid_seconds), 0),
                COALESCE(SUM(gross_amount), 0),
                COALESCE(SUM(creator_amount), 0)
            INTO
                v_previous_paid, v_previous_gross, v_previous_creator
            FROM public.minute_usage_settlements
            WHERE usage_id = v_usage.id;

            v_new_paid := v_previous_paid + v_paid_charge;
            v_new_gross := ROUND(v_new_paid::NUMERIC / 60, 2);
            v_new_creator := ROUND(v_new_paid::NUMERIC * 0.80 / 60, 2);

            v_gross := v_new_gross - v_previous_gross;
            v_creator_amount := v_new_creator - v_previous_creator;
            v_platform_amount := v_gross - v_creator_amount;

        ELSIF v_usage.role = 'broadcaster' AND v_paid_charge > 0 THEN
            v_gross := ROUND(v_paid_charge::NUMERIC / 60, 2);
            v_creator_amount := 0;
            v_platform_amount := v_gross;
        END IF;

        INSERT INTO public.minute_usage_settlements (
            usage_id, session_id, user_id, creator_id, role,
            settled_from, settled_to, free_seconds, paid_seconds,
            gross_amount, creator_amount, platform_amount
        )
        VALUES (
            v_usage.id, v_usage.session_id, v_usage.user_id,
            v_usage.creator_id, v_usage.role,
            v_usage.last_settled_at, v_settle_to,
            v_free_charge, v_paid_charge,
            v_gross, v_creator_amount, v_platform_amount
        )
        ON CONFLICT (usage_id, settled_from, settled_to)
        DO NOTHING
        RETURNING id INTO v_settlement_id;

        IF v_usage.role = 'viewer'
           AND v_creator_amount > 0
           AND v_settlement_id IS NOT NULL THEN

            INSERT INTO public.creator_wallets (creator_id, balance)
            VALUES (v_usage.creator_id, 0)
            ON CONFLICT (creator_id) DO NOTHING;

            UPDATE public.creator_wallets
            SET balance = balance + v_creator_amount
            WHERE creator_id = v_usage.creator_id;

            INSERT INTO public.creator_wallet_transactions (
                creator_id, session_id, amount, currency,
                transaction_type, description, minute_settlement_id
            )
            VALUES (
                v_usage.creator_id, v_usage.session_id,
                v_creator_amount, 'KES', 'viewer_earnings',
                'Earnings from paid viewer minutes', v_settlement_id
            )
            ON CONFLICT (minute_settlement_id)
            WHERE minute_settlement_id IS NOT NULL
            DO NOTHING;
        END IF;

        IF v_settlement_id IS NOT NULL AND v_gross > 0 THEN
            INSERT INTO public.entstream_minute_revenue (
                settlement_id, session_id, user_id, creator_id,
                revenue_type, gross_amount, creator_amount, platform_amount
            )
            VALUES (
                v_settlement_id, v_usage.session_id, v_usage.user_id,
                v_usage.creator_id,
                CASE WHEN v_usage.role = 'viewer'
                    THEN 'viewer_minutes' ELSE 'broadcast_minutes' END,
                v_gross, v_creator_amount, v_platform_amount
            )
            ON CONFLICT (settlement_id) DO NOTHING;
        END IF;
    END IF;

    v_final_status := CASE
        WHEN should_stop OR v_exhausted THEN 'ended'
        ELSE 'active'
    END;

    UPDATE public.live_minute_usage
    SET
        free_seconds_used = free_seconds_used + v_free_charge,
        paid_seconds_used = paid_seconds_used + v_paid_charge,
        last_settled_at = v_settle_to,
        status = v_final_status,
        ended_at = CASE
            WHEN v_final_status = 'ended' THEN v_now
            ELSE NULL
        END
    WHERE id = v_usage.id;

    RETURN jsonb_build_object(
        'usage_id', v_usage.id,
        'status', v_final_status,
        'free_seconds_charged', v_free_charge,
        'paid_seconds_charged', v_paid_charge,
        'free_seconds_used', v_usage.free_seconds_used + v_free_charge,
        'paid_seconds_used', v_usage.paid_seconds_used + v_paid_charge,
        'remaining_free_seconds', v_free_remaining,
        'remaining_paid_seconds', v_paid_remaining,
        'remaining_seconds', v_free_remaining + v_paid_remaining,
        'gross_amount', v_gross,
        'creator_amount', v_creator_amount,
        'platform_amount', v_platform_amount,
        'exhausted', v_exhausted
    );
END;
$function$;

-- ============================================================
-- 10. READ AUTHENTICATED USER'S WALLET
-- ============================================================

DROP FUNCTION IF EXISTS public.get_minute_wallet(UUID);

CREATE OR REPLACE FUNCTION public.get_minute_wallet()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
    v_wallet public.minute_wallets%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT * INTO v_wallet
    FROM public.minute_wallets
    WHERE user_id = auth.uid();

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'free_seconds', 0,
            'paid_seconds', 0,
            'total_seconds', 0,
            'total_minutes', 0,
            'welcome_granted', FALSE
        );
    END IF;

    RETURN jsonb_build_object(
        'free_seconds', v_wallet.free_seconds,
        'paid_seconds', v_wallet.paid_seconds,
        'total_seconds', v_wallet.free_seconds + v_wallet.paid_seconds,
        'total_minutes',
            ROUND((v_wallet.free_seconds + v_wallet.paid_seconds)::NUMERIC / 60, 2),
        'welcome_granted', v_wallet.welcome_granted_at IS NOT NULL
    );
END;
$function$;

-- ============================================================
-- 11. DROP EXISTING WITHDRAWAL FUNCTION BEFORE CHANGING IT
-- This is the correction for PostgreSQL error 42P13.
-- ============================================================

DROP FUNCTION IF EXISTS public.request_creator_withdrawal(UUID, NUMERIC, TEXT);

CREATE FUNCTION public.request_creator_withdrawal(
    target_creator_id UUID,
    target_amount NUMERIC,
    target_phone TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
    v_wallet public.creator_wallets%ROWTYPE;
    v_phone TEXT;
    v_request_id UUID;
BEGIN
    IF auth.uid() IS DISTINCT FROM target_creator_id
       AND COALESCE(auth.role(), '') <> 'service_role' THEN
        RAISE EXCEPTION 'You can only withdraw from your own creator wallet.';
    END IF;

    IF target_amount IS NULL OR target_amount < 100 THEN
        RAISE EXCEPTION 'Minimum withdrawal amount is KSh 100.';
    END IF;

    IF ROUND(target_amount, 2) <> target_amount THEN
        RAISE EXCEPTION 'Withdrawal amount cannot exceed two decimal places.';
    END IF;

    v_phone := REGEXP_REPLACE(COALESCE(target_phone, ''), '[^0-9]', '', 'g');

    IF v_phone LIKE '0%' AND LENGTH(v_phone) = 10 THEN
        v_phone := '254' || SUBSTRING(v_phone FROM 2);
    ELSIF v_phone LIKE '7%' AND LENGTH(v_phone) = 9 THEN
        v_phone := '254' || v_phone;
    ELSIF v_phone LIKE '1%' AND LENGTH(v_phone) = 9 THEN
        v_phone := '254' || v_phone;
    END IF;

    IF v_phone !~ '^254[17][0-9]{8}$' THEN
        RAISE EXCEPTION 'Enter a valid Kenyan M-Pesa phone number.';
    END IF;

    SELECT * INTO v_wallet
    FROM public.creator_wallets
    WHERE creator_id = target_creator_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Creator wallet not found.';
    END IF;

    IF v_wallet.balance < target_amount THEN
        RAISE EXCEPTION 'Insufficient creator wallet balance.';
    END IF;

    INSERT INTO public.creator_withdrawal_requests (
        creator_id, amount, payout_phone
    )
    VALUES (target_creator_id, target_amount, v_phone)
    RETURNING id INTO v_request_id;

    UPDATE public.creator_wallets
    SET balance = balance - target_amount
    WHERE creator_id = target_creator_id;

    RETURN v_request_id;
END;
$function$;

-- ============================================================
-- 12. ROW LEVEL SECURITY
-- ============================================================

ALTER TABLE public.minute_wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.minute_wallet_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_minute_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.minute_usage_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entstream_minute_revenue ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.minute_wallets FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.minute_wallet_transactions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.live_minute_usage FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.minute_usage_settlements FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.entstream_minute_revenue FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.minute_wallets TO authenticated;
GRANT SELECT ON public.minute_wallet_transactions TO authenticated;

DROP POLICY IF EXISTS minute_wallets_read_own
ON public.minute_wallets;

CREATE POLICY minute_wallets_read_own
ON public.minute_wallets
FOR SELECT TO authenticated
USING (user_id = auth.uid());

DROP POLICY IF EXISTS minute_wallet_transactions_read_own
ON public.minute_wallet_transactions;

CREATE POLICY minute_wallet_transactions_read_own
ON public.minute_wallet_transactions
FOR SELECT TO authenticated
USING (user_id = auth.uid());

REVOKE ALL ON FUNCTION public.get_minute_wallet() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_minute_wallet() TO authenticated;

REVOKE ALL ON FUNCTION public.start_live_minute_usage(UUID, UUID, TEXT)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.settle_live_minute_usage(UUID, BOOLEAN)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.start_live_minute_usage(UUID, UUID, TEXT)
TO service_role;

GRANT EXECUTE ON FUNCTION public.settle_live_minute_usage(UUID, BOOLEAN)
TO service_role;

REVOKE ALL ON FUNCTION public.request_creator_withdrawal(UUID, NUMERIC, TEXT)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.request_creator_withdrawal(UUID, NUMERIC, TEXT)
TO authenticated, service_role;

-- ============================================================
-- 13. SERVICE ROLE ACCESS
-- ============================================================

GRANT ALL ON public.minute_wallets TO service_role;
GRANT ALL ON public.minute_wallet_transactions TO service_role;
GRANT ALL ON public.live_minute_usage TO service_role;
GRANT ALL ON public.minute_usage_settlements TO service_role;
GRANT ALL ON public.entstream_minute_revenue TO service_role;

COMMIT;
