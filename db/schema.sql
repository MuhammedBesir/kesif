-- Keşif: ortak liste. Yalnızca sunucu erişir; kurallar server/app.ts içindedir.
create table if not exists members (
  id bigint primary key, -- GitHub'ın değişmeyen kullanıcı kimliği
  login text not null,
  joined_at timestamptz not null default now()
);
create table if not exists swipes (
  member_id bigint not null references members on delete cascade,
  repo_id bigint not null,
  saved boolean not null,
  at timestamptz not null default now(),
  primary key (member_id, repo_id)
);
create table if not exists project_status (
  repo_id bigint primary key,
  status text not null check (status in ('Denenecek', 'Kullanıyoruz', 'Bize göre değil')),
  changed_by bigint references members on delete set null,
  changed_at timestamptz not null default now()
);
create table if not exists invite (id int primary key default 1 check (id = 1), code text not null);
insert into invite (code) values (gen_random_uuid()::text) on conflict do nothing;
