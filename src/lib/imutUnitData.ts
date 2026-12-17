import { supabase } from '@/lib/supabase/client';
import type {
  ImutAccess, ImutUnit, ImutIndicator, ImutIndicatorVersion, ImutMeasurement, ImutDetailRow, MeasurementParams,
  MonthlySummary, ImutAnalysis, ImutFollowUp, ImutEvaluation, ImutAuditLog, ImutVerificationLog,
  ImutUnitRole, TargetOperator, WorkflowAction, WorkflowStatus, AchievementStatus, PeriodType, YearResult,
} from '@/types/imutUnit';
import { emptyAccess } from '@/types/imutUnit';
import { computeYear, type EngineIndicator, type EngineMonthInput } from '@/lib/imutUnit/engine';

// Pola sama dengan customIndicatorData.ts: akses langsung dari client (RLS + RPC di DB yang menegakkan hak akses),
// snake_case <-> camelCase di boundary. Audit trail ditulis trigger DB ke imut_audit_logs.

const T = {
  units: 'imut_unit_master', assignments: 'imut_unit_assignments', indicators: 'imut_indicators', versions: 'imut_indicator_versions',
  measurements: 'imut_measurements', details: 'imut_measurement_details', summaries: 'imut_monthly_summaries',
  verifications: 'imut_verifications', analysis: 'imut_analysis', followUps: 'imut_follow_ups',
  evaluations: 'imut_evaluations', audit: 'imut_audit_logs',
} as const;

type Row = Record<string, any>;

export class ImutError extends Error {
  code?: string;
  constructor(message: string, code?: string) { super(message); this.code = code; }
}

/** Pesan error ramah-pengguna. 42P01/PGRST205 = tabel belum ada (migrasi belum dijalankan). */
function fail(error: { message: string; code?: string } | null | undefined, ctx: string): never {
  const code = error?.code;
  if (code === '42P01' || code === 'PGRST205' || /does not exist|schema cache/i.test(error?.message ?? '')) {
    throw new ImutError('Tabel IMUT Unit belum tersedia. Jalankan supabase/migration_imut_unit.sql lalu supabase/seed_imut_unit.sql di Supabase SQL Editor.', 'not_installed');
  }
  if (code === '23505') throw new ImutError('Data duplikat: baris yang sama sudah ada pada pengukuran ini.', code);
  if (code === '42501' || /row-level security/i.test(error?.message ?? '')) {
    throw new ImutError(`Tidak berhak melakukan aksi ini (${ctx}). ${error?.message ?? ''}`.trim(), '42501');
  }
  throw new ImutError(error?.message ? `${ctx}: ${error.message}` : ctx, code);
}

// ── mapping ────────────────────────────────────────────────────────────────
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

function toUnit(r: Row): ImutUnit {
  return { id: r.id, code: r.code, name: r.name, groupCode: r.group_code, groupName: r.group_name, sortOrder: r.sort_order,
    legacyUnitId: r.legacy_unit_id ?? null, isActive: !!r.is_active };
}

function toIndicator(r: Row, unitName: string): ImutIndicator {
  const spec = (r.spec ?? {}) as Row;
  return {
    id: r.id, code: r.code, seqNo: r.seq_no, divisionCode: r.division_code, divisionName: r.division_name,
    unitId: r.unit_id, unitName, name: r.name, standard: r.standard, targetText: r.target_text, measureType: r.measure_type,
    calcType: r.calc_type, multiplier: Number(r.multiplier), targetOperator: r.target_operator, targetValue: num(r.target_value),
    numeratorLabel: r.numerator_label, denominatorLabel: r.denominator_label, resultLabel: r.result_label,
    howToFill: r.how_to_fill, formulaText: r.formula_text, dataSource: r.data_source, frequencyCollector: r.frequency_collector,
    methodNote: r.method_note, needsConfirmation: !!r.needs_confirmation, confirmationNote: r.confirmation_note,
    isActive: !!r.is_active, version: r.current_version, calc: spec.calc, fields: spec.fields ?? [],
  };
}

