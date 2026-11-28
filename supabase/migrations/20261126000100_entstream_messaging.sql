-- ENTSTREAM PRIVATE MESSAGING

CREATE TABLE IF NOT EXISTS public.direct_conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.direct_conversation_members (
    conversation_id UUID NOT NULL REFERENCES public.direct_conversations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.direct_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES public.direct_conversations(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    read_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS direct_members_user_idx
ON public.direct_conversation_members(user_id);

CREATE INDEX IF NOT EXISTS direct_messages_conversation_idx
ON public.direct_messages(conversation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS direct_messages_unread_idx
ON public.direct_messages(conversation_id, sender_id, read_at);

ALTER TABLE public.direct_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.direct_conversation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.direct_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.direct_conversations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.direct_conversation_members FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.direct_messages FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.direct_conversations TO authenticated;
GRANT SELECT ON public.direct_conversation_members TO authenticated;
GRANT SELECT, INSERT ON public.direct_messages TO authenticated;
GRANT ALL ON public.direct_conversations TO service_role;
GRANT ALL ON public.direct_conversation_members TO service_role;
GRANT ALL ON public.direct_messages TO service_role;

DROP POLICY IF EXISTS "Members can view their conversations"
ON public.direct_conversations;

CREATE POLICY "Members can view their conversations"
ON public.direct_conversations
FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.direct_conversation_members m
        WHERE m.conversation_id = id
          AND m.user_id = auth.uid()
    )
);

DROP POLICY IF EXISTS "Users can view their own memberships"
ON public.direct_conversation_members;

CREATE POLICY "Users can view their own memberships"
ON public.direct_conversation_members
FOR SELECT TO authenticated
USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Conversation members can read messages"
ON public.direct_messages;

CREATE POLICY "Conversation members can read messages"
ON public.direct_messages
FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.direct_conversation_members m
        WHERE m.conversation_id = direct_messages.conversation_id
          AND m.user_id = auth.uid()
    )
);

DROP POLICY IF EXISTS "Conversation members can send messages"
ON public.direct_messages;

CREATE POLICY "Conversation members can send messages"
ON public.direct_messages
FOR INSERT TO authenticated
WITH CHECK (
    sender_id = auth.uid()
    AND EXISTS (
        SELECT 1
        FROM public.direct_conversation_members m
        WHERE m.conversation_id = direct_messages.conversation_id
          AND m.user_id = auth.uid()
    )
);

-- Search registered members without exposing their email addresses.

CREATE OR REPLACE FUNCTION public.search_entstream_users(search_text TEXT)
RETURNS TABLE (
    user_id UUID,
    display_name TEXT,
    username TEXT
)
LANGUAGE SQL
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT
        u.id,
        COALESCE(
            NULLIF(u.raw_user_meta_data ->> 'full_name', ''),
            NULLIF(u.raw_user_meta_data ->> 'name', ''),
            NULLIF(u.raw_user_meta_data ->> 'display_name', ''),
            NULLIF(u.raw_user_meta_data ->> 'username', ''),
            'EntStream member'
        )::TEXT,
        COALESCE(u.raw_user_meta_data ->> 'username', '')::TEXT
    FROM auth.users u
    WHERE auth.uid() IS NOT NULL
      AND u.id <> auth.uid()
      AND length(trim(search_text)) >= 2
      AND (
          COALESCE(u.raw_user_meta_data ->> 'username', '')
              ILIKE '%' || trim(search_text) || '%'
          OR COALESCE(u.raw_user_meta_data ->> 'full_name', '')
              ILIKE '%' || trim(search_text) || '%'
          OR COALESCE(u.raw_user_meta_data ->> 'name', '')
              ILIKE '%' || trim(search_text) || '%'
          OR COALESCE(u.raw_user_meta_data ->> 'display_name', '')
              ILIKE '%' || trim(search_text) || '%'
      )
    ORDER BY u.created_at DESC
    LIMIT 20;
$$;

-- Create or retrieve a private one-to-one conversation.

