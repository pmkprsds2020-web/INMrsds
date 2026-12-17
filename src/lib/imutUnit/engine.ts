// ============================================================================
// IMUT Unit — calculation engine (pure functions; tidak mengakses DB/DOM).
//
// Semantik mengikuti rumus workbook "Form Monev Indikator Mutu Unit.xlsx":
//  - proporsi / per-1.000 hari: Σnumerator ÷ Σdenominator × pengali
//  - rata-rata (PM-02): Σ nilai ÷ jumlah objek
//  - hitung kejadian: jumlah kejadian per bulan, dinilai per bulan terhadap target
//  - pertumbuhan: Σ(selisih) ÷ Σ(pembanding) × 100
//  - CRR (KEU-01): pendapatan ÷ biaya × 100 (bulanan & kumulatif YTD)
//  - cakupan mingguan (PD-15): minggu dengan ≥1 update ÷ jumlah minggu × 100
//  - turnover (SU-06): keluar kumulatif ÷ rata-rata pegawai × 100, proyeksi tahunan
//
// Agregasi triwulan/tahunan SELALU menjumlahkan numerator & denominator dulu,
// tidak merata-ratakan persentase bulanan (kecuali tipe yang memang berbasis
// status bulanan: hitung kejadian, turnover).
// ============================================================================

import type {
  AchievementStatus, CalcType, ImutCalcSpec, ImutFieldSpec, MeasurementParams, PeriodResult, TargetOperator,
  WorkflowStatus, YearResult,
} from '@/types/imutUnit';
import { FINAL_WORKFLOW } from '@/types/imutUnit';

export interface EngineIndicator {
  calc: ImutCalcSpec;
  fields: ImutFieldSpec[];
  targetOperator: TargetOperator | null;
  targetValue: number | null;
}

export interface EngineRow {
  /** data mentah sesuai kunci field spesifikasi indikator. */
  data: Record<string, unknown>;
  excluded?: boolean;
}

export interface EngineMonthInput {
  rows: EngineRow[];
  params?: MeasurementParams;
  /** snapshot target saat pengukuran (bila ada); menang atas target indikator. */
  targetOperator?: TargetOperator | null;
  targetValue?: number | null;
}

// ── util angka & waktu ──────────────────────────────────────────────────────
export function toNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).trim().replace(/\s+/g, '').replace(',', '.');
  if (s === '' || s === '-') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function compareTarget(value: number, op: TargetOperator, target: number): boolean {
  const eps = 1e-9;
  switch (op) {
    case '≥': return value >= target - eps;
    case '>': return value > target + eps;
    case '≤': return value <= target + eps;
    case '<': return value < target - eps;
    case '=': return Math.abs(value - target) <= eps;
    default: return false;
  }
}

export function statusFor(value: number | null, op: TargetOperator | null, target: number | null): AchievementStatus {
  if (value === null || Number.isNaN(value)) return 'belum_ada_data';
  if (!op || target === null) return 'target_belum_ditetapkan';
  return compareTarget(value, op, target) ? 'tercapai' : 'tidak_tercapai';
}

/** "HH:MM" / "YYYY-MM-DDTHH:MM" → menit sejak 00:00 (time) atau epoch menit (datetime). */
function parseClock(v: unknown): { minutes: number; hasDate: boolean; dayMinutes: number } | null {
  if (typeof v !== 'string' || !v) return null;
  const dt = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})/.exec(v);
  if (dt) {
    const ms = Date.UTC(+dt[1], +dt[2] - 1, +dt[3], +dt[4], +dt[5]);
    return { minutes: ms / 60000, hasDate: true, dayMinutes: +dt[4] * 60 + +dt[5] };
  }
  const t = /^(\d{1,2}):(\d{2})/.exec(v);
  if (t) return { minutes: +t[1] * 60 + +t[2], hasDate: false, dayMinutes: +t[1] * 60 + +t[2] };
  return null;
}

/** Selisih (menit) antara waktu mulai dan selesai. Jam tanpa tanggal melewati tengah malam → +24 jam.
 *  Kombinasi datetime (mulai) + jam saja (selesai) memakai tanggal mulai (+1 hari bila jam selesai lebih awal). */
