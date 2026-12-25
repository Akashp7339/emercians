-- Emercians database. Paste this whole file into Supabase > SQL Editor > Run (once, on a new project).
create extension if not exists pgcrypto with schema extensions;

-- ---------- tables ----------
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text not null check (char_length(full_name) between 2 and 60),
  username text not null unique check (username ~ '^[a-z0-9_.]{3,20}$'),
  register_no text not null unique,
  bio text not null default '' check (char_length(bio) <= 200),
  avatar_path text,
  role text not null default 'student' check (role in ('student','admin')),
  status text not null default 'pending' check (status in ('pending','approved','rejected','suspended')),
  register_verified boolean not null default false,
  email_verified boolean not null default false,
  last_seen timestamptz,
  created_at timestamptz not null default now()
);
create table public.register_list (register_no text primary key, full_name text);
create table public.login_attempts (username text, at timestamptz default now());

create table public.follows (
  follower uuid references profiles on delete cascade, following uuid references profiles on delete cascade,
  created_at timestamptz default now(), primary key (follower, following), check (follower <> following));
create table public.posts (
  id uuid primary key default gen_random_uuid(), author uuid not null default auth.uid() references profiles on delete cascade,
  media_path text not null, media_type text not null check (media_type in ('image','video')),
  caption text default '' check (char_length(caption) <= 2000), music_path text, music_title text,
  created_at timestamptz not null default now());
create table public.likes (post_id uuid references posts on delete cascade, user_id uuid default auth.uid() references profiles on delete cascade, primary key (post_id, user_id));
create table public.saves (post_id uuid references posts on delete cascade, user_id uuid default auth.uid() references profiles on delete cascade, primary key (post_id, user_id));
create table public.comments (
  id uuid primary key default gen_random_uuid(), post_id uuid not null references posts on delete cascade,
  author uuid not null default auth.uid() references profiles on delete cascade,
  body text not null check (char_length(body) between 1 and 500), created_at timestamptz default now());
create table public.checkins (
  id uuid primary key default gen_random_uuid(), author uuid not null default auth.uid() references profiles on delete cascade,
  media_path text not null, media_type text not null check (media_type in ('image','video')),
  caption text default '' check (char_length(caption) <= 300), music_path text, music_title text,
  expires_at timestamptz, created_at timestamptz not null default now());
create table public.reports (
  id uuid primary key default gen_random_uuid(), reporter uuid default auth.uid() references profiles on delete cascade,
  kind text not null check (kind in ('post','comment','checkin','message','event_media')),
  target_id uuid not null, reason text default '', created_at timestamptz default now());

create table public.conversations (
  id uuid primary key default gen_random_uuid(), is_group boolean not null default false,
  is_all boolean not null default false, admins_only boolean not null default false,
  name text, avatar_path text, created_by uuid references profiles on delete set null,
  dm_key text unique, last_message_at timestamptz default now());
create unique index one_all_group on conversations (is_all) where is_all;
create table public.members (
  conversation_id uuid references conversations on delete cascade, user_id uuid references profiles on delete cascade,
  last_read_at timestamptz default now(), primary key (conversation_id, user_id));
create table public.messages (
  id uuid primary key default gen_random_uuid(), conversation_id uuid not null references conversations on delete cascade,
  sender_id uuid not null default auth.uid() references profiles on delete cascade,
  body text default '' check (char_length(body) <= 4000), media_path text,
  media_type text check (media_type in ('image','video','audio')), created_at timestamptz not null default now());
create index on messages (conversation_id, created_at desc);

create table public.events (
  id uuid primary key default gen_random_uuid(), title text not null, description text default '',
  event_date date, logo_path text not null, cover_path text not null, created_at timestamptz default now());
create table public.event_media (
  id uuid primary key default gen_random_uuid(), event_id uuid not null references events on delete cascade,
  uploader uuid not null default auth.uid() references profiles on delete cascade,
  media_path text not null, media_type text not null check (media_type in ('image','video')),
  caption text default '', created_at timestamptz default now());

create table public.news (
  id uuid primary key default gen_random_uuid(), category text not null check (category in ('College','Pharmacy','Exam','Jobs')),
  title text not null check (char_length(title) between 3 and 140), body text default '',
  link text check (link ~* '^https?://'), created_at timestamptz not null default now());
create table public.notifications (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references profiles on delete cascade,
  actor_id uuid references profiles on delete cascade, kind text not null, ref_id uuid,
  read boolean not null default false, created_at timestamptz default now());
