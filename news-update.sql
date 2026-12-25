-- Run this ONLY if you had already run the older setup.sql before news was added.
create table public.news (
  id uuid primary key default gen_random_uuid(), category text not null check (category in ('College','Pharmacy','Exam','Jobs')),
  title text not null check (char_length(title) between 3 and 140), body text default '',
  link text check (link ~* '^https?://'), created_at timestamptz not null default now());
alter table public.news enable row level security;
create or replace function notify() returns trigger language plpgsql security definer set search_path = public as $$
declare owner uuid;
begin
  if tg_table_name = 'follows' then
    insert into notifications (user_id, actor_id, kind) values (new.following, new.follower, 'follow');
  elsif tg_table_name = 'events' then
    insert into notifications (user_id, kind, ref_id) select id, 'event', new.id from profiles where status = 'approved';
  elsif tg_table_name = 'news' then
    insert into notifications (user_id, kind, ref_id) select id, 'news', new.id from profiles where status = 'approved';
  else
    select author into owner from posts where id = new.post_id;
    if tg_table_name = 'likes' then
      if owner <> new.user_id then insert into notifications (user_id, actor_id, kind, ref_id) values (owner, new.user_id, 'like', new.post_id); end if;
    elsif owner <> new.author then
      insert into notifications (user_id, actor_id, kind, ref_id) values (owner, new.author, 'comment', new.post_id);
    end if;
  end if;
  return new;
end $$;
create policy read on news for select using (is_approved());
create policy manage on news for all using (is_admin()) with check (is_admin());
create trigger n_news after insert on news for each row execute function notify();
