/**
 * The tables of section 6 of the plan.
 * The no-overlap constraint, row-level security and grants are hand-written SQL in ../migrations.
 */
import { sql } from 'drizzle-orm';
import {
  bigint, boolean, check, customType, date, foreignKey, index, integer, jsonb, pgTable, primaryKey, smallint, text, time,
  timestamp, unique, uuid,
} from 'drizzle-orm/pg-core';

const tstzrange = customType<{ data: string }>({ dataType: () => 'tstzrange' });
const id = () => uuid('id').primaryKey().defaultRandom();
const at = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => at('created_at').notNull().defaultNow();
const money = (name: string) => integer(name);

/* ---------- organisation ---------- */
export const business = pgTable('business', {
  id: id(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  description: text('description').notNull().default(''),
  /** The shop page and online booking exist only when this is on. */
  published: boolean('published').notNull().default(false),
  /** Made-up shops say so on their page. */
  sample: boolean('sample').notNull().default(false),
  createdAt: createdAt(),
});
const businessId = () => uuid('business_id').notNull().references(() => business.id);

export const branch = pgTable('branch', {
  id: id(),
  businessId: businessId(),
  name: text('name').notNull(),
  address: text('address').notNull().default(''),
  phone: text('phone').notNull().default(''),
  timeZone: text('time_zone').notNull().default('Africa/Accra'),
  holdMinutes: integer('hold_minutes').notNull().default(10),
  leadMinutes: integer('lead_minutes').notNull().default(30),
  horizonDays: integer('horizon_days').notNull().default(60),
  slotStepMinutes: integer('slot_step_minutes').notNull().default(15),
  cancelNoticeHours: integer('cancel_notice_hours').notNull().default(6),
  /** Whether customers can join the walk-in queue from their phone. */
  queueOpen: boolean('queue_open').notNull().default(false),
}, (t) => [unique().on(t.id, t.businessId)]);

/** A staff member or a resource (chair, room): anything that can be busy. */
export const subject = pgTable('subject', {
  id: id(),
  businessId: businessId(),
  branchId: uuid('branch_id').notNull(),
  kind: text('kind', { enum: ['staff', 'resource'] }).notNull(),
  name: text('name').notNull(),
  resourceType: text('resource_type'),
  /** Shown to customers under a person's name, e.g. "Barber". */
  title: text('title').notNull().default(''),
  photo: text('photo'),
  active: boolean('active').notNull().default(true),
}, (t) => [
  unique().on(t.id, t.businessId),
  foreignKey({ columns: [t.branchId, t.businessId], foreignColumns: [branch.id, branch.businessId] }),
  check('subject_kind', sql`${t.kind} IN ('staff', 'resource') AND (${t.kind} = 'resource') = (${t.resourceType} IS NOT NULL)`),
]);

const subjectRef = (columns: Parameters<typeof foreignKey>[0]['columns']) =>
  foreignKey({ columns, foreignColumns: [subject.id, subject.businessId] });

export const membership = pgTable('membership', {
  businessId: businessId(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  role: text('role', { enum: ['owner', 'manager', 'front_desk', 'staff'] }).notNull(),
  /** The diary column this person is, if they serve clients. */
  subjectId: uuid('subject_id'),
  createdAt: createdAt(),
}, (t) => [
  // One business per account for now.
  primaryKey({ columns: [t.userId] }),
  subjectRef([t.subjectId, t.businessId]),
  check('membership_role', sql`${t.role} IN ('owner', 'manager', 'front_desk', 'staff')`),
]);

export const pageTheme = pgTable('page_theme', {
  businessId: businessId().primaryKey(),
  accent: text('accent', { enum: ['tangerine', 'teal', 'berry'] }).notNull().default('tangerine'),
  coverUrl: text('cover_url'),
});

/* ---------- offer ---------- */
export const service = pgTable('service', {
  id: id(),
  businessId: businessId(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  photo: text('photo'),
  pricePesewas: money('price_pesewas').notNull(),
  depositKind: text('deposit_kind', { enum: ['none', 'fixed', 'percent'] }).notNull().default('none'),
  /** Pesewas when fixed, basis points when percent. */
  depositValue: integer('deposit_value').notNull().default(0),
  bufferBefore: integer('buffer_before').notNull().default(0),
  bufferAfter: integer('buffer_after').notNull().default(0),
  active: boolean('active').notNull().default(true),
}, (t) => [
  unique().on(t.id, t.businessId),
  check('service_amounts', sql`${t.pricePesewas} >= 0 AND ${t.depositValue} >= 0 AND ${t.depositKind} IN ('none', 'fixed', 'percent')`),
]);
const serviceRef = (serviceId: Parameters<typeof foreignKey>[0]['columns']) =>
  foreignKey({ columns: serviceId, foreignColumns: [service.id, service.businessId] }).onDelete('cascade');

export const serviceStep = pgTable('service_step', {
  businessId: businessId(),
  serviceId: uuid('service_id').notNull(),
  position: smallint('position').notNull(),
  kind: text('kind', { enum: ['busy', 'processing', 'cleanup'] }).notNull(),
  minutes: integer('minutes').notNull(),
  resourceTypes: text('resource_types').array().notNull().default(sql`'{}'`),
}, (t) => [
  primaryKey({ columns: [t.serviceId, t.position] }),
  serviceRef([t.serviceId, t.businessId]),
  check('step_shape', sql`${t.minutes} > 0 AND ${t.kind} IN ('busy', 'processing', 'cleanup')`),
]);

export const addOn = pgTable('add_on', {
  id: id(),
  businessId: businessId(),
  serviceId: uuid('service_id').notNull(),
  name: text('name').notNull(),
  pricePesewas: money('price_pesewas').notNull(),
  minutes: integer('minutes').notNull().default(0),
}, (t) => [serviceRef([t.serviceId, t.businessId]), check('add_on_amounts', sql`${t.pricePesewas} >= 0 AND ${t.minutes} >= 0`)]);

/** Who can do a service, with their own price or time if it differs. */
export const staffService = pgTable('staff_service', {
  businessId: businessId(),
  subjectId: uuid('subject_id').notNull(),
  serviceId: uuid('service_id').notNull(),
  pricePesewas: money('price_pesewas'),
  extraMinutes: integer('extra_minutes').notNull().default(0),
}, (t) => [
  primaryKey({ columns: [t.subjectId, t.serviceId] }),
  subjectRef([t.subjectId, t.businessId]),
  serviceRef([t.serviceId, t.businessId]),
]);

/* ---------- availability ---------- */
export const workingHours = pgTable('working_hours', {
  id: id(),
  businessId: businessId(),
  subjectId: uuid('subject_id').notNull(),
  /** 1 = Monday … 7 = Sunday */
  weekday: smallint('weekday').notNull(),
  fromTime: time('from_time').notNull(),
  toTime: time('to_time').notNull(),
}, (t) => [subjectRef([t.subjectId, t.businessId]), check('hours_shape', sql`${t.weekday} BETWEEN 1 AND 7 AND ${t.toTime} > ${t.fromTime}`)]);

/** Replaces the weekly hours for one date. Both times empty means closed. */
export const hoursException = pgTable('hours_exception', {
  id: id(),
  businessId: businessId(),
  subjectId: uuid('subject_id').notNull(),
  on: date('on_date').notNull(),
  fromTime: time('from_time'),
  toTime: time('to_time'),
}, (t) => [
  subjectRef([t.subjectId, t.businessId]),
  check('exception_shape', sql`(${t.fromTime} IS NULL) = (${t.toTime} IS NULL) AND (${t.toTime} IS NULL OR ${t.toTime} > ${t.fromTime})`),
]);

export const timeOff = pgTable('time_off', {
  id: id(),
  businessId: businessId(),
  subjectId: uuid('subject_id').notNull(),
  during: tstzrange('during').notNull(),
  reason: text('reason'),
}, (t) => [subjectRef([t.subjectId, t.businessId])]);

/* ---------- people ---------- */
export const client = pgTable('client', {
  id: id(),
  businessId: businessId(),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  email: text('email'),
  createdAt: createdAt(),
}, (t) => [unique().on(t.id, t.businessId), unique().on(t.businessId, t.phone)]);
const clientRef = (columns: Parameters<typeof foreignKey>[0]['columns']) =>
  foreignKey({ columns, foreignColumns: [client.id, client.businessId] });

/** May hold allergies: front desk and above only. Encrypt before real data goes in. */
export const clientNote = pgTable('client_note', {
  id: id(),
  businessId: businessId(),
  clientId: uuid('client_id').notNull(),
  body: text('body').notNull(),
  createdAt: createdAt(),
}, (t) => [clientRef([t.clientId, t.businessId]).onDelete('cascade')]);

export const consent = pgTable('consent', {
  id: id(),
  businessId: businessId(),
  clientId: uuid('client_id').notNull(),
  kind: text('kind', { enum: ['marketing', 'photos'] }).notNull(),
  givenAt: at('given_at').notNull().defaultNow(),
  withdrawnAt: at('withdrawn_at'),
}, (t) => [clientRef([t.clientId, t.businessId]).onDelete('cascade')]);

export const clientPhoto = pgTable('client_photo', {
  id: id(),
  businessId: businessId(),
  clientId: uuid('client_id').notNull(),
  storageKey: text('storage_key').notNull(),
  createdAt: createdAt(),
}, (t) => [clientRef([t.clientId, t.businessId]).onDelete('cascade')]);

/* ---------- booking ---------- */
/** A hold is a booking with status "held" (ADR 1). */
export const booking = pgTable('booking', {
  id: id(),
  businessId: businessId(),
  branchId: uuid('branch_id').notNull(),
  clientId: uuid('client_id'),
  /** As typed for this booking. A client's stored name is never shown to whoever knows their number. */
  clientName: text('client_name'),
  /** The services and steps as booked, so a move keeps the same shape. */
  plan: jsonb('plan'),
  /** Makes a repeated request safe. */
  requestId: text('request_id').notNull(),
  status: text('status').notNull(),
  holdExpiresAt: at('hold_expires_at'),
  override: boolean('override').notNull().default(false),
  /** What the customer was shown, copied so later changes do not rewrite it. */
  pricePesewas: money('price_pesewas').notNull().default(0),
  depositPesewas: money('deposit_pesewas').notNull().default(0),
  cancelNoticeHours: integer('cancel_notice_hours'),
  createdAt: createdAt(),
}, (t) => [
  unique().on(t.businessId, t.requestId),
  unique().on(t.id, t.businessId),
  foreignKey({ columns: [t.branchId, t.businessId], foreignColumns: [branch.id, branch.businessId] }),
  clientRef([t.clientId, t.businessId]),
  check('booking_status', sql`${t.status} IN ('held', 'awaiting_deposit', 'confirmed', 'arrived', 'in_service', 'completed', 'expired', 'cancelled', 'no_show')`),
  check('held_expires', sql`${t.status} <> 'held' OR ${t.holdExpiresAt} IS NOT NULL`),
  index('booking_expiring').on(t.holdExpiresAt).where(sql`${t.status} IN ('held', 'awaiting_deposit')`),
]);
const bookingRef = (columns: Parameters<typeof foreignKey>[0]['columns']) =>
  foreignKey({ columns, foreignColumns: [booking.id, booking.businessId] });

export const bookingItem = pgTable('booking_item', {
  businessId: businessId(),
  bookingId: uuid('booking_id').notNull(),
  position: smallint('position').notNull(),
  name: text('name').notNull(),
  pricePesewas: money('price_pesewas').notNull(),
  minutes: integer('minutes').notNull(),
}, (t) => [primaryKey({ columns: [t.bookingId, t.position] }), bookingRef([t.bookingId, t.businessId])]);

export const allocation = pgTable('allocation', {
  id: id(),
  businessId: businessId(),
  bookingId: uuid('booking_id').notNull(),
  subjectId: uuid('subject_id').notNull(),
  during: tstzrange('during').notNull(),
  active: boolean('active').notNull().default(true),
  override: boolean('override').notNull().default(false),
}, (t) => [
  bookingRef([t.bookingId, t.businessId]),
  subjectRef([t.subjectId, t.businessId]),
  index('allocation_booking').on(t.bookingId),
]);

export const queueEntry = pgTable('queue_entry', {
  id: id(),
  businessId: businessId(),
  branchId: uuid('branch_id').notNull(),
  clientId: uuid('client_id'),
  name: text('name').notNull(),
  serviceId: uuid('service_id'),
  status: text('status', { enum: ['waiting', 'called', 'seated', 'left'] }).notNull().default('waiting'),
  joinedAt: at('joined_at').notNull().defaultNow(),
  phone: text('phone'),
  /** A person they asked for. */
  preferredId: uuid('preferred_id'),
  /** The booking made when they sat down. */
  bookingId: uuid('booking_id'),
  /** Hash of the secret in the customer's own link. */
  tokenHash: text('token_hash'),
}, (t) => [
  unique().on(t.businessId, t.tokenHash),
  subjectRef([t.preferredId, t.businessId]),
  foreignKey({ columns: [t.bookingId, t.businessId], foreignColumns: [booking.id, booking.businessId] }),
  foreignKey({ columns: [t.branchId, t.businessId], foreignColumns: [branch.id, branch.businessId] }),
  clientRef([t.clientId, t.businessId]),
  foreignKey({ columns: [t.serviceId, t.businessId], foreignColumns: [service.id, service.businessId] }),
]);

export const bookingEvent = pgTable('booking_event', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  businessId: businessId(),
  bookingId: uuid('booking_id').notNull(),
  at: at('at').notNull(),
  actor: text('actor').notNull(),
  kind: text('kind').notNull(),
  data: jsonb('data').notNull().default({}),
}, (t) => [bookingRef([t.bookingId, t.businessId])]);

export const auditEvent = pgTable('audit_event', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  businessId: businessId(),
  at: createdAt(),
  actor: text('actor').notNull(),
  action: text('action').notNull(),
  data: jsonb('data').notNull().default({}),
});

/* ---------- money and messages ---------- */
/** How a shop takes deposits. The keys are the shop's own and are stored encrypted. */
export const paymentAccount = pgTable('payment_account', {
  businessId: businessId().primaryKey(),
  secretKey: text('secret_key'),
  signingSecret: text('signing_secret'),
  /** The last characters of the secret key, so the owner can tell which one is saved. */
  keyHint: text('key_hint'),
  momoNumber: text('momo_number'),
  momoName: text('momo_name'),
});

export const payment = pgTable('payment', {
  id: id(),
  businessId: businessId(),
  bookingId: uuid('booking_id').notNull(),
  /** Quoted by the customer or sent back by the provider. */
  reference: text('reference').notNull().unique(),
  method: text('method', { enum: ['paystack', 'momo'] }).notNull(),
  amountPesewas: money('amount_pesewas').notNull(),
  status: text('status', { enum: ['pending', 'paid', 'refund_due', 'refunding', 'refunded'] }).notNull().default('pending'),
  checkoutUrl: text('checkout_url'),
  /** Who confirmed a MoMo transfer by hand. */
  confirmedBy: text('confirmed_by'),
  createdAt: createdAt(),
  paidAt: at('paid_at'),
}, (t) => [
  unique().on(t.businessId, t.bookingId),
  bookingRef([t.bookingId, t.businessId]),
  check('payment_shape', sql`${t.amountPesewas} > 0 AND ${t.method} IN ('paystack', 'momo') AND ${t.status} IN ('pending', 'paid', 'refund_due', 'refunding', 'refunded')`),
]);

/** Texts waiting to go and texts gone. A row is claimed before sending, so a retry never sends twice. */
export const message = pgTable('message', {
  id: id(),
  businessId: businessId(),
  bookingId: uuid('booking_id'),
  kind: text('kind').notNull(),
  toPhone: text('to_phone').notNull(),
  body: text('body').notNull(),
  /** The appointment time the text speaks of. */
  aboutAt: at('about_at'),
  dedupeKey: text('dedupe_key').notNull(),
  sendAfter: at('send_after').notNull(),
  status: text('status', { enum: ['pending', 'sending', 'sent', 'failed', 'skipped'] }).notNull().default('pending'),
  attempts: smallint('attempts').notNull().default(0),
  segments: smallint('segments').notNull(),
  providerRef: text('provider_ref'),
  createdAt: createdAt(),
  sentAt: at('sent_at'),
}, (t) => [
  unique().on(t.businessId, t.dedupeKey),
  index('message_due').on(t.sendAfter).where(sql`${t.status} = 'pending'`),
]);

/* ---------- sign-in: Better Auth's tables. Property names are the field names it expects. ---------- */
const textId = () => text('id').primaryKey();
const stamps = () => ({ createdAt: createdAt(), updatedAt: at('updated_at').notNull().defaultNow() });

export const user = pgTable('user', {
  id: textId(), name: text('name').notNull(), email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false), image: text('image'),
  twoFactorEnabled: boolean('two_factor_enabled').default(false), ...stamps(),
});
const userId = () => text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' });