create table public.call_signals (
  id uuid primary key default gen_random_uuid(), from_user uuid not null default auth.uid() references profiles on delete cascade,
  to_user uuid not null references profiles on delete cascade, kind text not null, payload jsonb, created_at timestamptz default now());

insert into conversations (is_group, is_all, name) values (true, true, 'All Ennam Students');

-- ---------- helper checks ----------
create function is_approved() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from profiles where id = auth.uid() and status = 'approved') $$;
create function is_admin() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from profiles where id = auth.uid() and status = 'approved' and role = 'admin') $$;
create function is_member(c uuid) returns boolean language sql stable security definer set search_path = public as
$$ select is_approved() and exists (select 1 from members where conversation_id = c and user_id = auth.uid()) $$;

-- ---------- sign up ----------
create function signup_check(p_username text, p_register text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from profiles p where p.username = lower(p_username) and (p.email_verified or p.created_at > now() - interval '15 minutes'))
    then return 'That username is taken. Choose another.'; end if;
  if exists (select 1 from profiles p where p.register_no = upper(trim(p_register)) and (p.email_verified or p.created_at > now() - interval '15 minutes'))
    then return 'That register number already has an account. Contact the admin if it is yours.'; end if;
  return null;
end $$;

create function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare u text := lower(trim(new.raw_user_meta_data->>'username'));
        r text := upper(trim(new.raw_user_meta_data->>'register_no'));
begin
  if new.email !~* '@gmail\.com$' then raise exception 'Use a Gmail address'; end if;
  if coalesce(r,'') = '' then raise exception 'Register number is required'; end if;
  -- free up names held by sign-ups that never entered their OTP
  delete from auth.users where id <> new.id and email_confirmed_at is null
    and id in (select id from profiles where (username = u or register_no = r) and created_at < now() - interval '15 minutes');
  insert into profiles (id, full_name, username, register_no, register_verified, email_verified)
  values (new.id, trim(new.raw_user_meta_data->>'full_name'), u, r,
          exists (select 1 from register_list where register_no = r), new.email_confirmed_at is not null);
  return new;
end $$;
create trigger on_auth_user after insert on auth.users for each row execute function handle_new_user();

create function handle_confirmed() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update profiles set email_verified = true where id = new.id and new.email_confirmed_at is not null;
  return new;
end $$;
create trigger on_auth_confirm after update of email_confirmed_at on auth.users for each row execute function handle_confirmed();

