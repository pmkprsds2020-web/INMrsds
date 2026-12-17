// QA: bandingkan hasil engine TS dengan hasil hitung ulang Excel (LibreOffice) untuk 97 indikator.
// Jalankan dari root repo: bun scripts/imut-unit/qa/compare.ts <qaDir>
import fs from 'node:fs';
import { IMUT_INDICATOR_SPECS } from '../../../src/lib/imutUnit/specData.generated';
import { computeYear, type EngineIndicator, type EngineMonthInput } from '../../../src/lib/imutUnit/engine';

const dir = process.argv[2];
const dummy = JSON.parse(fs.readFileSync(`${dir}/dummy.json`, 'utf8'));
const expected = JSON.parse(fs.readFileSync(`${dir}/expected.json`, 'utf8'));
const today = new Date(2026, 11, 31); // semua bulan 2026 sudah "dimulai"
const STATUS: Record<string, string> = { tercapai: 'TERCAPAI', tidak_tercapai: 'TIDAK TERCAPAI' };
let fail = 0; const lines: string[] = [];
const near = (a: number | null, b: any) => {
  if (b === null || b === undefined || b === '') return a === null;
  const nb = Number(b); if (Number.isNaN(nb)) return a === null;
  return a !== null && Math.abs(a - nb) <= 1e-6 * Math.max(1, Math.abs(nb));
};
for (const spec of IMUT_INDICATOR_SPECS as any[]) {
  const ind: EngineIndicator = { calc: spec.calc, fields: spec.fields, targetOperator: spec.targetOperator, targetValue: spec.targetValue };
  const d = dummy[spec.code]; const e = expected[spec.code];
  const inputs: (EngineMonthInput | undefined)[] = [];
  for (let m = 1; m <= 12; m++) {
    const mm = d?.months?.[m];
    inputs.push(mm ? { rows: mm.rows.map((r: any) => ({ data: r })), params: mm.params } : undefined);
  }
  const res = computeYear(ind, inputs, 2026, today);
  const bad: string[] = [];
  res.months.forEach((r, i) => { if (!near(r.value, e.months[i])) bad.push(`M${i + 1} ts=${r.value} xl=${e.months[i]}`); });
  if (!near(res.ytd.value, e.ytd)) bad.push(`YTD ts=${res.ytd.value} xl=${e.ytd}`);
  const xs = String(e.status ?? '').toUpperCase();
  const ts = STATUS[res.ytd.status] ?? res.ytd.status;
  if (xs && xs !== ts.toUpperCase()) bad.push(`STATUS ts=${ts} xl=${xs}`);
  if (bad.length) { fail++; lines.push(`FAIL ${spec.code} [${spec.calc.type}] ${bad.slice(0, 4).join(' | ')}`); }
}
console.log(lines.join('\n'));
console.log(`\nIndikator dibandingkan: ${IMUT_INDICATOR_SPECS.length}, gagal: ${fail}`);
