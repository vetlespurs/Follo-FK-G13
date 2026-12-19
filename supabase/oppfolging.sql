-- ============================================================
-- Individuell oppfølging (IUP) – kjøres etter schema.sql.
-- Kan kjøres på nytt. Sletter ingen data.
-- Spiller og foreldre ser bare sitt eget barn. Trenere ser alle.
-- Spilleren kan skrive egne notater, egne kamprefleksjoner,
-- egne mål og kommentarer. Foreldre kan bare lese.
-- ============================================================

-- ---------- Mål: kort- og langsiktige ----------
alter table goals add column if not exists horizon text not null default 'kort';
do $$ begin
  alter table goals add constraint goals_horizon_chk check (horizon in ('kort','lang'));
exception when duplicate_object then null; end $$;

-- Spilleren kan endre status på egne mål, men ikke trenerens kommentar
create or replace function goals_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not is_coach() then
    new.coach_comment := old.coach_comment;
    new.player_id := old.player_id;
  end if;
  return new;
end $$;
drop trigger if exists goals_guard on goals;
create trigger goals_guard before update on goals for each row execute function goals_guard();

-- ---------- Oppfølgingsinnslag: video, kamp, notat ----------
create table if not exists followup (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references players on delete cascade,
  kind text not null check (kind in ('video','kamp','notat')),
  session_id uuid references sessions on delete set null,  -- kampen innslaget gjelder
  title text,
  url text,                 -- lenke til videoklipp (YouTube, Veo o.l.)
  minutes int,              -- spilletid (kamp)
  body text,
  author uuid references profiles on delete set null,
  author_name text,
  author_role text,
  created_at timestamptz default now()
);
create index if not exists followup_player on followup (player_id, created_at desc);

-- ---------- Kommentarer på innslag og mål ----------
create table if not exists followup_comments (
  id uuid primary key default gen_random_uuid(),
  player_id uuid references players on delete cascade,
  item_id uuid references followup on delete cascade,
  goal_id uuid references goals on delete cascade,
  body text not null,
  author uuid references profiles on delete set null,
  author_name text,
  author_role text,
  created_at timestamptz default now(),
  check (item_id is not null or goal_id is not null)
);
create index if not exists followup_comments_player on followup_comments (player_id, created_at);

-- Forfatter settes alltid av databasen, ikke av appen
create or replace function followup_author() returns trigger
language plpgsql security definer set search_path = public as $$
declare p profiles;
begin
  select * into p from profiles where id = auth.uid();
  new.author := auth.uid();
  new.author_name := p.name;
  new.author_role := p.role;
  if tg_table_name = 'followup_comments' then
    -- kommentaren hører alltid til samme spiller som innslaget eller målet
    if new.item_id is not null then
      select player_id into new.player_id from followup where id = new.item_id;
    else
      select player_id into new.player_id from goals where id = new.goal_id;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists followup_author on followup;
create trigger followup_author before insert on followup for each row execute function followup_author();
drop trigger if exists followup_comments_author on followup_comments;
create trigger followup_comments_author before insert on followup_comments for each row execute function followup_author();

-- ---------- Tilgang ----------
alter table followup enable row level security;
alter table followup_comments enable row level security;

drop policy if exists coach_all on followup;
create policy coach_all on followup for all to authenticated using (is_coach()) with check (is_coach());
drop policy if exists coach_all on followup_comments;
create policy coach_all on followup_comments for all to authenticated using (is_coach()) with check (is_coach());

-- les: spilleren selv og foreldrene til spilleren
drop policy if exists fu_read on followup;
create policy fu_read on followup for select to authenticated using (player_id = my_player());
drop policy if exists fc_read on followup_comments;
create policy fc_read on followup_comments for select to authenticated using (player_id = my_player());

-- skriv: bare spilleren selv – egne notater og egne kamprefleksjoner
drop policy if exists fu_write on followup;
create policy fu_write on followup for insert to authenticated
  with check (player_id = my_player() and my_role() = 'spiller' and kind in ('notat','kamp') and url is null and minutes is null);
drop policy if exists fu_delete on followup;
create policy fu_delete on followup for delete to authenticated using (author = auth.uid() and my_role() = 'spiller');

drop policy if exists fc_write on followup_comments;
create policy fc_write on followup_comments for insert to authenticated
  with check (player_id = my_player() and my_role() = 'spiller');
drop policy if exists fc_delete on followup_comments;
create policy fc_delete on followup_comments for delete to authenticated using (author = auth.uid() and my_role() = 'spiller');
