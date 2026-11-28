CREATE OR REPLACE FUNCTION public.notify_entstream_withdrawal()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO public.entstream_notifications (
            user_id, type, title, body, data
        )
        VALUES (
            NEW.creator_id,
            'withdrawal_submitted',
            'Withdrawal request received',
            'Your withdrawal request for KSh ' ||
                to_char(NEW.amount, 'FM999,999,999,990.00') ||
                ' has been submitted for review.',
            jsonb_build_object(
                'route', '/withdraw',
                'withdrawal_id', NEW.id
            )
        );

        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE'
       AND OLD.status = 'pending'
       AND NEW.status IN ('paid', 'rejected') THEN

        INSERT INTO public.entstream_notifications (
            user_id, type, title, body, data
        )
        VALUES (
            NEW.creator_id,
            CASE
                WHEN NEW.status = 'paid' THEN 'withdrawal_paid'
                ELSE 'withdrawal_rejected'
            END,
            CASE
                WHEN NEW.status = 'paid' THEN 'Withdrawal paid'
                ELSE 'Withdrawal rejected'
            END,
            CASE
                WHEN NEW.status = 'paid' THEN
                    'Your withdrawal of KSh ' ||
                    to_char(NEW.amount, 'FM999,999,999,990.00') ||
                    ' has been marked as paid.'
                ELSE
                    'Your withdrawal request was rejected. Reason: ' ||
                    COALESCE(NEW.admin_note, 'Please contact support.')
            END,
            jsonb_build_object(
                'route', '/withdraw',
                'withdrawal_id', NEW.id
            )
        );
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS entstream_withdrawal_insert_notification
ON public.creator_withdrawal_requests;

CREATE TRIGGER entstream_withdrawal_insert_notification
AFTER INSERT ON public.creator_withdrawal_requests
FOR EACH ROW
EXECUTE FUNCTION public.notify_entstream_withdrawal();

DROP TRIGGER IF EXISTS entstream_withdrawal_status_notification
ON public.creator_withdrawal_requests;

CREATE TRIGGER entstream_withdrawal_status_notification
AFTER UPDATE OF status ON public.creator_withdrawal_requests
FOR EACH ROW
EXECUTE FUNCTION public.notify_entstream_withdrawal();

REVOKE ALL ON FUNCTION public.notify_entstream_withdrawal()
FROM PUBLIC, anon, authenticated;
