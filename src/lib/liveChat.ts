import { supabase } from "@/lib/supabase";

export type LiveChatMessage = {
  id: string;
  session_id: string;
  sender_id: string;
  message: string;
  created_at: string;
};

type SendMessageResult =
  | { success: true; message: LiveChatMessage }
  | { success: false; error: string };

export async function loadLiveChat(
  sessionId: string,
  limit = 100
): Promise<LiveChatMessage[]> {
  const { data, error } = await supabase
    .from("live_chat_messages")
    .select("id, session_id, sender_id, message, created_at")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as LiveChatMessage[]).reverse();
}

export async function sendLiveChatMessage(
  sessionId: string,
  message: string
): Promise<SendMessageResult> {
  const cleanMessage = message.trim();

  if (!cleanMessage) {
    return { success: false, error: "Enter a message first." };
  }

  if (cleanMessage.length > 1000) {
    return {
      success: false,
      error: "Messages cannot exceed 1000 characters.",
    };
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      success: false,
      error: "Please sign in before sending a message.",
    };
  }

  const { data, error } = await supabase
    .from("live_chat_messages")
    .insert({
      session_id: sessionId,
      sender_id: user.id,
      message: cleanMessage,
    })
    .select("id, session_id, sender_id, message, created_at")
    .single();

  if (error || !data) {
    return {
      success: false,
      error: error?.message ?? "Message could not be sent.",
    };
  }

  return {
    success: true,
    message: data as LiveChatMessage,
  };
}

export function subscribeToLiveChat(
  sessionId: string,
  onMessage: (message: LiveChatMessage) => void
) {
  const channel = supabase
    .channel(`live-chat-${sessionId}`)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "live_chat_messages",
        filter: `session_id=eq.${sessionId}`,
      },
      (payload) => {
        onMessage(payload.new as LiveChatMessage);
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}