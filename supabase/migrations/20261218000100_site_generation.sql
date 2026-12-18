-- The application manifests call these subscribe and showcase, not subscribers.
insert into public.plugin_catalog(id,status,free_ok,sort) values
  ('subscribe','available',true,2), ('showcase','available',true,3)
on conflict (id) do nothing;

create table if not exists public.site_generation_jobs (
  id uuid primary key default gen_random_uuid(),
  request_key text not null,
  team_id uuid not null references public.teams on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  project_id uuid not null unique references public.projects on delete cascade,
  conversation_id uuid references public.agent_conversations on delete set null,
  status text not null default 'queued' check(status in ('queued','running','completed','partial','failed','cancelled')),
  batches jsonb not null,
  context text not null,
  archetype text not null,
  revisions jsonb not null,
  completed integer not null default 0,
  total integer not null check(total > 0),
  credits integer not null default 0,
  budget integer not null,
  attempts integer not null default 0,
  retries integer not null default 0,
  lease uuid,
  error_code text,
  checks jsonb not null default '[]',
  available_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique(team_id,user_id,request_key)
);
alter table public.site_generation_jobs enable row level security;
revoke all on public.site_generation_jobs from anon,authenticated;
grant all on public.site_generation_jobs to service_role;
create index if not exists generation_due on public.site_generation_jobs(available_at) where status in ('queued','running');

-- Commit the draft, plugin entitlements, action claim and outbox together. Only
-- the trusted server can supply materialized (validated) template data.
create or replace function public.queue_site_generation(p_team uuid,p_user uuid,p_key text,p_action uuid,p_plan text,p_draft jsonb)
returns uuid language plpgsql set search_path=public as $$
declare
  v_id uuid := (p_draft->>'id')::uuid;
  v_existing uuid;
  v_chat uuid;
  v_role text;
  v_limit int;
  v_plugin text;
  v_count int := jsonb_array_length(p_draft->'batches');
