-- Safe to re-run in the Supabase SQL editor. Existing records and settings are preserved.
begin;
create schema if not exists mission;
revoke all on schema mission from public,anon,authenticated;
create table if not exists mission.board(
 singleton boolean primary key default true check(singleton),
 round bigint not null, missions jsonb not null, link text not null,
 rev bigint not null default 1, synced bigint default 0,
 prefs jsonb not null default '{"mode":"supa","auto":true,"sync":true,"minutes":5}',
 checked_at timestamptz, synced_at timestamptz, failed boolean default false
);
alter table mission.board add column if not exists alignment text;
create table if not exists mission.archived_rounds(
 round bigint primary key, missions jsonb not null, archived_at timestamptz not null default now()
);
create table if not exists mission.students(
 round bigint, id text, entry jsonb not null, primary key(round,id)
);
create table if not exists mission.receipts(
 op uuid primary key, result jsonb not null, created_at timestamptz default now()
);
create table if not exists mission.conflicts(
 op uuid primary key, event jsonb not null, created_at timestamptz default now()
);
create or replace function mission.apply_event(e jsonb, replay boolean) returns jsonb
language plpgsql set search_path=mission,pg_temp as $$
declare
 token uuid:=(e->>'op')::uuid; r jsonb:=e->'row'; student text:=r->>'id';
 current_round bigint; prior jsonb; answer jsonb;
begin
 select result into answer from receipts where op=token;
 if found then return answer; end if;
 select round into current_round from board where singleton for update;
 select entry into prior from students where round=current_round and id=student;
 if current_round is distinct from (e->>'round')::bigint or
    coalesce(prior->>'version','0') is distinct from r->>'version' or
    (e->>'action'='delete' and prior is null) then
   if replay then
     insert into conflicts values(token,e) on conflict do nothing;
   end if;
   return '{"conflict":true}';
 end if;
 if e->>'action'='delete' then
   delete from students where round=current_round and id=student;
   answer=jsonb_build_object('deleted',student);
 else
   r=(r-'missions')||jsonb_build_object('version',e->'stamp');
   insert into students values(current_round,student,r)
     on conflict(round,id) do update set entry=excluded.entry;
   answer=jsonb_build_object('saved',r);
 end if;
 insert into receipts(op,result) values(token,answer);
 update board set rev=rev+1 where singleton = true;
 return answer;
end $$;

-- STABLE pins one MVCC snapshot for round, student records and totals
-- without blocking other operators' score writes.
create or replace function mission.board_snapshot(p jsonb) returns jsonb
language plpgsql stable set search_path=mission,pg_temp as $$
declare
 a text:=p->>'action'; b board%rowtype; x jsonb; result jsonb:='{}';
begin
 select * into b from board where singleton;
 if not found then return '{"uninitialized":true}'; end if;
 if a in ('lookup','list','read','totals') and b.prefs->>'mode'='apps' then
   return jsonb_build_object('routeApps',true,'prefs',b.prefs);
 end if;
 result=result||jsonb_build_object('round',b.round,'prefs',b.prefs,'rev',b.rev,
   'lastSync',b.synced_at,'syncFailed',b.failed,'dirty',b.rev<>b.synced,
   'due', b.failed or b.checked_at is null or now()-b.checked_at>=make_interval(mins=>(b.prefs->>'minutes')::int),
   'conflictCount',(select count(*) from conflicts));
 if a='status' then return result; end if;
 if a='lookup' then
   return result||jsonb_build_object('student',(select entry from students where round=b.round and id=p->>'id'));
 end if;
 if a='merge' then result=result||jsonb_build_object('alignment',b.alignment); end if;
 if a in ('list','reset','align') or (a='merge' and (b.rev<>b.synced or p->>'snapshot'='true')) then
   result=result||jsonb_build_object('rows',coalesce((select jsonb_agg(entry order by id) from students where round=b.round),'[]'::jsonb));
 end if;
 if a='settings' then
   result=result||jsonb_build_object('issues',coalesce((select jsonb_agg(jsonb_build_object('event',event,'current',entry)) from conflicts left join students on round=b.round and id=event->'row'->>'id'),'[]'::jsonb));
 end if;
 select jsonb_build_array(coalesce(sum(points) filter(where team='0'),0),coalesce(sum(points) filter(where team='1'),0))
 into x from (select entry->>'team' team, (select sum(v::int) from jsonb_array_elements_text(entry->'scores') v) points from students where round=b.round) t;
 result=result||jsonb_build_object('totals',x);
 if a='totals' then return result; end if;
 return result||jsonb_build_object('missions',b.missions,'sheetUrl',b.link);
end $$;
revoke all on function mission.board_snapshot(jsonb) from public,anon,authenticated;

create or replace function public.mission_rpc(p jsonb) returns jsonb
language plpgsql security definer set search_path=mission,pg_temp as $$
declare
 a text:=p->>'action'; b board%rowtype; x jsonb; old jsonb; result jsonb:='{}';
 sheet_round bigint; target bigint;
 changes boolean:=a in ('align','save','delete','merge','ack','failure','reset','resolve','init');
