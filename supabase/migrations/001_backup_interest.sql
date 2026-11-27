begin;
create schema if not exists private;
create table private.backup_interest (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table private.backup_interest enable row level security;
grant usage on schema private to authenticated;
grant select, insert, delete on private.backup_interest to authenticated;
create policy own_interest on private.backup_interest to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create function public.get_backup_interest() returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists(select 1 from private.backup_interest where user_id = auth.uid());
$$;

create function public.set_backup_interest(interested boolean) returns boolean
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null or interested is null then
    raise exception 'An account and a preference are required';
  end if;
  if interested then
    insert into private.backup_interest values (auth.uid()) on conflict do nothing;
  else
    delete from private.backup_interest where user_id = auth.uid();
  end if;
  return interested;
end;
$$;
revoke all on function public.get_backup_interest(), public.set_backup_interest(boolean) from public, anon;
grant execute on function public.get_backup_interest(), public.set_backup_interest(boolean) to authenticated;
commit;
