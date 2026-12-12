-- Newer Supabase projects no longer grant table access to the API roles by default. The Edge Functions use the
-- service_role (server only, never the browser), so it needs explicit rights on our tables, sequences and functions.
-- anon and authenticated get nothing: the website never talks to the database directly.
grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Tables, sequences and functions added by later migrations get the same rights.
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- Let the API pick up the change straight away.
notify pgrst, 'reload schema';
