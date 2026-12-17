'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertTriangle, CheckCircle2, Loader2, Pencil, Plus, Trash2, Upload, History, Info } from 'lucide-react';
import { toastError, toastSuccess } from '@/lib/toast-helpers';
import {
  canInputUnit, hasUnitRole, MONTH_NAMES, EDITABLE_WORKFLOW, WORKFLOW_ACTION_LABEL,
  type ImutDetailRow, type ImutFieldSpec, type ImutIndicator, type ImutMeasurement, type ImutVerificationLog,
  type WorkflowAction, type YearResult,
} from '@/types/imutUnit';
import {
  deleteDetail, fetchDetails, fetchVerificationLog, getOrCreateMeasurement, recomputeIndicatorYear,
  saveDetail, saveMeasurementParams, transitionMeasurement,
} from '@/lib/imutUnitData';
import { applyComputedFields, displayStatus, formatTarget, formatValue, suggestNumerator, toNum } from '@/lib/imutUnit/engine';
import { useImut } from './ImutContext';
import { AchievementBadge, EmptyBlock, ErrorBlock, LoadingBlock, PageHeader, WorkflowBadge, YearSelect } from './imutUi';
import { ImutImportDialog } from './ImutImportDialog';
import { HIDDEN_GROUPS, dateKeyOf, isBlank, toDateOnly, validateRow } from '@/lib/imutUnit/validation';

// ── util nilai field ────────────────────────────────────────────────────────
function fmtCell(f: ImutFieldSpec, v: unknown): string {
  if (isBlank(v)) return '–';
  if (f.type === 'bit') return Number(v) === 1 ? 'Ya (1)' : 'Tidak (0)';
  if (f.type === 'datetime') return String(v).replace('T', ' ').slice(0, 16);
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/\.?0+$/, '');
  return String(v);
}


// ── input satu field ────────────────────────────────────────────────────────
function FieldInput({ f, value, onChange, disabled }: { f: ImutFieldSpec; value: unknown; onChange: (v: unknown) => void; disabled?: boolean }) {
  const base = 'h-9';
  const val = isBlank(value) ? '' : String(value);
  switch (f.type) {
    case 'date': return <Input type="date" className={base} value={val.slice(0, 10)} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} />;
    case 'datetime': return <Input type="datetime-local" className={base} value={val.slice(0, 16)} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} />;
    case 'time': return <Input type="time" className={base} value={val.slice(0, 5)} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} />;
    case 'number': return <Input type="number" inputMode="decimal" step="any" min={0} className={base} value={val} disabled={disabled} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />;
    case 'bit':
      return (
        <select className={`${base} w-full rounded-md border bg-background px-2 text-sm`} value={val} disabled={disabled} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}>
          <option value="">— pilih —</option><option value="1">1 = Ya / memenuhi</option><option value="0">0 = Tidak</option>
        </select>
      );
    case 'select':
      return (
        <select className={`${base} w-full rounded-md border bg-background px-2 text-sm`} value={val} disabled={disabled} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">— pilih —</option>{(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      );
    default: return <Input className={base} value={val} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} />;
  }
}

