import { useState, useEffect } from 'react';

let listeners: Array<() => void> = [];
let unreadCount = 3;

export const notificationStore = {
  getUnread: () => unreadCount,
  setUnread: (n: number) => {
    unreadCount = n;
    listeners.forEach(l => l());
  },
  subscribe: (fn: () => void) => {
    listeners.push(fn);
    return () => {
      listeners = listeners.filter(l => l !== fn);
    };
  },
};

export function useUnreadCount() {
  const [count, setCount] = useState(notificationStore.getUnread());
  useEffect(() => {
    const unsub = notificationStore.subscribe(() => {
      setCount(notificationStore.getUnread());
    });
    return unsub;
  }, []);
  return count;
}