export function diffMinutes(start: unknown, end: unknown): number | null {
  const a = parseClock(start); const b = parseClock(end);
  if (!a || !b) return null;
  if (a.hasDate && b.hasDate) return Math.round(b.minutes - a.minutes);
  if (a.hasDate && !b.hasDate) {
    const startDay = a.minutes - a.dayMinutes;
    let endMin = startDay + b.dayMinutes;
    if (endMin < a.minutes) endMin += 1440;
    return Math.round(endMin - a.minutes);
  }
  if (!a.hasDate && b.hasDate) return null;
  let d = b.minutes - a.minutes;
  if (d < 0) d += 1440;
  return Math.round(d);
}

/** Nilai kolom terhitung (durasi, selisih, konstanta, pertumbuhan) untuk satu baris data. */
export function applyComputedFields(fields: ImutFieldSpec[], data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...data };
  for (const f of fields) {
    const c = f.computed;
    if (!c) continue;
    if (c.kind === 'constant') { out[f.key] = c.value; continue; }
    if (c.kind === 'diff') {
      const a = toNum(out[c.minuend]); const b = toNum(out[c.subtrahend]);
      out[f.key] = a !== null && b !== null ? a - b : null; continue;
    }
    if (c.kind === 'growth_pct') {
      const n = toNum(out[c.numerator]); const b = toNum(out[c.base]);
      out[f.key] = n !== null && b !== null && b !== 0 ? (n / b) * 100 : null; continue;
    }
    if (c.kind === 'duration') {
      const mins = diffMinutes(out[c.from], out[c.to]);
      out[f.key] = mins === null ? null : c.unit === 'hours' ? Math.round((mins / 60) * 100) / 100 : mins;
    }
  }
  return out;
}

/** Saran nilai numerator (1/0) dari durasi terhitung + ambang pada label numerator (mis. "<3 jam"). */
export function suggestNumerator(fields: ImutFieldSpec[], data: Record<string, unknown>): { field: string; value: 0 | 1 } | null {
  for (const f of fields) {
    const s = f.computed && f.computed.kind === 'duration' ? f.computed.suggest : undefined;
    if (!s) continue;
    const dur = toNum(data[f.key]);
    if (dur === null) continue;
    const unitMin = f.computed && f.computed.kind === 'duration' && f.computed.unit === 'hours' ? 60 : 1;
    const thresholdMin = s.value * (s.unit === 'hours' ? 60 : s.unit === 'days' ? 1440 : 1);
    const ok = compareTarget(dur * unitMin, s.op as TargetOperator, thresholdMin);
    return { field: s.numeratorField, value: ok ? 1 : 0 };
  }
  return null;
}

// ── numerator/denominator per baris ─────────────────────────────────────────
function fieldOf(ind: EngineIndicator, key?: string) { return key ? ind.fields.find((f) => f.key === key) : undefined; }

export function rowNumbers(ind: EngineIndicator, row: EngineRow): { num: number; den: number } {
  const c = ind.calc;
  const data = applyComputedFields(ind.fields, row.data);
  if (row.excluded) return { num: 0, den: 0 };
  switch (c.type) {
    case 'growth': {
      const base = toNum(data[c.baseField!]); const cur = toNum(data[c.currentField!]);
      return { num: base !== null && cur !== null ? cur - base : 0, den: base ?? 0 };
    }
    case 'proportion_manual_den':
    case 'event_count':
      return { num: toNum(data[c.numeratorField!]) ?? 0, den: 0 };
    default: {
      const nf = c.numeratorField!;
      const num = toNum(data[nf]) ?? 0;
      const df = fieldOf(ind, c.denominatorField);
      let den = toNum(data[c.denominatorField!]);
      if (den === null) den = df && typeof df.default === 'number' ? df.default : (df ? 0 : 1);
      // baris eksklusi (denominator bit = 0) tidak ikut numerator
      if (df && df.type === 'bit' && den === 0) return { num: 0, den: 0 };
      return { num, den };
    }
  }
}

// ── hasil periode ───────────────────────────────────────────────────────────
const emptyResult = (status: AchievementStatus = 'belum_ada_data'): PeriodResult => ({
  numerator: null, denominator: null, value: null, status, hasData: false,
});

function monthStarted(year: number, month: number, today: Date): boolean {
  return new Date(year, month - 1, 1).getTime() <= today.getTime();
}

function pct(n: number, d: number, mult: number): number | null { return d > 0 ? (n / d) * mult : null; }

function combine(statuses: AchievementStatus[]): AchievementStatus {
  if (statuses.includes('tidak_tercapai')) return 'tidak_tercapai';
  if (statuses.includes('tercapai')) return 'tercapai';
  if (statuses.includes('target_belum_ditetapkan')) return 'target_belum_ditetapkan';
  return 'belum_ada_data';
}

