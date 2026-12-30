export interface ShopData {
  /** Whether the walk-in queue can be joined by phone. */
  queue: boolean;
  name: string; slug: string; description: string; sample: boolean; accent: string; cover: string | null;
  address: string; phone: string; timeZone: string; cancelNoticeHours: number; holdMinutes: number;
  services: { id: string; name: string; category: string; price: number; minutes: number; photo: string | null;
    addOns: { id: string; name: string; price: number; minutes: number }[] }[];
  people: { id: string; name: string; title: string; photo: string | null; serviceIds: string[] }[];
  hours: { weekday: number; from: string | null; to: string | null }[];
}
export interface Day { date: string; times: { start: number; time: string; person: string }[] }
export interface Booking {
  status: string; start: number; end: number; person: { id: string; name: string }; price: number; name: string | null;
  items: { name: string; price: number; minutes: number }[]; services: string[]; noticeHours: number; canCancel: boolean; canMove: boolean;
}

export const inShop = (shop: ShopData, ms: number, options: Intl.DateTimeFormatOptions) =>
  new Date(ms).toLocaleString('en-GB', { timeZone: shop.timeZone, ...options });
export const dayName = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options });
