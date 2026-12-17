'use client';

import { useMemo, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { FileSpreadsheet, Printer } from 'lucide-react';
import { toastError } from '@/lib/toast-helpers';
import { ACHIEVEMENT_LABEL, ACHIEVEMENT_STYLE, HOSPITAL_NAME, MONTH_NAMES, MONTH_SHORT, QUARTER_LABEL, type AchievementStatus, type PeriodResult } from '@/types/imutUnit';
import { achievedPct, countStatuses, type IndicatorYear } from '@/lib/imutUnit/analytics';
import { formatTarget, formatValue, type StatusBasis } from '@/lib/imutUnit/engine';
import { useImut } from './ImutContext';
import { useImutYear } from './useImutYear';
import { AchievementBadge, EmptyBlock, ErrorBlock, LoadingBlock, PageHeader, YearSelect } from './imutUi';

const SEL = 'h-9 rounded-md border bg-background px-2 text-sm';
type PType = 'monthly' | 'quarterly' | 'yearly';

interface Line { code: string; name: string; unit: string; numerator: string; denominator: string; value: string; rawValue: number | null; target: string; status: AchievementStatus }

const fmtNum = (v: number | null) => (v === null ? '–' : Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/\.?0+$/, ''));
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function pick(y: IndicatorYear, t: PType, n: number): { r: PeriodResult; s: AchievementStatus } {
  if (t === 'yearly') return { r: y.ytd, s: y.ytdStatus };
  if (t === 'quarterly') return { r: y.quarters[n - 1], s: y.quarterStatus[n - 1] };
  return { r: y.months[n - 1], s: y.monthStatus[n - 1] };
}

