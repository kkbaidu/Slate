export interface ShopData {
  /** Whether the walk-in queue can be joined by phone. */
  queue: boolean;
  /** Whether the shop can text, and how it takes deposits. */
  texts: boolean; takesDeposits: 'paystack' | 'momo' | null;
  name: string; slug: string; description: string; sample: boolean; accent: string; cover: string | null;
  address: string; phone: string; timeZone: string; cancelNoticeHours: number; holdMinutes: number;
  services: { id: string; name: string; category: string; price: number; minutes: number; photo: string | null; deposit: number;
    addOns: { id: string; name: string; price: number; minutes: number }[] }[];
  people: { id: string; name: string; title: string; photo: string | null; serviceIds: string[] }[];
  hours: { weekday: number; from: string | null; to: string | null }[];
}
export interface Day { date: string; times: { start: number; time: string; person: string }[] }
export interface Booking {
  deposit: {
    status: 'pending' | 'paid' | 'refund_due' | 'refunding' | 'refunded'; method: 'paystack' | 'momo'; amount: number; reference: string;
    url: string | null; momoNumber: string | null; momoName: string | null;
  } | null;
  holdUntil: number | null;
  /** The deposit the shop's rule asks for this basket. */
  asked: number;
  status: string; start: number; end: number; person: { id: string; name: string }; price: number; name: string | null;
  items: { name: string; price: number; minutes: number }[]; services: string[]; noticeHours: number; canCancel: boolean; canMove: boolean;
}

export const inShop = (shop: ShopData, ms: number, options: Intl.DateTimeFormatOptions) =>
  new Date(ms).toLocaleString('en-GB', { timeZone: shop.timeZone, ...options });
export const dayName = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options });
