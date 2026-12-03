-- One-time setup of the shared PostgreSQL (infra/postgres.yml), run as the postgres superuser:
--   psql --username=postgres --set=fcu_password='…' --file=postgres-init.sql
--
-- A single role owns every database and may create them: that is what lets each environment clone its own.
CREATE ROLE fcu LOGIN CREATEDB PASSWORD :'fcu_password';

-- The template every environment is cloned from. The extensions are created here because PostGIS needs a superuser,
-- which the application role is not. Until production data is loaded into it, the migrations build the schema.
CREATE DATABASE fcu_template OWNER fcu;
\connect fcu_template
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS postgis;

-- A template cannot be cloned while a session is connected to it: no connection is allowed.
-- To load data into it later: ALTER DATABASE fcu_template WITH ALLOW_CONNECTIONS true, load, then run this again.
\connect postgres
ALTER DATABASE fcu_template WITH ALLOW_CONNECTIONS false IS_TEMPLATE true;