export function ImutReports() {
  const { visibleUnits, units, year } = useImut();
  const [basis, setBasis] = useState<StatusBasis>('final');
  const [unitId, setUnitId] = useState(''); const [ptype, setPtype] = useState<PType>('monthly'); const [pn, setPn] = useState(new Date().getMonth() + 1);
  const { years, loading, error } = useImutYear(basis);
  const unitName = useMemo(() => new Map(units.map((u) => [u.id, u.name])), [units]);
  const periodLabel = ptype === 'yearly' ? `Tahun ${year}` : ptype === 'quarterly' ? `${QUARTER_LABEL[pn - 1]} ${year}` : `${MONTH_NAMES[pn - 1]} ${year}`;
  const scope = useMemo(() => years.filter((y) => !unitId || y.ind.unitId === unitId), [years, unitId]);
  const scopeLabel = unitId ? unitName.get(unitId) ?? '' : 'Seluruh unit';

  const lines = useMemo<Line[]>(() => scope.map((y) => {
    const { r, s } = pick(y, ptype, pn);
    return { code: y.ind.code, name: y.ind.name, unit: unitName.get(y.ind.unitId) ?? '', numerator: fmtNum(r.numerator), denominator: fmtNum(r.denominator), value: formatValue(r.value, y.ind.calcType, y.ind.multiplier), rawValue: r.hasData ? r.value : null,
      target: formatTarget(y.ind.targetOperator, y.ind.targetValue, y.ind.calcType, y.ind.multiplier, y.ind.targetText), status: s };
  }), [scope, ptype, pn, unitName]);
  const counts = useMemo(() => countStatuses(lines.map((l) => l.status)), [lines]);

  async function exportExcel() {
    try {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook(); wb.creator = HOSPITAL_NAME; wb.created = new Date();
      const ws = wb.addWorksheet('Laporan IMUT');
      ws.mergeCells('A1:I1'); ws.getCell('A1').value = `LAPORAN INDIKATOR MUTU UNIT — ${HOSPITAL_NAME}`; ws.getCell('A1').font = { bold: true, size: 14 };
      ws.getCell('A2').value = `Unit: ${scopeLabel}`; ws.getCell('A3').value = `Periode: ${periodLabel}`; ws.getCell('A4').value = `Dasar status: ${basis === 'final' ? 'data disetujui/dikunci' : 'semua data'}`;
      ws.getCell('A5').value = `Dicetak: ${new Date().toLocaleString('id-ID')}`;
      const head = ['Kode', 'Indikator', 'Unit', 'Numerator', 'Denominator', 'Capaian', 'Target', 'Status'];
      const hr = ws.getRow(7); head.forEach((h, i) => { const c = hr.getCell(i + 1); c.value = h; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } }; });
      lines.forEach((l, i) => {
        const r = ws.getRow(8 + i);
        [l.code, l.name, l.unit, l.numerator, l.denominator, l.value, l.target, ACHIEVEMENT_LABEL[l.status]].forEach((v, k) => { r.getCell(k + 1).value = v; r.getCell(k + 1).alignment = { vertical: 'top', wrapText: k === 1 }; });
        r.getCell(8).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ACHIEVEMENT_STYLE[l.status].excel } };
      });
      [10, 60, 24, 12, 12, 12, 14, 22].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
      const sumRow = 9 + lines.length;
      ws.getCell(`A${sumRow}`).value = `Ringkasan: ${counts.total} indikator — ${counts.tercapai} tercapai, ${counts.tidak_tercapai} tidak tercapai, ${counts.menunggu_verifikasi} menunggu verifikasi, ${counts.belum_ada_data} belum ada data.`;

      if (ptype === 'yearly') {
        const w2 = wb.addWorksheet('Rekap Bulanan');
        const h2 = ['Kode', 'Indikator', 'Unit', 'Target', ...MONTH_SHORT, 'TW I', 'TW II', 'TW III', 'TW IV', 'YTD'];
        h2.forEach((h, i) => { const c = w2.getRow(1).getCell(i + 1); c.value = h; c.font = { bold: true }; });
        scope.forEach((y, ri) => {
          const row = w2.getRow(2 + ri);
          const cells: [number | null, AchievementStatus][] = [...y.months.map((m, i) => [m.hasData ? m.value : null, y.monthStatus[i]] as [number | null, AchievementStatus]), ...y.quarters.map((q, i) => [q.hasData ? q.value : null, y.quarterStatus[i]] as [number | null, AchievementStatus]), [y.ytd.hasData ? y.ytd.value : null, y.ytdStatus]];
          [y.ind.code, y.ind.name, unitName.get(y.ind.unitId) ?? '', formatTarget(y.ind.targetOperator, y.ind.targetValue, y.ind.calcType, y.ind.multiplier, y.ind.targetText)].forEach((v, k) => { row.getCell(k + 1).value = v; });
          cells.forEach(([v, s], k) => { const c = row.getCell(5 + k); c.value = v === null ? null : Math.round(v * 100) / 100; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ACHIEVEMENT_STYLE[s].excel } }; });
        });
        w2.getColumn(2).width = 55; w2.getColumn(3).width = 22; w2.getColumn(1).width = 10; w2.getColumn(4).width = 14; w2.views = [{ state: 'frozen', xSplit: 2, ySplit: 1 }];
      }
      const buf = await wb.xlsx.writeBuffer();
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      a.download = `Laporan IMUT ${scopeLabel} ${periodLabel}.xlsx`.replace(/[\\/:*?"<>|]/g, '-'); a.click(); URL.revokeObjectURL(a.href);
    } catch (e) { toastError(`Gagal membuat Excel: ${(e as Error).message}`); }
  }

  function exportPdf() {
    const w = window.open('', '_blank');
    if (!w) { toastError('Pop-up diblokir browser. Izinkan pop-up untuk mencetak laporan.'); return; }
    const color = (s: AchievementStatus) => ({ tercapai: '#c6efce', tidak_tercapai: '#ffc7ce', menunggu_verifikasi: '#ffeb9c', belum_ada_data: '#ededed', target_belum_ditetapkan: '#e4dfec' }[s]);
    const rowsHtml = lines.map((l) => `<tr><td>${esc(l.code)}</td><td>${esc(l.name)}</td><td>${esc(l.unit)}</td><td class="r">${esc(l.numerator)}</td><td class="r">${esc(l.denominator)}</td><td class="r"><b>${esc(l.value)}</b></td><td>${esc(l.target)}</td><td style="background:${color(l.status)}">${esc(ACHIEVEMENT_LABEL[l.status])}</td></tr>`).join('');
    w.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Laporan IMUT ${esc(scopeLabel)} ${esc(periodLabel)}</title><style>
      body{font:12px/1.4 Arial,sans-serif;margin:24px;color:#111} h1{font-size:16px;margin:0} h2{font-size:13px;font-weight:normal;margin:2px 0 12px}
      table{border-collapse:collapse;width:100%} th,td{border:1px solid #999;padding:4px 6px;vertical-align:top} th{background:#1e3a5f;color:#fff;text-align:left} td.r{text-align:right}
      .sum{margin:10px 0;font-size:12px} .sig{display:flex;justify-content:space-between;margin-top:48px} .sig div{width:30%;text-align:center}
      @media print{body{margin:10mm} thead{display:table-header-group} tr{page-break-inside:avoid}} @page{size:A4 landscape}</style></head><body>
      <h1>LAPORAN INDIKATOR MUTU UNIT — ${esc(HOSPITAL_NAME)}</h1><h2>Unit: ${esc(scopeLabel)} · Periode: ${esc(periodLabel)} · Dasar status: ${basis === 'final' ? 'data disetujui/dikunci' : 'semua data'} · Dicetak ${esc(new Date().toLocaleString('id-ID'))}</h2>
      <table><thead><tr><th>Kode</th><th>Indikator</th><th>Unit</th><th>Numerator</th><th>Denominator</th><th>Capaian</th><th>Target</th><th>Status</th></tr></thead><tbody>${rowsHtml}</tbody></table>
      <p class="sum">Ringkasan: ${counts.total} indikator — ${counts.tercapai} tercapai, ${counts.tidak_tercapai} tidak tercapai, ${counts.menunggu_verifikasi} menunggu verifikasi, ${counts.belum_ada_data} belum ada data.</p>
      <div class="sig"><div>Disusun oleh<br><br><br><br>(________________)<br>PJ Mutu Unit</div><div>Diverifikasi oleh<br><br><br><br>(________________)<br>Kepala Unit</div><div>Disetujui oleh<br><br><br><br>(________________)<br>Komite Mutu</div></div>
      <script>window.onload=function(){setTimeout(function(){window.print()},300)}</script></body></html>`);
    w.document.close();
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Laporan Indikator Mutu Unit" description="Pratinjau laporan per unit dan periode. Ekspor ke Excel, atau cetak / simpan sebagai PDF melalui dialog cetak browser (pilih “Simpan sebagai PDF”)."
        actions={<><YearSelect /><Button size="sm" variant="outline" onClick={exportExcel} disabled={!lines.length}><FileSpreadsheet className="mr-1 h-4 w-4" />Excel</Button><Button size="sm" onClick={exportPdf} disabled={!lines.length}><Printer className="mr-1 h-4 w-4" />PDF / Cetak</Button></>} />
      <Card><CardContent className="flex flex-wrap gap-3 p-4">
        <select aria-label="Unit" className={SEL} value={unitId} onChange={(e) => setUnitId(e.target.value)}><option value="">Seluruh unit</option>{visibleUnits.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        <select aria-label="Jenis laporan" className={SEL} value={ptype} onChange={(e) => { const t = e.target.value as PType; setPtype(t); setPn(t === 'quarterly' ? 1 : new Date().getMonth() + 1); }}><option value="monthly">Bulanan</option><option value="quarterly">Triwulan</option><option value="yearly">Tahunan</option></select>
        {ptype === 'monthly' && <select aria-label="Bulan" className={SEL} value={pn} onChange={(e) => setPn(Number(e.target.value))}>{MONTH_NAMES.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select>}
        {ptype === 'quarterly' && <select aria-label="Triwulan" className={SEL} value={pn} onChange={(e) => setPn(Number(e.target.value))}>{QUARTER_LABEL.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select>}
        <select aria-label="Dasar status" className={SEL} value={basis} onChange={(e) => setBasis(e.target.value as StatusBasis)}><option value="final">Hanya data final</option><option value="semua">Semua data</option></select>
      </CardContent></Card>
      {error && <ErrorBlock message={error} />}
      {loading ? <LoadingBlock /> : lines.length === 0 ? <EmptyBlock>Tidak ada indikator.</EmptyBlock> : (
        <>
          <p className="text-sm text-muted-foreground">{scopeLabel} · {periodLabel} · {counts.total} indikator: {counts.tercapai} tercapai, {counts.tidak_tercapai} tidak tercapai, {counts.menunggu_verifikasi} menunggu verifikasi, {counts.belum_ada_data} belum ada data{achievedPct(counts) !== null ? ` (${achievedPct(counts)!.toFixed(0)}% tercapai dari yang dinilai)` : ''}.</p>
          <Card><CardContent className="overflow-x-auto p-0"><table className="w-full min-w-[900px] text-xs">
            <thead className="bg-muted/60"><tr>{['Kode', 'Indikator', 'Unit', 'Numerator', 'Denominator', 'Capaian', 'Target', 'Status'].map((h) => <th key={h} className="px-2 py-2 text-left">{h}</th>)}</tr></thead>
            <tbody>{lines.map((l) => <tr key={l.code} className="border-t"><td className="px-2 py-1.5 font-medium">{l.code}</td><td className="px-2 py-1.5">{l.name}</td><td className="px-2 py-1.5">{l.unit}</td><td className="px-2 py-1.5 text-right">{l.numerator}</td><td className="px-2 py-1.5 text-right">{l.denominator}</td><td className="px-2 py-1.5 text-right font-medium">{l.value}</td><td className="px-2 py-1.5">{l.target}</td><td className="px-2 py-1.5"><AchievementBadge status={l.status} /></td></tr>)}</tbody>
          </table></CardContent></Card>
        </>
      )}
    </div>
  );
}
