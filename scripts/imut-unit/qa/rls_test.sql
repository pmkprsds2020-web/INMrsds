-- QA RLS & alur persetujuan IMUT Unit. Jalankan pada DB uji (bukan produksi) setelah migrasi + seed.
-- Butuh stub auth.uid() bila dijalankan di luar Supabase. Hasil: tabel qa_results (PASS/FAIL).
\set ON_ERROR_STOP off
drop table if exists qa_results; create table qa_results(name text, ok boolean, detail text);
grant all on qa_results to authenticated;
delete from auth.users where email like 'qa_%';
insert into auth.users(id,email) select gen_random_uuid(), 'qa_'||n||'@x.id' from unnest(array['admin','petugas','pj','kepala','komite','direksi','outsider']) n;
-- profil dibuat trigger handle_new_user; pastikan ada
insert into public.profiles(id,email,display_name) select id,email,email from auth.users where email like 'qa_%' on conflict (id) do nothing;
update public.profiles set role='admin' where email='qa_admin@x.id';
update public.profiles set imut_roles=array['komite_mutu'] where email='qa_komite@x.id';
update public.profiles set imut_roles=array['direksi'] where email='qa_direksi@x.id';

create or replace function pg_temp.uid(n text) returns uuid language sql as $$ select id from public.profiles where email='qa_'||n||'@x.id' $$;
select set_config('qa.igd', (select id::text from imut_unit_master where name='IGD'), false);
select set_config('qa.ok',  (select id::text from imut_unit_master where name='Kamar Bersalin'), false);
insert into imut_unit_assignments(user_id,unit_id,role) values
 (pg_temp.uid('petugas'), current_setting('qa.igd')::uuid, 'petugas'),
 (pg_temp.uid('pj'),      current_setting('qa.igd')::uuid, 'pj_mutu'),
 (pg_temp.uid('kepala'),  current_setting('qa.igd')::uuid, 'kepala_unit');
select set_config('qa.ind',  (select id::text from imut_indicators where unit_id=current_setting('qa.igd')::uuid order by seq_no limit 1), false);
select set_config('qa.ind_other', (select id::text from imut_indicators where unit_id=current_setting('qa.ok')::uuid order by seq_no limit 1), false);

create or replace function pg_temp.as_user(n text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(pg_temp.uid(n)::text,''), false); end $$;

-- helper: jalankan sql sebagai user, kembalikan 'ok' atau pesan error
create or replace function public.qa_try(n text, q text) returns text language plpgsql as $$
declare r text := 'ok'; n_rows bigint;
begin
  perform set_config('request.jwt.claim.sub', coalesce((select id::text from public.profiles where email='qa_'||n||'@x.id'),''), false);
  set local role authenticated;
  begin execute q; get diagnostics n_rows = row_count;
    if q ~* '^\s*(update|delete)' and n_rows = 0 then r := '0 baris terpengaruh (diblokir RLS)'; end if;
  exception when others then r := sqlerrm; end;
  reset role; return r;
end $$;
create or replace function public.qa_expect(name text, n text, q text, want_ok boolean) returns void language plpgsql as $$
declare r text := public.qa_try(n, q);
begin insert into qa_results values (name, (r='ok') = want_ok, case when (r='ok')=want_ok then null else r end); end $$;

