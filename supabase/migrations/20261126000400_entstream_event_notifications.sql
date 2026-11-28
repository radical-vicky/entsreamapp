-- Notify creators when their verification status changes.
CREATE OR REPLACE FUNCTION public.entstream_notify_creator_verification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.status IS DISTINCT FROM OLD.status THEN

        IF NEW.status = 'approved' THEN
            INSERT INTO public.entstream_notifications
                (user_id, type, title, body, data)
            VALUES (
                NEW.user_id,
                'verification',
                'Creator verification approved',
                'Your creator account has been approved. You can now start broadcasting.',
                jsonb_build_object('route', '/golive')
            );

        ELSIF NEW.status = 'rejected' THEN
            INSERT INTO public.entstream_notifications
                (user_id, type, title, body, data)
            VALUES (
                NEW.user_id,
                'verification',
                'Creator verification update',
                COALESCE(
                    NULLIF(NEW.rejection_reason, ''),
                    'Your creator verification was not approved. Please review your application.'
                ),
                jsonb_build_object('route', '/profile')
            );
        END IF;

    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS entstream_creator_verification_notification
ON public.creator_verifications;

CREATE TRIGGER entstream_creator_verification_notification
AFTER UPDATE OF status
ON public.creator_verifications
FOR EACH ROW
EXECUTE FUNCTION public.entstream_notify_creator_verification();


-- Notify creators when a live reward is credited.
CREATE OR REPLACE FUNCTION public.entstream_notify_live_reward()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.transaction_type = 'live_reward' THEN
        INSERT INTO public.entstream_notifications
            (user_id, type, title, body, data)
        VALUES (
            NEW.creator_id,
            'reward',
            'Live reward credited!',
            'KSh ' || TO_CHAR(NEW.amount, 'FM999,999,990.00') ||
            ' has been added to your creator wallet.',
            jsonb_build_object(
                'route', '/wallet',
                'session_id', NEW.session_id,
                'transaction_id', NEW.id
            )
        );
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS entstream_live_reward_notification
ON public.creator_wallet_transactions;

CREATE TRIGGER entstream_live_reward_notification
AFTER INSERT
ON public.creator_wallet_transactions
FOR EACH ROW
EXECUTE FUNCTION public.entstream_notify_live_reward();


-- Keep notification functions unavailable to direct client calls.
REVOKE ALL ON FUNCTION public.entstream_notify_creator_verification()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.entstream_notify_live_reward()
FROM PUBLIC, anon, authenticated;