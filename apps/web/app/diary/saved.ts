/**
 * The next seven days, kept on this device so the shop can still read them when the line drops.
 * It holds client names and phone numbers, so signing out removes it.
 */
import type { Day } from './types.ts';

const KEY = 'slate.week';

export function saveWeek(day: Day, at = new Date()) {
  try { localStorage.setItem(KEY, JSON.stringify({ day, at: at.toISOString() })); } catch { /* storage full or blocked */ }
}

export function savedWeek(): { day: Day; at: string } | null {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; }
}

export function forgetWeek() {
  try { localStorage.removeItem(KEY); } catch { /* blocked */ }
}
