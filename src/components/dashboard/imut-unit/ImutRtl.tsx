'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { toastError, toastSuccess } from '@/lib/toast-helpers';
import { canAnalyzeUnit, FOLLOWUP_STATUS_LABEL, PDSA_LABEL, type FollowUpStatus, type ImutFollowUp, type PdsaStage } from '@/types/imutUnit';
import { deleteFollowUp, fetchFollowUps, saveFollowUp } from '@/lib/imutUnitData';
import { useImut } from './ImutContext';
import { EmptyBlock, ErrorBlock, LoadingBlock, PageHeader, YearSelect } from './imutUi';

const SEL = 'h-9 rounded-md border bg-background px-2 text-sm';
const STATUS_STYLE: Record<FollowUpStatus, string> = {
  belum_mulai: 'bg-slate-100 text-slate-700', berjalan: 'bg-sky-100 text-sky-800', selesai: 'bg-emerald-100 text-emerald-800', terlambat: 'bg-red-100 text-red-800', dibatalkan: 'bg-zinc-200 text-zinc-600',
};
const STAGES: PdsaStage[] = ['plan', 'do', 'study', 'act'];

function FollowUpDialog({ fu, unitId, onClose, onSaved }: { fu: Partial<ImutFollowUp>; unitId: string; onClose: () => void; onSaved: () => void }) {
  const { indicators, year } = useImut();
  const unitInds = indicators.filter((i) => i.unitId === (fu.unitId ?? unitId));
  const [f, setF] = useState<Partial<ImutFollowUp>>({ indicatorId: fu.indicatorId ?? unitInds[0]?.id, unitId: fu.unitId ?? unitId, year: fu.year ?? year, periodType: fu.periodType ?? 'monthly', periodValue: fu.periodValue ?? 0, status: 'belum_mulai', pdsaStage: 'plan', ...fu });
  const [saving, setSaving] = useState(false);
  const set = (k: keyof ImutFollowUp, v: unknown) => setF((p) => ({ ...p, [k]: v }));
  async function save() {
    if (!f.problem?.trim()) { toastError('Masalah wajib diisi.'); return; }
    if (!f.indicatorId) { toastError('Pilih indikator.'); return; }
    if (f.status === 'selesai' && !f.evaluationResult?.trim()) { toastError('Isi hasil evaluasi sebelum menandai selesai.'); return; }
    setSaving(true);
    try { await saveFollowUp({ ...(f as ImutFollowUp), indicatorId: f.indicatorId, unitId: f.unitId!, year: f.year!, problem: f.problem }); toastSuccess('RTL tersimpan'); onSaved(); }
    catch (e) { toastError((e as Error).message); } finally { setSaving(false); }
  }
  const area = (label: string, k: keyof ImutFollowUp, rows = 2) => <div><Label className="mb-1 block text-xs">{label}</Label><Textarea rows={rows} value={(f[k] as string) ?? ''} onChange={(e) => set(k, e.target.value)} /></div>;
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{f.id ? 'Ubah' : 'Tambah'} Rencana Tindak Lanjut</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Label className="mb-1 block text-xs">Indikator</Label>
            <select className={`${SEL} w-full`} value={f.indicatorId} onChange={(e) => set('indicatorId', e.target.value)}>{unitInds.map((i) => <option key={i.id} value={i.id}>{i.code} — {i.name}</option>)}</select></div>
          <div className="sm:col-span-2">{area('Masalah', 'problem')}</div>{area('Akar penyebab', 'rootCause')}{area('Rencana perbaikan', 'improvementPlan')}
          <div><Label className="mb-1 block text-xs">PIC</Label><Input className="h-9" value={f.pic ?? ''} onChange={(e) => set('pic', e.target.value)} /></div>
          <div><Label className="mb-1 block text-xs">Batas waktu</Label><Input type="date" className="h-9" value={f.deadline ?? ''} onChange={(e) => set('deadline', e.target.value)} /></div>
          <div><Label className="mb-1 block text-xs">Status</Label><select className={`${SEL} w-full`} value={f.status === 'terlambat' ? 'berjalan' : f.status} onChange={(e) => set('status', e.target.value)}>
            {(['belum_mulai', 'berjalan', 'selesai', 'dibatalkan'] as FollowUpStatus[]).map((s) => <option key={s} value={s}>{FOLLOWUP_STATUS_LABEL[s]}</option>)}</select></div>
          <div><Label className="mb-1 block text-xs">Tahap PDSA</Label><select className={`${SEL} w-full`} value={f.pdsaStage} onChange={(e) => set('pdsaStage', e.target.value)}>{STAGES.map((s) => <option key={s} value={s}>{PDSA_LABEL[s]}</option>)}</select></div>
          {area('Plan — rencana & prediksi', 'planNotes')}{area('Do — pelaksanaan', 'doNotes')}{area('Study — hasil & pembelajaran', 'studyNotes')}{area('Act — standarisasi / siklus berikutnya', 'actNotes')}
          <div className="sm:col-span-2">{area('Hasil evaluasi (wajib bila selesai)', 'evaluationResult')}</div>
          <div className="sm:col-span-2"><Label className="mb-1 block text-xs">Tautan bukti (opsional)</Label><Input className="h-9" value={f.evidenceUrl ?? ''} onChange={(e) => set('evidenceUrl', e.target.value)} /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose} disabled={saving}>Batal</Button><Button onClick={save} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Simpan</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ImutRtl() {
  const { access, visibleUnits, indicators, units, year } = useImut();
  const [unitId, setUnitId] = useState(''); const [status, setStatus] = useState('');
  const [rows, setRows] = useState<ImutFollowUp[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState<Partial<ImutFollowUp> | null>(null);
  const unitName = useMemo(() => new Map(units.map((u) => [u.id, u.name])), [units]);
  const indMap = useMemo(() => new Map(indicators.map((i) => [i.id, i])), [indicators]);
  useEffect(() => { if (!unitId && visibleUnits.length === 1) setUnitId(visibleUnits[0].id); }, [visibleUnits, unitId]);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try { setRows(await fetchFollowUps({ year, unitId: unitId || undefined })); } catch (e) { setError((e as Error).message); } finally { setLoading(false); }
  }, [year, unitId]);
  useEffect(() => { void load(); }, [load]);

  const shown = rows.filter((r) => !status || r.status === status);
  const count = (s: FollowUpStatus) => rows.filter((r) => r.status === s).length;
  const writableUnit = unitId || visibleUnits.find((u) => canAnalyzeUnit(access, u.id))?.id || '';
  async function remove(r: ImutFollowUp) { if (!window.confirm('Hapus RTL ini?')) return; try { await deleteFollowUp(r.id); toastSuccess('RTL dihapus'); await load(); } catch (e) { toastError((e as Error).message); } }

  return (
    <div className="space-y-5">
      <PageHeader title="Rencana Tindak Lanjut (RTL)" description="Rencana perbaikan dari hasil analisis, dikelola dengan siklus PDSA. RTL yang melewati batas waktu otomatis tampil sebagai Terlambat."
        actions={<><YearSelect />{writableUnit && canAnalyzeUnit(access, writableUnit) && <Button size="sm" onClick={() => setEdit({ unitId: writableUnit })}><Plus className="mr-1 h-4 w-4" />Tambah RTL</Button>}</>} />
      <Card><CardContent className="flex flex-wrap gap-3 p-4">
        <select aria-label="Unit" className={SEL} value={unitId} onChange={(e) => setUnitId(e.target.value)}><option value="">Semua unit</option>{visibleUnits.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        <select aria-label="Status" className={SEL} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Semua status</option>{(Object.keys(FOLLOWUP_STATUS_LABEL) as FollowUpStatus[]).map((s) => <option key={s} value={s}>{FOLLOWUP_STATUS_LABEL[s]} ({count(s)})</option>)}</select>
      </CardContent></Card>
      {error && <ErrorBlock message={error} />}
      {loading ? <LoadingBlock /> : shown.length === 0 ? <EmptyBlock>Belum ada RTL.</EmptyBlock> : (
        <div className="grid gap-3 lg:grid-cols-2">{shown.map((r) => {
          const ind = indMap.get(r.indicatorId);
          return (
            <Card key={r.id}><CardContent className="space-y-2 p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium">{ind?.code} · {unitName.get(r.unitId)}</p>
                <div className="flex items-center gap-1"><Badge className={`${STATUS_STYLE[r.status]} hover:${STATUS_STYLE[r.status]}`}>{FOLLOWUP_STATUS_LABEL[r.status]}</Badge><Badge variant="outline">{PDSA_LABEL[r.pdsaStage].split(' ')[0]}</Badge></div></div>
              <p className="text-xs text-muted-foreground">{ind?.name}</p>
              <p><b>Masalah:</b> {r.problem}</p>{r.improvementPlan && <p><b>Rencana:</b> {r.improvementPlan}</p>}
              <p className="text-xs text-muted-foreground">PIC: {r.pic || '–'} · Batas waktu: {r.deadline ? new Date(r.deadline).toLocaleDateString('id-ID') : '–'}</p>
              {canAnalyzeUnit(access, r.unitId) && <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => setEdit(r)}>Ubah / PDSA</Button><Button size="sm" variant="ghost" className="text-red-600" onClick={() => remove(r)}><Trash2 className="h-4 w-4" /></Button></div>}
            </CardContent></Card>);
        })}</div>
      )}
      {edit && <FollowUpDialog fu={edit} unitId={writableUnit} onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); await load(); }} />}
    </div>
  );
}
