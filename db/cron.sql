-- Enable pg_cron and pg_net. Save mission_url and mission_secret in Vault first.
select cron.schedule('mission-sheet-sync','* * * * *',$job$
 select net.http_post(
   url := (select decrypted_secret from vault.decrypted_secrets where name='mission_url'),
   headers := jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='mission_secret')),
   body := '{}'::jsonb,timeout_milliseconds := 58000
 )
 where exists (select 1 from mission.board where failed or checked_at is null or
 now()-checked_at>=make_interval(mins=>(prefs->>'minutes')::int))
$job$);