begin
  perform 1 from teams where id=p_team for update;
  select project_id into v_existing from site_generation_jobs where team_id=p_team and user_id=p_user and request_key=p_key;
  if found then return v_existing; end if;
  select role into v_role from team_members where team_id=p_team and user_id=p_user and status='active' for share;
  if not found or v_role not in ('owner','admin','editor') then raise exception 'NOT_ALLOWED'; end if;
  select max_plugins into v_limit from plans where id=p_plan and id=(select plan_id from teams where id=p_team);
  if not found then raise exception 'PLAN_CHANGED'; end if;
  if jsonb_array_length(p_draft->'pages') > (select max_pages_per_site from plans where id=p_plan) then raise exception 'LIMIT_PAGES_REACHED'; end if;
  if p_action is not null then
    update agent_pending_actions set status='executed',resolved_at=now()
      where id=p_action and user_id=p_user and team_id=p_team and status='pending' and tool_name='generate_site'
        and expires_at>now() and estimated_credits >= (p_draft->>'budget')::int returning conversation_id into v_chat;
    if not found then raise exception 'AGENT_ACTION_RESOLVED'; end if;
  end if;
  if not is_subdomain_available(p_draft->>'address') then raise exception 'SUBDOMAIN_TAKEN'; end if;
  insert into projects(id,team_id,name,subdomain,status,created_by,created_via,last_edited_by,last_edited_at,design_spec,settings)
    values(v_id,p_team,p_draft->>'name',p_draft->>'address','draft',p_user,'ai',p_user,now(),p_draft->'spec',p_draft->'settings');
  if jsonb_array_length(p_draft->'plugins') > v_limit then raise exception 'PLUGIN_LIMIT_REACHED'; end if;
  for v_plugin in select jsonb_array_elements_text(p_draft->'plugins') loop
    if v_role not in ('owner','admin') or not exists (select 1 from plugin_catalog where id=v_plugin and status='available' and (p_plan <> 'free' or free_ok)) then
      raise exception 'PLUGIN_NOT_ON_PLAN';
    end if;
    insert into plugin_installs(project_id,plugin_id,state,enabled_by,enabled_at) values(v_id,v_plugin,'active',p_user,now());
  end loop;
  insert into project_settings(project_id,theme,design_prefs,seo_site_title,seo_description)
    values(v_id,p_draft->'theme',p_draft->'prefs',left(p_draft->>'name',60),left(p_draft#>>'{settings,about}',160))
    on conflict(project_id) do update set theme=excluded.theme, design_prefs=excluded.design_prefs,seo_site_title=excluded.seo_site_title,seo_description=excluded.seo_description;
  insert into pages(id,project_id,title,path,position,is_homepage,blocks,show_in_menu,seo_title,seo_description)
    select x.id,v_id,x.title,x.path,x.position,x.is_homepage,x.blocks,x.show_in_menu,x.seo_title,x.seo_description
    from jsonb_to_recordset(p_draft->'pages') x(id uuid,title text,path text,position int,is_homepage boolean,blocks jsonb,show_in_menu boolean,seo_title text,seo_description text);
  insert into site_generation_jobs(request_key,team_id,user_id,project_id,conversation_id,batches,context,archetype,total,budget,revisions)
    values(p_key,p_team,p_user,v_id,v_chat,p_draft->'batches',p_draft->>'context',p_draft#>>'{settings,templateOrigin,slug}',v_count,(p_draft->>'budget')::int,
      (select jsonb_object_agg(id,revision) from pages where project_id=v_id));
  if v_chat is not null then
    update agent_conversations set project_id=v_id,flow_state=jsonb_build_object('step','generating','projectId',v_id),last_message_at=now() where id=v_chat;
    insert into agent_messages(conversation_id,team_id,role,content) values(v_chat,p_team,'assistant','I’m writing your draft in the background. You can leave and come back.');
  end if;
  return v_id;
end $$;

create or replace function public.claim_site_generation() returns setof public.site_generation_jobs language plpgsql set search_path=public as $$
declare j site_generation_jobs%rowtype; r uuid;
begin
  select * into j from site_generation_jobs where status in ('queued','running') and available_at<=now()
    order by available_at limit 1 for update skip locked;
  if not found then return; end if;
  if j.lease is not null then
    select id into r from ai_requests where team_id=j.team_id and idempotency_key='site:'||j.lease::text and status in ('queued','running');
    if found then
      perform ai_release(r);
      update ai_requests set status='failed',error_code='AI_TIMEOUT',finished_at=now() where id=r;
    end if;
  end if;
  if j.attempts>=3 then
    update site_generation_jobs set status=case when completed>0 then 'partial' else 'failed' end,error_code='AI_TIMEOUT',lease=null,updated_at=now() where id=j.id;
    return;
  end if;
  return query update site_generation_jobs set status='running',lease=gen_random_uuid(),attempts=attempts+1,
    available_at=now()+interval '150 seconds',updated_at=now() where id=j.id returning *;
end $$;

-- A batch is either saved AND charged or neither. A stale consumer can never
-- overwrite a later worker or a customer's editor revision.
create or replace function public.commit_site_batch(p_job uuid,p_lease uuid,p_request uuid,p_actual int,p_pages jsonb,p_checks jsonb)
returns int language plpgsql set search_path=public as $$
declare j site_generation_jobs%rowtype; x jsonb; cost int; done boolean; rev int;
begin
  select * into j from site_generation_jobs where id=p_job and lease=p_lease and status='running' for update;
  if not found or jsonb_array_length(p_pages)=0 then raise exception 'STALE_JOB'; end if;
  perform 1 from projects where id=j.project_id and team_id=j.team_id and deleted_at is null for update;
  if not found or not exists(select 1 from team_members where user_id=j.user_id and team_id=j.team_id and role in ('owner','admin','editor') and status='active') then raise exception 'NOT_ALLOWED'; end if;
  perform 1 from ai_requests where id=p_request and team_id=j.team_id and user_id=j.user_id and project_id=j.project_id and idempotency_key='site:'||p_lease::text and status in ('queued','running') for update;
  if not found then raise exception 'STALE_REQUEST'; end if;
  for x in select jsonb_array_elements(p_pages) loop
    insert into page_versions(page_id,content,reason,block_count,created_by)
      select id,blocks,'auto',jsonb_array_length(blocks),j.user_id from pages
      where id=(x->>'id')::uuid and project_id=j.project_id and jsonb_typeof(blocks)='array';
    update pages set blocks=x->'blocks',revision=revision+1,updated_by=j.user_id,updated_at=now(),
      seo_description=case when seo_description=x->>'oldDescription' then x->>'description' else seo_description end
      where project_id=j.project_id and id=(x->>'id')::uuid and revision=(j.revisions->>(x->>'id'))::int returning revision into rev;
    if not found then raise exception 'REVISION_CONFLICT'; end if;
    j.revisions:=jsonb_set(j.revisions,array[x->>'id'],to_jsonb(rev));
  end loop;
  cost:=ai_settle(p_request,p_actual);
  if j.credits+cost>j.budget then raise exception 'AI_CREDITS'; end if;
  done:=j.completed+1=j.total;
  update ai_requests set status='succeeded',finished_at=now() where id=p_request;
  update site_generation_jobs set completed=completed+1, credits=credits+cost, attempts=0,lease=null, revisions=j.revisions,
    available_at=now(),updated_at=now(),error_code=null,status=case when done then 'completed' else 'queued' end,
    checks=p_checks,batches=case when done then '[]'::jsonb else batches end,context=case when done then '' else context end where id=j.id;
  if done and j.conversation_id is not null then
    update agent_conversations set last_message_at=now(),flow_state='{}' where id=j.conversation_id and project_id=j.project_id and flow_state->>'step'='generating';
    insert into agent_messages(conversation_id,team_id,role,content,credits) values(j.conversation_id,j.team_id,'assistant','Your draft is ready to review. It is not published yet.',j.credits+cost);
  end if;
  return cost;
end $$;
revoke all on function public.queue_site_generation(uuid,uuid,text,uuid,text,jsonb),public.claim_site_generation(),public.commit_site_batch(uuid,uuid,uuid,int,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.queue_site_generation(uuid,uuid,text,uuid,text,jsonb),public.claim_site_generation(),public.commit_site_batch(uuid,uuid,uuid,int,jsonb,jsonb) to service_role;
