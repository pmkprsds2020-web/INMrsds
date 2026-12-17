'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Loader2, ListChecks } from 'lucide-react';
import { toastError, toastSuccess } from '@/lib/toast-helpers';
import { canAnalyzeUnit, MONTH_NAMES, QUARTER_LABEL, PERIOD_TYPE_LABEL, type ImutAnalysis, type ImutEvaluation, type PeriodType } from '@/types/imutUnit';
import { fetchAnalyses, fetchEvaluations, saveAnalysis, saveEvaluation, saveFollowUp } from '@/lib/imutUnitData';
import { formatTarget, formatValue } from '@/lib/imutUnit/engine';
import { useImut } from './ImutContext';
import { useImutYear } from './useImutYear';
import { AchievementBadge, EmptyBlock, ErrorBlock, LoadingBlock, PageHeader, YearSelect } from './imutUi';

const SEL = 'h-9 rounded-md border bg-background px-2 text-sm';
type Draft = Omit<ImutAnalysis, 'id' | 'indicatorId' | 'unitId' | 'year' | 'periodType' | 'periodValue' | 'createdBy' | 'createdByName' | 'createdAt' | 'updatedAt'>;
const EMPTY: Draft = { achievementAnalysis: '', comparisonNote: '', problemIdentified: '', rootCause: '', supportingFactors: '', inhibitingFactors: '', improvementPlan: '', followUpPic: '', followUpDeadline: '', followUpEvaluation: '', committeeNote: '' };

const FIELDS: { key: keyof Draft; label: string; hint: string; rows?: number }[] = [
  { key: 'achievementAnalysis', label: '1. Analisis capaian', hint: 'Jelaskan capaian pada periode ini dan maknanya.', rows: 3 },
  { key: 'comparisonNote', label: '2. Perbandingan', hint: 'Dengan target dan periode sebelumnya.', rows: 2 },
  { key: 'problemIdentified', label: '3. Masalah yang teridentifikasi', hint: 'Kesenjangan atau penyimpangan yang ditemukan.', rows: 3 },
  { key: 'rootCause', label: '4. Akar penyebab', hint: 'Mis. hasil 5-Why / fishbone.', rows: 3 },
  { key: 'supportingFactors', label: '5. Faktor pendukung', hint: '', rows: 2 }, { key: 'inhibitingFactors', label: '6. Faktor penghambat', hint: '', rows: 2 },
  { key: 'improvementPlan', label: '7. Rencana perbaikan', hint: 'Tindakan yang akan dilakukan.', rows: 3 },
];

