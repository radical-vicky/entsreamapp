CREATE TABLE IF NOT EXISTS public.live_chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL
        REFERENCES public.live_sessions(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL
        REFERENCES auth.users(id) ON DELETE CASCADE,
    message TEXT NOT NULL
        CHECK (
            char_length(trim(message)) BETWEEN 1 AND 1000
        ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS live_chat_messages_session_created_idx
ON public.live_chat_messages (session_id, created_at ASC);

ALTER TABLE public.live_chat_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.live_chat_messages FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.live_chat_messages TO authenticated;
GRANT ALL ON public.live_chat_messages TO service_role;

DROP POLICY IF EXISTS "Live participants can read chat"
ON public.live_chat_messages;

CREATE POLICY "Live participants can read chat"
ON public.live_chat_messages
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.live_sessions s
        WHERE s.id = live_chat_messages.session_id
          AND (
              s.status = 'live'
              OR s.creator_id = auth.uid()
          )
    )
);

DROP POLICY IF EXISTS "Authenticated users can send live chat"
ON public.live_chat_messages;

CREATE POLICY "Authenticated users can send live chat"
ON public.live_chat_messages
FOR INSERT
TO authenticated
WITH CHECK (
    sender_id = auth.uid()
    AND EXISTS (
        SELECT 1
        FROM public.live_sessions s
        WHERE s.id = live_chat_messages.session_id
          AND s.status = 'live'
    )
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'live_chat_messages'
    ) THEN
        ALTER PUBLICATION supabase_realtime
        ADD TABLE public.live_chat_messages;
    END IF;
END
$$;