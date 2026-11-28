CREATE OR REPLACE FUNCTION public.enforce_entstream_chat_rate_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    recent_count INTEGER;
BEGIN
    IF NEW.sender_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Invalid chat sender';
    END IF;

    NEW.message := trim(NEW.message);

    IF char_length(NEW.message) < 1
       OR char_length(NEW.message) > 1000 THEN
        RAISE EXCEPTION 'Message must contain 1 to 1000 characters';
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtextextended(
            NEW.session_id::text || ':' || NEW.sender_id::text,
            0
        )
    );

    SELECT COUNT(*)
    INTO recent_count
    FROM public.live_chat_messages
    WHERE session_id = NEW.session_id
      AND sender_id = NEW.sender_id
      AND created_at > now() - interval '10 seconds';

    IF recent_count >= 5 THEN
        RAISE EXCEPTION 'Chat rate limit reached. Please wait before sending another message.';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS entstream_chat_rate_limit
ON public.live_chat_messages;

CREATE TRIGGER entstream_chat_rate_limit
BEFORE INSERT ON public.live_chat_messages
FOR EACH ROW
EXECUTE FUNCTION public.enforce_entstream_chat_rate_limit();

REVOKE ALL ON FUNCTION public.enforce_entstream_chat_rate_limit()
FROM PUBLIC, anon, authenticated;