'use client';

import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertTriangle, Loader2, Pencil } from 'lucide-react';
import { toastError, toastSuccess } from '@/lib/toast-helpers';
import { TARGET_OPERATORS, type ImutIndicator, type ImutIndicatorVersion, type TargetOperator } from '@/types/imutUnit';
import { fetchIndicatorVersions, saveIndicatorEdit } from '@/lib/imutUnitData';
import { formatTarget } from '@/lib/imutUnit/engine';
import { useImut } from './ImutContext';
import { EmptyBlock, LoadingBlock, PageHeader } from './imutUi';

const SEL = 'h-9 rounded-md border bg-background px-2 text-sm';
const CALC_LABEL: Record<string, string> = {
  proportion: 'Proporsi (%)', proportion_manual_den: 'Proporsi — denominator manual', mean: 'Rata-rata', event_count: 'Jumlah kejadian', growth: 'Pertumbuhan (%)',
  ratio_cost: 'Rasio pendapatan/biaya', weekly_coverage: 'Cakupan mingguan', turnover: 'Turnover tahunan (proyeksi)',
};

function EditDialog({ ind, onClose, onSaved }: { ind: ImutIndicator; onClose: () => void; onSaved: () => void }) {
  const { units } = useImut();
  const [f, setF] = useState({
    name: ind.name, standard: ind.standard ?? '', targetText: ind.targetText ?? '', op: (ind.targetOperator ?? '') as TargetOperator | '', value: ind.targetValue === null ? '' : String(ind.targetValue),
    numeratorLabel: ind.numeratorLabel ?? '', denominatorLabel: ind.denominatorLabel ?? '', howToFill: ind.howToFill ?? '', formulaText: ind.formulaText ?? '', dataSource: ind.dataSource ?? '',
    frequencyCollector: ind.frequencyCollector ?? '', methodNote: ind.methodNote ?? '', isActive: ind.isActive, unitId: ind.unitId, confirmed: false,
  });
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));

  async function save() {
    const v = f.value === '' ? null : Number(f.value);
    if ((f.op === '') !== (v === null)) { toastError('Operator dan nilai target harus diisi bersamaan (atau dikosongkan bersamaan).'); return; }
    if (v !== null && !Number.isFinite(v)) { toastError('Nilai target harus berupa angka.'); return; }
    if (!f.name.trim()) { toastError('Nama indikator wajib diisi.'); return; }
    setSaving(true);
    try {
      await saveIndicatorEdit(ind, {
        name: f.name.trim(), standard: f.standard || null, targetText: f.targetText || null, targetOperator: f.op === '' ? null : f.op, targetValue: v,
        numeratorLabel: f.numeratorLabel || null, denominatorLabel: f.denominatorLabel || null, howToFill: f.howToFill || null, formulaText: f.formulaText || null,
        dataSource: f.dataSource || null, frequencyCollector: f.frequencyCollector || null, methodNote: f.methodNote || null, isActive: f.isActive, unitId: f.unitId,
        ...(f.confirmed ? { needsConfirmation: false, confirmationNote: null } : {}),
      }, reason);
      toastSuccess('Indikator disimpan'); onSaved();
    } catch (e) { toastError((e as Error).message); }
    finally { setSaving(false); }
  }

  const txt = (label: string, k: keyof typeof f, rows = 0) => (
    <div className={rows ? 'sm:col-span-2' : ''}><Label className="mb-1 block text-xs">{label}</Label>
      {rows ? <Textarea rows={rows} value={String(f[k] ?? '')} onChange={(e) => set(k, e.target.value as never)} /> : <Input className="h-9" value={String(f[k] ?? '')} onChange={(e) => set(k, e.target.value as never)} />}</div>);

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Ubah indikator {ind.code}</DialogTitle>
          <DialogDescription>Perubahan target/definisi membuat versi baru. Pengukuran yang sudah ada tetap memakai target saat pengukuran dibuat.</DialogDescription></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {txt('Nama indikator', 'name')}
          <div><Label className="mb-1 block text-xs">Unit pemilik</Label>
            <select className={`${SEL} w-full`} value={f.unitId} onChange={(e) => set('unitId', e.target.value)}>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
          {txt('Standar', 'standard')}{txt('Teks target (tampilan)', 'targetText')}
          <div className="flex gap-2"><div className="w-28"><Label className="mb-1 block text-xs">Operator</Label>
            <select className={`${SEL} w-full`} value={f.op} onChange={(e) => set('op', e.target.value as TargetOperator | '')}><option value="">—</option>{TARGET_OPERATORS.map((o) => <option key={o} value={o}>{o}</option>)}</select></div>
            <div className="flex-1"><Label className="mb-1 block text-xs">Nilai target</Label><Input type="number" step="any" className="h-9" value={f.value} onChange={(e) => set('value', e.target.value)} /></div></div>
          <label className="flex items-center gap-2 text-sm self-end"><input type="checkbox" checked={f.isActive} onChange={(e) => set('isActive', e.target.checked)} />Indikator aktif</label>
          {txt('Definisi numerator', 'numeratorLabel', 2)}{txt('Definisi denominator', 'denominatorLabel', 2)}
          {txt('Cara pengisian', 'howToFill', 3)}{txt('Rumus (kamus)', 'formulaText', 2)}{txt('Sumber data', 'dataSource')}{txt('Frekuensi / pengumpul data', 'frequencyCollector')}{txt('Catatan metode', 'methodNote', 2)}
          {ind.needsConfirmation && (
            <label className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 sm:col-span-2">
              <input type="checkbox" className="mt-0.5" checked={f.confirmed} onChange={(e) => set('confirmed', e.target.checked)} /><span>Tandai sudah dikonfirmasi Komite Mutu. Catatan saat ini: {ind.confirmationNote}</span></label>)}
          <div className="sm:col-span-2"><Label className="mb-1 block text-xs">Alasan perubahan <span className="text-red-600">*</span></Label><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="mis. Revisi target sesuai keputusan Komite Mutu tanggal …" /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose} disabled={saving}>Batal</Button><Button onClick={save} disabled={saving || !reason.trim()}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Simpan</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DetailDialog({ ind, canEdit, onClose, onEdit }: { ind: ImutIndicator; canEdit: boolean; onClose: () => void; onEdit: () => void }) {
  const [versions, setVersions] = useState<ImutIndicatorVersion[] | null>(null);
  useEffect(() => { fetchIndicatorVersions(ind.id).then(setVersions).catch(() => setVersions([])); }, [ind.id]);
  const row = (k: string, v: string | null) => <div className="grid grid-cols-[10rem_1fr] gap-2 border-b py-1.5 text-sm"><span className="text-muted-foreground">{k}</span><span>{v || '–'}</span></div>;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{ind.code} — {ind.name}</DialogTitle><DialogDescription>{ind.divisionName} · {ind.unitName}</DialogDescription></DialogHeader>
        {ind.needsConfirmation && <p className="flex gap-2 rounded-md bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />Perlu konfirmasi Komite Mutu: {ind.confirmationNote}</p>}
        <div>
          {row('Standar', ind.standard)}{row('Target', formatTarget(ind.targetOperator, ind.targetValue, ind.calcType, ind.multiplier, ind.targetText))}
          {row('Jenis perhitungan', CALC_LABEL[ind.calcType] ?? ind.calcType)}{row('Numerator', ind.numeratorLabel)}{row('Denominator', ind.denominatorLabel)}
          {row('Rumus', ind.formulaText)}{row('Cara pengisian', ind.howToFill)}{row('Sumber data', ind.dataSource)}{row('Frekuensi / pengumpul', ind.frequencyCollector)}{row('Catatan metode', ind.methodNote)}
          {row('Kolom form', ind.fields.filter((f) => f.group !== 'hasil').map((f) => f.label).join(' · '))}
        </div>
        <div><p className="mb-1 text-sm font-semibold">Riwayat versi</p>
          {!versions ? <LoadingBlock /> : versions.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada riwayat.</p> : (
            <ul className="space-y-1 text-xs">{versions.map((v) => <li key={v.id} className="rounded border p-2"><b>v{v.versionNumber}</b> · berlaku sejak {v.effectiveFrom} · target {formatTarget(v.targetOperator, v.targetValue, ind.calcType, ind.multiplier, v.targetText)}
              {v.changeReason ? <><br />Alasan: {v.changeReason}</> : null}{v.changedBy ? <> · oleh {v.changedBy}</> : null}</li>)}</ul>)}</div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Tutup</Button>{canEdit && <Button onClick={onEdit}><Pencil className="mr-1 h-4 w-4" />Ubah</Button>}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ImutMasterIndicators() {
  const { indicators, units, access, loading, reload } = useImut();
  const canEdit = access.isAdmin || access.isKomite;
  const [unitId, setUnitId] = useState(''); const [division, setDivision] = useState(''); const [q, setQ] = useState(''); const [onlyConfirm, setOnlyConfirm] = useState(false);
  const [detail, setDetail] = useState<ImutIndicator | null>(null); const [edit, setEdit] = useState<ImutIndicator | null>(null);
  const divisions = useMemo(() => Array.from(new Map(indicators.map((i) => [i.divisionCode, i.divisionName])).entries()), [indicators]);
  const rows = useMemo(() => indicators.filter((i) => (!unitId || i.unitId === unitId) && (!division || i.divisionCode === division) && (!onlyConfirm || i.needsConfirmation)
    && (!q || `${i.code} ${i.name}`.toLowerCase().includes(q.toLowerCase()))), [indicators, unitId, division, q, onlyConfirm]);
  const byUnit = useMemo(() => new Map(units.map((u) => [u.id, u.name])), [units]);

  return (
    <div className="space-y-5">
      <PageHeader title="Master Indikator Mutu Unit" description={`${indicators.length} indikator dari Kamus Indikator (Form Monev). ${canEdit ? 'Anda dapat mengubah target dan definisi (tercatat sebagai versi baru).' : 'Perubahan target/definisi dilakukan oleh Komite Mutu atau admin.'}`} />
      <Card><CardContent className="flex flex-wrap items-center gap-3 p-4">
        <select aria-label="Unit" className={SEL} value={unitId} onChange={(e) => setUnitId(e.target.value)}><option value="">Semua unit</option>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        <select aria-label="Divisi" className={SEL} value={division} onChange={(e) => setDivision(e.target.value)}><option value="">Semua divisi</option>{divisions.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
        <Input className="h-9 w-60" placeholder="Cari kode / nama…" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyConfirm} onChange={(e) => setOnlyConfirm(e.target.checked)} />Perlu konfirmasi saja</label>
      </CardContent></Card>
      {loading ? <LoadingBlock /> : rows.length === 0 ? <EmptyBlock>Tidak ada indikator yang cocok.</EmptyBlock> : (
        <Card><CardContent className="overflow-x-auto p-0">
          <Table><TableHeader><TableRow><TableHead>Kode</TableHead><TableHead>Indikator</TableHead><TableHead>Unit</TableHead><TableHead>Jenis</TableHead><TableHead>Target</TableHead><TableHead>Versi</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{rows.map((i) => (
              <TableRow key={i.id} className="cursor-pointer" onClick={() => setDetail(i)}>
                <TableCell className="whitespace-nowrap font-medium">{i.code}</TableCell><TableCell className="min-w-72 text-xs">{i.name}</TableCell>
                <TableCell className="whitespace-nowrap text-xs">{byUnit.get(i.unitId)}</TableCell><TableCell className="whitespace-nowrap text-xs">{CALC_LABEL[i.calcType] ?? i.calcType}</TableCell>
                <TableCell className="whitespace-nowrap text-xs">{formatTarget(i.targetOperator, i.targetValue, i.calcType, i.multiplier, i.targetText)}</TableCell>
                <TableCell className="text-xs">v{i.version}</TableCell>
                <TableCell>{i.needsConfirmation && <Badge variant="outline" className="border-amber-400 text-[10px] text-amber-700">Perlu konfirmasi</Badge>}{!i.isActive && <Badge variant="outline" className="text-[10px]">Nonaktif</Badge>}</TableCell>
              </TableRow>))}</TableBody></Table>
        </CardContent></Card>
      )}
      {detail && !edit && <DetailDialog ind={detail} canEdit={canEdit} onClose={() => setDetail(null)} onEdit={() => setEdit(detail)} />}
      {edit && <EditDialog ind={edit} onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); setDetail(null); await reload(); }} />}
    </div>
  );
}
