-- =============================================================================
-- INMrsds — Modul INDIKATOR MUTU UNIT (IMUT Unit)
-- Migrasi ADITIF: hanya menambah tabel/fungsi/kebijakan baru berawalan imut_*.
-- TIDAK menghapus/mengubah tabel lama (profiles, indicator_entries, audit_logs, dst).
-- Satu-satunya perubahan pada tabel lama: kolom baru profiles.imut_roles (default '{}').
-- Idempotent — aman dijalankan ulang. Urutan: migration.sql → migration_imut_unit.sql → seed_imut_unit.sql
-- =============================================================================
begin;

-- ---------------------------------------------------------------------------
-- 0. Peran global IMUT pada profiles (komite_mutu, direksi). Admin tetap profiles.role='admin'.
--    Peran per-unit (petugas/pj_mutu/kepala_unit) ada di imut_unit_assignments.
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists imut_roles text[] not null default '{}';
alter table public.profiles drop constraint if exists profiles_imut_roles_check;
alter table public.profiles add constraint profiles_imut_roles_check
  check (imut_roles <@ array['komite_mutu','direksi']::text[]);

-- Pengguna biasa TIDAK boleh mengubah imut_roles miliknya sendiri (policy update profil lama mengizinkan update baris sendiri).
create or replace function public.imut_guard_profile_roles()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.imut_roles is distinct from old.imut_roles and not public.is_admin() then
    -- konteks tanpa auth (SQL editor / service role) diizinkan
    if auth.uid() is not null then
      raise exception 'Hanya admin yang dapat mengubah peran IMUT (imut_roles).' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_imut_guard_profile_roles on public.profiles;
create trigger trg_imut_guard_profile_roles before update on public.profiles
  for each row execute function public.imut_guard_profile_roles();