-- username login: the email is returned only when the password is correct
create function login_email(p_username text, p_password text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare e text; u text := lower(trim(p_username));
begin
  delete from login_attempts where at < now() - interval '15 minutes';
  if (select count(*) from login_attempts where username = u) >= 8 then
    raise exception 'Too many wrong attempts. Try again in 15 minutes.'; end if;
  select a.email into e from auth.users a join profiles p on p.id = a.id
   where p.username = u and a.encrypted_password = crypt(p_password, a.encrypted_password);
  if e is null then insert into login_attempts (username) values (u); end if;
  return e;
end $$;

-- ---------- admin actions ----------
create function admin_students() returns table (id uuid, full_name text, username text, register_no text, email text,
  role text, status text, register_verified boolean, email_verified boolean, created_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return query select p.id, p.full_name, p.username, p.register_no, a.email::text, p.role, p.status,
    p.register_verified, p.email_verified, p.created_at
    from profiles p join auth.users a on a.id = p.id order by p.created_at desc;
end $$;

create function admin_set_status(p_user uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if p_user = auth.uid() then raise exception 'You cannot change your own status'; end if;
  if p_status = 'approved' and not exists (select 1 from profiles where id = p_user and register_verified and email_verified)
    then raise exception 'Verify the register number (and the student must confirm Gmail) before approving'; end if;
  update profiles set status = p_status where id = p_user;
end $$;

create function admin_verify_register(p_user uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  update profiles set register_verified = p_ok where id = p_user;
end $$;

create function admin_delete_user(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() or p_user = auth.uid() then raise exception 'Not allowed'; end if;
  delete from auth.users where id = p_user;
end $$;

-- membership of "All Ennam Students" follows approval
create function sync_all_group() returns trigger language plpgsql security definer set search_path = public as $$
declare g uuid := (select id from conversations where is_all);
begin
  if new.status = 'approved' and old.status <> 'approved' then
    insert into members (conversation_id, user_id) values (g, new.id) on conflict do nothing;
    insert into notifications (user_id, kind) values (new.id, 'approved');
  elsif new.status <> 'approved' then
    delete from members where conversation_id = g and user_id = new.id;
  end if;
  return new;
end $$;
create trigger on_status after update of status on profiles for each row execute function sync_all_group();

-- ---------- chat actions ----------
create function start_dm(p_other uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare k text := least(auth.uid(), p_other)::text || ':' || greatest(auth.uid(), p_other)::text; c uuid;
begin
  if not is_approved() or p_other = auth.uid() or not exists (select 1 from profiles where id = p_other and status = 'approved')
    then raise exception 'Not allowed'; end if;
  insert into conversations (dm_key, created_by) values (k, auth.uid()) on conflict (dm_key) do nothing;
  select id into c from conversations where dm_key = k;
  insert into members (conversation_id, user_id) values (c, auth.uid()), (c, p_other) on conflict do nothing;
  return c;
end $$;

create function add_members(p_conversation uuid, p_users uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare c conversations;
begin
  select * into c from conversations where id = p_conversation;
  if c.id is null or not c.is_group or not is_approved()
     or not ((c.is_all and is_admin()) or (not c.is_all and c.created_by = auth.uid()))
    then raise exception 'Only the group creator can add members'; end if;
  insert into members (conversation_id, user_id)
    select p_conversation, id from profiles where id = any(p_users) and status = 'approved' on conflict do nothing;
end $$;

create function create_group(p_name text, p_users uuid[], p_avatar text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare c uuid;
begin
  if not is_approved() or char_length(trim(p_name)) not between 1 and 50 then raise exception 'Enter a group name'; end if;
  insert into conversations (is_group, name, avatar_path, created_by) values (true, trim(p_name), p_avatar, auth.uid()) returning id into c;
  insert into members (conversation_id, user_id) values (c, auth.uid());
  perform add_members(c, p_users);
  return c;
end $$;

create function remove_member(p_conversation uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c conversations;
begin
  select * into c from conversations where id = p_conversation;
  if not is_approved() or not coalesce((c.is_all and is_admin())
       or (c.is_group and not c.is_all and (c.created_by = auth.uid() or p_user = auth.uid())), false)
    then raise exception 'Not allowed'; end if;
  delete from members where conversation_id = p_conversation and user_id = p_user;
end $$;

create function update_all_group(p_name text, p_admins_only boolean, p_avatar text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  update conversations set name = p_name, admins_only = p_admins_only, avatar_path = coalesce(p_avatar, avatar_path) where is_all;
end $$;

create function my_chats() returns table (id uuid, is_group boolean, is_all boolean, admins_only boolean, name text,
  avatar_path text, created_by uuid, other_id uuid, last_body text, last_type text, last_at timestamptz, unread bigint)
language sql stable security definer set search_path = public as $$
  select c.id, c.is_group, c.is_all, c.admins_only, c.name, c.avatar_path, c.created_by,
    (select user_id from members o where o.conversation_id = c.id and o.user_id <> auth.uid() and not c.is_group limit 1),
    l.body, l.media_type, c.last_message_at,
    (select count(*) from messages x where x.conversation_id = c.id and x.created_at > m.last_read_at and x.sender_id <> auth.uid())
  from members m join conversations c on c.id = m.conversation_id
  left join lateral (select body, media_type from messages where conversation_id = c.id order by created_at desc limit 1) l on true
  where m.user_id = auth.uid() and is_approved()
  order by c.last_message_at desc
$$;

create function mark_read(p_conversation uuid) returns void language sql security definer set search_path = public as
$$ update members set last_read_at = now() where conversation_id = p_conversation and user_id = auth.uid() $$;

create function bump_conversation() returns trigger language plpgsql security definer set search_path = public as $$
begin update conversations set last_message_at = new.created_at where id = new.conversation_id; return new; end $$;
create trigger on_message after insert on messages for each row execute function bump_conversation();

-- ---------- notifications ----------
create function notify() returns trigger language plpgsql security definer set search_path = public as $$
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
create trigger n_follow after insert on follows for each row execute function notify();
create trigger n_like after insert on likes for each row execute function notify();
create trigger n_comment after insert on comments for each row execute function notify();
create trigger n_event after insert on events for each row execute function notify();

-- ---------- access rules ----------
do $$ declare t text; begin
  foreach t in array array['profiles','register_list','login_attempts','follows','posts','likes','saves','comments','checkins',
    'news','reports','conversations','members','messages','events','event_media','notifications','call_signals']
  loop execute format('alter table public.%I enable row level security', t); end loop;
end $$;

create policy read on profiles for select using (id = auth.uid() or is_admin() or (is_approved() and status = 'approved'));
create policy edit_self on profiles for update using (id = auth.uid()) with check (id = auth.uid());
revoke all on profiles from anon, authenticated;
grant select on profiles to authenticated;
grant update (full_name, bio, avatar_path, last_seen) on profiles to authenticated;

create policy admin_all on register_list for all using (is_admin()) with check (is_admin());

create policy read on follows for select using (is_approved());
create policy add on follows for insert with check (follower = auth.uid() and is_approved());
create policy remove on follows for delete using (follower = auth.uid());

create policy read on posts for select using (is_approved());
create policy add on posts for insert with check (author = auth.uid() and is_approved());
create policy remove on posts for delete using ((author = auth.uid() and is_approved()) or is_admin());

create policy read on likes for select using (is_approved());
create policy add on likes for insert with check (user_id = auth.uid() and is_approved());
create policy remove on likes for delete using (user_id = auth.uid());
create policy own on saves for all using (user_id = auth.uid() and is_approved()) with check (user_id = auth.uid() and is_approved());

create policy read on comments for select using (is_approved());
create policy add on comments for insert with check (author = auth.uid() and is_approved());
create policy remove on comments for delete using ((author = auth.uid() and is_approved()) or is_admin());

create policy read on checkins for select using (is_admin() or (is_approved()
  and (expires_at is null or expires_at > now())
  and (author = auth.uid() or exists (select 1 from follows f where f.follower = auth.uid() and f.following = checkins.author))));
create policy add on checkins for insert with check (author = auth.uid() and is_approved());
create policy remove on checkins for delete using ((author = auth.uid() and is_approved()) or is_admin());

create policy add on reports for insert with check (reporter = auth.uid() and is_approved());
create policy read on reports for select using (is_admin());
create policy remove on reports for delete using (is_admin());
-- admins may see a chat message only if it was reported
create policy read on messages for select using (is_member(conversation_id)
  or (is_admin() and exists (select 1 from reports r where r.kind = 'message' and r.target_id = messages.id)));
create policy add on messages for insert with check (sender_id = auth.uid() and is_member(conversation_id)
  and (is_admin() or not exists (select 1 from conversations c where c.id = conversation_id and c.admins_only)));
create policy remove on messages for delete using ((sender_id = auth.uid() and is_member(conversation_id))
  or (is_admin() and (is_member(conversation_id) or exists (select 1 from reports r where r.kind = 'message' and r.target_id = messages.id))));

create policy read on conversations for select using (is_member(id) or (is_all and is_admin()));
create policy read on members for select using (is_member(conversation_id) or (is_admin() and exists (select 1 from conversations c where c.id = conversation_id and c.is_all)));

create policy read on news for select using (is_approved());
create policy manage on news for all using (is_admin()) with check (is_admin());
create trigger n_news after insert on news for each row execute function notify();
create policy read on events for select using (is_approved());
create policy manage on events for all using (is_admin()) with check (is_admin());
create policy read on event_media for select using (is_approved());
create policy add on event_media for insert with check (uploader = auth.uid() and is_approved());
create policy remove on event_media for delete using ((uploader = auth.uid() and is_approved()) or is_admin());

create policy own_read on notifications for select using (user_id = auth.uid());
create policy own_edit on notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy read on call_signals for select using (to_user = auth.uid());
create policy add on call_signals for insert with check (from_user = auth.uid() and is_approved()
  and exists (select 1 from conversations c where not c.is_group
    and c.dm_key = least(from_user, to_user)::text || ':' || greatest(from_user, to_user)::text));
create policy remove on call_signals for delete using (to_user = auth.uid() or from_user = auth.uid());

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
grant execute on function signup_check(text, text), login_email(text, text) to anon;

-- ---------- file storage (private) ----------
insert into storage.buckets (id, name, public, file_size_limit) values ('media','media',false,52428800), ('chat','chat',false,52428800);
create policy em_media_read on storage.objects for select to authenticated using (bucket_id = 'media' and public.is_approved());
create policy em_media_add on storage.objects for insert to authenticated with check (bucket_id = 'media' and public.is_approved() and (storage.foldername(name))[1] = auth.uid()::text);
create policy em_media_del on storage.objects for delete to authenticated using (bucket_id = 'media' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
-- chat files live at <conversation>/<sender>/<file>
create policy em_chat_read on storage.objects for select to authenticated using (bucket_id = 'chat' and public.is_member(((storage.foldername(name))[1])::uuid));
create policy em_chat_add on storage.objects for insert to authenticated with check (bucket_id = 'chat' and public.is_member(((storage.foldername(name))[1])::uuid) and (storage.foldername(name))[2] = auth.uid()::text);

-- ---------- realtime ----------
alter publication supabase_realtime add table messages, notifications, call_signals;
