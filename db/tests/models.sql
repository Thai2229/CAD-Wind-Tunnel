-- Tests for db/migrations/0001_models.sql. Needs a scratch database with the migration applied.
-- Run: psql -v ON_ERROR_STOP=1 -f db/tests/models.sql "<connection string of a throwaway database>"
-- Everything happens in one transaction that is rolled back. Any failed check aborts with an error.
-- The concurrent-insert race needs committing sessions, so it lives in db/tests/race.sh.
\o /dev/null
begin;

create function pg_temp.fails(stmt text, want_msg text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'EXPECTED FAILURE but succeeded: %', stmt;
exception when check_violation or unique_violation then
  if sqlerrm not like '%' || want_msg || '%' then
    raise exception 'wrong error for [%]: %', stmt, sqlerrm;
  end if;
end $$;

create function pg_temp.ins(u text, ext text default '.stl', sz bigint default 1000) returns uuid language plpgsql as $$
declare i uuid := gen_random_uuid();
begin
  insert into models (id, user_id, name, extension, size_bytes, storage_key)
  values (i, u, 'm', ext, sz, 'users/' || u || '/' || i || ext);
  return i;
end $$;

-- cap: 5 succeed, 6th fails, delete frees a slot, per user
select pg_temp.ins('ua') from generate_series(1, 5);
select pg_temp.fails($$select pg_temp.ins('ua')$$, 'model limit');
delete from models where id = (select id from models where user_id = 'ua' limit 1);
select pg_temp.ins('ua');
select pg_temp.ins('ub');
do $$ begin assert (select count(*) from models where user_id = 'ua') = 5, 'ua should have 5'; end $$;

-- deleting a pending, ready or failed row frees a slot; a pending row counts toward the cap
create temp table d as select pg_temp.ins('uf') as p, pg_temp.ins('uf') as r, pg_temp.ins('uf') as f, pg_temp.ins('uf') as x1, pg_temp.ins('uf') as x2;
update models set status = 'ready', uploaded_at = now() where id in (select r from d);
update models set status = 'failed' where id in (select f from d);
select pg_temp.fails($$select pg_temp.ins('uf')$$, 'model limit');
delete from models where id in (select p from d);
select pg_temp.ins('uf');
select pg_temp.fails($$select pg_temp.ins('uf')$$, 'model limit');
delete from models where id in (select r from d);
select pg_temp.ins('uf');
select pg_temp.fails($$select pg_temp.ins('uf')$$, 'model limit');
delete from models where id in (select f from d);
select pg_temp.ins('uf');
select pg_temp.fails($$select pg_temp.ins('uf')$$, 'model limit');
create temp table g as select pg_temp.ins('ug') as id from generate_series(1, 4);
update models set status = 'ready', uploaded_at = now() where id in (select id from g);
select pg_temp.ins('ug');  -- 4 ready + 1 pending = 5
select pg_temp.fails($$select pg_temp.ins('ug')$$, 'model limit');

-- immutable columns and status transitions
create temp table t as select pg_temp.ins('uc') as id, pg_temp.ins('uc') as id2, pg_temp.ins('uc') as id3;
select pg_temp.fails(format($$update models set user_id = 'x' where id = %L$$, id), 'cannot be changed') from t;
select pg_temp.fails(format($$update models set extension = '.obj' where id = %L$$, id), 'cannot be changed') from t;
select pg_temp.fails(format($$update models set size_bytes = 5 where id = %L$$, id), 'cannot be changed') from t;
select pg_temp.fails(format($$update models set storage_key = storage_key || 'x' where id = %L$$, id), 'cannot be changed') from t;
select pg_temp.fails(format($$update models set id = gen_random_uuid() where id = %L$$, id), 'cannot be changed') from t;
select pg_temp.fails(format($$update models set created_at = created_at - interval '1 day' where id = %L$$, id), 'cannot be changed') from t;
select pg_temp.fails(format($$update models set status = 'ready' where id = %L$$, id), 'models_ready_uploaded_check') from t;  -- uploaded_at required
update models set status = 'ready', uploaded_at = now() where id = (select id from t);
update models set status = 'failed' where id = (select id2 from t);
select pg_temp.fails(format($$update models set status = 'pending' where id = %L$$, id), 'cannot change from ready') from t;
select pg_temp.fails(format($$update models set status = 'failed' where id = %L$$, id), 'cannot change from ready') from t;
select pg_temp.fails(format($$update models set status = 'ready', uploaded_at = now() where id = %L$$, id2), 'cannot change from failed') from t;
select pg_temp.fails(format($$update models set status = 'pending' where id = %L$$, id2), 'cannot change from failed') from t;

-- uploaded_at is write-once. Prior behaviour kept: a pending row may get uploaded_at while staying pending.
select pg_temp.fails(format($$update models set uploaded_at = now() + interval '1 day' where id = %L$$, id), 'uploaded_at cannot be changed') from t;
select pg_temp.fails(format($$update models set uploaded_at = null where id = %L$$, id), 'uploaded_at') from t;
create temp table t2 as select pg_temp.ins('ue') as id, pg_temp.ins('ue') as id2;
update models set uploaded_at = now() where id = (select id from t2);
do $$ begin assert (select status = 'pending' and uploaded_at is not null from models where id = (select id from t2)), 'pending + uploaded_at'; end $$;
select pg_temp.fails(format($$update models set uploaded_at = null where id = %L$$, id), 'uploaded_at cannot be changed') from t2;
update models set status = 'ready' where id = (select id from t2);  -- allowed: uploaded_at already set, unchanged
update models set status = 'failed', uploaded_at = null where id = (select id2 from t2);  -- failed with null stays fine

-- rename and unit change work and bump updated_at. now() is frozen inside a transaction, and the touch
-- trigger overwrites any manual value, so disable only that trigger to backdate.
alter table models disable trigger models_b_touch;
update models set updated_at = '2000-01-01' where id = (select id3 from t);
alter table models enable trigger models_b_touch;
do $$ begin assert (select updated_at = '2000-01-01' from models where id = (select id3 from t)), 'backdate failed'; end $$;
update models set name = 'renamed', unit = 'in' where id = (select id3 from t);
do $$ begin
  assert (select name = 'renamed' and unit = 'in' and updated_at = now() from models where id = (select id3 from t)), 'rename/unit/updated_at';
end $$;
-- a manually set updated_at is overridden by the trigger
update models set updated_at = '2000-01-01' where id = (select id3 from t);
do $$ begin assert (select updated_at = now() from models where id = (select id3 from t)), 'manual updated_at not overridden'; end $$;
-- guard fires before touch (name order), and a rejected update leaves updated_at unchanged
do $$ begin
  assert (select array_agg(tgname::text order by tgname) from pg_trigger where tgrelid = 'models'::regclass and tgname in ('models_a_guard', 'models_b_touch')) = array['models_a_guard', 'models_b_touch'], 'trigger order';
end $$;
alter table models disable trigger models_b_touch;
update models set updated_at = '2000-01-01' where id = (select id3 from t);
alter table models enable trigger models_b_touch;
select pg_temp.fails(format($$update models set user_id = 'x' where id = %L$$, id3), 'cannot be changed') from t;
do $$ begin assert (select updated_at = '2000-01-01' from models where id = (select id3 from t)), 'rejected update touched updated_at'; end $$;
select pg_temp.fails(format($$update models set unit = 'ft' where id = %L$$, id3), 'unit') from t;
select pg_temp.fails(format($$update models set name = '' where id = %L$$, id3), 'name') from t;

-- earlier rejections
select pg_temp.fails($$select pg_temp.ins('ud', '.exe')$$, 'extension');
select pg_temp.fails($$select pg_temp.ins('ud', '.stl', 52428801)$$, 'models_size_check');
select pg_temp.fails($$select pg_temp.ins('ud', '.step', 20971521)$$, 'models_size_check');
select pg_temp.ins('ud', '.step', 20971520);
select pg_temp.fails($$insert into models (user_id, name, extension, size_bytes, storage_key) values ('ud', 'm', '.stl', 1, 'users/ud/other.stl')$$, 'models_storage_key_check');
select pg_temp.fails($$select pg_temp.ins('')$$, 'user_id');
select pg_temp.fails($$insert into models (id, user_id, name, extension, size_bytes, storage_key) values ('00000000-0000-0000-0000-000000000001', 'ud', 'm', '.stl', 1, 'users/ud/../x/00000000-0000-0000-0000-000000000001.stl')$$, 'models_storage_key_check');

rollback;
\o
