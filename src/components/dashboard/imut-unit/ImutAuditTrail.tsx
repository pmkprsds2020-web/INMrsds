'use client';

import { useCallback, useEffect, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { ImutAuditLog } from '@/types/imutUnit';
import { fetchAuditLogs } from '@/lib/imutUnitData';
import { useImut } from './ImutContext';
import { EmptyBlock, ErrorBlock, LoadingBlock, PageHeader } from './imutUi';

const SEL = 'h-9 rounded-md border bg-background px-2 text-sm';
const TABLE_LABEL: Record<string, string> = {
  imut_unit_master: 'Master unit', imut_unit_assignments: 'Penugasan unit', imut_indicators: 'Master indikator', imut_indicator_versions: 'Versi indikator',
  imut_measurements: 'Pengukuran', imut_measurement_details: 'Data detail', imut_monthly_summaries: 'Ringkasan bulanan', imut_verifications: 'Verifikasi',
  imut_analysis: 'Analisis', imut_follow_ups: 'RTL', imut_evaluations: 'Evaluasi',
};

function diffKeys(a: Record<string, unknown> | null, b: Record<string, unknown> | null): string[] {
  if (!a || !b) return [];
  return Object.keys(b).filter((k) => !['updated_at', 'computed_at'].includes(k) && JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}

export function ImutAuditTrail() {
  const { access } = useImut();
  const allowed = access.isAdmin || access.isKomite;
  const [rows, setRows] = useState<ImutAuditLog[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState<string | null>(null);
  const [table, setTable] = useState(''); const [action, setAction] = useState(''); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [detail, setDetail] = useState<ImutAuditLog | null>(null);
  const load = useCallback(async () => {
    if (!allowed) { setLoading(false); return; }
    setLoading(true); setError(null);
    try { setRows(await fetchAuditLogs({ table: table || undefined, action: action || undefined, from: from || undefined, to: to || undefined })); } catch (e) { setError((e as Error).message); } finally { setLoading(false); }
  }, [allowed, table, action, from, to]);
  useEffect(() => { void load(); }, [load]);

  if (!allowed) return <div className="space-y-5"><PageHeader title="Riwayat dan Audit Trail" /><EmptyBlock>Audit trail hanya dapat dilihat oleh Komite Mutu dan admin.</EmptyBlock></div>;
  return (
    <div className="space-y-5">
      <PageHeader title="Riwayat dan Audit Trail" description="Setiap perubahan data IMUT Unit dicatat otomatis oleh database (siapa, kapan, data sebelum dan sesudah). Catatan audit tidak dapat diubah atau dihapus dari aplikasi." />
      <Card><CardContent className="flex flex-wrap items-center gap-3 p-4">
        <select aria-label="Tabel" className={SEL} value={table} onChange={(e) => setTable(e.target.value)}><option value="">Semua objek</option>{Object.entries(TABLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select aria-label="Aksi" className={SEL} value={action} onChange={(e) => setAction(e.target.value)}><option value="">Semua aksi</option><option value="INSERT">Tambah</option><option value="UPDATE">Ubah</option><option value="DELETE">Hapus</option></select>
        <Input type="date" className="h-9 w-40" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Dari tanggal" /><Input type="date" className="h-9 w-40" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Sampai tanggal" />
        <Button size="sm" variant="outline" onClick={load}>Muat ulang</Button>
      </CardContent></Card>
      {error && <ErrorBlock message={error} />}
      {loading ? <LoadingBlock /> : rows.length === 0 ? <EmptyBlock>Belum ada catatan.</EmptyBlock> : (
        <Card><CardContent className="overflow-x-auto p-0"><Table>
          <TableHeader><TableRow><TableHead>Waktu</TableHead><TableHead>Pengguna</TableHead><TableHead>Objek</TableHead><TableHead>Aksi</TableHead><TableHead>Perubahan</TableHead></TableRow></TableHeader>
          <TableBody>{rows.map((r) => (
            <TableRow key={r.id} className="cursor-pointer" onClick={() => setDetail(r)}>
              <TableCell className="whitespace-nowrap text-xs">{new Date(r.createdAt).toLocaleString('id-ID')}</TableCell><TableCell className="text-xs">{r.userName ?? (r.userId ? r.userId.slice(0, 8) : 'sistem')}</TableCell>
              <TableCell className="text-xs">{TABLE_LABEL[r.entityType] ?? r.entityType}</TableCell>
              <TableCell><Badge variant="outline" className="text-[10px]">{r.action}</Badge></TableCell>
              <TableCell className="max-w-md truncate text-xs">{r.action === 'UPDATE' ? diffKeys(r.oldData as Record<string, unknown>, r.newData as Record<string, unknown>).join(', ') : r.reason ?? ''}</TableCell>
            </TableRow>))}</TableBody></Table></CardContent></Card>
      )}
      {detail && (
        <Dialog open onOpenChange={(o) => { if (!o) setDetail(null); }}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>{TABLE_LABEL[detail.entityType] ?? detail.entityType} · {detail.action}</DialogTitle></DialogHeader>
            <div className="grid gap-3 md:grid-cols-2 text-xs">
              <div><p className="mb-1 font-semibold">Sebelum</p><pre className="max-h-96 overflow-auto rounded bg-muted p-2">{detail.oldData ? JSON.stringify(detail.oldData, null, 2) : '–'}</pre></div>
              <div><p className="mb-1 font-semibold">Sesudah</p><pre className="max-h-96 overflow-auto rounded bg-muted p-2">{detail.newData ? JSON.stringify(detail.newData, null, 2) : '–'}</pre></div>
            </div></DialogContent></Dialog>)}
    </div>
  );
}
