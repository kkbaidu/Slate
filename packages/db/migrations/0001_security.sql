CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
ALTER TABLE allocation ADD CONSTRAINT allocation_range CHECK (
  NOT isempty(during) AND NOT lower_inf(during) AND NOT upper_inf(during) AND lower_inc(during) AND NOT upper_inc(during));
--> statement-breakpoint
-- The database makes double booking impossible (ADR 1).
ALTER TABLE allocation ADD CONSTRAINT allocation_no_overlap
  EXCLUDE USING gist (subject_id WITH =, during WITH &&) WHERE (active AND NOT override);
--> statement-breakpoint
CREATE INDEX allocation_override ON allocation USING gist (subject_id, during) WHERE (active AND override);
--> statement-breakpoint

-- The business the current transaction acts for. Unset means no rows at all.
CREATE FUNCTION current_business() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.business_id', true), '')::uuid $$;
--> statement-breakpoint

-- Row-level security on every tenant table. FORCE applies it to the table owner too.
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT table_name FROM information_schema.columns
            WHERE table_schema = 'public' AND column_name = 'business_id'
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY own_business ON %I TO slate_app USING (business_id = current_business()) WITH CHECK (business_id = current_business())', t);
  END LOOP;
END $$;
--> statement-breakpoint
ALTER TABLE business ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE business FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY own_business ON business TO slate_app USING (id = current_business()) WITH CHECK (id = current_business());
--> statement-breakpoint
-- Sign-in has to find which business an account belongs to before it can name one.
CREATE POLICY sign_in ON membership FOR SELECT TO slate_auth USING (true);
--> statement-breakpoint

-- Neither login owns a table. New tables need a grant here or in a later migration.
GRANT USAGE ON SCHEMA public TO slate_app, slate_auth;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON branch, subject, membership, page_theme, service, service_step, add_on, staff_service,
  working_hours, hours_exception, time_off, client, client_note, consent, client_photo, booking, booking_item, allocation,
  queue_entry TO slate_app;
--> statement-breakpoint
GRANT SELECT, UPDATE ON business TO slate_app;
--> statement-breakpoint
-- History is added to, never rewritten.
GRANT SELECT, INSERT ON booking_event, audit_event TO slate_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "user", session, account, verification, two_factor TO slate_auth;
--> statement-breakpoint
GRANT SELECT ON membership TO slate_auth;
