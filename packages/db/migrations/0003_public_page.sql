-- A visitor has a web address, not a business id. This lets the app find one published shop by that
-- address, and nothing else; every other row still needs the business to be named.
CREATE POLICY public_page ON business FOR SELECT TO slate_app
  USING (published AND slug = nullif(current_setting('app.slug', true), ''));
