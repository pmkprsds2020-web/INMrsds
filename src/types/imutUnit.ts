// ============================================================================
// Modul INDIKATOR MUTU UNIT (IMUT Unit) — tipe & konstanta.
// Sumber kebenaran indikator: workbook "Form Monev Indikator Mutu Unit.xlsx"
// (dibaca oleh scripts/imut-unit/build_spec.py → src/lib/imutUnit/specData.generated.ts).
// Mesin perhitungan: src/lib/imutUnit/engine.ts (pure function, tanpa akses DB).
// ============================================================================

export type TargetOperator = '≥' | '>' | '≤' | '<' | '=';
export const TARGET_OPERATORS: TargetOperator[] = ['≥', '>', '≤', '<', '='];

/** Status capaian hasil perhitungan (bukan status alur persetujuan). */
export type AchievementStatus =
  | 'tercapai'
  | 'tidak_tercapai'
  | 'belum_ada_data'
  | 'menunggu_verifikasi'
  | 'target_belum_ditetapkan';

export const ACHIEVEMENT_LABEL: Record<AchievementStatus, string> = {
  tercapai: 'Tercapai',
  tidak_tercapai: 'Tidak tercapai',
  belum_ada_data: 'Belum ada data',
  menunggu_verifikasi: 'Menunggu verifikasi',
  target_belum_ditetapkan: 'Target belum ditetapkan',
};

