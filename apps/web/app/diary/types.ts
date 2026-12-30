export interface Booking {
  id: string;
  status: 'awaiting_deposit' | 'confirmed' | 'arrived' | 'in_service' | 'completed' | 'no_show';
  override: boolean;
  online: boolean;
  personId: string;
  client: string | null;
  clientId: string | null;
  phone: string | null;
  price: number;
  deposit: { amount: number; status: 'pending' | 'paid' | 'refund_due' | 'refunding' | 'refunded'; method: 'paystack' | 'momo'; reference: string } | null;
  services: string[];
  date: string;
  time: string;
  endTime: string;
  minutes: number;
  /** Minutes into the visit when the person is free, e.g. while colour develops. */
  gaps: { from: number; to: number }[];
}

export interface Person { id: string; name: string; title: string; photo: string | null; serviceIds: string[] }
export interface Service { id: string; name: string; category: string; price: number; minutes: number }

export interface Day {
  userId: string;
  shop: string;
  timeZone: string;
  today: string;
  now: string;
  from: string;
  days: number;
  opens: string;
  closes: string;
  may: { manage: boolean; override: boolean; notes: boolean; everyone: boolean };
  people: Person[];
  services: Service[];
  bookings: Booking[];
}

export const LABEL: Record<Booking['status'], string> = {
  awaiting_deposit: 'Waiting for deposit', confirmed: 'Booked', arrived: 'Arrived', in_service: 'In the chair', completed: 'Finished', no_show: 'Did not show',
};

export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
export const longDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
