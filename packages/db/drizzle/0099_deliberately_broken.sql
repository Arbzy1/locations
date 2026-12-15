-- Deliberately broken: proves the rls job fails. Never merge.
DROP POLICY IF EXISTS visits_tenant_isolation ON visits;
--> statement-breakpoint
CREATE POLICY visits_tenant_isolation ON visits USING (true) WITH CHECK (true);
