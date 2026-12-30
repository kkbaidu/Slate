-- Spike schema: only what the booking core needs. Money, clients and services come in Phase 1.
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE business (
  id uuid PRIMARY KEY
);

-- A staff member or a resource (chair, room): anything that can be busy.
CREATE TABLE subject (
  id          uuid NOT NULL,
  business_id uuid NOT NULL REFERENCES business,
  kind        text NOT NULL CHECK (kind IN ('staff', 'resource')),
  PRIMARY KEY (id),
  UNIQUE (id, business_id)
);

CREATE TABLE booking (
  id              uuid PRIMARY KEY,
  business_id     uuid NOT NULL REFERENCES business,
  request_id      text NOT NULL,          -- makes a repeated request safe
  status          text NOT NULL CHECK (status IN ('held', 'awaiting_deposit', 'confirmed', 'arrived',
                                                  'in_service', 'completed', 'expired', 'cancelled', 'no_show')),
  hold_expires_at timestamptz,
  override        boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, request_id),
  UNIQUE (id, business_id),
  CHECK (status <> 'held' OR hold_expires_at IS NOT NULL)
);

CREATE TABLE allocation (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  booking_id  uuid NOT NULL,
  subject_id  uuid NOT NULL,
  during      tstzrange NOT NULL,          -- half open: [start, end)
  active      boolean NOT NULL DEFAULT true,   -- false once released or cancelled
  override    boolean NOT NULL DEFAULT false,  -- staff squeezed this in on purpose
  -- Composite keys stop a row pointing at another business's booking or person.
  FOREIGN KEY (booking_id, business_id) REFERENCES booking (id, business_id),
  FOREIGN KEY (subject_id, business_id) REFERENCES subject (id, business_id),
  CHECK (NOT isempty(during) AND NOT lower_inf(during) AND NOT upper_inf(during)
         AND lower_inc(during) AND NOT upper_inc(during)),
  CONSTRAINT allocation_no_overlap
    EXCLUDE USING gist (subject_id WITH =, during WITH &&) WHERE (active AND NOT override)
);
CREATE INDEX allocation_booking ON allocation (booking_id);
CREATE INDEX allocation_override ON allocation USING gist (subject_id, during) WHERE (active AND override);
CREATE INDEX booking_expiring ON booking (hold_expires_at) WHERE status IN ('held', 'awaiting_deposit');

CREATE TABLE booking_event (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id uuid NOT NULL REFERENCES booking,
  at         timestamptz NOT NULL,
  actor      text NOT NULL,
  kind       text NOT NULL,
  data       jsonb NOT NULL DEFAULT '{}'
);
