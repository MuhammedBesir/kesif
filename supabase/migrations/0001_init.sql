-- Keşif: ortak liste. Tarayıcı yalnızca bu dosyadaki yetki ve kurallar kadarına erişir.

create schema if not exists private;

create table public.members (
  user_id uuid primary key references auth.users on delete cascade,
  login text not null,
  avatar text,
  joined_at timestamptz not null default now()
);
create table public.swipes (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  repo_id bigint not null,
  saved boolean not null,
  at timestamptz not null default now(),
  primary key (user_id, repo_id)
);
create table public.project_status (
  repo_id bigint primary key,
  status text not null check (status in ('Denenecek', 'Kullanıyoruz', 'Bize göre değil')),
  changed_by uuid references auth.users on delete set null,
  changed_at timestamptz not null default now()
);
create table public.heartbeat (id int primary key check (id = 1), at timestamptz not null);
create table private.invite (id int primary key default 1 check (id = 1), code text not null);
insert into private.invite (code) values (gen_random_uuid()::text);

-- Kurallar içinden çağrılır; üyeler tablosunu kendi kuralına takılmadan okur.
create function private.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members where user_id = (select auth.uid()))
$$;

create function private.join_group(invite_code text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from private.invite where code = invite_code) then
    return false;
  end if;
  -- Kullanıcının değiştirebildiği profil bilgisi değil, GitHub'dan gelen kayıt kullanılır.
  insert into public.members (user_id, login, avatar)
  select user_id, identity_data->>'user_name',
    case when identity_data->>'avatar_url' like 'https://avatars.githubusercontent.com/%' then identity_data->>'avatar_url' end
  from auth.identities
  where user_id = auth.uid() and provider = 'github' and identity_data->>'user_name' is not null
  on conflict (user_id) do nothing;
  return private.is_member();
end $$;

create function public.join_group(invite_code text) returns boolean
language sql security invoker set search_path = '' as $$ select private.join_group(invite_code) $$;

-- Değiştiren kişi istemciden alınmaz.
create function private.stamp_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.changed_by := auth.uid();
  new.changed_at := now();
  return new;
end $$;
create trigger stamp_status before insert or update on public.project_status
for each row execute function private.stamp_status();

alter table public.members enable row level security;
alter table public.swipes enable row level security;
alter table public.project_status enable row level security;
alter table public.heartbeat enable row level security;
alter table private.invite enable row level security;

create policy "üyeler üyeleri görür" on public.members for select to authenticated using ((select private.is_member()));

create policy "kendi kaydırmaları ve kaydedilenler" on public.swipes for select to authenticated
  using ((select private.is_member()) and (saved or user_id = (select auth.uid())));
create policy "kendi adına ekler" on public.swipes for insert to authenticated
  with check ((select private.is_member()) and user_id = (select auth.uid()));
create policy "kendininkini değiştirir" on public.swipes for update to authenticated
  using ((select private.is_member()) and user_id = (select auth.uid()))
  with check ((select private.is_member()) and user_id = (select auth.uid()));
create policy "kendininkini siler" on public.swipes for delete to authenticated
  using ((select private.is_member()) and user_id = (select auth.uid()));

create policy "üyeler durumu görür" on public.project_status for select to authenticated using ((select private.is_member()));
create policy "üyeler durum ekler" on public.project_status for insert to authenticated with check ((select private.is_member()));
create policy "üyeler durum değiştirir" on public.project_status for update to authenticated
  using ((select private.is_member())) with check ((select private.is_member()));

-- Varsayılan yetkileri kaldır, yalnızca gerekenleri ver.
revoke all on public.members, public.swipes, public.project_status, public.heartbeat from public, anon, authenticated;
grant select on public.members to authenticated;
grant select, insert, update, delete on public.swipes to authenticated;
grant select, insert, update on public.project_status to authenticated;
grant select, insert, update on public.heartbeat to service_role;

revoke all on all functions in schema private from public;
revoke all on function public.join_group(text) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_member(), private.join_group(text) to authenticated;
grant execute on function public.join_group(text) to authenticated;
revoke all on private.invite from public, anon, authenticated;
