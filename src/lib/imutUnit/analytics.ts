// Analitik IMUT Unit: menyusun matriks capaian per indikator dari ringkasan bulanan (imut_monthly_summaries).
// Agregasi triwulan/tahunan memakai yearFromMonths (jumlah numerator & denominator dulu — bukan rata-rata persentase).

import type { AchievementStatus, ImutIndicator, MonthlySummary, PeriodResult, WorkflowStatus } from '@/types/imutUnit';
import { displayStatus, yearFromMonths, type EngineIndicator, type StatusBasis } from '@/lib/imutUnit/engine';
import { FINAL_WORKFLOW } from '@/types/imutUnit';

export interface IndicatorYear {
  ind: ImutIndicator;
  months: PeriodResult[];
  quarters: PeriodResult[];
  ytd: PeriodResult;
  monthWf: (WorkflowStatus | undefined)[];
  monthStatus: AchievementStatus[];
  quarterStatus: AchievementStatus[];
  ytdStatus: AchievementStatus;
}

const EMPTY: PeriodResult = { numerator: null, denominator: null, value: null, status: 'belum_ada_data', hasData: false };

function toPeriod(s: MonthlySummary): PeriodResult {
  return { numerator: s.numerator, denominator: s.denominator, value: s.value, status: s.status, hasData: s.hasData, extra: s.extra };
}

/** Status periode gabungan: "Menunggu verifikasi" bila ada bulan berdata yang belum final (basis 'final'). */
function aggStatus(res: PeriodResult, wfs: (WorkflowStatus | undefined)[], basis: StatusBasis): AchievementStatus {
  if (!res.hasData || res.status === 'belum_ada_data') return 'belum_ada_data';
  if (res.status === 'target_belum_ditetapkan') return 'target_belum_ditetapkan';
  if (basis === 'final' && wfs.some((w) => !w || !FINAL_WORKFLOW.includes(w))) return 'menunggu_verifikasi';
  return res.status;
}

export function buildIndicatorYears(indicators: ImutIndicator[], summaries: MonthlySummary[], basis: StatusBasis): IndicatorYear[] {
  const byInd = new Map<string, MonthlySummary[]>();
  for (const s of summaries) { const a = byInd.get(s.indicatorId); if (a) a.push(s); else byInd.set(s.indicatorId, [s]); }
  return indicators.map((ind) => {
    const list = byInd.get(ind.id) ?? [];
    const months: PeriodResult[] = Array.from({ length: 12 }, () => ({ ...EMPTY }));
    const monthWf: (WorkflowStatus | undefined)[] = Array(12).fill(undefined);
    for (const s of list) { months[s.month - 1] = toPeriod(s); monthWf[s.month - 1] = s.workflowStatus; }
    const eng: EngineIndicator = { calc: ind.calc, fields: ind.fields, targetOperator: ind.targetOperator, targetValue: ind.targetValue };
    const { quarters, ytd } = yearFromMonths(eng, months);
    const monthStatus = months.map((m, i) => displayStatus(m, monthWf[i], basis));
    const quarterStatus = quarters.map((q, qi) => aggStatus(q, monthWf.slice(qi * 3, qi * 3 + 3).filter((_, k) => months[qi * 3 + k].hasData), basis));
    const ytdStatus = aggStatus(ytd, monthWf.filter((_, k) => months[k].hasData), basis);
    return { ind, months, quarters, ytd, monthWf, monthStatus, quarterStatus, ytdStatus };
  });
}

export type StatusCounts = Record<AchievementStatus, number> & { total: number };
export function countStatuses(statuses: AchievementStatus[]): StatusCounts {
  const c: StatusCounts = { tercapai: 0, tidak_tercapai: 0, belum_ada_data: 0, menunggu_verifikasi: 0, target_belum_ditetapkan: 0, total: statuses.length };
  statuses.forEach((s) => { c[s]++; });
  return c;
}

/** % tercapai dari indikator yang sudah dinilai (tercapai + tidak tercapai). null bila belum ada yang dinilai. */
export function achievedPct(c: StatusCounts): number | null {
  const judged = c.tercapai + c.tidak_tercapai;
  return judged ? (c.tercapai / judged) * 100 : null;
}

/** Skala heatmap dari status (bukan dari nilai), konsisten dengan warna status. */
export const HEAT_COLOR: Record<AchievementStatus, string> = {
  tercapai: '#bbf7d0', tidak_tercapai: '#fecaca', menunggu_verifikasi: '#fde68a', belum_ada_data: '#f1f5f9', target_belum_ditetapkan: '#e0e7ff',
};