begin
 if a='checked' then update board set checked_at=date_trunc('minute',now()) where singleton = true;return '{"ok":true}'; end if;
 -- Exercise the same save and merge paths, rolling back the subtransaction
 -- even on success. The synthetic ID cannot match a numeric student ID.
 if a='probe' then
   begin
     select * into b from board where singleton = true for update;
     if not found then
       insert into board(round,missions,link) values(0,'["1","2","3"]','probe') returning * into b;
     end if;
     x=apply_event(jsonb_build_object('action','save','round',b.round,'op',gen_random_uuid(),
         'stamp',1,'row',jsonb_build_object('id','probe-'||gen_random_uuid(),'name','probe',
         'team',0,'scores','[0,0,0]'::jsonb,'version',0)),false);
     if not (x ? 'saved') then raise exception 'write probe failed'; end if;
     perform public.mission_rpc(jsonb_build_object('action','merge','events','[]'::jsonb,'sheetUrl',b.link));
     raise exception using errcode='ZB001',message='rollback probe';
   exception when sqlstate 'ZB001' then
     return '{"ok":true,"writeChecked":true}'::jsonb;
   end;
 end if;
 if a='ping' then return '{"ok":true}'; end if;
 if a='receipt' then return coalesce((select receipts.result from receipts where op=(p->>'op')::uuid),'{"missing":true}'::jsonb); end if;
 if a='init' then
   insert into board(round,missions,link) values((p->>'round')::bigint,p->'missions',p->>'sheetUrl') on conflict do nothing;
   if found then
     insert into students select (p->>'round')::bigint,t->>'id',t from jsonb_array_elements(p->'rows') t;
   end if;
 end if;
 if not changes then return mission.board_snapshot(p); end if;
 select * into b from board where singleton for update;
 if not found then return '{"uninitialized":true}'; end if;
 if a in ('save','delete') and b.prefs->>'mode'='apps' then
   return jsonb_build_object('routeApps',true,'prefs',b.prefs);
 end if;
 if a in ('save','delete') then
   if a='save' and p->'row'->'missions' is distinct from b.missions then return '{"conflict":true}'; end if;
   return apply_event(p,false);
 elsif a='align' then
   -- Called only after reviewing both active rounds. Lock and recheck
   -- the revision before making the chosen roster current.
   if p->>'sheetUrl' is distinct from b.link then return '{"wrongSheet":true}'; end if;
   sheet_round=(p->>'sheetRound')::bigint;
   if b.rev is distinct from (p->>'rev')::bigint
      or b.round is distinct from (p->>'round')::bigint
      or sheet_round is null or sheet_round=b.round or sheet_round<0
      or coalesce(p->>'source','') not in ('supa','sheet')
      or coalesce(p->>'seed','') !~ '^[a-f0-9]{64}$'
      or exists(select from conflicts) then return '{"conflict":true}'; end if;
   -- The sheet bridge accepts only forward transitions. Reuse a newer
   -- sheet ID when importing it, otherwise allocate a fresh round.
   target=greatest(sheet_round,b.round)+1;
   if p->>'source'='sheet' and sheet_round>b.round then target=sheet_round; end if;
   if exists(select from students where round>=target) then return '{"conflict":true}'; end if;
   if p->>'source'='sheet' then
     if jsonb_typeof(p->'rows') is distinct from 'array'
       or jsonb_array_length(p->'missions') is distinct from 3 then return '{"conflict":true}'; end if;
     insert into students select target,t->>'id',t from jsonb_array_elements(p->'rows') t;
   else
     insert into students select target,id,entry from students where round=b.round;
   end if;
   insert into archived_rounds(round,missions) values (b.round,b.missions);
   update board set round=target,rev=rev+1,alignment=p->>'seed',
     missions=case when p->>'source'='sheet' then p->'missions' else b.missions end
     where singleton=true;
   result='{"aligned":true}';
 elsif a='merge' then
   if p->>'sheetUrl' is distinct from b.link then return '{"wrongSheet":true}'; end if;
   if p ? 'expectedPrefs' and p->'expectedPrefs' is distinct from b.prefs
      and p->'prefs' is distinct from b.prefs then return '{"stalePrefs":true}'; end if;
   for x in select * from jsonb_array_elements(p->'events') loop
     perform apply_event(x,true);
   end loop;
   if not exists(select from conflicts) and p->'prefs' is not null and p->'prefs'<>b.prefs then
     update board set prefs=p->'prefs',rev=rev+1 where singleton = true;
   end if;
   update board set checked_at=date_trunc('minute',now()) where singleton = true;
 elsif a='resolve' then
   select event into x from conflicts where op=(p->>'op')::uuid;
   if not found then return '{"conflict":true}'; end if;
   if p->>'choice'='pending' then
     x=jsonb_set(x,'{row,version}',p->'version');
     result=apply_event(x,false);
     if result ? 'conflict' then return result; end if;
   else
     insert into receipts(op,result) values((p->>'op')::uuid,'{"conflict":true}') on conflict do nothing;
   end if;
   delete from conflicts where op=(p->>'op')::uuid;
 elsif a='ack' then
   update board set synced=(p->>'rev')::bigint,synced_at=now(),failed=false,alignment=null where synced<=(p->>'rev')::bigint and singleton = true;
   return '{"ok":true}';
 elsif a='failure' then
   update board set failed=true where singleton = true;
   return '{"ok":true}';
 elsif a='reset' then
   if b.round is distinct from (p->>'round')::bigint or b.synced<>b.rev or exists(select from conflicts)
   then return '{"conflict":true}'; end if;
   update board set round=round+1,rev=rev+1 where singleton = true;
   result='{"archived":true}';
 end if;
 return result||mission.board_snapshot(p);
end $$;
revoke all on function public.mission_rpc(jsonb) from public,anon,authenticated;
grant execute on function public.mission_rpc(jsonb) to service_role;
-- Fail the migration rather than leaving a partially installed function.
select public.mission_rpc('{"action":"probe"}'::jsonb) as write_test;
commit;
