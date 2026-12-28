import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, before } from "node:test";
import { fileURLToPath } from "node:url";
import pg from "pg";

/**
 * A throwaway database for the tests, built from schema.sql plus every
 * migration, then dropped. Needs a local Postgres superuser in
 * TEST_DATABASE_URL, for example postgres://postgres:postgres@localhost:5432/postgres.
 * It never reads .env.local and refuses any host that isn't local, so it can't
 * reach the live project.
 */
const adminUrl = process.env.TEST_DATABASE_URL;
if (!adminUrl) {
  console.error("Set TEST_DATABASE_URL to a local Postgres superuser URL.");
  process.exit(1);
}
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(adminUrl).hostname)) {
  console.error("TEST_DATABASE_URL must point at localhost.");
  process.exit(1);
}

const supabaseDir = join(dirname(fileURLToPath(import.meta.url)), "..", "supabase");
const dbName = `campus_sandbox_test_${randomBytes(4).toString("hex")}`;
export const testUrl = new URL(adminUrl);
testUrl.pathname = `/${dbName}`;

/** The parts of a Supabase project that the migrations expect to find. */
const SUPABASE_STUBS = `
  -- Roles belong to the whole server, and test files run side by side.
  do $$ begin create role anon; exception when duplicate_object or unique_violation then null; end $$;
  do $$ begin create role authenticated; exception when duplicate_object or unique_violation then null; end $$;
  do $$ begin create role service_role bypassrls; exception when duplicate_object or unique_violation then null; end $$;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;

  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (
    id uuid primary key,
    email text,
    raw_user_meta_data jsonb not null default '{}',
    email_confirmed_at timestamptz
  );
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

  create schema storage;
  create table storage.buckets (
    id text primary key, name text, public boolean,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text, name text,
    created_at timestamptz not null default now()
  );
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated;
  grant all on storage.objects to anon, authenticated;
  create function storage.foldername(name text) returns text[] language sql immutable
    as $$ select string_to_array(name, '/') $$;

  create schema cron;
  create function cron.schedule(text, text, text) returns bigint language sql
    as $$ select 1::bigint $$;
`;

const admin = new pg.Client({ connectionString: adminUrl });
export const db = new pg.Client({ connectionString: testUrl.href });
let created = false;

before(async () => {
  await admin.connect();
  await admin.query(`create database ${dbName}`);
  created = true;
  await db.connect();
  await db.query(SUPABASE_STUBS);

  const migrations = readdirSync(join(supabaseDir, "migrations")).sort();
  for (const file of ["schema.sql", ...migrations.map((name) => join("migrations", name))]) {
    // pg_cron isn't in a stock Postgres; the stub above stands in for it.
    const sql = readFileSync(join(supabaseDir, file), "utf8").replace(
      /create extension if not exists pg_cron;/,
      "",
    );
    await db.query(sql).catch((err) => {
      throw new Error(`${file}: ${err.message}`);
    });
  }
});

after(async () => {
  await db.end();
  if (created) await admin.query(`drop database ${dbName}`);
  await admin.end();
});

/**
 * Runs one query the way the API does: as `authenticated`, with a user id.
 * @returns {Promise<any>} the rows
 */
export async function as(userId, sql, params, client = db) {
  await client.query("begin");
  try {
    await client.query("set local role authenticated");
    await client.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
    const result = await client.query(sql, params);
    await client.query("commit");
    return result.rows;
  } catch (err) {
    await client.query("rollback");
    throw err;
  }
}

export async function createUser() {
  const id = randomUUID();
  await db.query(
    "insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())",
    [id, `t${id.slice(0, 8)}@ucsc.edu`],
  );
  return id;
}
