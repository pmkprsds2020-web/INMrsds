'use client';

import { useMemo, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { MONTH_NAMES, MONTH_SHORT, QUARTER_LABEL, ACHIEVEMENT_STYLE } from '@/types/imutUnit';
import { HEAT_COLOR, type IndicatorYear } from '@/lib/imutUnit/analytics';
import type { StatusBasis } from '@/lib/imutUnit/engine';
import { formatTarget, formatValue } from '@/lib/imutUnit/engine';
import { useImut } from './ImutContext';
import { useImutYear } from './useImutYear';
import { AchievementBadge, EmptyBlock, ErrorBlock, LoadingBlock, PageHeader, WorkflowBadge, YearSelect } from './imutUi';

const SEL = 'h-9 rounded-md border bg-background px-2 text-sm';

function useFilters(years: IndicatorYear[]) {
  const { visibleUnits } = useImut();
  const [unitId, setUnitId] = useState('');
  const [division, setDivision] = useState('');
  const [q, setQ] = useState('');
  const divisions = useMemo(() => Array.from(new Map(years.map((y) => [y.ind.divisionCode, y.ind.divisionName])).entries()), [years]);
  const rows = useMemo(() => years.filter((y) =>
    (!unitId || y.ind.unitId === unitId) && (!division || y.ind.divisionCode === division) &&
    (!q || `${y.ind.code} ${y.ind.name}`.toLowerCase().includes(q.toLowerCase()))), [years, unitId, division, q]);
  const ui = (
    <Card><CardContent className="flex flex-wrap gap-3 p-4">
      <select aria-label="Unit" className={SEL} value={unitId} onChange={(e) => setUnitId(e.target.value)}><option value="">Semua unit</option>{visibleUnits.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
      <select aria-label="Divisi" className={SEL} value={division} onChange={(e) => setDivision(e.target.value)}><option value="">Semua divisi</option>{divisions.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
      <Input className="h-9 w-56" placeholder="Cari kode / nama indikator…" value={q} onChange={(e) => setQ(e.target.value)} />
    </CardContent></Card>
  );
  return { rows, ui };
}

export function ImutMonitoringMonthly() {
  const { units, onNavigate } = useImut();
  const [basis, setBasis] = useState<StatusBasis>('final');
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const { years, loading, error } = useImutYear(basis);
  const { rows, ui } = useFilters(years);
  const unitName = useMemo(() => new Map(units.map((u) => [u.id, u.name])), [units]);

  return (
    <div className="space-y-5">
      <PageHeader title="Monitoring Capaian Bulanan" description="Capaian tiap indikator pada bulan terpilih. Status mengikuti alur persetujuan: data yang belum disetujui tampil sebagai Menunggu verifikasi."
        actions={<><YearSelect /><select aria-label="Bulan" className={SEL} value={month} onChange={(e) => setMonth(Number(e.target.value))}>{MONTH_NAMES.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select>
          <select aria-label="Dasar status" className={SEL} value={basis} onChange={(e) => setBasis(e.target.value as StatusBasis)}><option value="final">Hanya data final</option><option value="semua">Semua data</option></select></>} />
      {ui}
      {error && <ErrorBlock message={error} />}
      {loading ? <LoadingBlock /> : rows.length === 0 ? <EmptyBlock>Tidak ada indikator.</EmptyBlock> : (
        <Card><CardContent className="overflow-x-auto p-0">
          <Table>
            <TableHeader><TableRow><TableHead>Kode</TableHead><TableHead>Indikator</TableHead><TableHead>Unit</TableHead><TableHead className="text-right">Numerator</TableHead><TableHead className="text-right">Denominator</TableHead>
              <TableHead className="text-right">Capaian</TableHead><TableHead>Target</TableHead><TableHead>Status</TableHead><TableHead>Alur data</TableHead></TableRow></TableHeader>
            <TableBody>{rows.map((y) => {
              const r = y.months[month - 1]; const wf = y.monthWf[month - 1];
              return (
                <TableRow key={y.ind.id} className="cursor-pointer" onClick={() => onNavigate('imut-input')}>
                  <TableCell className="whitespace-nowrap font-medium">{y.ind.code}</TableCell><TableCell className="min-w-64 text-xs">{y.ind.name}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs">{unitName.get(y.ind.unitId)}</TableCell>
                  <TableCell className="text-right text-xs">{r.numerator ?? '–'}</TableCell><TableCell className="text-right text-xs">{r.denominator === null ? '–' : Number.isInteger(r.denominator) ? r.denominator : r.denominator.toFixed(1)}</TableCell>
                  <TableCell className="text-right font-medium">{formatValue(r.value, y.ind.calcType, y.ind.multiplier)}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs">{formatTarget(y.ind.targetOperator, y.ind.targetValue, y.ind.calcType, y.ind.multiplier, y.ind.targetText)}</TableCell>
                  <TableCell><AchievementBadge status={y.monthStatus[month - 1]} /></TableCell>
                  <TableCell>{wf ? <WorkflowBadge status={wf} /> : <span className="text-xs text-muted-foreground">–</span>}</TableCell>
                </TableRow>);
            })}</TableBody>
          </Table>
        </CardContent></Card>
      )}
    </div>
  );
}

export function ImutMonitoringYearly() {
  const { units, year } = useImut();
  const [basis, setBasis] = useState<StatusBasis>('final');
  const { years, loading, error } = useImutYear(basis);
  const { rows, ui } = useFilters(years);
  const [openId, setOpenId] = useState<string | null>(null);
  const unitName = useMemo(() => new Map(units.map((u) => [u.id, u.name])), [units]);

  return (
    <div className="space-y-5">
      <PageHeader title="Monitoring Capaian Tahunan" description="Capaian 12 bulan, 4 triwulan, dan kumulatif tahun berjalan. Triwulan/kumulatif dihitung dari penjumlahan numerator dan denominator — bukan rata-rata persentase bulanan."
        actions={<><YearSelect /><select aria-label="Dasar status" className={SEL} value={basis} onChange={(e) => setBasis(e.target.value as StatusBasis)}><option value="final">Hanya data final</option><option value="semua">Semua data</option></select></>} />
      {ui}
      {error && <ErrorBlock message={error} />}
      {loading ? <LoadingBlock /> : rows.length === 0 ? <EmptyBlock>Tidak ada indikator.</EmptyBlock> : (
        <Card><CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[1200px] border-separate border-spacing-0 text-xs">
            <thead className="sticky top-0 bg-muted/60"><tr>
              <th className="px-2 py-2 text-left">Indikator</th><th className="px-2 py-2 text-left">Target</th>
              {MONTH_SHORT.map((m) => <th key={m} className="px-1 py-2">{m}</th>)}
              {QUARTER_LABEL.map((q) => <th key={q} className="px-1 py-2 whitespace-nowrap">{q.replace('Triwulan ', 'TW ')}</th>)}<th className="px-2 py-2">YTD</th>
            </tr></thead>
            <tbody>{rows.map((y) => {
              const cell = (v: number | null, st: keyof typeof HEAT_COLOR) => (
                <td className="border-t px-1 py-1.5 text-center" style={{ background: HEAT_COLOR[st] }}>{v === null ? '' : formatValue(v, y.ind.calcType, y.ind.multiplier, 1)}</td>);
              return (
                <>
                  <tr key={y.ind.id} className="cursor-pointer hover:bg-muted/40" onClick={() => setOpenId(openId === y.ind.id ? null : y.ind.id)}>
                    <td className="border-t px-2 py-1.5"><b>{y.ind.code}</b> <span className="text-muted-foreground">{unitName.get(y.ind.unitId)}</span><div className="max-w-xs truncate" title={y.ind.name}>{y.ind.name}</div></td>
                    <td className="whitespace-nowrap border-t px-2 py-1.5">{formatTarget(y.ind.targetOperator, y.ind.targetValue, y.ind.calcType, y.ind.multiplier, y.ind.targetText)}</td>
                    {y.months.map((m, i) => <>{cell(m.hasData ? m.value : null, y.monthStatus[i])}</>)}
                    {y.quarters.map((q, i) => <>{cell(q.hasData ? q.value : null, y.quarterStatus[i])}</>)}
                    {cell(y.ytd.hasData ? y.ytd.value : null, y.ytdStatus)}
                  </tr>
                  {openId === y.ind.id && (
                    <tr key={`${y.ind.id}-d`}><td colSpan={19} className="border-t bg-muted/20 p-4">
                      <div className="grid gap-4 lg:grid-cols-2">
                        <div className="h-52"><ResponsiveContainer width="100%" height="100%">
                          <LineChart data={MONTH_SHORT.map((m, i) => ({ bulan: m, nilai: y.months[i].hasData ? y.months[i].value : null }))} margin={{ left: -10, right: 10, top: 10 }}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="bulan" fontSize={11} /><YAxis fontSize={11} /><Tooltip />
                            {y.ind.targetValue !== null && <ReferenceLine y={y.ind.targetValue} stroke="#6366f1" strokeDasharray="4 4" label={{ value: 'Target', fontSize: 10, position: 'right' }} />}
                            <Line type="monotone" dataKey="nilai" stroke={ACHIEVEMENT_STYLE.tercapai.hex} strokeWidth={2} connectNulls dot /></LineChart>
                        </ResponsiveContainer></div>
                        <div className="space-y-1 text-xs">
                          <p><b>Numerator:</b> {y.ind.numeratorLabel}</p><p><b>Denominator:</b> {y.ind.denominatorLabel ?? '–'}</p>
                          <p><b>YTD {year}:</b> {y.ytd.numerator ?? '–'} / {y.ytd.denominator === null ? '–' : Number.isInteger(y.ytd.denominator) ? y.ytd.denominator : y.ytd.denominator.toFixed(1)} = <b>{formatValue(y.ytd.value, y.ind.calcType, y.ind.multiplier)}</b> <AchievementBadge status={y.ytdStatus} /></p>
                          {y.ytd.extra && Object.entries(y.ytd.extra).filter(([, v]) => v !== null).map(([k, v]) => <p key={k}>{k}: {typeof v === 'number' ? v.toFixed(2) : v}</p>)}
                        </div>
                      </div>
                    </td></tr>
                  )}
                </>
              );
            })}</tbody>
          </table>
        </CardContent></Card>
      )}
      <p className="text-[11px] text-muted-foreground">Warna sel: hijau = tercapai, merah = tidak tercapai, kuning = menunggu verifikasi, abu-abu = belum ada data. Klik baris untuk melihat grafik.</p>
    </div>
  );
}