export const session = pgTable('session', {
  id: textId(), userId: userId(), token: text('token').notNull().unique(), expiresAt: at('expires_at').notNull(),
  ipAddress: text('ip_address'), userAgent: text('user_agent'), ...stamps(),
}, (t) => [index('session_user').on(t.userId)]);

export const account = pgTable('account', {
  id: textId(), userId: userId(), accountId: text('account_id').notNull(), providerId: text('provider_id').notNull(),
  accessToken: text('access_token'), refreshToken: text('refresh_token'), idToken: text('id_token'),
  accessTokenExpiresAt: at('access_token_expires_at'), refreshTokenExpiresAt: at('refresh_token_expires_at'),
  scope: text('scope'), password: text('password'), ...stamps(),
}, (t) => [index('account_user').on(t.userId)]);

export const verification = pgTable('verification', {
  id: textId(), identifier: text('identifier').notNull(), value: text('value').notNull(),
  expiresAt: at('expires_at').notNull(), ...stamps(),
}, (t) => [index('verification_identifier').on(t.identifier)]);

export const twoFactor = pgTable('two_factor', {
  id: textId(), userId: userId(), secret: text('secret').notNull(), backupCodes: text('backup_codes').notNull(),
  verified: boolean('verified').default(true), failedVerificationCount: integer('failed_verification_count').default(0),
  lockedUntil: at('locked_until'),
}, (t) => [index('two_factor_user').on(t.userId), index('two_factor_secret').on(t.secret)]);