CREATE OR REPLACE FUNCTION public.create_direct_conversation(other_user_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    current_user_id UUID := auth.uid();
    existing_id UUID;
    new_id UUID;
BEGIN
    IF current_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF other_user_id IS NULL OR other_user_id = current_user_id THEN
        RAISE EXCEPTION 'Invalid conversation participant';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM auth.users WHERE id = other_user_id
    ) THEN
        RAISE EXCEPTION 'User not found';
    END IF;

    SELECT c.id
    INTO existing_id
    FROM public.direct_conversations c
    JOIN public.direct_conversation_members m
      ON m.conversation_id = c.id
    GROUP BY c.id
    HAVING COUNT(*) = 2
       AND COUNT(*) FILTER (
           WHERE m.user_id IN (current_user_id, other_user_id)
       ) = 2
    LIMIT 1;

    IF existing_id IS NOT NULL THEN
        RETURN existing_id;
    END IF;

    INSERT INTO public.direct_conversations(created_by)
    VALUES (current_user_id)
    RETURNING id INTO new_id;

    INSERT INTO public.direct_conversation_members(conversation_id, user_id)
    VALUES
        (new_id, current_user_id),
        (new_id, other_user_id);

    RETURN new_id;
END;
$$;

-- Return the current user's inbox with the other participant and latest message.

CREATE OR REPLACE FUNCTION public.list_direct_conversations()
RETURNS TABLE (
    conversation_id UUID,
    other_user_id UUID,
    display_name TEXT,
    username TEXT,
    last_message TEXT,
    last_message_at TIMESTAMPTZ,
    unread_count BIGINT
)
LANGUAGE SQL
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT
        c.id,
        other_member.user_id,
        COALESCE(
            NULLIF(u.raw_user_meta_data ->> 'full_name', ''),
            NULLIF(u.raw_user_meta_data ->> 'name', ''),
            NULLIF(u.raw_user_meta_data ->> 'display_name', ''),
            NULLIF(u.raw_user_meta_data ->> 'username', ''),
            'EntStream member'
        )::TEXT,
        COALESCE(u.raw_user_meta_data ->> 'username', '')::TEXT,
        latest.body,
        latest.created_at,
        COALESCE(unread.total, 0)::BIGINT
    FROM public.direct_conversations c
    JOIN public.direct_conversation_members mine
      ON mine.conversation_id = c.id
     AND mine.user_id = auth.uid()
    JOIN public.direct_conversation_members other_member
      ON other_member.conversation_id = c.id
     AND other_member.user_id <> auth.uid()
    JOIN auth.users u ON u.id = other_member.user_id
    LEFT JOIN LATERAL (
        SELECT dm.body, dm.created_at
        FROM public.direct_messages dm
        WHERE dm.conversation_id = c.id
        ORDER BY dm.created_at DESC
        LIMIT 1
    ) latest ON TRUE
    LEFT JOIN LATERAL (
        SELECT COUNT(*) AS total
        FROM public.direct_messages dm
        WHERE dm.conversation_id = c.id
          AND dm.sender_id <> auth.uid()
          AND dm.read_at IS NULL
    ) unread ON TRUE
    WHERE auth.uid() IS NOT NULL
    ORDER BY COALESCE(latest.created_at, c.created_at) DESC;
$$;

-- Mark incoming messages in a conversation as read.

CREATE OR REPLACE FUNCTION public.mark_direct_messages_read(target_conversation_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
    IF auth.uid() IS NULL OR NOT EXISTS (
        SELECT 1
        FROM public.direct_conversation_members m
        WHERE m.conversation_id = target_conversation_id
          AND m.user_id = auth.uid()
    ) THEN
        RAISE EXCEPTION 'Conversation access denied';
    END IF;

    UPDATE public.direct_messages
    SET read_at = NOW()
    WHERE conversation_id = target_conversation_id
      AND sender_id <> auth.uid()
      AND read_at IS NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.search_entstream_users(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_direct_conversation(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_direct_conversations() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mark_direct_messages_read(UUID) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.search_entstream_users(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_direct_conversation(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_direct_conversations() TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_direct_messages_read(UUID) TO authenticated;

-- Enable realtime message updates.

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime
    ADD TABLE public.direct_messages;
EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
END;
$$;