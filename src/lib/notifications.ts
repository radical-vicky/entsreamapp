import { useState, useEffect } from 'react';
import { supabase } from './supabase';

// --- TYPES ---
export type NotificationItem = {
  id: string;
  type: 'live' | 'follow' | 'gift' | 'wallet' | 'system' | 'comment';
  title: string;
  message: string;
  unread: boolean;
  created_at: string;
};

// --- REALTIME STORE (For the Tab Bar Badge) ---
let listeners: Array<() => void> = [];
let unreadCount = 0;

export const notificationStore = {
  getUnread: () => unreadCount,
  setUnread: (n: number) => {
    unreadCount = n;
    listeners.forEach((l) => l());
  },
  subscribe: (fn: () => void) => {
    listeners.push(fn);
    return () => {
      listeners = listeners.filter((l) => l !== fn);
    };
  },
  fetchUnreadCount: async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const { count } = await supabase
      .from('notifications')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('unread', true);

    notificationStore.setUnread(count || 0);
  },
};

export function useUnreadCount() {
  const [count, setCount] = useState(notificationStore.getUnread());
  
  useEffect(() => {
    const unsub = notificationStore.subscribe(() => {
      setCount(notificationStore.getUnread());
    });
    // Fetch on mount
    void notificationStore.fetchUnreadCount();
    return unsub;
  }, []);
  
  return count;
}

// --- DATABASE API ---

export async function fetchNotifications() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];

  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching notifications:', error);
    return [];
  }

  return data as NotificationItem[];
}

export async function markNotificationRead(id: string) {
  const { error } = await supabase
    .from('notifications')
    .update({ unread: false })
    .eq('id', id);

  if (!error) {
    notificationStore.fetchUnreadCount();
  }
}

export async function markAllNotificationsRead() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;

  const { error } = await supabase
    .from('notifications')
    .update({ unread: false })
    .eq('user_id', user.id)
    .eq('unread', true);

  if (!error) {
    notificationStore.setUnread(0);
  }
}