export function ImutAnalysisEval() {
  const { access, visibleUnits, year, onNavigate } = useImut();
  const { years, loading, error } = useImutYear('final');
  const [unitId, setUnitId] = useState(''); const [indId, setIndId] = useState('');
  const [ptype, setPtype] = useState<PeriodType>('monthly'); const [pval, setPval] = useState(new Date().getMonth() + 1);
  const [analyses, setAnalyses] = useState<ImutAnalysis[]>([]); const [evals, setEvals] = useState<ImutEvaluation[]>([]);
  const [draft, setDraft] = useState<Draft>(EMPTY); const [saving, setSaving] = useState(false); const [loadErr, setLoadErr] = useState<string | null>(null);
  const [evalText, setEvalText] = useState({ evaluation: '', recommendation: '' });

  useEffect(() => { if (!unitId && visibleUnits.length) setUnitId(visibleUnits[0].id); }, [visibleUnits, unitId]);
  const unitYears = useMemo(() => years.filter((y) => y.ind.unitId === unitId), [years, unitId]);
  useEffect(() => { if (!unitYears.find((y) => y.ind.id === indId)) setIndId(unitYears[0]?.ind.id ?? ''); }, [unitYears, indId]);
  const cur = unitYears.find((y) => y.ind.id === indId) ?? null;
  const periodValue = ptype === 'yearly' ? 0 : ptype === 'quarterly' ? Math.min(pval, 4) : pval;

  const canWrite = !!unitId && canAnalyzeUnit(access, unitId);
  const canEvaluate = access.isAdmin || access.isKomite || access.isDireksi;

  const reloadAnalyses = useCallback(async () => {
    if (!unitId) return;
    try { setLoadErr(null); const [a, e] = await Promise.all([fetchAnalyses({ year, unitId }), fetchEvaluations({ year, unitId })]); setAnalyses(a); setEvals(e); }
    catch (e) { setLoadErr((e as Error).message); }
  }, [unitId, year]);
  useEffect(() => { void reloadAnalyses(); }, [reloadAnalyses]);

  const existing = analyses.find((a) => a.indicatorId === indId && a.periodType === ptype && a.periodValue === periodValue) ?? null;
  useEffect(() => {
    setDraft(existing ? { achievementAnalysis: existing.achievementAnalysis ?? '', comparisonNote: existing.comparisonNote ?? '', problemIdentified: existing.problemIdentified ?? '', rootCause: existing.rootCause ?? '',
      supportingFactors: existing.supportingFactors ?? '', inhibitingFactors: existing.inhibitingFactors ?? '', improvementPlan: existing.improvementPlan ?? '', followUpPic: existing.followUpPic ?? '',
      followUpDeadline: existing.followUpDeadline ?? '', followUpEvaluation: existing.followUpEvaluation ?? '', committeeNote: existing.committeeNote ?? '' } : EMPTY);
  }, [existing?.id, indId, ptype, periodValue]);

  const res = cur ? (ptype === 'yearly' ? cur.ytd : ptype === 'quarterly' ? cur.quarters[periodValue - 1] : cur.months[periodValue - 1]) : null;
  const status = cur ? (ptype === 'yearly' ? cur.ytdStatus : ptype === 'quarterly' ? cur.quarterStatus[periodValue - 1] : cur.monthStatus[periodValue - 1]) : 'belum_ada_data';
  const prevRes = cur && ptype === 'monthly' && periodValue > 1 ? cur.months[periodValue - 2] : cur && ptype === 'quarterly' && periodValue > 1 ? cur.quarters[periodValue - 2] : null;
  const periodLabel = ptype === 'yearly' ? `Tahun ${year}` : ptype === 'quarterly' ? `${QUARTER_LABEL[periodValue - 1]} ${year}` : `${MONTH_NAMES[periodValue - 1]} ${year}`;

  async function save() {
    if (!cur) return;
    setSaving(true);
    try { await saveAnalysis({ indicatorId: cur.ind.id, unitId: cur.ind.unitId, year, periodType: ptype, periodValue, ...draft }); toastSuccess('Analisis disimpan'); await reloadAnalyses(); }
    catch (e) { toastError((e as Error).message); } finally { setSaving(false); }
  }
  async function toRtl() {
    if (!cur) return;
    if (!draft.problemIdentified?.trim()) { toastError('Isi “Masalah yang teridentifikasi” sebelum membuat RTL.'); return; }
    try {
      await saveFollowUp({ indicatorId: cur.ind.id, unitId: cur.ind.unitId, year, periodType: ptype, periodValue, analysisId: existing?.id ?? null, problem: draft.problemIdentified!, rootCause: draft.rootCause, improvementPlan: draft.improvementPlan,
        pic: draft.followUpPic, deadline: draft.followUpDeadline || null, status: 'belum_mulai', pdsaStage: 'plan' });
      toastSuccess('RTL dibuat'); onNavigate('imut-rtl');
    } catch (e) { toastError((e as Error).message); }
  }
  async function addEval() {
    if (!evalText.evaluation.trim()) return;
    try { await saveEvaluation({ unitId, indicatorId: indId || null, year, periodType: ptype, periodValue, evaluation: evalText.evaluation, recommendation: evalText.recommendation }); setEvalText({ evaluation: '', recommendation: '' }); toastSuccess('Evaluasi disimpan'); await reloadAnalyses(); }
    catch (e) { toastError((e as Error).message); }
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Analisis dan Evaluasi" description="Analisis capaian per indikator dan periode, lengkap dengan akar penyebab dan rencana perbaikan. Komite Mutu/Direksi memberikan evaluasi." actions={<YearSelect />} />
      <Card><CardContent className="flex flex-wrap gap-3 p-4">
        <select aria-label="Unit" className={SEL} value={unitId} onChange={(e) => setUnitId(e.target.value)}>{visibleUnits.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        <select aria-label="Indikator" className={`${SEL} max-w-xl`} value={indId} onChange={(e) => setIndId(e.target.value)}>{unitYears.map((y) => <option key={y.ind.id} value={y.ind.id}>{y.ind.code} — {y.ind.name}</option>)}</select>
        <select aria-label="Jenis periode" className={SEL} value={ptype} onChange={(e) => { const t = e.target.value as PeriodType; setPtype(t); setPval(t === 'quarterly' ? 1 : new Date().getMonth() + 1); }}>{(Object.keys(PERIOD_TYPE_LABEL) as PeriodType[]).map((t) => <option key={t} value={t}>{PERIOD_TYPE_LABEL[t]}</option>)}</select>
        {ptype === 'monthly' && <select aria-label="Bulan" className={SEL} value={pval} onChange={(e) => setPval(Number(e.target.value))}>{MONTH_NAMES.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select>}
        {ptype === 'quarterly' && <select aria-label="Triwulan" className={SEL} value={pval} onChange={(e) => setPval(Number(e.target.value))}>{QUARTER_LABEL.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select>}
      </CardContent></Card>
      {(error || loadErr) && <ErrorBlock message={(error || loadErr)!} />}
      {loading ? <LoadingBlock /> : !cur ? <EmptyBlock>Pilih unit yang memiliki indikator.</EmptyBlock> : (
        <>
          <Card><CardContent className="grid gap-3 p-4 sm:grid-cols-5">
            <div className="sm:col-span-2"><p className="text-xs text-muted-foreground">{cur.ind.code}</p><p className="text-sm font-medium">{cur.ind.name}</p></div>
            <div><p className="text-xs text-muted-foreground">Capaian {periodLabel}</p><p className="text-lg font-semibold">{formatValue(res?.value, cur.ind.calcType, cur.ind.multiplier)}</p></div>
            <div><p className="text-xs text-muted-foreground">Target</p><p className="text-lg font-semibold">{formatTarget(cur.ind.targetOperator, cur.ind.targetValue, cur.ind.calcType, cur.ind.multiplier, cur.ind.targetText)}</p></div>
            <div><p className="text-xs text-muted-foreground">Status</p><AchievementBadge status={status} />{prevRes?.hasData && <p className="mt-1 text-[11px] text-muted-foreground">Periode sebelumnya: {formatValue(prevRes.value, cur.ind.calcType, cur.ind.multiplier)}</p>}</div>
          </CardContent></Card>

          <Card><CardHeader className="pb-2"><CardTitle className="text-base">Analisis {periodLabel}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {!canWrite && <p className="rounded-md bg-muted p-3 text-xs text-muted-foreground">Anda dapat melihat analisis ini. Penyusunan analisis oleh PJ Mutu / Kepala Unit / Komite Mutu.</p>}
              {FIELDS.map((f) => (
                <div key={f.key}><Label className="mb-1 block text-xs">{f.label}</Label>
                  <Textarea rows={f.rows ?? 2} disabled={!canWrite} placeholder={f.hint} value={(draft[f.key] as string) ?? ''} onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))} /></div>))}
              <div className="grid gap-3 sm:grid-cols-2">
                <div><Label className="mb-1 block text-xs">8. PIC tindak lanjut</Label><Input className="h-9" disabled={!canWrite} value={draft.followUpPic ?? ''} onChange={(e) => setDraft((d) => ({ ...d, followUpPic: e.target.value }))} /></div>
                <div><Label className="mb-1 block text-xs">9. Batas waktu</Label><Input type="date" className="h-9" disabled={!canWrite} value={draft.followUpDeadline ?? ''} onChange={(e) => setDraft((d) => ({ ...d, followUpDeadline: e.target.value }))} /></div>
              </div>
              <div><Label className="mb-1 block text-xs">10. Evaluasi tindak lanjut</Label><Textarea rows={2} disabled={!canWrite} value={draft.followUpEvaluation ?? ''} onChange={(e) => setDraft((d) => ({ ...d, followUpEvaluation: e.target.value }))} /></div>
              {(access.isAdmin || access.isKomite) && <div><Label className="mb-1 block text-xs">Catatan Komite Mutu</Label><Textarea rows={2} value={draft.committeeNote ?? ''} onChange={(e) => setDraft((d) => ({ ...d, committeeNote: e.target.value }))} /></div>}
              {canWrite && <div className="flex flex-wrap gap-2"><Button onClick={save} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Simpan analisis</Button>
                <Button variant="outline" onClick={toRtl}><ListChecks className="mr-1 h-4 w-4" />Buat Rencana Tindak Lanjut</Button></div>}
              {existing && <p className="text-[11px] text-muted-foreground">Terakhir diperbarui {new Date(existing.updatedAt).toLocaleString('id-ID')}{existing.createdByName ? ` · ${existing.createdByName}` : ''}</p>}
            </CardContent></Card>

          <Card><CardHeader className="pb-2"><CardTitle className="text-base">Evaluasi Komite Mutu / Direksi</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {evals.filter((e) => e.periodType === ptype && e.periodValue === periodValue && (!e.indicatorId || e.indicatorId === indId)).map((e) => (
                <div key={e.id} className="rounded-md border p-3 text-sm"><p>{e.evaluation}</p>{e.recommendation && <p className="mt-1 text-muted-foreground"><b>Rekomendasi:</b> {e.recommendation}</p>}
                  <p className="mt-1 text-[11px] text-muted-foreground">{e.evaluatorName ?? 'Evaluator'} · {new Date(e.createdAt).toLocaleString('id-ID')}</p></div>))}
              {canEvaluate && (<div className="space-y-2"><Textarea rows={2} placeholder="Evaluasi…" value={evalText.evaluation} onChange={(e) => setEvalText((t) => ({ ...t, evaluation: e.target.value }))} />
                <Textarea rows={2} placeholder="Rekomendasi (opsional)" value={evalText.recommendation} onChange={(e) => setEvalText((t) => ({ ...t, recommendation: e.target.value }))} />
                <Button size="sm" onClick={addEval} disabled={!evalText.evaluation.trim()}>Simpan evaluasi</Button></div>)}
            </CardContent></Card>
        </>
      )}
    </div>
  );
}
