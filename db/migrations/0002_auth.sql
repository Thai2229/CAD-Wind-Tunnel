-- Self-hosted Better Auth tables (see docs/ACCOUNTS.md, "Self-hosted Better Auth").
-- Generated with the Better Auth CLI for this exact plugin set (email and password, email
-- one-time codes, Google, database rate limits), then tidied by hand. Column names are quoted
-- camelCase because the library expects them. Safe to run again.
--
-- models.user_id (0001_models.sql) deliberately has NO foreign key to "user"."id". The storage
-- feature must delete a user's S3 objects before their rows go; a cascade (or a blocked delete)
-- would lose track of objects that still need removing.

create table if not exists "user" (
  "id"            text primary key,
  "name"          text not null,
  "email"         text not null unique,
  "emailVerified" boolean not null default false,
  "image"         text,
  "createdAt"     timestamptz not null default current_timestamp,
  "updatedAt"     timestamptz not null default current_timestamp
);

create table if not exists "session" (
  "id"        text primary key,
  "expiresAt" timestamptz not null,
  "token"     text not null unique,
  "createdAt" timestamptz not null default current_timestamp,
  "updatedAt" timestamptz not null,
  "ipAddress" text,
  "userAgent" text,
  "userId"    text not null references "user" ("id") on delete cascade
);

create table if not exists "account" (
  "id"                    text primary key,
  "accountId"             text not null,
  "providerId"            text not null,
  "userId"                text not null references "user" ("id") on delete cascade,
  "accessToken"           text,
  "refreshToken"          text,
  "idToken"               text,
  "accessTokenExpiresAt"  timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  "scope"                 text,
  "password"              text,
  "createdAt"             timestamptz not null default current_timestamp,
  "updatedAt"             timestamptz not null
);

create table if not exists "verification" (
  "id"         text primary key,
  "identifier" text not null,
  "value"      text not null,
  "expiresAt"  timestamptz not null,
  "createdAt"  timestamptz not null default current_timestamp,
  "updatedAt"  timestamptz not null default current_timestamp
);

-- Rate limit counters shared by all serverless instances.
create table if not exists "rateLimit" (
  "id"          text primary key,
  "key"         text not null unique,
  "count"       integer not null,
  "lastRequest" bigint not null
);

-- Better Auth stores emails in lower case; the constraint keeps it true for anything else that writes here.
-- The guard makes this file re-runnable (add constraint has no "if not exists").
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'user_email_lower_check' and conrelid = '"user"'::regclass) then
    alter table "user" add constraint user_email_lower_check check ("email" = lower("email"));
  end if;
end $$;
alter table "user" alter column "emailVerified" set default false;

-- Per-email and daily-mail limits (api/_lib/throttle.ts). Keys are keyed hashes, never addresses.
create table if not exists "authThrottle" (
  "key"         text primary key,
  "count"       integer not null,
  "windowStart" timestamptz not null
);

create index if not exists "session_userId_idx" on "session" ("userId");
create index if not exists "account_userId_idx" on "account" ("userId");
create index if not exists "verification_identifier_idx" on "verification" ("identifier");
create unique index if not exists "account_providerId_accountId_idx" on "account" ("providerId", "accountId");
create index if not exists "rateLimit_lastRequest_idx" on "rateLimit" ("lastRequest");
create index if not exists "authThrottle_windowStart_idx" on "authThrottle" ("windowStart");
