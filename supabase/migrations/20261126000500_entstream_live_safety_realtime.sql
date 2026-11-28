-- Prevent concurrent active broadcasts by the same creator.
-- Existing duplicate active sessions must be resolved before this index
-- can be created.

CREATE UNIQUE INDEX IF NOT EXISTS
    live_sessions_one_active_session_per_creator
ON public.live_sessions (creator_id)
WHERE status = 'live';


-- Enable Realtime notifications if the table is not already published.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_publication
        WHERE pubname = 'supabase_realtime'
    )
    AND NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'entstream_notifications'
    )
    AND to_regclass('public.entstream_notifications') IS NOT NULL
    THEN
        ALTER PUBLICATION supabase_realtime
        ADD TABLE public.entstream_notifications;
    END IF;
END;
$$;