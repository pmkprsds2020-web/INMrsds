'use client';

import { useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ACHIEVEMENT_LABEL, ACHIEVEMENT_STYLE, MONTH_SHORT, type AchievementStatus } from '@/types/imutUnit';
import { HEAT_COLOR, achievedPct, countStatuses } from '@/lib/imutUnit/analytics';
import type { StatusBasis } from '@/lib/imutUnit/engine';
import { formatTarget, formatValue } from '@/lib/imutUnit/engine';
import { useImut } from './ImutContext';
import { useImutYear } from './useImutYear';
import { AchievementBadge, EmptyBlock, ErrorBlock, LoadingBlock, PageHeader, YearSelect } from './imutUi';

const SEL = 'h-9 rounded-md border bg-background px-2 text-sm';
const pctTxt = (v: number | null) => (v === null ? '–' : `${v.toFixed(0)}%`);

export function ImutDashboard() {
  const { units, visibleUnits, onNavigate, year } = useImut();
  const [basis, setBasis] = useState<StatusBasis>('final');
  const [groupCode, setGroupCode] = useState('');
  const [unitId, setUnitId] = useState('');
  const [division, setDivision] = useState('');
  const [period, setPeriod] = useState<'ytd' | number>('ytd'); // 'ytd' atau bulan 1-12
  const { years, loading, error } = useImutYear(basis);

  const groups = useMemo(() => Array.from(new Map(visibleUnits.map((u) => [u.groupCode, u.groupName])).entries()), [visibleUnits]);
  const divisions = useMemo(() => Array.from(new Map(years.map((y) => [y.ind.divisionCode, y.ind.divisionName])).entries()), [years]);
  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);

  const filtered = useMemo(() => years.filter((y) => {
    const u = unitById.get(y.ind.unitId);
    return (!unitId || y.ind.unitId === unitId) && (!groupCode || u?.groupCode === groupCode) && (!division || y.ind.divisionCode === division);
  }), [years, unitId, groupCode, division, unitById]);

  const statusOf = (y: (typeof years)[number]): AchievementStatus => (period === 'ytd' ? y.ytdStatus : y.monthStatus[period - 1]);
  const periodLabel = period === 'ytd' ? `Kumulatif ${year}` : `${MONTH_SHORT[period - 1]} ${year}`;
  const counts = useMemo(() => countStatuses(filtered.map(statusOf)), [filtered, period]);

  const trend = useMemo(() => MONTH_SHORT.map((m, i) => {
    const c = countStatuses(filtered.map((y) => y.monthStatus[i]));
    return { bulan: m, 'Tercapai (%)': achievedPct(c) === null ? null : Math.round(achievedPct(c)!), terisi: filtered.length - c.belum_ada_data };
  }), [filtered]);

  const perUnit = useMemo(() => {
    const m = new Map<string, AchievementStatus[]>();
    filtered.forEach((y) => { const a = m.get(y.ind.unitId) ?? []; a.push(statusOf(y)); m.set(y.ind.unitId, a); });
    return Array.from(m.entries()).map(([id, st]) => { const c = countStatuses(st); return { unit: unitById.get(id)?.name ?? '-', Tercapai: c.tercapai, 'Tidak tercapai': c.tidak_tercapai, 'Menunggu verifikasi': c.menunggu_verifikasi, 'Belum ada data': c.belum_ada_data, pct: achievedPct(c) }; })
      .sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1));
  }, [filtered, period, unitById]);

  const heat = useMemo(() => Array.from(perUnitIds(filtered)).map((uid) => {
    const ys = filtered.filter((y) => y.ind.unitId === uid);
    return {
      unit: unitById.get(uid)?.name ?? '-',
      cells: MONTH_SHORT.map((_, i) => {
        const c = countStatuses(ys.map((y) => y.monthStatus[i]));
        return { pct: achievedPct(c), judged: c.tercapai + c.tidak_tercapai, waiting: c.menunggu_verifikasi };
      }),
    };
  }).sort((a, b) => a.unit.localeCompare(b.unit)), [filtered, unitById]);

  const problems = useMemo(() => filtered.filter((y) => statusOf(y) === 'tidak_tercapai').slice(0, 12), [filtered, period]);

  return (
    <div className="space-y-5">
      <PageHeader title="Dashboard Indikator Mutu Unit" description={`Ringkasan capaian ${filtered.length} indikator mutu unit — ${periodLabel}.`} actions={<YearSelect />} />
      <Card><CardContent className="flex flex-wrap gap-3 p-4">
        <select aria-label="Kelompok unit" className={SEL} value={groupCode} onChange={(e) => { setGroupCode(e.target.value); setUnitId(''); }}>
          <option value="">Semua kelompok unit</option>{groups.map(([c, n]) => <option key={c} value={c}>{c}. {n}</option>)}</select>
        <select aria-label="Unit" className={SEL} value={unitId} onChange={(e) => setUnitId(e.target.value)}>
          <option value="">Semua unit</option>{visibleUnits.filter((u) => !groupCode || u.groupCode === groupCode).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        <select aria-label="Divisi" className={SEL} value={division} onChange={(e) => setDivision(e.target.value)}>
          <option value="">Semua divisi</option>{divisions.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
        <select aria-label="Periode" className={SEL} value={String(period)} onChange={(e) => setPeriod(e.target.value === 'ytd' ? 'ytd' : Number(e.target.value))}>
          <option value="ytd">Kumulatif tahun berjalan</option>{MONTH_SHORT.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
        <select aria-label="Dasar status" className={SEL} value={basis} onChange={(e) => setBasis(e.target.value as StatusBasis)}>
          <option value="final">Status: hanya data disetujui/dikunci</option><option value="semua">Status: semua data (termasuk draft)</option></select>
      </CardContent></Card>

      {error && <ErrorBlock message={error} />}
      {loading ? <LoadingBlock /> : filtered.length === 0 ? <EmptyBlock>Tidak ada indikator pada filter ini.</EmptyBlock> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <KpiCard label="Total indikator" value={String(counts.total)} />
            <KpiCard label="Tercapai" value={String(counts.tercapai)} tone="tercapai" />
            <KpiCard label="Tidak tercapai" value={String(counts.tidak_tercapai)} tone="tidak_tercapai" />
            <KpiCard label="Menunggu verifikasi" value={String(counts.menunggu_verifikasi)} tone="menunggu_verifikasi" />
            <KpiCard label="Belum ada data" value={String(counts.belum_ada_data)} tone="belum_ada_data" />
            <KpiCard label="% tercapai (yang dinilai)" value={pctTxt(achievedPct(counts))} />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card><CardHeader className="pb-2"><CardTitle className="text-base">Tren % indikator tercapai per bulan</CardTitle></CardHeader>
              <CardContent className="h-64"><ResponsiveContainer width="100%" height="100%">
                <LineChart data={trend} margin={{ left: -10, right: 10, top: 5 }}><CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="bulan" fontSize={11} /><YAxis domain={[0, 100]} fontSize={11} unit="%" /><Tooltip /><Line type="monotone" dataKey="Tercapai (%)" stroke="#10b981" strokeWidth={2} connectNulls dot /></LineChart>
              </ResponsiveContainer></CardContent></Card>
            <Card><CardHeader className="pb-2"><CardTitle className="text-base">Perbandingan antar unit — {periodLabel}</CardTitle></CardHeader>
              <CardContent style={{ height: Math.max(256, perUnit.length * 26 + 60) }}><ResponsiveContainer width="100%" height="100%">
                <BarChart data={perUnit} layout="vertical" margin={{ left: 40, right: 10 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} fontSize={11} /><YAxis type="category" dataKey="unit" width={130} fontSize={11} /><Tooltip /><Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="Tercapai" stackId="a" fill={ACHIEVEMENT_STYLE.tercapai.hex} /><Bar dataKey="Tidak tercapai" stackId="a" fill={ACHIEVEMENT_STYLE.tidak_tercapai.hex} />
                  <Bar dataKey="Menunggu verifikasi" stackId="a" fill={ACHIEVEMENT_STYLE.menunggu_verifikasi.hex} /><Bar dataKey="Belum ada data" stackId="a" fill={ACHIEVEMENT_STYLE.belum_ada_data.hex} /></BarChart>
              </ResponsiveContainer></CardContent></Card>
          </div>

          <Card><CardHeader className="pb-2"><CardTitle className="text-base">Heatmap % indikator tercapai (unit × bulan)</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-separate border-spacing-1 text-xs">
                <thead><tr><th className="text-left font-medium text-muted-foreground">Unit</th>{MONTH_SHORT.map((m) => <th key={m} className="font-medium text-muted-foreground">{m}</th>)}</tr></thead>
                <tbody>{heat.map((r) => (
                  <tr key={r.unit}><td className="whitespace-nowrap pr-2">{r.unit}</td>
                    {r.cells.map((c, i) => (
                      <td key={i} title={c.judged ? `${c.pct!.toFixed(0)}% dari ${c.judged} indikator dinilai${c.waiting ? `; ${c.waiting} menunggu verifikasi` : ''}` : c.waiting ? `${c.waiting} menunggu verifikasi` : 'Belum ada data'}
                        className="h-7 min-w-8 rounded text-center" style={{ background: heatBg(c.pct, c.waiting, c.judged) }}>{c.judged ? c.pct!.toFixed(0) : c.waiting ? '…' : ''}</td>
                    ))}</tr>))}</tbody>
              </table>
              <p className="mt-2 text-[11px] text-muted-foreground">Merah = banyak indikator tidak tercapai, hijau = tercapai. “…” = menunggu verifikasi. Kosong = belum ada data.</p>
            </CardContent></Card>

          <Card><CardHeader className="flex flex-row items-center justify-between pb-2"><CardTitle className="text-base">Indikator tidak tercapai — {periodLabel}</CardTitle>
            <Button size="sm" variant="outline" onClick={() => onNavigate('imut-analysis')}>Buka analisis & evaluasi</Button></CardHeader>
            <CardContent>{problems.length === 0 ? <p className="text-sm text-muted-foreground">Tidak ada indikator tidak tercapai pada periode ini.</p> : (
              <ul className="divide-y text-sm">{problems.map((y) => {
                const r = period === 'ytd' ? y.ytd : y.months[period - 1];
                return (<li key={y.ind.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0"><b>{y.ind.code}</b> · {y.ind.name}<span className="block text-xs text-muted-foreground">{unitById.get(y.ind.unitId)?.name}</span></span>
                  <span className="flex items-center gap-3 text-xs"><span>Target {formatTarget(y.ind.targetOperator, y.ind.targetValue, y.ind.calcType, y.ind.multiplier, y.ind.targetText)}</span>
                    <b>{formatValue(r.value, y.ind.calcType, y.ind.multiplier)}</b><AchievementBadge status="tidak_tercapai" /></span></li>);
              })}</ul>)}</CardContent></Card>
        </>
      )}
    </div>
  );
}

function perUnitIds(ys: { ind: { unitId: string } }[]): Set<string> { return new Set(ys.map((y) => y.ind.unitId)); }

function heatBg(pct: number | null, waiting: number, judged: number): string {
  if (!judged) return waiting ? HEAT_COLOR.menunggu_verifikasi : HEAT_COLOR.belum_ada_data;
  const p = pct ?? 0; // 0 merah → 100 hijau
  const hue = Math.round((p / 100) * 120);
  return `hsl(${hue} 70% 82%)`;
}

function KpiCard({ label, value, tone }: { label: string; value: string; tone?: AchievementStatus }) {
  return (
    <Card><CardContent className="p-4">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">{tone && <span className={`h-2 w-2 rounded-full ${ACHIEVEMENT_STYLE[tone].dot}`} />}{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {tone && <span className="sr-only">{ACHIEVEMENT_LABEL[tone]}</span>}
    </CardContent></Card>
  );
}
