import * as SecureStore from 'expo-secure-store';
import type { Update } from './api';

/** When the customer last opened Updates. Anything newer counts as unread. */
const SEEN_KEY = 'rugo.updatesSeen';

export const lastSeen = async (): Promise<number> => Number((await SecureStore.getItemAsync(SEEN_KEY)) ?? 0);
export const markSeen = (updates: Update[]) =>
  SecureStore.setItemAsync(SEEN_KEY, String(Math.max(0, ...updates.map((u) => new Date(u.at).getTime()))));
export const unread = (updates: Update[], seen: number) => updates.filter((u) => new Date(u.at).getTime() > seen);

/** Icon and colour per kind of update. */
export const updateLook: Record<
  Update['kind'],
  {
    icon:
      'time-outline' | 'alert-circle-outline' | 'checkmark-circle-outline' | 'flag-outline' | 'close-circle-outline';
    color: string;
  }
> = {
  progress: { icon: 'time-outline', color: '#6E5CE8' },
  action: { icon: 'alert-circle-outline', color: '#C2453C' },
  good: { icon: 'checkmark-circle-outline', color: '#2F7D62' },
  done: { icon: 'flag-outline', color: '#2F7D62' },
  closed: { icon: 'close-circle-outline', color: '#6A7180' },
};
