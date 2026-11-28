CREATE TABLE IF NOT EXISTS public.entstream_notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    type TEXT NOT NULL DEFAULT 'general',
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS entstream_notifications_user_created_idx
ON public.entstream_notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS entstream_notifications_unread_idx
ON public.entstream_notifications (user_id)
WHERE read_at IS NULL;

ALTER TABLE public.entstream_notifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.entstream_notifications FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.entstream_notifications TO authenticated;
GRANT UPDATE (read_at) ON public.entstream_notifications TO authenticated;
GRANT ALL ON public.entstream_notifications TO service_role;

DROP POLICY IF EXISTS "Users can read their own notifications"
ON public.entstream_notifications;

CREATE POLICY "Users can read their own notifications"
ON public.entstream_notifications
FOR SELECT
TO authenticated
USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can mark their own notifications read"
ON public.entstream_notifications;

CREATE POLICY "Users can mark their own notifications read"
ON public.entstream_notifications
FOR UPDATE
TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

COMMENT ON TABLE public.entstream_notifications IS
'Private in-app notifications. Trusted backend services create notifications; users can read and mark their own notifications as read.';