function targetOf(ind: EngineIndicator, input?: EngineMonthInput) {
  const op = input && input.targetOperator !== undefined && input.targetOperator !== null ? input.targetOperator : ind.targetOperator;
  const tv = input && input.targetValue !== undefined && input.targetValue !== null ? input.targetValue : ind.targetValue;
  return { op, tv };
}

/** Hasil satu bulan. `input` undefined = belum ada pengukuran (record) untuk bulan itu. */
export function computeMonth(ind: EngineIndicator, input: EngineMonthInput | undefined, year: number, month: number, today: Date = new Date()): PeriodResult {
  if (!input) return emptyResult();
  const c = ind.calc;
  const { op, tv } = targetOf(ind, input);
  const rows = input.rows ?? [];
  const params = input.params ?? {};

  switch (c.type) {
    case 'event_count': {
      if (!monthStarted(year, month, today)) return emptyResult();
      let n = 0; for (const r of rows) n += rowNumbers(ind, r).num;
      return { numerator: n, denominator: null, value: n, status: statusFor(n, op, tv), hasData: true };
    }
    case 'proportion_manual_den': {
      let n = 0; for (const r of rows) n += rowNumbers(ind, r).num;
      const d = toNum(params.manualDenominator);
      const value = d !== null ? pct(n, d, c.multiplier) : null;
      return { numerator: n, denominator: d, value, status: statusFor(value, op, tv), hasData: rows.length > 0 || d !== null };
    }
    case 'ratio_cost': {
      let rev = 0, cost = 0;
      for (const r of rows) {
        const data = r.data;
        const cat = String(data[c.categoryField!] ?? '');
        const amt = toNum(data[c.amountField!]) ?? 0;
        if (cat === c.numeratorCategory) rev += amt; else if (cat === c.denominatorCategory) cost += amt;
      }
      const value = pct(rev, cost, c.multiplier);
      return { numerator: rev, denominator: cost, value, status: statusFor(value, op, tv), hasData: rows.length > 0 };
    }
    case 'weekly_coverage': {
      if (!monthStarted(year, month, today)) return emptyResult();
      const weeks = new Set<number>();
      for (const r of rows) { const w = toNum(r.data[c.weekField!]); if (w !== null && w >= 1 && w <= 5) weeks.add(w); }
      const total = toNum(params.weeks) ?? c.defaultWeeks ?? 4;
      const n = weeks.size;
      const value = total > 0 ? (n / total) * 100 : null;
      return { numerator: n, denominator: total, value, status: statusFor(value, op, tv), hasData: true, extra: { jumlah_update: rows.length } };
    }
    case 'turnover':
      return emptyResult(); // dihitung di tingkat tahun (computeYear)
    default: {
      // proportion | growth | mean
      let n = 0, d = 0;
      for (const r of rows) { const x = rowNumbers(ind, r); n += x.num; d += x.den; }
      const value = pct(n, d, c.multiplier);
      return { numerator: n, denominator: d, value, status: statusFor(value, op, tv), hasData: rows.length > 0 };
    }
  }
}

/** Agregasi beberapa bulan menjadi triwulan / YTD. */
function aggregate(ind: EngineIndicator, monthsRes: PeriodResult[], inputs: (EngineMonthInput | undefined)[]): PeriodResult {
  const c = ind.calc;
  const { op, tv } = targetOf(ind);
  const withData = monthsRes.filter((m) => m.hasData);
  if (withData.length === 0) return emptyResult();

  if (c.type === 'event_count') {
    const evaluated = monthsRes.filter((m) => m.hasData);
    const total = evaluated.reduce((s, m) => s + (m.numerator ?? 0), 0);
    return { numerator: total, denominator: null, value: total, status: combine(evaluated.map((m) => m.status)), hasData: true, extra: { bulan_terpantau: evaluated.length, bulan_tercapai: evaluated.filter((m) => m.status === 'tercapai').length, bulan_tidak_tercapai: evaluated.filter((m) => m.status === 'tidak_tercapai').length } };
  }
  if (c.type === 'weekly_coverage') {
    const ev = monthsRes.filter((m) => m.hasData && (m.denominator ?? 0) > 0);
    const n = ev.reduce((s, m) => s + (m.numerator ?? 0), 0); const d = ev.reduce((s, m) => s + (m.denominator ?? 0), 0);
    const value = pct(n, d, c.multiplier);
    return { numerator: n, denominator: d, value, status: statusFor(value, op, tv), hasData: true };
  }
  const n = monthsRes.reduce((s, m) => s + (m.numerator ?? 0), 0);
  let d = monthsRes.reduce((s, m) => s + (m.denominator ?? 0), 0);
  // manual-den: denominator hanya dijumlah bila terisi
  if (c.type === 'proportion_manual_den' && monthsRes.every((m) => m.denominator === null)) {
    return { numerator: n, denominator: null, value: null, status: 'belum_ada_data', hasData: true };
  }
  const mult = c.type === 'mean' ? 1 : c.multiplier;
  const value = pct(n, d, mult);
  void inputs;
  return { numerator: n, denominator: d, value, status: statusFor(value, op, tv), hasData: true };
}

