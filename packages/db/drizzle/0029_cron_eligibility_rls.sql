-- Cron eligibility reads (issue #106): the retention, monthly recap and
-- housekeeping jobs select only the accounts that need work with one query
-- instead of opening a tenant transaction for every user.
--
-- user_settings, export_jobs and import_jobs are FORCE RLS tenant tables.
-- This adds a SELECT-only policy on exactly those three tables for
-- transactions that set app.cron = 'eligibility' (only
-- apps/api/src/cron-eligibility.ts does, and no request path sets it).
-- Writes still require the tenant GUC through withTenant: this policy does
-- not apply to INSERT, UPDATE or DELETE, and the existing tenant isolation
-- policy is unchanged. No other tenant table gets a cron policy, so
-- location history itself stays tenant-only even under the cron GUC.
--
-- Deploy order: apply this migration before or with the Worker deploy that
-- uses the eligibility queries, or they return no rows.

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['user_settings', 'export_jobs', 'import_jobs'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_cron_eligibility_select', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR SELECT USING (current_setting(''app.cron'', true) = ''eligibility'')',
      t || '_cron_eligibility_select', t
    );
  END LOOP;
END $$;
