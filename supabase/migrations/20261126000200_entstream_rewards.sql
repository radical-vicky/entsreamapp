-- ENTSTREAM VIEWER TRACKING AND CREATOR REWARDS

CREATE TABLE IF NOT EXISTS public.live_session_viewers (
    session_id UUID NOT NULL REFERENCES public.live_sessions(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    first_joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (session_id, user_id)
);

CREATE INDEX IF NOT EXISTS live_session_viewers_user_idx
ON public.live_session_viewers(user_id);

CREATE TABLE IF NOT EXISTS public.creator_wallets (
    creator_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    balance NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (balance >= 0),
    currency TEXT NOT NULL DEFAULT 'KES',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.creator_wallet_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    creator_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    session_id UUID REFERENCES public.live_sessions(id) ON DELETE SET NULL,
    amount NUMERIC(12,2) NOT NULL,
    currency TEXT NOT NULL DEFAULT 'KES',
    transaction_type TEXT NOT NULL CHECK (
        transaction_type IN ('live_reward', 'withdrawal', 'adjustment')
    ),
    description TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT creator_reward_once_per_session UNIQUE (session_id)
);

CREATE INDEX IF NOT EXISTS creator_wallet_transactions_user_idx
ON public.creator_wallet_transactions(creator_id, created_at DESC);

ALTER TABLE public.live_session_viewers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_wallet_transactions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.live_session_viewers FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.creator_wallets FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.creator_wallet_transactions FROM PUBLIC, anon, authenticated;

GRANT ALL ON public.live_session_viewers TO service_role;
GRANT ALL ON public.creator_wallets TO service_role;
GRANT ALL ON public.creator_wallet_transactions TO service_role;

GRANT SELECT ON public.creator_wallets TO authenticated;
GRANT SELECT ON public.creator_wallet_transactions TO authenticated;

DROP POLICY IF EXISTS "Creators can read their wallet"
ON public.creator_wallets;

CREATE POLICY "Creators can read their wallet"
ON public.creator_wallets
FOR SELECT TO authenticated
USING (creator_id = auth.uid());

DROP POLICY IF EXISTS "Creators can read their transactions"
ON public.creator_wallet_transactions;

CREATE POLICY "Creators can read their transactions"
ON public.creator_wallet_transactions
FOR SELECT TO authenticated
USING (creator_id = auth.uid());

-- Only service-role backend code can record viewers.
-- The webhook verifies that each event came from LiveKit.

CREATE OR REPLACE FUNCTION public.record_live_session_viewer(
    target_room_name TEXT,
    target_user_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    target_session_id UUID;
BEGIN
    SELECT id
    INTO target_session_id
    FROM public.live_sessions
    WHERE room_name = target_room_name
      AND status = 'live'
      AND creator_id <> target_user_id;

    IF target_session_id IS NULL THEN
        RETURN FALSE;
    END IF;

    INSERT INTO public.live_session_viewers(session_id, user_id)
    VALUES (target_session_id, target_user_id)
    ON CONFLICT (session_id, user_id) DO NOTHING;

    RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.record_live_session_viewer(TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_live_session_viewer(TEXT, UUID) TO service_role;

-- Credit the reward once, automatically when the live session ends.

CREATE OR REPLACE FUNCTION public.credit_entstream_live_reward()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    qualifying_viewers BIGINT;
    inserted_transaction UUID;
BEGIN
    IF OLD.status IS DISTINCT FROM 'ended'
       AND NEW.status = 'ended' THEN

        SELECT COUNT(*)
        INTO qualifying_viewers
        FROM public.live_session_viewers
        WHERE session_id = NEW.id;

        IF qualifying_viewers >= 50 THEN
            INSERT INTO public.creator_wallet_transactions (
                creator_id,
                session_id,
                amount,
                currency,
                transaction_type,
                description
            )
            VALUES (
                NEW.creator_id,
                NEW.id,
                300,
                'KES',
                'live_reward',
                'KSh 300 reward for a live session reaching at least 50 unique viewers'
            )
            ON CONFLICT (session_id) DO NOTHING
            RETURNING id INTO inserted_transaction;

            IF inserted_transaction IS NOT NULL THEN
                INSERT INTO public.creator_wallets (
                    creator_id,
                    balance,
                    currency,
                    updated_at
                )
                VALUES (
                    NEW.creator_id,
                    300,
                    'KES',
                    NOW()
                )
                ON CONFLICT (creator_id)
                DO UPDATE SET
                    balance = public.creator_wallets.balance + 300,
                    updated_at = NOW();
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS entstream_live_reward_on_end
ON public.live_sessions;

CREATE TRIGGER entstream_live_reward_on_end
AFTER UPDATE OF status ON public.live_sessions
FOR EACH ROW
EXECUTE FUNCTION public.credit_entstream_live_reward();