\set ind `echo` 
select public.qa_expect('petugas buat draft unit sendiri','petugas', format($q$insert into imut_measurements(indicator_id,unit_id,year,month) values(%L,%L,2026,1)$q$, current_setting('qa.ind'), current_setting('qa.igd')), true);
select public.qa_expect('petugas TIDAK bisa buat draft unit lain','petugas', format($q$insert into imut_measurements(indicator_id,unit_id,year,month) values(%L,%L,2026,1)$q$, current_setting('qa.ind_other'), current_setting('qa.ok')), false);
select public.qa_expect('unit tidak cocok dengan indikator ditolak','petugas', format($q$insert into imut_measurements(indicator_id,unit_id,year,month) values(%L,%L,2026,2)$q$, current_setting('qa.ind_other'), current_setting('qa.igd')), false);
select public.qa_expect('buat langsung status disetujui ditolak','petugas', format($q$insert into imut_measurements(indicator_id,unit_id,year,month,status) values(%L,%L,2026,3,'disetujui')$q$, current_setting('qa.ind'), current_setting('qa.igd')), false);
select set_config('qa.m', (select id::text from imut_measurements where indicator_id=current_setting('qa.ind')::uuid and year=2026 and month=1), false);
select public.qa_expect('ubah status langsung ditolak','petugas', format($q$update imut_measurements set status='disetujui' where id=%L$q$, current_setting('qa.m')), false);
select public.qa_expect('petugas isi detail','petugas', format($q$insert into imut_measurement_details(measurement_id,obs_date,data) values(%L,'2026-01-05','{"a":1}')$q$, current_setting('qa.m')), true);
select public.qa_expect('baris duplikat ditolak','petugas', format($q$insert into imut_measurement_details(measurement_id,obs_date,data) values(%L,'2026-01-05','{"a":1}')$q$, current_setting('qa.m')), false);
select public.qa_expect('duplikat diizinkan bila allow_duplicate','petugas', format($q$insert into imut_measurement_details(measurement_id,obs_date,data,allow_duplicate) values(%L,'2026-01-05','{"a":1}',true)$q$, current_setting('qa.m')), true);
select public.qa_expect('outsider tidak melihat pengukuran','outsider','select 1/ (select count(*) from imut_measurements)', false);
select public.qa_expect('petugas tidak bisa pj_check (diajukan dulu)','petugas', format($q$select imut_transition_measurement(%L,'pj_check',null)$q$, current_setting('qa.m')), false);
select public.qa_expect('outsider tidak bisa submit','outsider', format($q$select imut_transition_measurement(%L,'submit',null)$q$, current_setting('qa.m')), false);
select public.qa_expect('petugas submit','petugas', format($q$select imut_transition_measurement(%L,'submit',null)$q$, current_setting('qa.m')), true);
select public.qa_expect('detail terkunci setelah diajukan','petugas', format($q$insert into imut_measurement_details(measurement_id,obs_date,data) values(%L,'2026-01-09','{"a":2}')$q$, current_setting('qa.m')), false);
select public.qa_expect('petugas tidak bisa pj_check','petugas', format($q$select imut_transition_measurement(%L,'pj_check',null)$q$, current_setting('qa.m')), false);
select public.qa_expect('pj_check oleh PJ mutu','pj', format($q$select imut_transition_measurement(%L,'pj_check',null)$q$, current_setting('qa.m')), true);
select public.qa_expect('kembalikan tanpa catatan ditolak','kepala', format($q$select imut_transition_measurement(%L,'return',null)$q$, current_setting('qa.m')), false);
select public.qa_expect('petugas tidak bisa menyetujui','petugas', format($q$select imut_transition_measurement(%L,'head_verify',null)$q$, current_setting('qa.m')), false);
select public.qa_expect('kepala unit menyetujui','kepala', format($q$select imut_transition_measurement(%L,'head_verify',null)$q$, current_setting('qa.m')), true);
select public.qa_expect('kepala unit tidak bisa mengunci','kepala', format($q$select imut_transition_measurement(%L,'lock',null)$q$, current_setting('qa.m')), false);
select public.qa_expect('komite mengunci','komite', format($q$select imut_transition_measurement(%L,'lock',null)$q$, current_setting('qa.m')), true);
select public.qa_expect('data terkunci tidak bisa diubah params','petugas', format($q$update imut_measurements set params='{"x":1}' where id=%L$q$, current_setting('qa.m')), false);
select public.qa_expect('komite tidak bisa unlock','komite', format($q$select imut_transition_measurement(%L,'unlock','alasan')$q$, current_setting('qa.m')), false);
select public.qa_expect('admin unlock tanpa alasan ditolak','admin', format($q$select imut_transition_measurement(%L,'unlock',null)$q$, current_setting('qa.m')), false);
select public.qa_expect('admin unlock dengan alasan','admin', format($q$select imut_transition_measurement(%L,'unlock','koreksi data')$q$, current_setting('qa.m')), true);
select public.qa_expect('unlock → status perlu_revisi','admin', format($q$select 1/(select count(*) from imut_measurements where id=%L and status='perlu_revisi')$q$, current_setting('qa.m')), true);
select public.qa_expect('perlu_revisi: petugas boleh edit detail lagi','petugas', format($q$insert into imut_measurement_details(measurement_id,obs_date,data) values(%L,'2026-01-09','{"a":3}')$q$, current_setting('qa.m')), true);
select public.qa_expect('ajukan ulang','petugas', format($q$select imut_transition_measurement(%L,'submit',null)$q$, current_setting('qa.m')), true);
select public.qa_expect('pj_check ulang','pj', format($q$select imut_transition_measurement(%L,'pj_check',null)$q$, current_setting('qa.m')), true);
select public.qa_expect('setujui ulang','kepala', format($q$select imut_transition_measurement(%L,'head_verify',null)$q$, current_setting('qa.m')), true);
select public.qa_expect('komite_return tanpa catatan ditolak','komite', format($q$select imut_transition_measurement(%L,'committee_return',null)$q$, current_setting('qa.m')), false);
select public.qa_expect('komite_return dengan catatan','komite', format($q$select imut_transition_measurement(%L,'committee_return','data tidak konsisten')$q$, current_setting('qa.m')), true);
select public.qa_expect('direksi dapat melihat semua unit','direksi','select 1/ (select count(*) from imut_measurements)', true);
select public.qa_expect('direksi tidak dapat input','direksi', format($q$insert into imut_measurements(indicator_id,unit_id,year,month) values(%L,%L,2026,4)$q$, current_setting('qa.ind'), current_setting('qa.igd')), false);
select public.qa_expect('petugas tidak bisa ubah master indikator','petugas', format($q$update imut_indicators set name='x' where id=%L$q$, current_setting('qa.ind')), false);
select public.qa_expect('komite bisa ubah target indikator','komite', format($q$update imut_indicators set target_value=50 where id=%L$q$, current_setting('qa.ind')), true);
select public.qa_expect('user tidak bisa ubah imut_roles sendiri','petugas', $q$update profiles set imut_roles=array['komite_mutu'] where email='qa_petugas@x.id'$q$, false);
select public.qa_expect('admin bisa ubah imut_roles','admin', $q$update profiles set imut_roles=array['komite_mutu'] where email='qa_direksi@x.id'$q$, true);
select public.qa_expect('imut_roles nilai tidak sah ditolak','admin', $q$update profiles set imut_roles=array['superuser'] where email='qa_direksi@x.id'$q$, false);
select public.qa_expect('audit trail terbaca komite','komite','select 1/ (select count(*) from imut_audit_logs)', true);
select public.qa_expect('audit trail tidak terbaca petugas','petugas','select 1/ (select count(*) from imut_audit_logs)', false);
select public.qa_expect('audit trail tidak bisa dihapus','admin','delete from imut_audit_logs', false);
select public.qa_expect('petugas tidak bisa tulis analisis','petugas', format($q$insert into imut_analysis(indicator_id,unit_id,year,period_type,period_value) values(%L,%L,2026,'monthly',1)$q$, current_setting('qa.ind'), current_setting('qa.igd')), false);
select public.qa_expect('kepala unit bisa tulis analisis','kepala', format($q$insert into imut_analysis(indicator_id,unit_id,year,period_type,period_value) values(%L,%L,2026,'monthly',1)$q$, current_setting('qa.ind'), current_setting('qa.igd')), true);
select public.qa_expect('kepala unit bisa buat RTL','kepala', format($q$insert into imut_follow_ups(indicator_id,unit_id,year,problem) values(%L,%L,2026,'Perbaikan alur')$q$, current_setting('qa.ind'), current_setting('qa.igd')), true);
select public.qa_expect('nama pengguna dapat dibaca peserta IMUT','petugas', $q$select 1/(select count(*) from imut_user_names(array(select id from profiles)))$q$, true);
select public.qa_expect('outsider tidak dapat nama pengguna','outsider', $q$select 1/(select count(*) from imut_user_names(array(select id from profiles)))$q$, false);
select public.qa_expect('catatan komite tersimpan saat dikembalikan','admin', $q$select 1/(select count(*) from imut_measurements where committee_note='data tidak konsisten')$q$, true);
select public.qa_expect('petugas tidak bisa buat RTL','petugas', format($q$insert into imut_follow_ups(indicator_id,unit_id,year,problem) values(%L,%L,2026,'x')$q$, current_setting('qa.ind'), current_setting('qa.igd')), false);

select case when ok then 'PASS' else 'FAIL' end as hasil, name, detail from qa_results order by ctid;
select count(*) filter (where ok) as pass, count(*) filter (where not ok) as fail from qa_results;
select 'verifikasi_tercatat', count(*) from imut_verifications;
