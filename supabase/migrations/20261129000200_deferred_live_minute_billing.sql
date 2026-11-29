
BEGIN;

-- Allow a usage record to exist before the participant actually joins.
ALTER TABLE public.live_minute_usage
DROP CONSTRAINT IF EXISTS live_minute_usage_status_check;

ALTER TABLE public.live_minute_usage
ADD CONSTRAINT live_minute_usage_status_check
CHECK (status IN ('pending', 'active', 'ended'));

-- A user may have only one pending usage record at a time.
CREATE UNIQUE INDEX IF NOT EXISTS live_minute_usage_one_pending_per_user
ON public.live_minute_usage(user_id)
WHERE status = 'pending' AND user_id IS NOT NULL;

-- ============================================================
-- PREPARE USAGE: called when issuing a LiveKit token.
-- This does NOT start the billing clock or deduct minutes.
-- ============================================================

CREATE OR REPLACE FUNCTION public.prepare_live_minute_usage(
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
    WHERE id = target_session_id
      AND status = 'live'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Live session is not active.';
    END IF;

    IF target_role = 'broadcaster'
       AND v_session.creator_id IS DISTINCT FROM target_user_id THEN
        RAISE EXCEPTION 'Only the session creator can prepare broadcaster usage.';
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

    -- Expire abandoned token preparations after 15 minutes.
    UPDATE public.live_minute_usage
    SET status = 'ended',
        ended_at = CLOCK_TIMESTAMP()
    WHERE user_id = target_user_id
      AND status = 'pending'
      AND created_at < CLOCK_TIMESTAMP() - INTERVAL '15 minutes';

    -- Reuse an existing active record for a genuine reconnect.
    SELECT * INTO v_existing
    FROM public.live_minute_usage
    WHERE user_id = target_user_id
      AND status = 'active'
    FOR UPDATE;

    IF FOUND THEN
        IF v_existing.session_id = target_session_id
           AND v_existing.role = target_role THEN
            RETURN v_existing.id;
        END IF;

        RAISE EXCEPTION 'You already have an active minute usage session.';
    END IF;

    -- Repeated token requests must reuse the same pending record.
    SELECT * INTO v_existing
    FROM public.live_minute_usage
    WHERE user_id = target_user_id
      AND status = 'pending'
    FOR UPDATE;

    IF FOUND THEN
        IF v_existing.session_id = target_session_id
           AND v_existing.role = target_role THEN
            RETURN v_existing.id;
        END IF;

        RAISE EXCEPTION 'You already have a pending minute usage session.';
    END IF;

    INSERT INTO public.live_minute_usage (
        session_id,
        user_id,
        creator_id,
        role,
        status,
        started_at,
        last_settled_at
    )
    VALUES (
        target_session_id,
        target_user_id,
        v_session.creator_id,
        target_role,
        'pending',
        CLOCK_TIMESTAMP(),
        CLOCK_TIMESTAMP()
    )
    RETURNING id INTO v_usage_id;

    RETURN v_usage_id;
END;
$function$;

-- ============================================================
-- START USAGE: called by the LiveKit participant_joined webhook.
-- Activates the pending record and starts billing at join time.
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
    v_now TIMESTAMPTZ;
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
    WHERE id = target_session_id
      AND status = 'live'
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

    -- Repeated participant_joined events must not restart the clock.
    SELECT * INTO v_existing
    FROM public.live_minute_usage
    WHERE user_id = target_user_id
      AND status = 'active'
    FOR UPDATE;

    IF FOUND THEN
        IF v_existing.session_id = target_session_id
           AND v_existing.role = target_role THEN
            RETURN v_existing.id;
        END IF;

        RAISE EXCEPTION 'You already have an active minute usage session.';
    END IF;

    -- Find the pending record created when the token was issued.
    SELECT * INTO v_existing
    FROM public.live_minute_usage
    WHERE user_id = target_user_id
      AND status = 'pending'
    FOR UPDATE;

    IF FOUND THEN
        IF v_existing.session_id <> target_session_id
           OR v_existing.role <> target_role THEN
            RAISE EXCEPTION 'Pending minute usage belongs to another session.';
        END IF;

        IF v_wallet.free_seconds + v_wallet.paid_seconds <= 0 THEN
            UPDATE public.live_minute_usage
            SET status = 'ended',
                ended_at = CLOCK_TIMESTAMP()
            WHERE id = v_existing.id;

            RAISE EXCEPTION 'Your minute balance is exhausted.';
        END IF;

        v_now := CLOCK_TIMESTAMP();

        UPDATE public.live_minute_usage
        SET status = 'active',
            started_at = v_now,
            last_settled_at = v_now,
            ended_at = NULL
        WHERE id = v_existing.id
        RETURNING id INTO v_usage_id;

        RETURN v_usage_id;
    END IF;

    -- Fallback for a participant who joined without a prepared record.
    IF v_wallet.free_seconds + v_wallet.paid_seconds <= 0 THEN
        RAISE EXCEPTION 'Your minute balance is exhausted.';
    END IF;

    v_now := CLOCK_TIMESTAMP();

    INSERT INTO public.live_minute_usage (
        session_id,
        user_id,
        creator_id,
        role,
        status,
        started_at,
        last_settled_at
    )
    VALUES (
        target_session_id,
        target_user_id,
        v_session.creator_id,
        target_role,
        'active',
        v_now,
        v_now
    )
    RETURNING id INTO v_usage_id;

    RETURN v_usage_id;
END;
$function$;

-- ============================================================
-- PERMISSIONS
-- ============================================================

REVOKE ALL ON FUNCTION public.prepare_live_minute_usage(UUID, UUID, TEXT)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.prepare_live_minute_usage(UUID, UUID, TEXT)
TO service_role;

REVOKE ALL ON FUNCTION public.start_live_minute_usage(UUID, UUID, TEXT)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.start_live_minute_usage(UUID, UUID, TEXT)
TO service_role;

COMMIT;