// ── turnover (SU-06) ────────────────────────────────────────────────────────
interface RosterMonth { awal: number | null; masuk: number | null; keluar: number | null }

function computeTurnover(ind: EngineIndicator, inputs: (EngineMonthInput | undefined)[], year: number, today: Date): { months: PeriodResult[]; ytd: PeriodResult } {
  const { op, tv } = targetOf(ind);
  const roster: RosterMonth[] = inputs.map((inp) => {
    const r = inp?.rows?.[0]?.data;
    return { awal: toNum(r?.awal), masuk: toNum(r?.masuk), keluar: toNum(r?.keluar) };
  });
  const months: PeriodResult[] = [];
  let prevAkhir: number | null = null;
  const awalVals: number[] = []; const akhirVals: number[] = [];
  let cumOut = 0;
  let lastFilled = -1;
  for (let m = 0; m < 12; m++) {
    const r = roster[m];
    const awal: number | null = m === 0 ? r.awal : prevAkhir;
    const hasFlow = r.masuk !== null || r.keluar !== null;
    const akhir: number | null = awal !== null && hasFlow ? awal + (r.masuk ?? 0) - (r.keluar ?? 0) : null;
    cumOut += r.keluar ?? 0;
    if (awal !== null) awalVals.push(awal);
    if (akhir !== null) akhirVals.push(akhir);
    if (akhir === null) { months.push(emptyResult()); prevAkhir = null; continue; }
    const cnt = awalVals.length + akhirVals.length;
    const avg = (awalVals.reduce((s, x) => s + x, 0) + akhirVals.reduce((s, x) => s + x, 0)) / cnt;
    const ytd = avg > 0 ? (cumOut / avg) * 100 : null;
    const proj = ytd !== null ? (ytd / (m + 1)) * 12 : null;
    lastFilled = m;
    months.push({ numerator: cumOut, denominator: avg, value: proj, status: statusFor(proj, op, tv), hasData: true, extra: { turnover_ytd: ytd, pegawai_akhir: akhir, pegawai_awal: awal } });
    prevAkhir = akhir;
  }
  void year; void today;
  const ytd = lastFilled >= 0 ? { ...months[lastFilled] } : emptyResult();
  return { months, ytd };
}

// ── tahun penuh ─────────────────────────────────────────────────────────────
/** Triwulan + YTD dari 12 hasil bulanan (tanpa data baris). Dipakai juga oleh dashboard yang hanya memegang ringkasan bulanan. */
export function yearFromMonths(ind: EngineIndicator, months: PeriodResult[]): { quarters: PeriodResult[]; ytd: PeriodResult } {
  const c = ind.calc;
  if (months.length !== 12) throw new Error('yearFromMonths: butuh 12 hasil bulan.');
  if (c.type === 'turnover') {
    // nilai bulanan sudah berupa proyeksi tahunan dari data kumulatif; triwulan/YTD = bulan terakhir yang terisi
    const lastIn = (slice: PeriodResult[]) => { const f = slice.filter((m) => m.hasData); return f.length ? { ...f[f.length - 1] } : emptyResult(); };
    return { quarters: [0, 1, 2, 3].map((q) => lastIn(months.slice(q * 3, q * 3 + 3))), ytd: lastIn(months) };
  }
  const quarters = [0, 1, 2, 3].map((q) => aggregate(ind, months.slice(q * 3, q * 3 + 3), []));
  let ytd = aggregate(ind, months, []);
  if (c.type === 'ratio_cost') {
    // YTD = kumulatif pendapatan ÷ kumulatif biaya (CRR kumulatif)
    const { op, tv } = targetOf(ind);
    const rev = months.reduce((s, m) => s + (m.numerator ?? 0), 0); const cost = months.reduce((s, m) => s + (m.denominator ?? 0), 0);
    const v = pct(rev, cost, c.multiplier);
    ytd = { numerator: rev, denominator: cost, value: v, status: statusFor(v, op, tv), hasData: months.some((m) => m.hasData) };
  }
  return { quarters, ytd };
}

