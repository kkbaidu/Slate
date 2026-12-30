/** Sample data taken from the approved mock-up (docs/mockups/app.js). */
import type { Service } from '@slate/domain';

export const OPEN = 8 * 60;
export const CLOSE = 19 * 60;

const busy = (minutes: number): Service => ({ steps: [{ kind: 'busy', minutes }] });

export const SERVICES = {
  fade: { name: 'Haircut and fade', color: '#ff6b35', price: 60, service: busy(45) },
  beard: { name: 'Beard trim and shape', color: '#f2a900', price: 30, service: busy(20) },
  knotless: { name: 'Knotless braids', color: '#d6336c', price: 350, service: busy(240) },
  cornrows: { name: 'Cornrows', color: '#7048e8', price: 120, service: busy(90) },
  wash: { name: 'Wash, treatment and style', color: '#0ca678', price: 150, service: busy(75) },
  colour: {
    name: 'Hair colour', color: '#1c7ed6', price: 220,
    service: { steps: [{ kind: 'busy', minutes: 40 }, { kind: 'processing', minutes: 45 }, { kind: 'busy', minutes: 35 }] } as Service,
  },
};
export type ServiceId = keyof typeof SERVICES;

export interface Staff {
  id: string;
  name: string;
  role: string;
  can: ServiceId[];
  img: string;
}

const photo = (id: string, focus = 'crop=faces') => `https://images.unsplash.com/photo-${id}?w=80&h=80&fit=crop&${focus}&auto=format&q=70`;
const BARBER: ServiceId[] = ['fade', 'beard'];
const BRAIDS: ServiceId[] = ['knotless', 'cornrows', 'wash'];

const TEAM: Staff[] = [
  { id: 'kojo', name: 'Kojo', role: 'Barber', can: BARBER, img: photo('1684860078704-5b07ac577c2e') },
  { id: 'yaw', name: 'Yaw', role: 'Barber', can: BARBER, img: photo('1653758265969-b048bb0b328a', 'crop=focalpoint&fp-x=.5&fp-y=.26&fp-z=1.9') },
  { id: 'ama', name: 'Ama', role: 'Braids and care', can: BRAIDS, img: photo('1764265150663-e58dcfc03252') },
  { id: 'efua', name: 'Efua', role: 'Braids and colour', can: [...BRAIDS, 'colour'], img: photo('1697383904932-94304530a3dd') },
];

export type Status = 'confirmed' | 'arrived' | 'in_service' | 'completed' | 'noshow';

export interface Booking {
  id: string;
  /** Days from today. */
  day: number;
  who: string;
  serviceId: ServiceId;
  /** Minutes after midnight, Accra time. */
  start: number;
  /** Minutes added (or taken off) by stretching. */
  extra: number;
  client: string;
  status: Status;
  override: boolean;
}

const bk = (id: number, who: string, serviceId: ServiceId, start: number, client: string, status: Status = 'confirmed', extra = 0, day = 0): Booking =>
  ({ id: `b${id}`, day, who, serviceId, start, extra, client, status, override: false });

function sample() {
  const bookings = [
    bk(1, 'kojo', 'fade', 495, 'Nii A.', 'completed'), bk(2, 'kojo', 'beard', 555, 'Selorm', 'completed'),
    bk(3, 'kojo', 'fade', 660, 'Kwame B.', 'in_service'), bk(4, 'kojo', 'fade', 735, 'Fiifi'), bk(5, 'kojo', 'fade', 900, 'Mr. Tetteh'),
    bk(6, 'yaw', 'fade', 480, 'Ebo', 'completed'), bk(7, 'yaw', 'fade', 570, 'Jojo', 'noshow'), bk(8, 'yaw', 'beard', 675, 'Kofi M.', 'in_service', 10),
    bk(9, 'yaw', 'fade', 780, 'Sena'), bk(10, 'yaw', 'beard', 990, 'Paa K.'),
    bk(11, 'ama', 'cornrows', 480, 'Abena', 'completed'), bk(12, 'ama', 'knotless', 600, 'Akosua D.', 'in_service'), bk(13, 'ama', 'wash', 900, 'Mansa'),
    bk(14, 'efua', 'wash', 510, 'Dzifa', 'completed'), bk(15, 'efua', 'colour', 630, 'Naa', 'in_service'), bk(16, 'efua', 'cornrows', 840, 'Yaaba', 'arrived'),
    bk(17, 'kojo', 'fade', 600, 'Adwoa', 'confirmed', 0, 1), bk(18, 'efua', 'colour', 540, 'Esi', 'confirmed', 0, 1),
  ];
  return { staff: TEAM, bookings };
}

/** The speed test from the plan: 10 people and 150 bookings in one day. */
function full() {
  const names = ['Adwoa', 'Kweku', 'Esi', 'Mawuli', 'Araba', 'Nana Y.', 'Delali', 'Kobby'];
  const staff = Array.from({ length: 10 }, (_, i) => ({ ...TEAM[i % 4]!, id: `p${i}`, name: `${TEAM[i % 4]!.name} ${Math.floor(i / 4) + 1}`, can: BARBER }));
  const bookings: Booking[] = [];
  let id = 0;
  for (const person of staff) {
    let start = OPEN;
    for (let k = 0; k < 15; k++) {
      const serviceId: ServiceId = k % 3 === 2 ? 'beard' : 'fade';
      const extra = serviceId === 'fade' ? -15 : 10; // 30 minutes each
      bookings.push(bk(++id, person.id, serviceId, start, names[id % names.length]!, 'confirmed', extra));
      start += 30 + (k % 4 === 3 ? 15 : 0);
    }
  }
  return { staff, bookings };
}

export const load = (isFull: boolean) => (isFull ? full() : sample());
