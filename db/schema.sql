-- Keşif: ortak liste. Yalnızca sunucu erişir; kurallar server/app.ts içindedir.
create table if not exists members (
  id bigint primary key, -- GitHub'ın değişmeyen kullanıcı kimliği
  login text not null,
  joined_at timestamptz not null default now(),
  removed boolean not null default false -- çıkarılan üye yeniden girince geri gelmez
);
alter table members add column if not exists removed boolean not null default false;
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
create table if not exists notes (
  id bigint generated always as identity primary key,
  repo_id bigint not null,
  member_id bigint not null references members on delete cascade,
  text text not null check (char_length(text) between 1 and 500),
  at timestamptz not null default now()
);