// ── dialog baris ────────────────────────────────────────────────────────────
function RowDialog({ ind, year, month, row, open, onClose, onSaved, measurementId }: {
  ind: ImutIndicator; year: number; month: number; row: ImutDetailRow | null; open: boolean; onClose: () => void; onSaved: () => void; measurementId: string;
}) {
  const [data, setData] = useState<Record<string, unknown>>({});
  const [excluded, setExcluded] = useState(false);
  const [allowDup, setAllowDup] = useState(false);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [dupError, setDupError] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors([]); setDupError(false); setTouched(new Set());
    if (row) { setData({ ...row.data }); setExcluded(row.excluded); setAllowDup(row.allowDuplicate); return; }
    const init: Record<string, unknown> = {};
    for (const f of ind.fields) if (!isBlank(f.default)) init[f.key] = f.default;
    const dk = dateKeyOf(ind);
    if (dk) {
      const now = new Date();
      const day = now.getFullYear() === year && now.getMonth() + 1 === month ? now.getDate() : 1;
      const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dkField = ind.fields.find((f) => f.key === dk);
      init[dk] = dkField?.type === 'datetime' ? `${iso}T08:00` : iso;
    }
    setData(init); setExcluded(false); setAllowDup(false);
  }, [open, row, ind, year, month]);

  const computed = useMemo(() => applyComputedFields(ind.fields, data), [ind.fields, data]);
  const suggestion = useMemo(() => suggestNumerator(ind.fields, computed), [ind.fields, computed]);

  // saran numerator otomatis dari durasi (hanya bila pengguna belum mengisinya sendiri)
  useEffect(() => {
    if (!suggestion || touched.has(suggestion.field)) return;
    setData((d) => (d[suggestion.field] === suggestion.value ? d : { ...d, [suggestion.field]: suggestion.value }));
  }, [suggestion, touched]);

  const setField = (key: string, v: unknown) => {
    setTouched((t) => new Set(t).add(key));
    setData((d) => ({ ...d, [key]: v }));
  };

  async function submit() {
    const errs = validateRow(ind, data, year, month);
    if (errs.length) { setErrors(errs); return; }
    setSaving(true); setErrors([]); setDupError(false);
    try {
      const dk = dateKeyOf(ind);
      const payload: Record<string, unknown> = {};
      for (const f of ind.fields) if (!f.computed && !isBlank(data[f.key])) payload[f.key] = data[f.key];
      await saveDetail({ id: row?.id, measurementId, rowNo: row?.rowNo, obsDate: dk ? toDateOnly(data[dk]) : null, data: payload, excluded, allowDuplicate: allowDup });
      toastSuccess(row ? 'Baris diperbarui' : 'Baris disimpan');
      onSaved(); onClose();
    } catch (e) {
      const err = e as Error & { code?: string };
      if (err.code === '23505') setDupError(true);
      setErrors([err.message]);
    } finally { setSaving(false); }
  }

  const groups: { key: string; title: string }[] = [
    { key: 'objek', title: 'Data objek pengukuran' }, { key: 'numerator', title: 'Numerator' },
    { key: 'denominator', title: 'Denominator' }, { key: 'penilaian', title: 'Penilaian' }, { key: 'keterangan', title: 'Keterangan' },
  ];

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{row ? 'Ubah baris data' : 'Tambah baris data'} — {ind.code}</DialogTitle>
          <DialogDescription>{ind.name} · {MONTH_NAMES[month - 1]} {year}</DialogDescription>
        </DialogHeader>
        <div className="space-y-5">
          {groups.map((g) => {
            const fs = ind.fields.filter((f) => f.group === g.key);
            if (!fs.length) return null;
            return (
              <div key={g.key}>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.title}</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {fs.map((f) => (
                    <div key={f.key} className={f.type === 'text' && g.key === 'keterangan' ? 'sm:col-span-2' : ''}>
                      <Label className="mb-1 block text-xs">
                        {f.label}{f.required && <span className="text-red-600"> *</span>}
                        {f.computed && <span className="ml-1 text-[10px] font-normal text-muted-foreground">(otomatis)</span>}
                      </Label>
                      {f.computed ? (
                        <div className="flex h-9 items-center rounded-md border bg-muted/40 px-3 text-sm">{fmtCell(f, computed[f.key])}{f.computed.kind === 'duration' && !isBlank(computed[f.key]) ? (f.computed.unit === 'hours' ? ' jam' : ' menit') : ''}</div>
                      ) : (
                        <FieldInput f={f} value={data[f.key]} onChange={(v) => setField(f.key, v)} />
                      )}
                      {suggestion && suggestion.field === f.key && (
                        <p className="mt-1 text-[11px] text-sky-700">Saran dari durasi terhitung: {suggestion.value === 1 ? '1 (memenuhi)' : '0 (tidak memenuhi)'} — dapat diubah.</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
          {ind.fields.some((f) => f.role === 'denominator' && f.type === 'bit') && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={excluded} onChange={(e) => setExcluded(e.target.checked)} />Baris ini masuk kriteria eksklusi (tidak dihitung)</label>
          )}
          {dupError && (
            <label className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <input type="checkbox" className="mt-0.5" checked={allowDup} onChange={(e) => setAllowDup(e.target.checked)} />
              <span>Data identik sudah ada pada bulan ini. Centang bila ini memang kejadian/objek yang berbeda dan simpan tetap.</span>
            </label>
          )}
          {errors.length > 0 && (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <ul className="list-disc pl-5">{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Batal</Button>
          <Button onClick={submit} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Simpan</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── dialog catatan (kembalikan / buka kunci) ───────────────────────────────
function NoteDialog({ open, title, label, onCancel, onConfirm, busy }: { open: boolean; title: string; label: string; onCancel: () => void; onConfirm: (note: string) => void; busy: boolean }) {
  const [note, setNote] = useState('');
  useEffect(() => { if (open) setNote(''); }, [open]);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onCancel(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <Label>{label}</Label>
        <Textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} />
        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={busy}>Batal</Button>
          <Button onClick={() => onConfirm(note)} disabled={busy || !note.trim()}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Lanjutkan</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── halaman utama ──────────────────────────────────────────────────────────
export function ImutInputForm() {
  const { access, indicators, visibleUnits, year } = useImut();
  const inputUnits = visibleUnits;
  const [unitId, setUnitId] = useState<string>('');
  const [indId, setIndId] = useState<string>('');
  const [month, setMonth] = useState<number>(new Date().getMonth() + 1);

  useEffect(() => { if (!unitId && inputUnits.length) setUnitId(inputUnits.find((u) => canInputUnit(access, u.id))?.id ?? inputUnits[0].id); }, [inputUnits, unitId, access]);
  const unitIndicators = useMemo(() => indicators.filter((i) => i.unitId === unitId && i.isActive), [indicators, unitId]);
  useEffect(() => { if (!unitIndicators.find((i) => i.id === indId)) setIndId(unitIndicators[0]?.id ?? ''); }, [unitIndicators, indId]);
  const ind = unitIndicators.find((i) => i.id === indId) ?? null;

  const [measurement, setMeasurement] = useState<ImutMeasurement | null>(null);
  const [rows, setRows] = useState<ImutDetailRow[]>([]);
  const [yearResult, setYearResult] = useState<YearResult | null>(null);
  const [log, setLog] = useState<ImutVerificationLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ row: ImutDetailRow | null } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [noteAction, setNoteAction] = useState<WorkflowAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [params, setParams] = useState<{ manualDenominator: string; weeks: string }>({ manualDenominator: '', weeks: '' });

  const canInput = !!ind && canInputUnit(access, ind.unitId);
  const editable = !!measurement && EDITABLE_WORKFLOW.includes(measurement.status);
  const isTurnover = ind?.calc.type === 'turnover';

  const load = useCallback(async () => {
    if (!ind) { setMeasurement(null); setRows([]); setYearResult(null); return; }
    setLoading(true); setError(null);
    try {
      const m = await getOrCreateMeasurement(ind, year, month, false);
      setMeasurement(m);
      if (m) {
        const [r, l] = await Promise.all([fetchDetails(m.id), fetchVerificationLog(m.id)]);
        setRows(r); setLog(l);
        setParams({ manualDenominator: m.params.manualDenominator?.toString() ?? '', weeks: m.params.weeks?.toString() ?? '' });
      } else { setRows([]); setLog([]); setParams({ manualDenominator: '', weeks: '' }); }
      setYearResult(await recomputeIndicatorYear(ind, year, false));
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, [ind, year, month]);
  useEffect(() => { void load(); }, [load]);

  /** Simpan ringkasan ke DB (dipakai dashboard) — dijalankan setelah perubahan data. */
  const persistSummary = useCallback(async () => {
    if (!ind || !canInput) return;
    try { setYearResult(await recomputeIndicatorYear(ind, year, true)); }
    catch (e) { toastError(`Data tersimpan, tetapi ringkasan capaian gagal diperbarui: ${(e as Error).message}`); }
  }, [ind, year, canInput]);

  async function ensureMeasurement(): Promise<ImutMeasurement | null> {
    if (!ind) return null;
    if (measurement) return measurement;
    try { const m = await getOrCreateMeasurement(ind, year, month, true); setMeasurement(m); return m; }
    catch (e) { toastError((e as Error).message); return null; }
  }

  async function startRow(row: ImutDetailRow | null) {
    const m = await ensureMeasurement();
    if (m) setDialog({ row });
  }

  async function removeRow(r: ImutDetailRow) {
    if (!window.confirm('Hapus baris ini?')) return;
    try { await deleteDetail(r.id); toastSuccess('Baris dihapus'); await load(); void persistSummary(); }
    catch (e) { toastError((e as Error).message); }
  }

  async function saveParams() {
    const m = await ensureMeasurement(); if (!m || !ind) return;
    const p = { manualDenominator: params.manualDenominator === '' ? null : Number(params.manualDenominator), weeks: params.weeks === '' ? null : Number(params.weeks) };
    if ((p.manualDenominator !== null && (!Number.isFinite(p.manualDenominator) || p.manualDenominator < 0)) || (p.weeks !== null && (!Number.isFinite(p.weeks) || p.weeks < 1 || p.weeks > 5))) {
      toastError('Nilai tidak valid. Denominator ≥ 0; jumlah minggu 1–5.'); return;
    }
    try { await saveMeasurementParams(m.id, p); toastSuccess('Parameter bulan tersimpan'); await load(); void persistSummary(); }
    catch (e) { toastError((e as Error).message); }
  }

  async function doAction(action: WorkflowAction, note?: string) {
    if (!measurement) return;
    setBusy(true);
    try {
      if (action === 'submit') await persistSummary();
      await transitionMeasurement(measurement.id, action, note);
      toastSuccess(`${WORKFLOW_ACTION_LABEL[action]}: berhasil`);
      setNoteAction(null); await load();
    } catch (e) { toastError((e as Error).message); }
    finally { setBusy(false); }
  }

  // aksi alur yang tersedia untuk pengguna ini (DB tetap menegakkan hak akses)
  const actions = useMemo(() => {
    if (!measurement || !ind) return [] as { action: WorkflowAction; needsNote: boolean; variant: 'default' | 'outline' | 'destructive' }[];
    const s = measurement.status; const u = ind.unitId;
    const isPj = access.isAdmin || hasUnitRole(access, u, ['pj_mutu']);
    const isHead = access.isAdmin || access.isKomite || hasUnitRole(access, u, ['kepala_unit']);
    const out: { action: WorkflowAction; needsNote: boolean; variant: 'default' | 'outline' | 'destructive' }[] = [];
    if ((s === 'draft' || s === 'perlu_revisi') && canInputUnit(access, u)) out.push({ action: 'submit', needsNote: false, variant: 'default' });
    if (s === 'diajukan' && isPj) out.push({ action: 'pj_check', needsNote: false, variant: 'default' });
    if (s === 'menunggu_verifikasi' && isHead) out.push({ action: 'head_verify', needsNote: false, variant: 'default' });
    if ((s === 'diajukan' || s === 'menunggu_verifikasi') && (isPj || isHead)) out.push({ action: 'return', needsNote: true, variant: 'outline' });
    if (s === 'disetujui' && (access.isAdmin || access.isKomite)) { out.push({ action: 'lock', needsNote: false, variant: 'default' }); out.push({ action: 'committee_return', needsNote: true, variant: 'outline' }); }
    if (s === 'dikunci' && access.isAdmin) out.push({ action: 'unlock', needsNote: true, variant: 'destructive' });
    return out;
  }, [measurement, ind, access]);

  // hasil bulan ini (dari mesin perhitungan, termasuk turnover yang bergantung bulan lain)
  const monthResult = yearResult?.months[month - 1] ?? null;
  const shownStatus = monthResult ? displayStatus(monthResult, measurement?.status, 'final') : 'belum_ada_data';
  const rawStatus = monthResult?.status ?? 'belum_ada_data';

  const dispFields = useMemo(() => (ind ? ind.fields.filter((f) => !HIDDEN_GROUPS.has(f.group)) : []), [ind]);

  return (
    <div className="space-y-5">
      <PageHeader title="Input Data Indikator" description="Pilih unit, indikator, dan bulan. Form mengikuti lembar indikator pada Form Monev Indikator Mutu Unit."
        actions={<YearSelect />} />

      <Card><CardContent className="grid gap-3 p-4 sm:grid-cols-3">
        <div><Label className="mb-1 block text-xs">Unit kerja</Label>
          <select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={unitId} onChange={(e) => setUnitId(e.target.value)}>
            {inputUnits.map((u) => <option key={u.id} value={u.id}>{u.name}{canInputUnit(access, u.id) ? '' : ' (lihat saja)'}</option>)}
          </select></div>
        <div className="sm:col-span-1"><Label className="mb-1 block text-xs">Indikator</Label>
          <select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={indId} onChange={(e) => setIndId(e.target.value)}>
            {unitIndicators.map((i) => <option key={i.id} value={i.id}>{i.code} — {i.name}</option>)}
          </select></div>
        <div><Label className="mb-1 block text-xs">Bulan</Label>
          <select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
            {MONTH_NAMES.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
          </select></div>
      </CardContent></Card>

      {!unitIndicators.length && <EmptyBlock>Unit ini belum memiliki indikator aktif.</EmptyBlock>}
      {ind && (
        <>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                <Badge variant="outline">{ind.code}</Badge><span>{ind.name}</span>
                {measurement && <WorkflowBadge status={measurement.status} />}
                {!measurement && <Badge variant="outline" className="text-[10px]">Belum ada data bulan ini</Badge>}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="grid gap-2 sm:grid-cols-3">
                <div><p className="text-xs text-muted-foreground">Target</p><p className="font-medium">{formatTarget(measurement?.targetOperator ?? ind.targetOperator, measurement?.targetValue ?? ind.targetValue, ind.calcType, ind.multiplier, ind.targetText)}</p></div>
                <div><p className="text-xs text-muted-foreground">Divisi</p><p className="font-medium">{ind.divisionName}</p></div>
                <div><p className="text-xs text-muted-foreground">Frekuensi / pengumpul data</p><p className="font-medium">{ind.frequencyCollector ?? '–'}</p></div>
              </div>
              {ind.howToFill && <p className="flex gap-2 rounded-md bg-sky-50 p-3 text-sky-900"><Info className="mt-0.5 h-4 w-4 shrink-0" /><span>{ind.howToFill}</span></p>}
              {ind.needsConfirmation && <p className="flex gap-2 rounded-md bg-amber-50 p-3 text-amber-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>Perlu konfirmasi Komite Mutu: {ind.confirmationNote}</span></p>}
              <details><summary className="cursor-pointer text-xs text-muted-foreground">Rumus & sumber data</summary>
                <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                  <p><b>Numerator:</b> {ind.numeratorLabel ?? '–'}</p><p><b>Denominator:</b> {ind.denominatorLabel ?? '–'}</p>
                  <p><b>Rumus:</b> {ind.formulaText ?? '–'}</p><p><b>Sumber data:</b> {ind.dataSource ?? '–'}</p>{ind.methodNote && <p><b>Catatan metode:</b> {ind.methodNote}</p>}
                </div></details>
            </CardContent>
          </Card>

          {error && <ErrorBlock message={error} />}
          {loading ? <LoadingBlock /> : (
            <>
              {/* Hasil bulan ini */}
              <Card><CardContent className="grid gap-3 p-4 sm:grid-cols-5">
                <div><p className="text-xs text-muted-foreground">Numerator</p><p className="text-lg font-semibold">{monthResult?.numerator ?? '–'}</p></div>
                <div><p className="text-xs text-muted-foreground">Denominator</p><p className="text-lg font-semibold">{monthResult?.denominator ?? '–'}</p></div>
                <div><p className="text-xs text-muted-foreground">Capaian {MONTH_NAMES[month - 1]}</p><p className="text-lg font-semibold">{formatValue(monthResult?.value, ind.calcType, ind.multiplier)}</p></div>
                <div><p className="text-xs text-muted-foreground">Status</p><AchievementBadge status={shownStatus} />
                  {shownStatus === 'menunggu_verifikasi' && <p className="mt-1 text-[10px] text-muted-foreground">Hasil sementara: {rawStatus === 'tercapai' ? 'tercapai' : rawStatus === 'tidak_tercapai' ? 'tidak tercapai' : '–'}</p>}</div>
                <div><p className="text-xs text-muted-foreground">Kumulatif tahun {year}</p><p className="text-lg font-semibold">{formatValue(yearResult?.ytd.value, ind.calcType, ind.multiplier)}</p></div>
              </CardContent></Card>

              {/* Parameter bulan */}
              {(ind.calc.type === 'proportion_manual_den' || ind.calc.type === 'weekly_coverage') && (
                <Card><CardContent className="flex flex-wrap items-end gap-3 p-4">
                  {ind.calc.type === 'proportion_manual_den' && (
                    <div><Label className="mb-1 block text-xs">Denominator bulan ini (diisi manual)</Label>
                      <Input type="number" min={0} className="h-9 w-56" value={params.manualDenominator} disabled={!canInput || (!!measurement && !editable)} onChange={(e) => setParams((p) => ({ ...p, manualDenominator: e.target.value }))} />
                      <p className="mt-1 max-w-md text-[11px] text-muted-foreground">{ind.denominatorLabel}</p></div>
                  )}
                  {ind.calc.type === 'weekly_coverage' && (
                    <div><Label className="mb-1 block text-xs">Jumlah minggu pada bulan ini (default {ind.calc.defaultWeeks ?? 4})</Label>
                      <Input type="number" min={1} max={5} className="h-9 w-40" value={params.weeks} placeholder={String(ind.calc.defaultWeeks ?? 4)} disabled={!canInput || (!!measurement && !editable)} onChange={(e) => setParams((p) => ({ ...p, weeks: e.target.value }))} /></div>
                  )}
                  {canInput && (!measurement || editable) && <Button size="sm" onClick={saveParams}>Simpan parameter</Button>}
                </CardContent></Card>
              )}

              {/* Data detail */}
              <Card>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
                  <CardTitle className="text-base">{isTurnover ? 'Data pegawai bulan ini' : `Data pengukuran (${rows.length} baris)`}</CardTitle>
                  {canInput && (!measurement || editable) && (
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => setImportOpen(true)}><Upload className="mr-1 h-4 w-4" />Impor Excel</Button>
                      {(!isTurnover || rows.length === 0) && <Button size="sm" onClick={() => startRow(null)}><Plus className="mr-1 h-4 w-4" />Tambah baris</Button>}
                    </div>
                  )}
                </CardHeader>
                <CardContent className="p-0">
                  {rows.length === 0 ? <div className="p-6"><EmptyBlock>Belum ada data untuk {MONTH_NAMES[month - 1]} {year}.</EmptyBlock></div> : (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader><TableRow>
                          <TableHead className="w-10">No</TableHead>
                          {dispFields.map((f) => <TableHead key={f.key} className="whitespace-nowrap text-xs">{f.label}</TableHead>)}
                          <TableHead />
                        </TableRow></TableHeader>
                        <TableBody>
                          {rows.map((r, i) => {
                            const c = applyComputedFields(ind.fields, r.data);
                            return (
                              <TableRow key={r.id} className={r.excluded ? 'opacity-50' : ''}>
                                <TableCell className="text-xs">{i + 1}</TableCell>
                                {dispFields.map((f) => <TableCell key={f.key} className="max-w-[16rem] truncate text-xs" title={fmtCell(f, c[f.key])}>{fmtCell(f, c[f.key])}</TableCell>)}
                                <TableCell className="whitespace-nowrap text-right">
                                  {r.excluded && <Badge variant="outline" className="mr-1 text-[10px]">Eksklusi</Badge>}
                                  {canInput && editable && <>
                                    <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Ubah" onClick={() => startRow(r)}><Pencil className="h-3.5 w-3.5" /></Button>
                                    <Button size="icon" variant="ghost" className="h-7 w-7 text-red-600" aria-label="Hapus" onClick={() => removeRow(r)}><Trash2 className="h-3.5 w-3.5" /></Button>
                                  </>}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Alur persetujuan */}
              {measurement && (
                <Card>
                  <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><CheckCircle2 className="h-4 w-4" />Alur persetujuan</CardTitle></CardHeader>
                  <CardContent className="space-y-3">
                    {measurement.status === 'perlu_revisi' && measurement.lastChangeReason && (
                      <p className="rounded-md border border-orange-200 bg-orange-50 p-3 text-sm text-orange-900"><b>Catatan revisi:</b> {measurement.lastChangeReason}</p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {actions.length === 0 && <p className="text-sm text-muted-foreground">Tidak ada aksi yang tersedia untuk peran Anda pada status ini.</p>}
                      {actions.map((a) => (
                        <Button key={a.action} size="sm" variant={a.variant} disabled={busy}
                          onClick={() => (a.needsNote ? setNoteAction(a.action) : void doAction(a.action))}>{WORKFLOW_ACTION_LABEL[a.action]}</Button>
                      ))}
                    </div>
                    {log.length > 0 && (
                      <details><summary className="flex cursor-pointer items-center gap-1 text-xs text-muted-foreground"><History className="h-3.5 w-3.5" />Riwayat verifikasi ({log.length})</summary>
                        <ul className="mt-2 space-y-1 text-xs">
                          {log.map((l) => <li key={l.id} className="rounded border p-2"><b>{WORKFLOW_ACTION_LABEL[l.action] ?? l.action}</b> — {l.actorName ?? 'pengguna'}{l.actorRole ? ` (${l.actorRole})` : ''} · {new Date(l.createdAt).toLocaleString('id-ID')}{l.note ? <><br />Catatan: {l.note}</> : null}</li>)}
                        </ul></details>
                    )}
                  </CardContent>
                </Card>
              )}
            </>
          )}

          {measurement && dialog && (
            <RowDialog ind={ind} year={year} month={month} row={dialog.row} open measurementId={measurement.id}
              onClose={() => setDialog(null)} onSaved={async () => { await load(); void persistSummary(); }} />
          )}
          {importOpen && (
            <ImutImportDialog open ind={ind} year={year} month={month}
              onClose={() => setImportOpen(false)} onDone={async () => { setImportOpen(false); await load(); void persistSummary(); }} />
          )}
          <NoteDialog open={!!noteAction} busy={busy} title={noteAction ? WORKFLOW_ACTION_LABEL[noteAction] : ''}
            label={noteAction === 'unlock' ? 'Alasan membuka kunci (wajib, tercatat di audit trail)' : 'Catatan revisi (wajib)'}
            onCancel={() => setNoteAction(null)} onConfirm={(n) => noteAction && void doAction(noteAction, n)} />
        </>
      )}
    </div>
  );
}