function toMeasurement(r: Row): ImutMeasurement {
  return {
    id: r.id, indicatorId: r.indicator_id, unitId: r.unit_id, year: r.year, month: r.month, status: r.status,
    params: (r.params ?? {}) as MeasurementParams, notes: r.notes, targetOperator: r.target_operator, targetValue: num(r.target_value),
    createdBy: r.created_by, createdByName: null, submittedAt: r.submitted_at, pjCheckedAt: r.checked_at,
    headVerifiedAt: r.approved_at, lockedAt: r.locked_at, committeeNote: r.committee_note, lastChangeReason: r.last_change_reason,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function toDetail(r: Row): ImutDetailRow {
  return { id: r.id, measurementId: r.measurement_id, rowNo: r.row_no, obsDate: r.obs_date, data: (r.data ?? {}) as Record<string, unknown>,
    excluded: !!r.excluded, allowDuplicate: !!r.allow_duplicate, note: r.note, evidenceUrl: r.evidence_url, rowHash: r.row_hash,
    createdBy: r.created_by, createdAt: r.created_at, updatedAt: r.updated_at };
}

function toSummary(r: Row): MonthlySummary {
  return { id: r.id, indicatorId: r.indicator_id, unitId: r.unit_id, year: r.year, month: r.month, numerator: num(r.numerator),
    denominator: num(r.denominator), value: num(r.value), hasData: !!r.has_data, status: r.status as AchievementStatus,
    workflowStatus: r.workflow_status as WorkflowStatus, targetOperator: r.target_operator, targetValue: num(r.target_value),
    extra: (r.extra ?? {}) as Record<string, number | null>, rowCount: r.row_count ?? 0, updatedAt: r.computed_at };
}

function toAnalysis(r: Row): ImutAnalysis {
  return { id: r.id, indicatorId: r.indicator_id, unitId: r.unit_id, year: r.year, periodType: r.period_type, periodValue: r.period_value,
    achievementAnalysis: r.achievement_analysis, comparisonNote: r.comparison_note, problemIdentified: r.problem_identified,
    rootCause: r.root_cause, supportingFactors: r.supporting_factors, inhibitingFactors: r.inhibiting_factors,
    improvementPlan: r.improvement_plan, followUpPic: r.follow_up_pic, followUpDeadline: r.follow_up_deadline,
    followUpEvaluation: r.follow_up_evaluation, committeeNote: r.committee_note, createdBy: r.created_by, createdByName: null,
    createdAt: r.created_at, updatedAt: r.updated_at };
}

function toFollowUp(r: Row): ImutFollowUp {
  return { id: r.id, indicatorId: r.indicator_id, unitId: r.unit_id, year: r.year, periodType: r.period_type, periodValue: r.period_value,
    analysisId: r.analysis_id, problem: r.problem, rootCause: r.root_cause, improvementPlan: r.improvement_plan, pic: r.pic, deadline: r.deadline,
    status: r.status, pdsaStage: r.pdsa_stage, planNotes: r.plan_notes, doNotes: r.do_notes, studyNotes: r.study_notes, actNotes: r.act_notes,
    evaluationResult: r.evaluation_result, evidenceUrl: r.evidence_url, completedAt: r.completed_at, createdBy: r.created_by,
    createdByName: null, createdAt: r.created_at, updatedAt: r.updated_at };
}

function toEvaluation(r: Row): ImutEvaluation {
  return { id: r.id, indicatorId: r.indicator_id, unitId: r.unit_id, year: r.year, periodType: r.period_type, periodValue: r.period_value,
    evaluatorId: r.evaluator_id, evaluatorName: null, evaluation: r.evaluation, recommendation: r.recommendation,
    createdAt: r.created_at, updatedAt: r.updated_at };
}

// ── nama pengguna (RPC: RLS profiles hanya mengizinkan admin membaca profil orang lain) ──
export async function fetchUserNames(ids: (string | null | undefined)[]): Promise<Record<string, string>> {
  const uniq = Array.from(new Set(ids.filter((x): x is string => !!x)));
  if (!uniq.length) return {};
  const { data, error } = await supabase.rpc('imut_user_names', { p_ids: uniq });
  if (error) return {};
  const out: Record<string, string> = {};
  (data as Row[] | null)?.forEach((r) => { out[r.id] = r.display_name ?? ''; });
  return out;
}

// ── akses ──────────────────────────────────────────────────────────────────
/** Memuat hak akses IMUT pengguna. Mengembalikan installed=false bila migrasi belum dijalankan. */
export async function loadImutAccess(userId: string, baseRole: string | null): Promise<{ access: ImutAccess; installed: boolean }> {
  const access = emptyAccess();
  access.isAdmin = baseRole === 'admin';
  const probe = await supabase.from(T.units).select('id', { head: true, count: 'exact' });
  if (probe.error) {
    if (probe.error.code === '42P01' || probe.error.code === 'PGRST205' || /does not exist|schema cache/i.test(probe.error.message)) return { access, installed: false };
    fail(probe.error, 'Memuat akses IMUT');
  }
  const prof = await supabase.from('profiles').select('imut_roles').eq('id', userId).maybeSingle();
  const roles = ((prof.data as Row | null)?.imut_roles ?? []) as string[];
  access.isKomite = roles.includes('komite_mutu');
  access.isDireksi = roles.includes('direksi');
  const a = await supabase.from(T.assignments).select('unit_id, role').eq('user_id', userId);
  if (a.error) fail(a.error, 'Memuat penugasan unit');
  (a.data as Row[]).forEach((r) => { (access.unitRoles[r.unit_id] ??= []).push(r.role as ImutUnitRole); });
  return { access, installed: true };
}

// ── master unit ────────────────────────────────────────────────────────────
export async function fetchUnits(): Promise<ImutUnit[]> {
  const { data, error } = await supabase.from(T.units).select('*').order('sort_order');
  if (error) fail(error, 'Memuat master unit');
  return (data as Row[]).map(toUnit);
}

export async function saveUnit(u: Partial<ImutUnit> & { name: string; groupCode: string; groupName: string }): Promise<void> {
  const row = { code: u.code, name: u.name.trim(), group_code: u.groupCode, group_name: u.groupName, sort_order: u.sortOrder ?? 999,
    legacy_unit_id: u.legacyUnitId ?? null, is_active: u.isActive ?? true };
  const q = u.id ? supabase.from(T.units).update(row).eq('id', u.id) : supabase.from(T.units).insert({ ...row, code: row.code ?? `U${Date.now()}` });
  const { error } = await q;
  if (error) fail(error, 'Menyimpan unit');
}

export interface ImutAssignment { id: string; userId: string; unitId: string; role: ImutUnitRole; userName?: string; createdAt: string }
export async function fetchAssignments(unitId?: string): Promise<ImutAssignment[]> {
  let q = supabase.from(T.assignments).select('*').order('created_at');
  if (unitId) q = q.eq('unit_id', unitId);
  const { data, error } = await q;
  if (error) fail(error, 'Memuat penugasan');
  const rows = data as Row[];
  const names = await fetchUserNames(rows.map((r) => r.user_id));
  return rows.map((r) => ({ id: r.id, userId: r.user_id, unitId: r.unit_id, role: r.role, userName: names[r.user_id], createdAt: r.created_at }));
}
export async function addAssignment(userId: string, unitId: string, role: ImutUnitRole): Promise<void> {
  const { data: u } = await supabase.auth.getUser();
  const { error } = await supabase.from(T.assignments).insert({ user_id: userId, unit_id: unitId, role, created_by: u.user?.id ?? null });
  if (error) fail(error, 'Menambah penugasan');
}
export async function removeAssignment(id: string): Promise<void> {
  const { error } = await supabase.from(T.assignments).delete().eq('id', id);
  if (error) fail(error, 'Menghapus penugasan');
}
/** Daftar pengguna (admin saja: RLS profiles). */
export async function fetchSelectableUsers(): Promise<{ id: string; email: string; displayName: string; imutRoles: string[] }[]> {
  const { data, error } = await supabase.from('profiles').select('id, email, display_name, imut_roles').order('display_name');
  if (error) fail(error, 'Memuat pengguna');
  return (data as Row[]).map((r) => ({ id: r.id, email: r.email, displayName: r.display_name || r.email, imutRoles: r.imut_roles ?? [] }));
}
export async function setGlobalRoles(userId: string, roles: ('komite_mutu' | 'direksi')[]): Promise<void> {
  const { error } = await supabase.from('profiles').update({ imut_roles: roles }).eq('id', userId);
  if (error) fail(error, 'Menyimpan peran global');
}

// ── master indikator ───────────────────────────────────────────────────────
export async function fetchIndicators(): Promise<ImutIndicator[]> {
  const [{ data, error }, units] = await Promise.all([
    supabase.from(T.indicators).select('*').order('seq_no'),
    fetchUnits(),
  ]);
  if (error) fail(error, 'Memuat master indikator');
  const unitName = Object.fromEntries(units.map((u) => [u.id, u.name]));
  return (data as Row[]).map((r) => toIndicator(r, unitName[r.unit_id] ?? '-'));
}

export interface IndicatorEdit {
  name?: string; standard?: string | null; targetText?: string | null; targetOperator?: TargetOperator | null; targetValue?: number | null;
  numeratorLabel?: string | null; denominatorLabel?: string | null; howToFill?: string | null; formulaText?: string | null;
  dataSource?: string | null; frequencyCollector?: string | null; methodNote?: string | null; isActive?: boolean;
  needsConfirmation?: boolean; confirmationNote?: string | null; unitId?: string;
}

/** Mengubah definisi/target indikator. Perubahan target/definisi membuat versi baru (riwayat) — data lama tetap memakai snapshot target pengukurannya. */
export async function saveIndicatorEdit(ind: ImutIndicator, patch: IndicatorEdit, reason: string): Promise<void> {
  if (!reason.trim()) throw new ImutError('Alasan perubahan wajib diisi.');
  const row: Row = {};
  const map: Record<string, string> = { name: 'name', standard: 'standard', targetText: 'target_text', targetOperator: 'target_operator', targetValue: 'target_value',
    numeratorLabel: 'numerator_label', denominatorLabel: 'denominator_label', howToFill: 'how_to_fill', formulaText: 'formula_text', dataSource: 'data_source',
    frequencyCollector: 'frequency_collector', methodNote: 'method_note', isActive: 'is_active', needsConfirmation: 'needs_confirmation',
    confirmationNote: 'confirmation_note', unitId: 'unit_id' };
  for (const [k, v] of Object.entries(patch)) if (v !== undefined && map[k]) row[map[k]] = v;
  const versioned = ['targetOperator', 'targetValue', 'targetText', 'name', 'numeratorLabel', 'denominatorLabel', 'unitId'].some((k) => (patch as Row)[k] !== undefined);
  const nextVersion = ind.version + (versioned ? 1 : 0);
  if (versioned) row.current_version = nextVersion;
  const { error } = await supabase.from(T.indicators).update(row).eq('id', ind.id);
  if (error) fail(error, 'Menyimpan indikator');
  if (versioned) {
    const { data: u } = await supabase.auth.getUser();
    const merged = { ...ind, ...patch };
    const { error: e2 } = await supabase.from(T.versions).insert({
      indicator_id: ind.id, version_number: nextVersion, effective_from: new Date().toISOString().slice(0, 10),
      target_operator: merged.targetOperator, target_value: merged.targetValue, target_text: merged.targetText,
      snapshot: { name: merged.name, unit_id: merged.unitId, calc_type: ind.calcType, numerator_label: merged.numeratorLabel, denominator_label: merged.denominatorLabel },
      change_reason: reason, created_by: u.user?.id ?? null,
    });
    if (e2) fail(e2, 'Menyimpan riwayat versi');
  }
}

export async function fetchIndicatorVersions(indicatorId: string): Promise<ImutIndicatorVersion[]> {
  const { data, error } = await supabase.from(T.versions).select('*').eq('indicator_id', indicatorId).order('version_number', { ascending: false });
  if (error) fail(error, 'Memuat versi indikator');
  const rows = data as Row[];
  const names = await fetchUserNames(rows.map((r) => r.created_by));
  return rows.map((r) => ({ id: r.id, indicatorId: r.indicator_id, versionNumber: r.version_number, effectiveFrom: r.effective_from, effectiveTo: null,
    targetOperator: r.target_operator, targetValue: num(r.target_value), targetText: r.target_text, changeReason: r.change_reason,
    changedBy: names[r.created_by] ?? null, createdAt: r.created_at }));
}

// ── pengukuran ─────────────────────────────────────────────────────────────
export async function fetchMeasurements(f: { year: number; unitId?: string; indicatorId?: string; month?: number; status?: WorkflowStatus }): Promise<ImutMeasurement[]> {
  let q = supabase.from(T.measurements).select('*').eq('year', f.year);
  if (f.unitId) q = q.eq('unit_id', f.unitId);
  if (f.indicatorId) q = q.eq('indicator_id', f.indicatorId);
  if (f.month) q = q.eq('month', f.month);
  if (f.status) q = q.eq('status', f.status);
  const { data, error } = await q.order('month');
  if (error) fail(error, 'Memuat pengukuran');
  return (data as Row[]).map(toMeasurement);
}

/** Ambil pengukuran bulan tsb; bila belum ada, buat draft (hanya bila pengguna berhak input). Target disalin sebagai snapshot. */
export async function getOrCreateMeasurement(ind: ImutIndicator, year: number, month: number, create = true): Promise<ImutMeasurement | null> {
  const existing = await supabase.from(T.measurements).select('*').eq('indicator_id', ind.id).eq('year', year).eq('month', month).maybeSingle();
  if (existing.error) fail(existing.error, 'Memuat pengukuran');
  if (existing.data) return toMeasurement(existing.data as Row);
  if (!create) return null;
  const { data, error } = await supabase.from(T.measurements).insert({
    indicator_id: ind.id, unit_id: ind.unitId, year, month, status: 'draft',
    target_operator: ind.targetOperator, target_value: ind.targetValue, version_number: ind.version,
  }).select('*').single();
  if (error) {
    if (error.code === '23505') { // balapan: sudah dibuat pihak lain
      const again = await supabase.from(T.measurements).select('*').eq('indicator_id', ind.id).eq('year', year).eq('month', month).single();
      if (again.error) fail(again.error, 'Memuat pengukuran');
      return toMeasurement(again.data as Row);
    }
    fail(error, 'Membuat pengukuran');
  }
  return toMeasurement(data as Row);
}

export async function fetchDetails(measurementId: string): Promise<ImutDetailRow[]> {
  const { data, error } = await supabase.from(T.details).select('*').eq('measurement_id', measurementId).order('row_no').order('created_at');
  if (error) fail(error, 'Memuat data detail');
  return (data as Row[]).map(toDetail);
}

export interface DetailInput { id?: string; measurementId: string; rowNo?: number; obsDate: string | null; data: Record<string, unknown>; excluded?: boolean; allowDuplicate?: boolean; note?: string | null }

export async function saveDetail(d: DetailInput): Promise<ImutDetailRow> {
  const row = { measurement_id: d.measurementId, row_no: d.rowNo ?? 0, obs_date: d.obsDate, data: d.data, excluded: d.excluded ?? false,
    allow_duplicate: d.allowDuplicate ?? false, note: d.note ?? null };
  const q = d.id ? supabase.from(T.details).update(row).eq('id', d.id).select('*').single() : supabase.from(T.details).insert(row).select('*').single();
  const { data, error } = await q;
  if (error) fail(error, 'Menyimpan data');
  return toDetail(data as Row);
}

export async function deleteDetail(id: string): Promise<void> {
  const { data, error } = await supabase.from(T.details).delete().eq('id', id).select('id');
  if (error) fail(error, 'Menghapus data');
  if (!data?.length) throw new ImutError('Baris tidak dapat dihapus (status data sudah tidak dapat diubah atau Anda tidak berhak).');
}

/** Impor massal baris; mengembalikan jumlah tersimpan dan daftar baris yang ditolak (mis. duplikat). */
export async function insertDetailsBulk(measurementId: string, rows: Omit<DetailInput, 'measurementId'>[]): Promise<{ saved: number; rejected: { index: number; reason: string }[] }> {
  let saved = 0; const rejected: { index: number; reason: string }[] = [];
  for (let i = 0; i < rows.length; i++) {
    try { await saveDetail({ ...rows[i], measurementId, rowNo: rows[i].rowNo ?? i + 1 }); saved++; }
    catch (e) { rejected.push({ index: i, reason: (e as Error).message }); }
  }
  return { saved, rejected };
}

export async function saveMeasurementParams(measurementId: string, params: MeasurementParams, notes?: string | null): Promise<void> {
  const patch: Row = { params };
  if (notes !== undefined) patch.notes = notes;
  const { data, error } = await supabase.from(T.measurements).update(patch).eq('id', measurementId).select('id');
  if (error) fail(error, 'Menyimpan parameter');
  if (!data?.length) throw new ImutError('Parameter tidak dapat disimpan (status data sudah tidak dapat diubah atau Anda tidak berhak).');
}

/** Alur persetujuan — ditegakkan di DB (RPC imut_transition_measurement). */
export async function transitionMeasurement(measurementId: string, action: WorkflowAction, note?: string): Promise<ImutMeasurement> {
  const { data, error } = await supabase.rpc('imut_transition_measurement', { p_measurement: measurementId, p_action: action, p_note: note ?? null });
  if (error) throw new ImutError(error.message, error.code);
  return toMeasurement(data as Row);
}

export async function fetchVerificationLog(measurementId: string): Promise<ImutVerificationLog[]> {
  const { data, error } = await supabase.from(T.verifications).select('*').eq('measurement_id', measurementId).order('created_at');
  if (error) fail(error, 'Memuat riwayat verifikasi');
  const rows = data as Row[];
  const names = await fetchUserNames(rows.map((r) => r.actor_id));
  return rows.map((r) => ({ id: r.id, measurementId: r.measurement_id, action: r.action, fromStatus: r.from_status, toStatus: r.to_status,
    actorId: r.actor_id, actorName: names[r.actor_id] ?? null, actorRole: r.actor_role, note: r.note, createdAt: r.created_at }));
}

// ── ringkasan bulanan (hasil mesin perhitungan) ─────────────────────────────
export async function fetchSummaries(f: { year: number; unitId?: string; indicatorId?: string }): Promise<MonthlySummary[]> {
  let q = supabase.from(T.summaries).select('*').eq('year', f.year);
  if (f.unitId) q = q.eq('unit_id', f.unitId);
  if (f.indicatorId) q = q.eq('indicator_id', f.indicatorId);
  const { data, error } = await q.limit(20000);
  if (error) fail(error, 'Memuat ringkasan capaian');
  return (data as Row[]).map(toSummary);
}

export function toEngineIndicator(ind: ImutIndicator): EngineIndicator {
  return { calc: ind.calc, fields: ind.fields, targetOperator: ind.targetOperator, targetValue: ind.targetValue };
}

/** Hitung ulang seluruh tahun untuk satu indikator dari data detail; persist=true menyimpan ke imut_monthly_summaries (perlu hak input). */
export async function recomputeIndicatorYear(ind: ImutIndicator, year: number, persist = true): Promise<YearResult> {
  const ms = await fetchMeasurements({ year, indicatorId: ind.id });
  const inputs: (EngineMonthInput | undefined)[] = Array(12).fill(undefined);
  const byMonth: Record<number, ImutMeasurement> = {};
  const grouped: Record<string, ImutDetailRow[]> = {};
  if (ms.length) {
    const { data, error } = await supabase.from(T.details).select('*').in('measurement_id', ms.map((m) => m.id)).order('row_no').order('created_at').limit(50000);
    if (error) fail(error, 'Memuat data detail');
    (data as Row[]).forEach((r) => { (grouped[r.measurement_id] ??= []).push(toDetail(r)); });
  }
  for (const m of ms) {
    const rows = grouped[m.id] ?? [];
    byMonth[m.month] = m;
    inputs[m.month - 1] = {
      rows: rows.map((r) => ({ data: { ...r.data, ...(r.obsDate && ind.calc.dateField ? { [ind.calc.dateField]: r.obsDate } : {}) }, excluded: r.excluded })),
      params: m.params, targetOperator: m.targetOperator, targetValue: m.targetValue,
    };
  }
  const result = computeYear(toEngineIndicator(ind), inputs, year, new Date());
  const upserts = ms.map((m) => {
    const r = result.months[m.month - 1];
    return {
      indicator_id: ind.id, unit_id: ind.unitId, measurement_id: m.id, year, month: m.month,
      numerator: r.numerator, denominator: r.denominator, value: r.value, status: r.status, has_data: r.hasData,
      target_operator: m.targetOperator ?? ind.targetOperator, target_value: m.targetValue ?? ind.targetValue,
      row_count: (inputs[m.month - 1]?.rows.length ?? 0), extra: r.extra ?? {}, workflow_status: m.status, computed_at: new Date().toISOString(),
    };
  });
  if (persist && upserts.length) {
    const { error } = await supabase.from(T.summaries).upsert(upserts, { onConflict: 'indicator_id,year,month' });
    if (error) fail(error, 'Menyimpan ringkasan capaian');
  }
  return result;
}

// ── analisis, RTL, evaluasi ────────────────────────────────────────────────
export async function fetchAnalyses(f: { year: number; unitId?: string; indicatorId?: string }): Promise<ImutAnalysis[]> {
  let q = supabase.from(T.analysis).select('*').eq('year', f.year);
  if (f.unitId) q = q.eq('unit_id', f.unitId);
  if (f.indicatorId) q = q.eq('indicator_id', f.indicatorId);
  const { data, error } = await q.order('updated_at', { ascending: false });
  if (error) fail(error, 'Memuat analisis');
  const rows = data as Row[];
  const names = await fetchUserNames(rows.map((r) => r.created_by));
  return rows.map((r) => ({ ...toAnalysis(r), createdByName: names[r.created_by] ?? null }));
}

export type AnalysisInput = Pick<ImutAnalysis, 'indicatorId' | 'unitId' | 'year' | 'periodType' | 'periodValue'> &
  Partial<Omit<ImutAnalysis, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'createdByName'>>;

export async function saveAnalysis(a: AnalysisInput): Promise<ImutAnalysis> {
  const row = { indicator_id: a.indicatorId, unit_id: a.unitId, year: a.year, period_type: a.periodType, period_value: a.periodValue,
    achievement_analysis: a.achievementAnalysis ?? null, comparison_note: a.comparisonNote ?? null, problem_identified: a.problemIdentified ?? null,
    root_cause: a.rootCause ?? null, supporting_factors: a.supportingFactors ?? null, inhibiting_factors: a.inhibitingFactors ?? null,
    improvement_plan: a.improvementPlan ?? null, follow_up_pic: a.followUpPic ?? null, follow_up_deadline: a.followUpDeadline || null,
    follow_up_evaluation: a.followUpEvaluation ?? null, committee_note: a.committeeNote ?? null };
  const { data, error } = await supabase.from(T.analysis).upsert(row, { onConflict: 'indicator_id,year,period_type,period_value' }).select('*').single();
  if (error) fail(error, 'Menyimpan analisis');
  return toAnalysis(data as Row);
}

export async function fetchFollowUps(f: { year?: number; unitId?: string; indicatorId?: string }): Promise<ImutFollowUp[]> {
  let q = supabase.from(T.followUps).select('*');
  if (f.year) q = q.eq('year', f.year);
  if (f.unitId) q = q.eq('unit_id', f.unitId);
  if (f.indicatorId) q = q.eq('indicator_id', f.indicatorId);
  const { data, error } = await q.order('deadline', { ascending: true, nullsFirst: false });
  if (error) fail(error, 'Memuat RTL');
  const rows = data as Row[];
  const names = await fetchUserNames(rows.map((r) => r.created_by));
  const today = new Date().toISOString().slice(0, 10);
  // status "terlambat" ditampilkan otomatis untuk RTL yang lewat batas waktu dan belum selesai/batal
  return rows.map((r) => {
    const fu = { ...toFollowUp(r), createdByName: names[r.created_by] ?? null };
    if (fu.deadline && fu.deadline < today && (fu.status === 'belum_mulai' || fu.status === 'berjalan')) fu.status = 'terlambat';
    return fu;
  });
}

export type FollowUpInput = Pick<ImutFollowUp, 'indicatorId' | 'unitId' | 'year' | 'problem'> & Partial<Omit<ImutFollowUp, 'createdAt' | 'updatedAt' | 'createdBy' | 'createdByName'>>;

export async function saveFollowUp(f: FollowUpInput): Promise<void> {
  const status = f.status === 'terlambat' ? 'berjalan' : (f.status ?? 'belum_mulai'); // 'terlambat' hanya tampilan
  const row = { indicator_id: f.indicatorId, unit_id: f.unitId, year: f.year, period_type: f.periodType ?? 'monthly', period_value: f.periodValue ?? 0,
    analysis_id: f.analysisId ?? null, problem: f.problem, root_cause: f.rootCause ?? null, improvement_plan: f.improvementPlan ?? null,
    pic: f.pic ?? null, deadline: f.deadline || null, status, pdsa_stage: f.pdsaStage ?? 'plan', plan_notes: f.planNotes ?? null,
    do_notes: f.doNotes ?? null, study_notes: f.studyNotes ?? null, act_notes: f.actNotes ?? null, evaluation_result: f.evaluationResult ?? null,
    evidence_url: f.evidenceUrl ?? null, completed_at: status === 'selesai' ? (f.completedAt ?? new Date().toISOString()) : null };
  const q = f.id ? supabase.from(T.followUps).update(row).eq('id', f.id) : supabase.from(T.followUps).insert(row);
  const { error } = await q;
  if (error) fail(error, 'Menyimpan RTL');
}

export async function deleteFollowUp(id: string): Promise<void> {
  const { data, error } = await supabase.from(T.followUps).delete().eq('id', id).select('id');
  if (error) fail(error, 'Menghapus RTL');
  if (!data?.length) throw new ImutError('RTL tidak dapat dihapus (tidak berhak).');
}

export async function fetchEvaluations(f: { year: number; unitId?: string }): Promise<ImutEvaluation[]> {
  let q = supabase.from(T.evaluations).select('*').eq('year', f.year);
  if (f.unitId) q = q.eq('unit_id', f.unitId);
  const { data, error } = await q.order('created_at', { ascending: false });
  if (error) fail(error, 'Memuat evaluasi');
  const rows = data as Row[];
  const names = await fetchUserNames(rows.map((r) => r.evaluator_id));
  return rows.map((r) => ({ ...toEvaluation(r), evaluatorName: names[r.evaluator_id] ?? null }));
}

export async function saveEvaluation(e: Pick<ImutEvaluation, 'unitId' | 'year' | 'periodType' | 'periodValue'> & Partial<ImutEvaluation>): Promise<void> {
  const row = { indicator_id: e.indicatorId ?? null, unit_id: e.unitId, year: e.year, period_type: e.periodType, period_value: e.periodValue,
    evaluation: e.evaluation ?? null, recommendation: e.recommendation ?? null };
  const q = e.id ? supabase.from(T.evaluations).update(row).eq('id', e.id) : supabase.from(T.evaluations).insert(row);
  const { error } = await q;
  if (error) fail(error, 'Menyimpan evaluasi');
}

// ── audit trail ────────────────────────────────────────────────────────────
export interface AuditFilter { table?: string; action?: string; actorId?: string; from?: string; to?: string; limit?: number }
export async function fetchAuditLogs(f: AuditFilter = {}): Promise<ImutAuditLog[]> {
  let q = supabase.from(T.audit).select('*').order('created_at', { ascending: false }).limit(f.limit ?? 300);
  if (f.table) q = q.eq('table_name', f.table);
  if (f.action) q = q.eq('action', f.action);
  if (f.actorId) q = q.eq('actor_id', f.actorId);
  if (f.from) q = q.gte('created_at', f.from);
  if (f.to) q = q.lte('created_at', f.to + 'T23:59:59');
  const { data, error } = await q;
  if (error) fail(error, 'Memuat audit trail');
  const rows = data as Row[];
  const names = await fetchUserNames(rows.map((r) => r.actor_id));
  return rows.map((r) => {
    const body = (r.new_data ?? r.old_data ?? {}) as Row;
    return { id: r.id, entityType: r.table_name, entityId: r.record_id, action: r.action, unitId: body.unit_id ?? null, indicatorId: body.indicator_id ?? null,
      userId: r.actor_id, userName: names[r.actor_id] ?? null, oldData: r.old_data, newData: r.new_data, reason: body.last_change_reason ?? body.change_reason ?? null, createdAt: r.created_at };
  });
}

export type { PeriodType };
