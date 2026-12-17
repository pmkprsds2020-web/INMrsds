'use client';

import { useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Download, FileSpreadsheet, Loader2 } from 'lucide-react';
import { toastError, toastSuccess } from '@/lib/toast-helpers';
import { EDITABLE_WORKFLOW, MONTH_NAMES, type ImutIndicator } from '@/types/imutUnit';
import { fetchDetails, fetchMeasurements, getOrCreateMeasurement, saveDetail } from '@/lib/imutUnitData';
import { stableStringify } from '@/lib/imutUnit/validation';
import { FIRST_DATA_ROW, parseIndicatorSheet, type ParsedRow, type ParsedStatus, type SheetLike } from '@/lib/imutUnit/importParse';

// Impor baris data dari lembar indikator pada workbook "Form Monev Indikator Mutu Unit.xlsx"
// (lembar bernama sama dengan kode indikator; baris data mulai baris 5; kolom sesuai spesifikasi indikator).

export function ImutImportDialog({ open, ind, year, month, onClose, onDone }: {
  open: boolean; ind: ImutIndicator; year: number; month: number; onClose: () => void; onDone: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [rows, setRows] = useState<ParsedRow[] | null>(null);
  const [fileName, setFileName] = useState('');
  const [fatal, setFatal] = useState<string | null>(null);
  const isTurnover = ind.calc.type === 'turnover';
  const inputFields = useMemo(() => ind.fields.filter((f) => !f.computed && f.group !== 'hasil'), [ind.fields]);

  async function downloadTemplate() {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(ind.code);
    ws.getCell('A1').value = `${ind.code} — ${ind.name}`;
    ws.getCell('A2').value = `Isi mulai baris ${FIRST_DATA_ROW}. Kolom sesuai Form Monev. ${isTurnover ? 'Baris 5 = Januari, baris 6 = Februari, dst.' : 'Tanggal/jam wajib diisi pada kolom tanggal.'}`;
    for (const f of inputFields) {
      const c = ws.getCell(`${f.col}4`); c.value = f.label; c.font = { bold: true };
      ws.getColumn(f.col).width = Math.max(14, Math.min(34, f.label.length + 2));
    }
    const buf = await wb.xlsx.writeBuffer();
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buf])); a.download = `Template ${ind.code}.xlsx`; a.click(); URL.revokeObjectURL(a.href);
  }

  async function onFile(file: File) {
    setParsing(true); setFatal(null); setRows(null); setFileName(file.name);
    try {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());
      const ws = wb.getWorksheet(ind.code);
      if (!ws) { setFatal(`Lembar "${ind.code}" tidak ditemukan di berkas. Lembar yang ada: ${wb.worksheets.slice(0, 6).map((w) => w.name).join(', ')}…`); return; }
      const parsed = parseIndicatorSheet(ws as unknown as SheetLike, ind, year, month);
      // deteksi duplikat terhadap data yang sudah tersimpan + status terkunci
      const months = Array.from(new Set(parsed.filter((p) => p.status === 'ok').map((p) => p.month)));
      if (months.length) {
        const ms = await fetchMeasurements({ year, indicatorId: ind.id });
        for (const mm of months) {
          const meas = ms.find((x) => x.month === mm);
          if (!meas) continue;
          const locked = !EDITABLE_WORKFLOW.includes(meas.status);
          const existing = locked ? [] : await fetchDetails(meas.id);
          const exKeys = new Set(existing.map((e) => `${mm}|${stableStringify(e.data)}`));
          for (const p of parsed) {
            if (p.month !== mm || p.status !== 'ok') continue;
            if (locked) { p.status = 'terkunci'; p.messages.push(`Data ${MONTH_NAMES[mm - 1]} berstatus ${meas.status}; tidak dapat ditambah.`); }
            else if (exKeys.has(p.key)) { p.status = 'duplikat_db'; p.messages.push('Data identik sudah tersimpan.'); }
          }
        }
      }
      if (!parsed.length) setFatal('Tidak ada baris data pada lembar tersebut (mulai baris 5).');
      setRows(parsed);
    } catch (e) { setFatal(`Gagal membaca berkas: ${(e as Error).message}`); }
    finally { setParsing(false); }
  }

  const counts = useMemo(() => {
    const c = { ok: 0, error: 0, duplikat_file: 0, duplikat_db: 0, terkunci: 0 };
    rows?.forEach((r) => { c[r.status]++; });
    return c;
  }, [rows]);

  async function commit() {
    if (!rows) return;
    setImporting(true);
    let saved = 0; const failed: string[] = [];
    try {
      const byMonth = new Map<number, ParsedRow[]>();
      rows.filter((r) => r.status === 'ok').forEach((r) => { byMonth.set(r.month, [...(byMonth.get(r.month) ?? []), r]); });
      for (const [m, list] of byMonth) {
        const meas = await getOrCreateMeasurement(ind, year, m, true);
        if (!meas) continue;
        let no = (await fetchDetails(meas.id)).length;
        for (const r of list) {
          try { await saveDetail({ measurementId: meas.id, rowNo: ++no, obsDate: r.obsDate, data: r.data }); saved++; }
          catch (e) { failed.push(`Baris Excel ${r.excelRow}: ${(e as Error).message}`); }
        }
      }
      if (saved) toastSuccess(`${saved} baris berhasil diimpor sebagai draft.`);
      if (failed.length) toastError(`${failed.length} baris gagal: ${failed[0]}`);
      if (saved) onDone(); else if (!failed.length) toastError('Tidak ada baris valid untuk diimpor.');
    } catch (e) { toastError((e as Error).message); }
    finally { setImporting(false); }
  }

  const badge = (s: ParsedStatus) => s === 'ok' ? <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">Siap</Badge>
    : s === 'error' ? <Badge className="bg-red-100 text-red-800 hover:bg-red-100">Error</Badge>
    : s === 'terkunci' ? <Badge className="bg-slate-200 text-slate-800 hover:bg-slate-200">Terkunci</Badge>
    : <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">Duplikat</Badge>;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !importing) onClose(); }}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Impor data dari Excel — {ind.code}</DialogTitle>
          <DialogDescription>Gunakan lembar “{ind.code}” dari Form Monev Indikator Mutu Unit. Baris dikelompokkan ke bulan sesuai tanggalnya dan disimpan sebagai draft. Tahun aktif: {year}.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileRef} type="file" accept=".xlsx" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} />
          <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={parsing || importing}><FileSpreadsheet className="mr-1 h-4 w-4" />Pilih berkas .xlsx</Button>
          <Button variant="ghost" size="sm" onClick={() => void downloadTemplate()}><Download className="mr-1 h-4 w-4" />Unduh template</Button>
          {fileName && <span className="text-xs text-muted-foreground">{fileName}</span>}
          {parsing && <Loader2 className="h-4 w-4 animate-spin" />}
        </div>
        {fatal && <p className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{fatal}</p>}
        {rows && rows.length > 0 && (
          <>
            <div className="flex flex-wrap gap-2 text-xs">
              <Badge variant="outline">{rows.length} baris terbaca</Badge>
              <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">{counts.ok} siap</Badge>
              {counts.error > 0 && <Badge className="bg-red-100 text-red-800 hover:bg-red-100">{counts.error} error</Badge>}
              {counts.duplikat_file + counts.duplikat_db > 0 && <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">{counts.duplikat_file + counts.duplikat_db} duplikat</Badge>}
              {counts.terkunci > 0 && <Badge className="bg-slate-200 text-slate-800 hover:bg-slate-200">{counts.terkunci} terkunci</Badge>}
            </div>
            <div className="max-h-80 overflow-auto rounded-md border">
              <Table>
                <TableHeader><TableRow><TableHead>Baris</TableHead><TableHead>Bulan</TableHead><TableHead>Status</TableHead><TableHead>Keterangan</TableHead></TableRow></TableHeader>
                <TableBody>
                  {rows.slice(0, 500).map((r) => (
                    <TableRow key={r.excelRow}>
                      <TableCell className="text-xs">{r.excelRow}</TableCell><TableCell className="text-xs">{MONTH_NAMES[r.month - 1] ?? '-'}</TableCell>
                      <TableCell>{badge(r.status)}</TableCell><TableCell className="text-xs">{r.messages.join(' ') || '–'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {rows.length > 500 && <p className="text-xs text-muted-foreground">Menampilkan 500 baris pertama; seluruh baris tetap diproses.</p>}
          </>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={importing}>Tutup</Button>
          <Button onClick={() => void commit()} disabled={importing || !rows || counts.ok === 0}>{importing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Impor {counts.ok} baris siap</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
