// QA impor: baca workbook dummy (hasil make_dummy.py) dengan parser yang sama seperti dialog impor, lalu bandingkan dengan dummy.json.
// Jalankan: bun scripts/imut-unit/qa/import_test.ts <qaDir>
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import { IMUT_INDICATOR_SPECS } from '../../../src/lib/imutUnit/specData.generated';
import { parseIndicatorSheet } from '../../../src/lib/imutUnit/importParse';
import { computeYear, type EngineIndicator, type EngineMonthInput } from '../../../src/lib/imutUnit/engine';

const dir = process.argv[2];
const dummy = JSON.parse(fs.readFileSync(`${dir}/dummy.json`, 'utf8'));
const expected = JSON.parse(fs.readFileSync(`${dir}/expected.json`, 'utf8'));
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(`${dir}/dummy_in.xlsx`);
const norm = (o: any) => JSON.stringify(Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T00:00(:00)?)?$/.test(v) ? v.slice(0, 10) : (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00$/.test(v) ? v.slice(0, 16) : v)]).sort(([a], [b]) => (a as string).localeCompare(b as string))));
let bad = 0, totalRows = 0, errRows = 0, dupRows = 0; const msgs: string[] = [];
const near = (a: number | null, b: any) => (b === null || b === undefined || b === '' ? a === null : a !== null && Math.abs(a - Number(b)) <= 1e-6 * Math.max(1, Math.abs(Number(b))));
for (const spec of IMUT_INDICATOR_SPECS as any[]) {
  const ind = { ...spec, id: spec.code, calcType: spec.calc.type, calc: spec.calc, fields: spec.fields } as any;
  const ws = wb.getWorksheet(spec.code)!;
  const parsed = parseIndicatorSheet(ws as any, ind, 2026, 1);
  totalRows += parsed.length;
  // setiap baris yang dibaca harus valid; duplikat acak ditandai
  const errs = parsed.filter((p) => p.status === 'error'); errRows += errs.length;
  dupRows += parsed.filter((p) => p.status === 'duplikat_file').length;
  if (errs.length) msgs.push(`${spec.code}: ${errs.length} baris error, mis. baris ${errs[0].excelRow}: ${errs[0].messages.join(' ')}`);
  // data yang diimpor harus sama dengan dummy (tanpa kolom terhitung)
  const want = Object.values(dummy[spec.code].months).flatMap((m: any) => m.rows).map((r: any) => norm(Object.fromEntries(Object.entries(r).filter(([k]) => { const f = spec.fields.find((x: any) => x.key === k); return f && !f.computed; })))).sort();
  const got = parsed.map((p) => norm(p.data)).sort();
  if (JSON.stringify(want) !== JSON.stringify(got)) { bad++; msgs.push(`${spec.code}: isi hasil impor ≠ dummy (want ${want.length}, got ${got.length}); contoh want=${want.find((w, i) => w !== got[i])} got=${got.find((g, i) => g !== want[i])}`); }
  // hitung dari data hasil impor → harus sama dengan Excel
  const inputs: (EngineMonthInput | undefined)[] = Array(12).fill(undefined);
  for (let m = 1; m <= 12; m++) {
    const rows = parsed.filter((p) => p.month === m);
    if (rows.length || dummy[spec.code].months[m]) inputs[m - 1] = { rows: rows.map((p) => ({ data: p.data })), params: dummy[spec.code].months[m]?.params };
  }
  const res = computeYear(spec as EngineIndicator, inputs, 2026, new Date(2026, 11, 31));
  if (!near(res.ytd.value, expected[spec.code].ytd)) { bad++; msgs.push(`${spec.code}: YTD impor=${res.ytd.value} xl=${expected[spec.code].ytd}`); }
}
console.log(msgs.slice(0, 12).join('\n'));
console.log(`Baris dibaca: ${totalRows}; error validasi: ${errRows}; duplikat-berkas: ${dupRows}; indikator tidak cocok: ${bad}`);