/** Warna status konsisten di seluruh modul (Tailwind class + hex untuk grafik/export). */
export const ACHIEVEMENT_STYLE: Record<AchievementStatus, { badge: string; dot: string; hex: string; excel: string }> = {
  tercapai: { badge: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30', dot: 'bg-emerald-500', hex: '#10b981', excel: 'FFC6EFCE' },
  tidak_tercapai: { badge: 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30', dot: 'bg-red-500', hex: '#ef4444', excel: 'FFFFC7CE' },
  belum_ada_data: { badge: 'bg-slate-500/15 text-slate-600 dark:text-slate-400 border-slate-500/30', dot: 'bg-slate-400', hex: '#94a3b8', excel: 'FFEDEDED' },
  menunggu_verifikasi: { badge: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30', dot: 'bg-amber-500', hex: '#f59e0b', excel: 'FFFFEB9C' },
  target_belum_ditetapkan: { badge: 'bg-violet-500/15 text-violet-600 dark:text-violet-400 border-violet-500/30', dot: 'bg-violet-500', hex: '#8b5cf6', excel: 'FFE4DFEC' },
};

// ── Alur persetujuan (bagian 11) ────────────────────────────────────────────
export type WorkflowStatus = 'draft' | 'diajukan' | 'menunggu_verifikasi' | 'perlu_revisi' | 'disetujui' | 'dikunci';
export const WORKFLOW_STATUSES: WorkflowStatus[] = ['draft', 'diajukan', 'menunggu_verifikasi', 'perlu_revisi', 'disetujui', 'dikunci'];
export const WORKFLOW_LABEL: Record<WorkflowStatus, string> = {
  draft: 'Draft',
  diajukan: 'Diajukan',
  menunggu_verifikasi: 'Menunggu verifikasi',
  perlu_revisi: 'Perlu revisi',
  disetujui: 'Disetujui',
  dikunci: 'Dikunci',
};
export const WORKFLOW_STYLE: Record<WorkflowStatus, string> = {
  draft: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30',
  diajukan: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30',
  menunggu_verifikasi: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
  perlu_revisi: 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30',
  disetujui: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  dikunci: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30',
};
export const EDITABLE_WORKFLOW: WorkflowStatus[] = ['draft', 'perlu_revisi'];
export const FINAL_WORKFLOW: WorkflowStatus[] = ['disetujui', 'dikunci'];

export type WorkflowAction =
  | 'submit'          // petugas/PJ mutu: draft|perlu_revisi → diajukan
  | 'pj_check'        // PJ mutu: diajukan → menunggu_verifikasi
  | 'head_verify'     // kepala unit: menunggu_verifikasi → disetujui
  | 'return'          // PJ mutu/kepala unit/komite: → perlu_revisi (wajib catatan)
  | 'committee_return'// komite mutu: disetujui → perlu_revisi (wajib catatan)
  | 'lock'            // komite/admin: disetujui → dikunci
  | 'unlock';         // admin: dikunci → perlu_revisi (wajib alasan)

export const WORKFLOW_ACTION_LABEL: Record<WorkflowAction, string> = {
  submit: 'Ajukan',
  pj_check: 'Periksa & teruskan ke Kepala Unit',
  head_verify: 'Verifikasi & setujui',
  return: 'Kembalikan untuk revisi',
  committee_return: 'Kembalikan (Komite Mutu)',
  lock: 'Kunci sebagai laporan final',
  unlock: 'Buka kunci (alasan wajib)',
};

// ── Peran ───────────────────────────────────────────────────────────────────
/** Peran terikat unit (tabel imut_unit_assignments). */
export type ImutUnitRole = 'petugas' | 'pj_mutu' | 'kepala_unit';
export const IMUT_UNIT_ROLE_LABEL: Record<ImutUnitRole, string> = {
  petugas: 'Petugas Unit (input)',
  pj_mutu: 'PJ Mutu Unit',
  kepala_unit: 'Kepala Unit',
};
/** Peran global (kolom profiles.imut_roles). 'admin' memakai profiles.role. */
export type ImutGlobalRole = 'komite_mutu' | 'direksi';
export const IMUT_GLOBAL_ROLE_LABEL: Record<ImutGlobalRole, string> = {
  komite_mutu: 'Komite Mutu',
  direksi: 'Direksi',
};

export interface ImutAccess {
  isAdmin: boolean;
  isKomite: boolean;
  isDireksi: boolean;
  /** unit id → peran-peran pengguna pada unit itu */
  unitRoles: Record<string, ImutUnitRole[]>;
}
export function emptyAccess(): ImutAccess {
  return { isAdmin: false, isKomite: false, isDireksi: false, unitRoles: {} };
}
export const canViewAllUnits = (a: ImutAccess) => a.isAdmin || a.isKomite || a.isDireksi;
export const canViewUnit = (a: ImutAccess, unitId: string) => canViewAllUnits(a) || (a.unitRoles[unitId]?.length ?? 0) > 0;
export const hasUnitRole = (a: ImutAccess, unitId: string, roles: ImutUnitRole[]) => (a.unitRoles[unitId] ?? []).some((r) => roles.includes(r));
/** Input / koreksi data: admin, atau petugas/PJ mutu pada unit tsb. */
export const canInputUnit = (a: ImutAccess, unitId: string) => a.isAdmin || hasUnitRole(a, unitId, ['petugas', 'pj_mutu', 'kepala_unit']);
export const canAnalyzeUnit = (a: ImutAccess, unitId: string) => a.isAdmin || a.isKomite || hasUnitRole(a, unitId, ['pj_mutu', 'kepala_unit']);

// ── Unit & indikator ────────────────────────────────────────────────────────
export interface ImutUnitSeed {
  code: string; name: string; groupCode: string; groupName: string; sortOrder: number; legacyUnitId: string | null;
}
export interface ImutUnit {
  id: string; code: string; name: string; groupCode: string; groupName: string; sortOrder: number;
  legacyUnitId: string | null; isActive: boolean;
}

export type FieldType = 'date' | 'datetime' | 'time' | 'text' | 'number' | 'select' | 'bit';
export type FieldGroup = 'objek' | 'numerator' | 'denominator' | 'penilaian' | 'keterangan' | 'hasil';

export type FieldComputed =
  | { kind: 'constant'; value: number }
  | { kind: 'diff'; minuend: string; subtrahend: string }
  | { kind: 'growth_pct'; numerator: string; base: string }
  | {
      kind: 'duration'; from: string; to: string; unit: 'minutes' | 'hours';
      suggest?: { op: TargetOperator | '<' | '≤'; value: number; unit: 'minutes' | 'hours' | 'days'; numeratorField: string };
    };

export interface ImutFieldSpec {
  key: string;
  col: string;
  label: string;
  group: FieldGroup;
  type: FieldType;
  options?: string[];
  role?: 'numerator' | 'denominator' | 'date';
  required?: boolean;
  default?: number | string;
  computed?: FieldComputed;
}

export type CalcType =
  | 'proportion'
  | 'proportion_manual_den'
  | 'mean'
  | 'event_count'
  | 'growth'
  | 'ratio_cost'
  | 'weekly_coverage'
  | 'turnover';

export interface ImutCalcSpec {
  type: CalcType;
  multiplier: number;
  unitLabel?: string;
  numeratorField?: string;
  denominatorField?: string;
  dateField?: string | null;
  // growth
  baseField?: string; currentField?: string;
  // ratio_cost
  categoryField?: string; amountField?: string; numeratorCategory?: string; denominatorCategory?: string;
  // weekly_coverage
  weekField?: string; defaultWeeks?: number;
  // turnover
  annualize?: boolean;
  // event_count (KP-15): angka per 1.000 hari per jenis infeksi (informasi pelengkap)
  supplementary?: { label: string; typeValue: string; typeField: string; denomField: string; multiplier: number }[];
}

export interface ImutIndicatorSpec {
  no: number;
  code: string;
  divisionCode: string;
  divisionName: string;
  unitName: string;
  name: string;
  standard: string | null;
  targetText: string | null;
  measureType: string | null;
  calc: ImutCalcSpec;
  targetOperator: TargetOperator | null;
  targetValue: number | null;
  numeratorLabel?: string | null;
  denominatorLabel?: string | null;
  resultLabel?: string | null;
  fields: ImutFieldSpec[];
  needsConfirmation: string[];
  howToFill?: string;
  formulaText?: string;
  dataSource?: string;
  frequencyCollector?: string;
  methodNote?: string;
}

/** Indikator sebagaimana tersimpan di DB (join dengan unit). */
export interface ImutIndicator {
  id: string;
  code: string;
  seqNo: number;
  divisionCode: string;
  divisionName: string;
  unitId: string;
  unitName: string;
  name: string;
  standard: string | null;
  targetText: string | null;
  measureType: string | null;
  calcType: CalcType;
  multiplier: number;
  targetOperator: TargetOperator | null;
  targetValue: number | null;
  numeratorLabel: string | null;
  denominatorLabel: string | null;
  resultLabel: string | null;
  howToFill: string | null;
  formulaText: string | null;
  dataSource: string | null;
  frequencyCollector: string | null;
  methodNote: string | null;
  needsConfirmation: boolean;
  confirmationNote: string | null;
  isActive: boolean;
  version: number;
  calc: ImutCalcSpec;
  fields: ImutFieldSpec[];
}

export interface ImutIndicatorVersion {
  id: string; indicatorId: string; versionNumber: number; effectiveFrom: string; effectiveTo: string | null;
  targetOperator: TargetOperator | null; targetValue: number | null; targetText: string | null;
  changeReason: string | null; changedBy: string | null; createdAt: string;
}

// ── Pengukuran ──────────────────────────────────────────────────────────────
export interface MeasurementParams {
  /** denominator bulanan manual (PM-07, PM-09). */
  manualDenominator?: number | null;
  /** jumlah minggu pada bulan tsb (PD-15; default 4). */
  weeks?: number | null;
}

export interface ImutMeasurement {
  id: string;
  indicatorId: string;
  unitId: string;
  year: number;
  month: number;
  status: WorkflowStatus;
  params: MeasurementParams;
  notes: string | null;
  targetOperator: TargetOperator | null;
  targetValue: number | null;
  createdBy: string | null; createdByName: string | null;
  submittedAt: string | null; pjCheckedAt: string | null; headVerifiedAt: string | null; lockedAt: string | null;
  committeeNote: string | null;
  lastChangeReason: string | null;
  createdAt: string; updatedAt: string;
}

export interface ImutDetailRow {
  id: string;
  measurementId: string;
  rowNo: number;
  obsDate: string | null;
  data: Record<string, unknown>;
  excluded: boolean;
  allowDuplicate: boolean;
  note: string | null;
  evidenceUrl: string | null;
  rowHash: string | null;
  createdBy: string | null; createdAt: string; updatedAt: string;
}

export interface PeriodResult {
  numerator: number | null;
  denominator: number | null;
  value: number | null;
  status: AchievementStatus;
  hasData: boolean;
  extra?: Record<string, number | null>;
}

export interface YearResult {
  months: PeriodResult[];   // panjang 12
  quarters: PeriodResult[]; // panjang 4
  ytd: PeriodResult;
}

export interface MonthlySummary {
  id: string; indicatorId: string; unitId: string; year: number; month: number;
  numerator: number | null; denominator: number | null; value: number | null; hasData: boolean;
  status: AchievementStatus; workflowStatus: WorkflowStatus;
  targetOperator: TargetOperator | null; targetValue: number | null;
  extra: Record<string, number | null>;
  rowCount: number; updatedAt: string;
}

// ── Analisis, RTL, evaluasi, audit ──────────────────────────────────────────
export type PeriodType = 'monthly' | 'quarterly' | 'yearly';
export const PERIOD_TYPE_LABEL: Record<PeriodType, string> = { monthly: 'Bulanan', quarterly: 'Triwulan', yearly: 'Tahunan' };

export interface ImutAnalysis {
  id: string; indicatorId: string; unitId: string; year: number; periodType: PeriodType; periodValue: number;
  achievementAnalysis: string | null; comparisonNote: string | null; problemIdentified: string | null; rootCause: string | null;
  supportingFactors: string | null; inhibitingFactors: string | null; improvementPlan: string | null;
  followUpPic: string | null; followUpDeadline: string | null; followUpEvaluation: string | null;
  committeeNote: string | null;
  createdBy: string | null; createdByName: string | null; createdAt: string; updatedAt: string;
}

export type PdsaStage = 'plan' | 'do' | 'study' | 'act';
export const PDSA_LABEL: Record<PdsaStage, string> = { plan: 'Plan (Rencanakan)', do: 'Do (Laksanakan)', study: 'Study (Pelajari)', act: 'Act (Tindak lanjuti)' };
export type FollowUpStatus = 'belum_mulai' | 'berjalan' | 'selesai' | 'terlambat' | 'dibatalkan';
export const FOLLOWUP_STATUS_LABEL: Record<FollowUpStatus, string> = {
  belum_mulai: 'Belum dimulai', berjalan: 'Berjalan', selesai: 'Selesai', terlambat: 'Terlambat', dibatalkan: 'Dibatalkan',
};

export interface ImutFollowUp {
  id: string; indicatorId: string; unitId: string; year: number; periodType: PeriodType; periodValue: number;
  analysisId: string | null;
  problem: string; rootCause: string | null; improvementPlan: string | null;
  pic: string | null; deadline: string | null;
  status: FollowUpStatus; pdsaStage: PdsaStage;
  planNotes: string | null; doNotes: string | null; studyNotes: string | null; actNotes: string | null;
  evaluationResult: string | null; evidenceUrl: string | null; completedAt: string | null;
  createdBy: string | null; createdByName: string | null; createdAt: string; updatedAt: string;
}

export interface ImutEvaluation {
  id: string; indicatorId: string | null; unitId: string; year: number; periodType: PeriodType; periodValue: number;
  evaluatorId: string | null; evaluatorName: string | null;
  evaluation: string | null; recommendation: string | null;
  createdAt: string; updatedAt: string;
}

export interface ImutAuditLog {
  id: string; entityType: string; entityId: string | null; action: string;
  unitId: string | null; indicatorId: string | null;
  userId: string | null; userName: string | null;
  oldData: unknown; newData: unknown; reason: string | null; createdAt: string;
}

export interface ImutVerificationLog {
  id: string; measurementId: string; action: WorkflowAction; fromStatus: WorkflowStatus | null; toStatus: WorkflowStatus;
  actorId: string | null; actorName: string | null; actorRole: string | null; note: string | null; createdAt: string;
}

export const MONTH_NAMES = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const QUARTER_LABEL = ['Triwulan I', 'Triwulan II', 'Triwulan III', 'Triwulan IV'];

export const HOSPITAL_NAME = 'RS Ali Sibroh Malisi';