export function computeYear(ind: EngineIndicator, inputs: (EngineMonthInput | undefined)[], year: number, today: Date = new Date()): YearResult {
  const c = ind.calc;
  if (inputs.length !== 12) throw new Error('computeYear: butuh 12 input bulan (boleh undefined).');

  if (c.type === 'turnover') {
    const { months } = computeTurnover(ind, inputs, year, today);
    return { months, ...yearFromMonths(ind, months) };
  }

  const months = inputs.map((inp, i) => computeMonth(ind, inp, year, i + 1, today));
  const { quarters, ytd } = yearFromMonths(ind, months);

  if (c.type === 'ratio_cost') {
    // kumulatif per bulan sebagai informasi
    let cr = 0, cc = 0;
    months.forEach((m) => { cr += m.numerator ?? 0; cc += m.denominator ?? 0; m.extra = { crr_kumulatif: pct(cr, cc, c.multiplier), pendapatan_kumulatif: cr, biaya_kumulatif: cc }; });
  }

  if (c.type === 'event_count' && c.supplementary?.length) {
    const rowsAll = inputs.flatMap((i) => i?.rows ?? []);
    const extra: Record<string, number | null> = {};
    for (const s of c.supplementary) {
      let cases = 0, days = 0;
      for (const r of rowsAll) {
        days += toNum(r.data[s.denomField]) ?? 0;
        if (String(r.data[s.typeField] ?? '') === s.typeValue) cases += toNum(r.data[c.numeratorField!]) ?? 0;
      }
      extra[s.label] = days > 0 ? (cases / days) * s.multiplier : null;
    }
    ytd.extra = { ...(ytd.extra ?? {}), ...extra };
  }
  return { months, quarters, ytd };
}

// ── status tampilan (memperhitungkan alur persetujuan) ──────────────────────
export type StatusBasis = 'final' | 'semua';

/** Status yang ditampilkan: bila basis = 'final', data yang belum disetujui/dikunci → "Menunggu verifikasi". */
export function displayStatus(result: PeriodResult, workflow: WorkflowStatus | undefined, basis: StatusBasis): AchievementStatus {
  if (!result.hasData || result.status === 'belum_ada_data') return 'belum_ada_data';
  if (result.status === 'target_belum_ditetapkan') return 'target_belum_ditetapkan';
  if (basis === 'final' && !(workflow && FINAL_WORKFLOW.includes(workflow))) return 'menunggu_verifikasi';
  return result.status;
}

/** Status tampilan untuk periode gabungan: final hanya bila SELURUH bulan yang berdata sudah final. */
export function displayStatusAggregate(result: PeriodResult, workflows: (WorkflowStatus | undefined)[], basis: StatusBasis): AchievementStatus {
  const present = workflows.filter((w): w is WorkflowStatus => !!w);
  const allFinal = present.length > 0 && present.every((w) => FINAL_WORKFLOW.includes(w));
  return displayStatus(result, allFinal ? 'disetujui' : present[0] ?? 'draft', basis);
}

// ── format angka ────────────────────────────────────────────────────────────
export function formatValue(v: number | null | undefined, calcType: CalcType, multiplier: number, digits = 2): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '–';
  const s = Number.isInteger(v) ? String(v) : v.toFixed(digits).replace(/\.?0+$/, '');
  if (calcType === 'event_count') return s;
  if (multiplier === 1000) return `${s}‰`;
  if (calcType === 'mean') return `${s}%`;
  return `${s}%`;
}

export function formatTarget(op: TargetOperator | null, value: number | null, calcType: CalcType, multiplier: number, text?: string | null): string {
  if (!op || value === null) return text ? text : 'Belum ditetapkan';
  const suffix = calcType === 'event_count' ? '' : multiplier === 1000 ? '‰' : '%';
  return `${op} ${value}${suffix}`;
}

/** Penentu "Divisi" dari kode indikator (KEU/YM/PM/PD/SU/KP). */
export const DIVISION_ORDER = ['KEU', 'YM', 'PM', 'PD', 'SU', 'KP'];