-- ---------------------------------------------------------------------------
-- 1. TABEL
-- ---------------------------------------------------------------------------
create table if not exists public.imut_unit_master (
  id             uuid primary key default gen_random_uuid(),
  code           text not null unique,
  name           text not null unique,
  group_code     text not null,
  group_name     text not null,
  sort_order     int  not null default 0,
  legacy_unit_id text,                       -- pemetaan ke profiles.unit_id lama (9 unit); NULL bila unit baru
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table if not exists public.imut_unit_assignments (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  unit_id    uuid not null references public.imut_unit_master(id) on delete cascade,
  role       text not null check (role in ('petugas','pj_mutu','kepala_unit')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id, unit_id, role)
);
create index if not exists idx_imut_assign_user on public.imut_unit_assignments(user_id);
create index if not exists idx_imut_assign_unit on public.imut_unit_assignments(unit_id);

create table if not exists public.imut_indicators (
  id                 uuid primary key default gen_random_uuid(),
  code               text not null unique,            -- KEU-01 … KP-21
  seq_no             int  not null,
  division_code      text not null,
  division_name      text not null,
  unit_id            uuid not null references public.imut_unit_master(id),
  name               text not null,
  standard           text,
  target_text        text,
  measure_type       text,
  calc_type          text not null,
  multiplier         numeric not null default 100,
  target_operator    text check (target_operator in ('≥','>','≤','<','=')),
  target_value       numeric,
  numerator_label    text,
  denominator_label  text,
  result_label       text,
  how_to_fill        text,
  formula_text       text,
  data_source        text,
  frequency_collector text,
  method_note        text,
  needs_confirmation boolean not null default false,
  confirmation_note  text,
  spec               jsonb not null default '{}'::jsonb,   -- definisi form (field, perhitungan) dari workbook
  current_version    int  not null default 1,
  is_active          boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists idx_imut_ind_unit on public.imut_indicators(unit_id);
create index if not exists idx_imut_ind_div  on public.imut_indicators(division_code);

create table if not exists public.imut_indicator_versions (
  id              uuid primary key default gen_random_uuid(),
  indicator_id    uuid not null references public.imut_indicators(id) on delete cascade,
  version_number  int  not null,
  effective_from  date not null default current_date,
  target_operator text check (target_operator in ('≥','>','≤','<','=')),
  target_value    numeric,
  target_text     text,
  snapshot        jsonb not null default '{}'::jsonb,
  change_reason   text,
  created_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  unique (indicator_id, version_number)
);

create table if not exists public.imut_measurements (
  id              uuid primary key default gen_random_uuid(),
  indicator_id    uuid not null references public.imut_indicators(id),
  unit_id         uuid not null references public.imut_unit_master(id),
  year            int  not null check (year between 2000 and 2100),
  month           int  not null check (month between 1 and 12),
  status          text not null default 'draft'
                  check (status in ('draft','diajukan','menunggu_verifikasi','perlu_revisi','disetujui','dikunci')),
  params          jsonb not null default '{}'::jsonb,        -- manualDenominator, weeks
  target_operator text check (target_operator in ('≥','>','≤','<','=')),   -- snapshot target saat pengukuran
  target_value    numeric,
  version_number  int not null default 1,
  notes           text,
  committee_note  text,                                       -- catatan terakhir saat dikembalikan Komite Mutu
  last_change_reason text,                                    -- catatan/alasan transisi terakhir
  submitted_by    uuid references public.profiles(id) on delete set null,
  submitted_at    timestamptz,
  checked_by      uuid references public.profiles(id) on delete set null,
  checked_at      timestamptz,
  approved_by     uuid references public.profiles(id) on delete set null,
  approved_at     timestamptz,
  locked_by       uuid references public.profiles(id) on delete set null,
  locked_at       timestamptz,
  created_by      uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (indicator_id, year, month)
);
create index if not exists idx_imut_meas_unit_period on public.imut_measurements(unit_id, year, month);
create index if not exists idx_imut_meas_status on public.imut_measurements(status);

create table if not exists public.imut_measurement_details (
  id             uuid primary key default gen_random_uuid(),
  measurement_id uuid not null references public.imut_measurements(id) on delete cascade,
  row_no         int  not null default 0,
  obs_date       date,
  data           jsonb not null default '{}'::jsonb,         -- nilai per kunci field spesifikasi indikator
  excluded       boolean not null default false,
  note           text,
  evidence_url   text,
  allow_duplicate boolean not null default false,            -- true = abaikan pengecekan duplikat
  row_hash       text,                                       -- diisi trigger; unik per pengukuran
  created_by     uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index if not exists uq_imut_detail_hash on public.imut_measurement_details(measurement_id, row_hash);
create index if not exists idx_imut_detail_meas on public.imut_measurement_details(measurement_id);

create table if not exists public.imut_monthly_summaries (
  id              uuid primary key default gen_random_uuid(),
  indicator_id    uuid not null references public.imut_indicators(id),
  unit_id         uuid not null references public.imut_unit_master(id),
  measurement_id  uuid references public.imut_measurements(id) on delete cascade,
  year            int  not null,
  month           int  not null check (month between 1 and 12),
  numerator       numeric,
  denominator     numeric,
  value           numeric,
  status          text not null default 'belum_ada_data',
  has_data        boolean not null default false,
  target_operator text check (target_operator in ('≥','>','≤','<','=')),
  target_value    numeric,
  row_count       int not null default 0,
  extra           jsonb not null default '{}'::jsonb,
  workflow_status text not null default 'draft',
  computed_at     timestamptz not null default now(),
  unique (indicator_id, year, month)
);
create index if not exists idx_imut_sum_unit_period on public.imut_monthly_summaries(unit_id, year, month);

create table if not exists public.imut_verifications (
  id             uuid primary key default gen_random_uuid(),
  measurement_id uuid not null references public.imut_measurements(id) on delete cascade,
  action         text not null,
  from_status    text,
  to_status      text,
  actor_id       uuid references public.profiles(id) on delete set null,
  actor_role     text,
  note           text,
  created_at     timestamptz not null default now()
);
create index if not exists idx_imut_verif_meas on public.imut_verifications(measurement_id);

create table if not exists public.imut_analysis (
  id             uuid primary key default gen_random_uuid(),
  indicator_id   uuid not null references public.imut_indicators(id),
  unit_id        uuid not null references public.imut_unit_master(id),
  year           int  not null,
  period_type    text not null check (period_type in ('monthly','quarterly','yearly')),
  period_value   int  not null default 0,                 -- bulan 1-12 / triwulan 1-4 / 0 untuk tahunan
  -- 10 komponen analisis & evaluasi (+ catatan Komite Mutu)
  achievement_analysis text,   -- 1. analisis capaian
  comparison_note      text,   -- 2. perbandingan dengan target / periode sebelumnya
  problem_identified   text,   -- 3. masalah yang teridentifikasi
  root_cause           text,   -- 4. akar penyebab
  supporting_factors   text,   -- 5. faktor pendukung
  inhibiting_factors   text,   -- 6. faktor penghambat
  improvement_plan     text,   -- 7. rencana perbaikan
  follow_up_pic        text,   -- 8. PIC tindak lanjut
  follow_up_deadline   date,   -- 9. batas waktu
  follow_up_evaluation text,   -- 10. evaluasi tindak lanjut
  committee_note       text,   -- catatan Komite Mutu
  created_by     uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (indicator_id, year, period_type, period_value)
);
create index if not exists idx_imut_analysis_unit on public.imut_analysis(unit_id, year);

create table if not exists public.imut_follow_ups (
  id           uuid primary key default gen_random_uuid(),
  analysis_id  uuid references public.imut_analysis(id) on delete set null,
  indicator_id uuid not null references public.imut_indicators(id),
  unit_id      uuid not null references public.imut_unit_master(id),
  year         int  not null,
  period_type  text not null default 'monthly' check (period_type in ('monthly','quarterly','yearly')),
  period_value int  not null default 0,
  problem      text not null,
  root_cause   text,
  improvement_plan text,
  pic          text,
  deadline     date,
  status       text not null default 'belum_mulai' check (status in ('belum_mulai','berjalan','selesai','terlambat','dibatalkan')),
  pdsa_stage   text not null default 'plan' check (pdsa_stage in ('plan','do','study','act')),
  plan_notes   text,
  do_notes     text,
  study_notes  text,
  act_notes    text,
  evaluation_result text,
  evidence_url text,
  completed_at timestamptz,
  created_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists idx_imut_fu_unit on public.imut_follow_ups(unit_id, year);
create index if not exists idx_imut_fu_status on public.imut_follow_ups(status);

create table if not exists public.imut_evaluations (
  id           uuid primary key default gen_random_uuid(),
  indicator_id uuid references public.imut_indicators(id),
  unit_id      uuid not null references public.imut_unit_master(id),
  year         int  not null,
  period_type  text not null check (period_type in ('monthly','quarterly','yearly')),
  period_value int  not null default 0,
  evaluator_id uuid references public.profiles(id) on delete set null default auth.uid(),
  evaluation   text,
  recommendation text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists idx_imut_eval_unit on public.imut_evaluations(unit_id, year);

create table if not exists public.imut_audit_logs (
  id         uuid primary key default gen_random_uuid(),
  table_name text not null,
  record_id  uuid,
  action     text not null,                 -- INSERT | UPDATE | DELETE
  old_data   jsonb,
  new_data   jsonb,
  actor_id   uuid,
  created_at timestamptz not null default now()
);
create index if not exists idx_imut_audit_table on public.imut_audit_logs(table_name, record_id);
create index if not exists idx_imut_audit_time  on public.imut_audit_logs(created_at desc);

-- ---------------------------------------------------------------------------
-- 2. FUNGSI BANTU (security definer agar tidak rekursif terhadap RLS)
-- ---------------------------------------------------------------------------
create or replace function public.imut_global_roles()
returns text[] language sql security definer stable set search_path = public as $$
  select coalesce((select imut_roles from public.profiles where id = auth.uid()), '{}'::text[]);
$$;

create or replace function public.imut_is_committee()
returns boolean language sql security definer stable set search_path = public as $$
  select public.is_admin() or 'komite_mutu' = any(public.imut_global_roles());
$$;

create or replace function public.imut_can_view_all()
returns boolean language sql security definer stable set search_path = public as $$
  select public.is_admin() or public.imut_global_roles() && array['komite_mutu','direksi'];
$$;

create or replace function public.imut_unit_roles(p_unit uuid)
returns text[] language sql security definer stable set search_path = public as $$
  select coalesce(array_agg(role), '{}'::text[]) from public.imut_unit_assignments
  where user_id = auth.uid() and unit_id = p_unit;
$$;

create or replace function public.imut_can_view_unit(p_unit uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select public.imut_can_view_all() or exists (
    select 1 from public.imut_unit_assignments where user_id = auth.uid() and unit_id = p_unit);
$$;

-- input data: petugas, PJ mutu, kepala unit pada unit tsb, atau admin
create or replace function public.imut_can_input_unit(p_unit uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from public.imut_unit_assignments where user_id = auth.uid() and unit_id = p_unit);
$$;

-- analisis & RTL: PJ mutu / kepala unit pada unit tsb, komite mutu, admin
create or replace function public.imut_can_analyze_unit(p_unit uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select public.imut_is_committee() or exists (
    select 1 from public.imut_unit_assignments
    where user_id = auth.uid() and unit_id = p_unit and role in ('pj_mutu','kepala_unit'));
$$;

create or replace function public.imut_measurement_unit(p_measurement uuid)
returns uuid language sql security definer stable set search_path = public as $$
  select unit_id from public.imut_measurements where id = p_measurement;
$$;

create or replace function public.imut_measurement_editable(p_measurement uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select coalesce((select status in ('draft','perlu_revisi') from public.imut_measurements where id = p_measurement), false);
$$;

-- Nama tampilan (tanpa email) untuk pengguna yang terlibat di data IMUT. Hanya untuk pengguna yang punya akses IMUT,
-- karena RLS profiles membatasi pembacaan profil orang lain pada admin.
create or replace function public.imut_user_names(p_ids uuid[])
returns table(id uuid, display_name text) language sql security definer stable set search_path = public as $$
  select p.id, p.display_name from public.profiles p
  where p.id = any(p_ids)
    and (public.imut_can_view_all() or exists (select 1 from public.imut_unit_assignments a where a.user_id = auth.uid()));
$$;
revoke all on function public.imut_user_names(uuid[]) from public;
grant execute on function public.imut_user_names(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. TRIGGER: updated_at, audit trail, kunci edit, duplikat baris, kunci alur persetujuan
-- ---------------------------------------------------------------------------
create or replace function public.imut_set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create or replace function public.imut_audit_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if coalesce(current_setting('imut.skip_audit', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then v_id := (to_jsonb(old)->>'id')::uuid;
  else v_id := (to_jsonb(new)->>'id')::uuid; end if;
  insert into public.imut_audit_logs(table_name, record_id, action, old_data, new_data, actor_id)
  values (tg_table_name, v_id, tg_op,
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end,
          auth.uid());
  return coalesce(new, old);
end $$;

-- Hash baris untuk pencegahan duplikat (data identik pada pengukuran yang sama).
create or replace function public.imut_detail_before()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  if tg_op = 'DELETE' then
    select status into v_status from public.imut_measurements where id = old.measurement_id;
    if v_status is not null and v_status not in ('draft','perlu_revisi') then
      raise exception 'Data berstatus % tidak dapat diubah. Kembalikan ke revisi terlebih dahulu.', v_status using errcode = '42501';
    end if;
    return old;
  end if;
  select status into v_status from public.imut_measurements where id = new.measurement_id;
  if v_status is null then raise exception 'Pengukuran tidak ditemukan.'; end if;
  if v_status not in ('draft','perlu_revisi') then
    raise exception 'Data berstatus % tidak dapat diubah. Kembalikan ke revisi terlebih dahulu.', v_status using errcode = '42501';
  end if;
  if new.allow_duplicate then new.row_hash := null;
  else new.row_hash := md5(coalesce(new.obs_date::text,'') || '|' || new.excluded::text || '|' || new.data::text);
  end if;
  return new;
end $$;

-- Status pengukuran hanya boleh berubah lewat RPC imut_transition_measurement.
create or replace function public.imut_measurement_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' and auth.uid() is not null and coalesce(current_setting('imut.rpc', true), '') <> 'on' then
      raise exception 'Pengukuran baru harus berstatus draft.' using errcode = '42501';
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.status not in ('draft') and auth.uid() is not null and not public.is_admin() then
      raise exception 'Hanya pengukuran draft yang dapat dihapus.' using errcode = '42501';
    end if;
    return old;
  end if;
  if new.status is distinct from old.status and auth.uid() is not null and coalesce(current_setting('imut.rpc', true), '') <> 'on' then
    raise exception 'Status hanya dapat diubah melalui alur persetujuan.' using errcode = '42501';
  end if;
  if old.status not in ('draft','perlu_revisi') and coalesce(current_setting('imut.rpc', true), '') <> 'on'
     and (new.params is distinct from old.params or new.indicator_id <> old.indicator_id or new.year <> old.year or new.month <> old.month or new.unit_id <> old.unit_id) then
    raise exception 'Data berstatus % tidak dapat diubah.', old.status using errcode = '42501';
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['imut_unit_master','imut_indicators','imut_measurements','imut_measurement_details',
                           'imut_analysis','imut_follow_ups','imut_evaluations'] loop
    execute format('drop trigger if exists trg_%1$s_updated_at on public.%1$s', t);
    execute format('create trigger trg_%1$s_updated_at before update on public.%1$s for each row execute function public.imut_set_updated_at()', t);
  end loop;
  foreach t in array array['imut_unit_master','imut_unit_assignments','imut_indicators','imut_indicator_versions',
                           'imut_measurements','imut_measurement_details','imut_monthly_summaries','imut_verifications',
                           'imut_analysis','imut_follow_ups','imut_evaluations'] loop
    execute format('drop trigger if exists trg_%1$s_audit on public.%1$s', t);
    execute format('create trigger trg_%1$s_audit after insert or update or delete on public.%1$s for each row execute function public.imut_audit_trigger()', t);
  end loop;
end $$;

drop trigger if exists trg_imut_detail_before on public.imut_measurement_details;
create trigger trg_imut_detail_before before insert or update or delete on public.imut_measurement_details
  for each row execute function public.imut_detail_before();

drop trigger if exists trg_imut_measurement_guard on public.imut_measurements;
create trigger trg_imut_measurement_guard before insert or update or delete on public.imut_measurements
  for each row execute function public.imut_measurement_guard();

-- ---------------------------------------------------------------------------
-- 4. RPC ALUR PERSETUJUAN  Draft → Diajukan → Menunggu verifikasi → (Perlu revisi) → Disetujui → Dikunci
--    p_action: submit | pj_check | head_verify | return | committee_return | lock | unlock (unlock → perlu_revisi)
-- ---------------------------------------------------------------------------
create or replace function public.imut_transition_measurement(p_measurement uuid, p_action text, p_note text default null)
returns public.imut_measurements
language plpgsql security definer set search_path = public as $$
declare
  m        public.imut_measurements;
  v_roles  text[];
  v_admin  boolean := public.is_admin();
  v_comm   boolean := public.imut_is_committee();
  v_to     text;
  v_actor_role text;
  v_from   text;
begin
  if auth.uid() is null then raise exception 'Perlu login.' using errcode = '42501'; end if;
  select * into m from public.imut_measurements where id = p_measurement for update;
  if not found then raise exception 'Pengukuran tidak ditemukan.'; end if;
  v_roles := public.imut_unit_roles(m.unit_id);
  v_from := m.status;

  case p_action
    when 'submit' then
      if m.status not in ('draft','perlu_revisi') then raise exception 'Hanya draft/perlu revisi yang dapat diajukan.'; end if;
      if not (v_admin or v_roles && array['petugas','pj_mutu','kepala_unit']) then raise exception 'Tidak berhak mengajukan data unit ini.' using errcode = '42501'; end if;
      if not exists (select 1 from public.imut_measurement_details where measurement_id = m.id)
         and coalesce(m.params, '{}'::jsonb) = '{}'::jsonb then
        raise exception 'Belum ada data yang diisi.';
      end if;
      v_to := 'diajukan'; v_actor_role := case when v_admin then 'admin' else 'petugas' end;
    when 'pj_check' then
      if m.status <> 'diajukan' then raise exception 'Hanya data berstatus diajukan yang dapat diperiksa PJ Mutu.'; end if;
      if not (v_admin or 'pj_mutu' = any(v_roles)) then raise exception 'Hanya PJ Mutu unit (atau admin).' using errcode = '42501'; end if;
      v_to := 'menunggu_verifikasi'; v_actor_role := 'pj_mutu';
    when 'head_verify' then
      if m.status <> 'menunggu_verifikasi' then raise exception 'Hanya data menunggu verifikasi yang dapat disetujui.'; end if;
      if not (v_admin or v_comm or 'kepala_unit' = any(v_roles)) then raise exception 'Hanya Kepala Unit / Komite Mutu (atau admin).' using errcode = '42501'; end if;
      v_to := 'disetujui'; v_actor_role := case when 'kepala_unit' = any(v_roles) then 'kepala_unit' when v_comm then 'komite_mutu' else 'admin' end;
    when 'return' then
      if m.status not in ('diajukan','menunggu_verifikasi') then raise exception 'Hanya data diajukan/menunggu verifikasi yang dapat dikembalikan.'; end if;
      if not (v_admin or v_comm or v_roles && array['pj_mutu','kepala_unit']) then raise exception 'Tidak berhak mengembalikan data.' using errcode = '42501'; end if;
      if coalesce(btrim(p_note), '') = '' then raise exception 'Catatan revisi wajib diisi.'; end if;
      v_to := 'perlu_revisi'; v_actor_role := 'verifikator';
    when 'committee_return' then
      if m.status <> 'disetujui' then raise exception 'Hanya data disetujui yang dapat dikembalikan Komite Mutu.'; end if;
      if not v_comm then raise exception 'Hanya Komite Mutu (atau admin).' using errcode = '42501'; end if;
      if coalesce(btrim(p_note), '') = '' then raise exception 'Catatan revisi wajib diisi.'; end if;
      v_to := 'perlu_revisi'; v_actor_role := 'komite_mutu';
    when 'lock' then
      if m.status <> 'disetujui' then raise exception 'Hanya data disetujui yang dapat dikunci.'; end if;
      if not v_comm then raise exception 'Hanya Komite Mutu (atau admin).' using errcode = '42501'; end if;
      v_to := 'dikunci'; v_actor_role := 'komite_mutu';
    when 'unlock' then
      if m.status <> 'dikunci' then raise exception 'Data tidak dalam keadaan terkunci.'; end if;
      if not v_admin then raise exception 'Hanya admin yang dapat membuka kunci.' using errcode = '42501'; end if;
      if coalesce(btrim(p_note), '') = '' then raise exception 'Alasan pembukaan kunci wajib diisi.'; end if;
      v_to := 'perlu_revisi'; v_actor_role := 'admin';   -- buka kunci = koreksi data → perlu revisi
    else raise exception 'Aksi tidak dikenal: %', p_action;
  end case;

  perform set_config('imut.rpc', 'on', true);
  update public.imut_measurements set
      status = v_to,
      submitted_by = case when p_action = 'submit' then auth.uid() else submitted_by end,
      submitted_at = case when p_action = 'submit' then now() else submitted_at end,
      checked_by   = case when p_action = 'pj_check' then auth.uid() else checked_by end,
      checked_at   = case when p_action = 'pj_check' then now() else checked_at end,
      approved_by  = case when p_action = 'head_verify' then auth.uid() when v_to = 'perlu_revisi' then null else approved_by end,
      approved_at  = case when p_action = 'head_verify' then now() when v_to = 'perlu_revisi' then null else approved_at end,
      locked_by    = case when p_action = 'lock' then auth.uid() when p_action = 'unlock' then null else locked_by end,
      locked_at    = case when p_action = 'lock' then now() when p_action = 'unlock' then null else locked_at end,
      last_change_reason = coalesce(nullif(btrim(p_note), ''), last_change_reason),
      committee_note = case when p_action = 'committee_return' then p_note else committee_note end
    where id = m.id returning * into m;
  update public.imut_monthly_summaries set workflow_status = v_to where measurement_id = m.id;
  insert into public.imut_verifications(measurement_id, action, from_status, to_status, actor_id, actor_role, note)
    values (m.id, p_action, v_from, v_to, auth.uid(), v_actor_role, p_note);
  perform set_config('imut.rpc', 'off', true);
  return m;
end $$;
revoke all on function public.imut_transition_measurement(uuid, text, text) from public;
grant execute on function public.imut_transition_measurement(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['imut_unit_master','imut_unit_assignments','imut_indicators','imut_indicator_versions',
                           'imut_measurements','imut_measurement_details','imut_monthly_summaries','imut_verifications',
                           'imut_analysis','imut_follow_ups','imut_evaluations','imut_audit_logs'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Master unit & indikator: terbaca semua pengguna login; diubah admin (indikator/target juga Komite Mutu)
drop policy if exists imut_unit_select on public.imut_unit_master;
create policy imut_unit_select on public.imut_unit_master for select to authenticated using (true);
drop policy if exists imut_unit_write on public.imut_unit_master;
create policy imut_unit_write on public.imut_unit_master for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists imut_assign_select on public.imut_unit_assignments;
create policy imut_assign_select on public.imut_unit_assignments for select to authenticated
  using (user_id = auth.uid() or public.imut_can_view_all());
drop policy if exists imut_assign_write on public.imut_unit_assignments;
create policy imut_assign_write on public.imut_unit_assignments for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists imut_ind_select on public.imut_indicators;
create policy imut_ind_select on public.imut_indicators for select to authenticated using (true);
drop policy if exists imut_ind_write on public.imut_indicators;
create policy imut_ind_write on public.imut_indicators for all to authenticated
  using (public.imut_is_committee()) with check (public.imut_is_committee());

drop policy if exists imut_ver_select on public.imut_indicator_versions;
create policy imut_ver_select on public.imut_indicator_versions for select to authenticated using (true);
drop policy if exists imut_ver_write on public.imut_indicator_versions;
create policy imut_ver_write on public.imut_indicator_versions for all to authenticated
  using (public.imut_is_committee()) with check (public.imut_is_committee());

-- Pengukuran: lihat sesuai unit; buat/ubah oleh yang berhak input; perubahan status hanya via RPC (trigger guard)
drop policy if exists imut_meas_select on public.imut_measurements;
create policy imut_meas_select on public.imut_measurements for select to authenticated
  using (public.imut_can_view_unit(unit_id));
drop policy if exists imut_meas_insert on public.imut_measurements;
create policy imut_meas_insert on public.imut_measurements for insert to authenticated
  with check (public.imut_can_input_unit(unit_id) and status = 'draft'
              and unit_id = (select i.unit_id from public.imut_indicators i where i.id = indicator_id));
drop policy if exists imut_meas_update on public.imut_measurements;
create policy imut_meas_update on public.imut_measurements for update to authenticated
  using (public.imut_can_input_unit(unit_id) and status in ('draft','perlu_revisi'))
  with check (public.imut_can_input_unit(unit_id));
drop policy if exists imut_meas_delete on public.imut_measurements;
create policy imut_meas_delete on public.imut_measurements for delete to authenticated
  using (public.imut_can_input_unit(unit_id) and status = 'draft');

drop policy if exists imut_det_select on public.imut_measurement_details;
create policy imut_det_select on public.imut_measurement_details for select to authenticated
  using (public.imut_can_view_unit(public.imut_measurement_unit(measurement_id)));
drop policy if exists imut_det_insert on public.imut_measurement_details;
create policy imut_det_insert on public.imut_measurement_details for insert to authenticated
  with check (public.imut_can_input_unit(public.imut_measurement_unit(measurement_id)) and public.imut_measurement_editable(measurement_id));
drop policy if exists imut_det_update on public.imut_measurement_details;
create policy imut_det_update on public.imut_measurement_details for update to authenticated
  using (public.imut_can_input_unit(public.imut_measurement_unit(measurement_id)) and public.imut_measurement_editable(measurement_id))
  with check (public.imut_can_input_unit(public.imut_measurement_unit(measurement_id)));
drop policy if exists imut_det_delete on public.imut_measurement_details;
create policy imut_det_delete on public.imut_measurement_details for delete to authenticated
  using (public.imut_can_input_unit(public.imut_measurement_unit(measurement_id)) and public.imut_measurement_editable(measurement_id));

-- Ringkasan bulanan (turunan mesin perhitungan): dibaca sesuai unit; ditulis oleh yang berhak input
drop policy if exists imut_sum_select on public.imut_monthly_summaries;
create policy imut_sum_select on public.imut_monthly_summaries for select to authenticated
  using (public.imut_can_view_unit(unit_id));
drop policy if exists imut_sum_write on public.imut_monthly_summaries;
create policy imut_sum_write on public.imut_monthly_summaries for all to authenticated
  using (public.imut_can_input_unit(unit_id)) with check (public.imut_can_input_unit(unit_id));

-- Riwayat verifikasi: hanya baca (penulisan oleh RPC security definer)
drop policy if exists imut_verif_select on public.imut_verifications;
create policy imut_verif_select on public.imut_verifications for select to authenticated
  using (public.imut_can_view_unit(public.imut_measurement_unit(measurement_id)));

-- Analisis / RTL
drop policy if exists imut_analysis_select on public.imut_analysis;
create policy imut_analysis_select on public.imut_analysis for select to authenticated using (public.imut_can_view_unit(unit_id));
drop policy if exists imut_analysis_write on public.imut_analysis;
create policy imut_analysis_write on public.imut_analysis for all to authenticated
  using (public.imut_can_analyze_unit(unit_id)) with check (public.imut_can_analyze_unit(unit_id));

drop policy if exists imut_fu_select on public.imut_follow_ups;
create policy imut_fu_select on public.imut_follow_ups for select to authenticated using (public.imut_can_view_unit(unit_id));
drop policy if exists imut_fu_write on public.imut_follow_ups;
create policy imut_fu_write on public.imut_follow_ups for all to authenticated
  using (public.imut_can_analyze_unit(unit_id)) with check (public.imut_can_analyze_unit(unit_id));

-- Evaluasi: Komite Mutu & Direksi menulis; semua yang berhak lihat unit membaca
drop policy if exists imut_eval_select on public.imut_evaluations;
create policy imut_eval_select on public.imut_evaluations for select to authenticated using (public.imut_can_view_unit(unit_id));
drop policy if exists imut_eval_write on public.imut_evaluations;
create policy imut_eval_write on public.imut_evaluations for all to authenticated
  using (public.imut_is_committee() or 'direksi' = any(public.imut_global_roles()))
  with check (public.imut_is_committee() or 'direksi' = any(public.imut_global_roles()));

-- Audit trail: hanya admin & Komite Mutu yang membaca; tidak ada policy tulis (diisi trigger)
drop policy if exists imut_audit_select on public.imut_audit_logs;
create policy imut_audit_select on public.imut_audit_logs for select to authenticated using (public.imut_is_committee());

grant select, insert, update, delete on all tables in schema public to authenticated;
revoke insert, update, delete on public.imut_audit_logs from authenticated;
revoke insert, update, delete on public.imut_verifications from authenticated;

commit;
