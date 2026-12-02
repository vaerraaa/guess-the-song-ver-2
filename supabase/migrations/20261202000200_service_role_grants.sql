-- The server's admin client connects as service_role. Newer Supabase projects no longer grant API
-- roles access to tables created by migrations, so without this every server-side write (songs,
-- rooms, players, matches) is refused with "permission denied". service_role bypasses row-level
-- security and is used only by server code holding the secret key, never by the browser.

grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Tables, sequences and functions added by later migrations get the same access.
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
