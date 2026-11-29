const NOTIF_ENABLED_KEY = 'crave_daily_notif_enabled';
const NOTIF_LAST_DATE_KEY = 'crave_daily_notif_last_date';
const NOTIF_SCHEDULE_KEY = 'crave_daily_notif_next_ts';

// Typical dessert & eating-time windows (local time):
// Lunch dessert (12:30–14:00), Afternoon craving (16:00–17:30), Post-dinner dessert (20:00–21:30)
const EATING_WINDOWS: Array<[number, number]> = [
  [12 * 60 + 30, 14 * 60],
  [16 * 60, 17 * 60 + 30],
  [20 * 60, 21 * 60 + 30]
];

function getTodayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function pickRandomEatingTimeToday(): number {
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const [minStart, minEnd] =
    EATING_WINDOWS[Math.floor(Math.random() * EATING_WINDOWS.length)];
  const randomMinute = minStart + Math.floor(Math.random() * (minEnd - minStart));
  const targetTs = startOfDay + randomMinute * 60 * 1000;

  // If that random window already passed today, schedule for tomorrow's random eating window
  if (targetTs <= Date.now()) {
    const [nStart, nEnd] =
      EATING_WINDOWS[Math.floor(Math.random() * EATING_WINDOWS.length)];
    const nextMinute = nStart + Math.floor(Math.random() * (nEnd - nStart));
    return startOfDay + 24 * 60 * 60 * 1000 + nextMinute * 60 * 1000;
  }
  return targetTs;
}

export function isDailyNotifEnabled(): boolean {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return false;
  return (
    Notification.permission === 'granted' &&
    localStorage.getItem(NOTIF_ENABLED_KEY) === '1'
  );
}

export async function enableDailyRecipeNotifications(): Promise<{
  ok: boolean;
  reason?: string;
}> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { ok: false, reason: 'Notifications are not supported in this browser.' };
  }

  const permission =
    Notification.permission === 'granted'
      ? 'granted'
      : await Notification.requestPermission();

  if (permission !== 'granted') {
    return { ok: false, reason: 'Please allow notifications in browser settings.' };
  }

  localStorage.setItem(NOTIF_ENABLED_KEY, '1');
  if (!localStorage.getItem(NOTIF_SCHEDULE_KEY)) {
    localStorage.setItem(NOTIF_SCHEDULE_KEY, String(pickRandomEatingTimeToday()));
  }

  // Register Periodic Background Sync if supported (Android Chrome installed PWA)
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.ready;
      const periodicSync = (reg as unknown as {
        periodicSync?: {
          register: (tag: string, opts: { minInterval: number }) => Promise<void>;
        };
      }).periodicSync;
      if (periodicSync) {
        await periodicSync.register('daily-recipe-craving', {
          minInterval: 24 * 60 * 60 * 1000
        });
      }
      // Show a welcome random recipe notification right away via Service Worker
      reg.active?.postMessage({ type: 'SHOW_DAILY_RECIPE' });
      localStorage.setItem(NOTIF_LAST_DATE_KEY, getTodayKey());
    } catch {
      // Periodic sync permission not granted or unsupported; client timer still runs
    }
  }

  return { ok: true };
}

export function initDailyEatingTimeScheduler(): () => void {
  if (typeof window === 'undefined' || !isDailyNotifEnabled()) return () => {};

  const checkAndTrigger = async () => {
    if (!isDailyNotifEnabled()) return;
    const today = getTodayKey();
    if (localStorage.getItem(NOTIF_LAST_DATE_KEY) === today) return;

    let scheduledTs = Number(localStorage.getItem(NOTIF_SCHEDULE_KEY) || 0);
    if (!scheduledTs) {
      scheduledTs = pickRandomEatingTimeToday();
      localStorage.setItem(NOTIF_SCHEDULE_KEY, String(scheduledTs));
    }

    if (Date.now() >= scheduledTs) {
      try {
        const reg = await navigator.serviceWorker?.ready;
        reg?.active?.postMessage({ type: 'SHOW_DAILY_RECIPE' });
        localStorage.setItem(NOTIF_LAST_DATE_KEY, today);
        localStorage.setItem(NOTIF_SCHEDULE_KEY, String(pickRandomEatingTimeToday()));
      } catch {
        // Ignore
      }
    }
  };

  void checkAndTrigger();
  const intervalId = window.setInterval(() => {
    void checkAndTrigger();
  }, 60 * 1000);

  return () => window.clearInterval(intervalId);
}
