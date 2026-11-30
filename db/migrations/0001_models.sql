-- Saved models: each user keeps at most 5 (enforced below), and can rename, change the unit of, or delete them.
--
-- user_id holds the Neon Auth user id (the `sub` claim of the sign-in token, which
-- is neon_auth."user".id). It is plain text on purpose: there is no foreign key into
-- the neon_auth schema, so this file also runs on a database or branch where Neon
-- Auth is not enabled yet, and deleting an auth user never fails on our tables.
-- The API deletes a user's rows itself when an account is removed, and a periodic
-- job looks for rows whose user no longer exists (see docs/ACCOUNTS.md).

-- Constraint names are explicit so tests and the API can tell the rules apart. `create table if not exists`
-- does not rename constraints on an existing table; fine, because no database has run this file yet.
create table if not exists models (
  id          uuid primary key default gen_random_uuid(),
  user_id     text not null check (user_id <> ''),
  -- Display name only. It never becomes part of a storage key or a path.
  name        text not null check (char_length(name) between 1 and 200),
  extension   text not null check (extension in ('.stl', '.obj', '.glb', '.ply', '.step', '.stp', '.iges', '.igs')),
  size_bytes  bigint not null constraint models_size_check check (
    size_bytes > 0
    and size_bytes <= 52428800
    -- STEP and IGES files are capped lower because their cost is in the conversion
    and (extension not in ('.step', '.stp', '.iges', '.igs') or size_bytes <= 20971520)
  ),
  unit        text not null default 'mm' check (unit in ('mm', 'cm', 'm', 'in')),
  -- Derived on the server only, never taken from the client. Tying it to the owner,
  -- the row id and the allowlisted extension rules out odd or foreign keys.
  storage_key text not null unique constraint models_storage_key_check check (storage_key = 'users/' || user_id || '/' || id::text || extension),
  -- pending: the row exists and an upload link was issued.
  -- ready: the file is in storage and was verified. Terminal.
  -- failed: the upload or the verification failed. Terminal.
  -- The API only ever updates "where status = 'pending'".
  status      text not null default 'pending' check (status in ('pending', 'ready', 'failed')),
  created_at  timestamptz not null default now(),
  uploaded_at timestamptz,
  updated_at  timestamptz not null default now(),
  constraint models_ready_uploaded_check check (status <> 'ready' or uploaded_at is not null)
);

create index if not exists models_user_created_idx on models (user_id, created_at desc);
-- For the cleanup job that removes uploads that never finished.
create index if not exists models_pending_idx on models (created_at) where status = 'pending';

-- Keeps updated_at current on every update.
create or replace function models_touch_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Editing means rename (name) and change unit (unit) only. Everything else is frozen,
-- and status can only leave 'pending'. Triggers fire in name order: guard, then touch.
create or replace function models_guard_update() returns trigger language plpgsql as $$
begin
  if new.id is distinct from old.id
    or new.user_id is distinct from old.user_id
    or new.extension is distinct from old.extension
    or new.size_bytes is distinct from old.size_bytes
    or new.storage_key is distinct from old.storage_key
    or new.created_at is distinct from old.created_at then
    raise exception using errcode = 'check_violation',
      message = 'models: id, user_id, extension, size_bytes, storage_key and created_at cannot be changed';
  end if;
  if old.uploaded_at is not null and new.uploaded_at is distinct from old.uploaded_at then
    raise exception using errcode = 'check_violation',
      message = 'models: uploaded_at cannot be changed once set';
  end if;
  if new.status is distinct from old.status and not (old.status = 'pending' and new.status in ('ready', 'failed')) then
    raise exception using errcode = 'check_violation',
      message = 'models: status cannot change from ' || old.status || ' to ' || new.status;
  end if;
  return new;
end $$;

-- The per-user model limit. THE ONE PLACE TO CHANGE THE NUMBER: the 5 below.
-- Counts every row of the user (pending, ready and failed). The advisory lock is held
-- until the end of the transaction, so two concurrent inserts for one user run one after
-- the other and the second one sees the first one's row. Needs READ COMMITTED (the default):
-- under REPEATABLE READ the count could use a stale snapshot.
create or replace function models_enforce_limit() returns trigger language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtext('models:' || new.user_id));
  if (select count(*) from models where user_id = new.user_id) >= 5 then
    raise exception using errcode = 'check_violation',
      message = 'model limit reached: at most 5 models per user';
  end if;
  return new;
end $$;

drop trigger if exists models_limit on models;
create trigger models_limit before insert on models
  for each row execute function models_enforce_limit();

drop trigger if exists models_a_guard on models;
create trigger models_a_guard before update on models
  for each row execute function models_guard_update();

drop trigger if exists models_b_touch on models;
create trigger models_b_touch before update on models
  for each row execute function models_touch_updated_at();
