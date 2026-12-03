-- Run before and after the public restore. AppAI connects through Prisma as the
-- table owner, so its queries bypass RLS. No Data API role needs AppAI privileges.
BEGIN;
DO $$
DECLARE
  role_name name;
  object_kind text;
  t record;
BEGIN
  FOR role_name IN SELECT rolname FROM pg_roles
    WHERE rolname IN ('anon', 'authenticated', 'service_role')
  LOOP
    EXECUTE format('REVOKE ALL ON SCHEMA public FROM %I', role_name);
    FOREACH object_kind IN ARRAY ARRAY['TABLES', 'SEQUENCES', 'FUNCTIONS', 'TYPES'] LOOP
      -- Schema-local defaults are additive. Clear global defaults as well.
      EXECUTE format('ALTER DEFAULT PRIVILEGES REVOKE ALL ON %s FROM %I', object_kind, role_name);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON %s FROM %I', object_kind, role_name);
    END LOOP;
    FOREACH object_kind IN ARRAY ARRAY['TABLES', 'SEQUENCES', 'FUNCTIONS'] LOOP
      EXECUTE format('REVOKE ALL ON ALL %s IN SCHEMA public FROM %I', object_kind, role_name);
    END LOOP;
  END LOOP;

  -- A grant to PUBLIC also reaches each Data API role.
  REVOKE ALL ON SCHEMA public FROM PUBLIC;
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;
COMMIT;
