// QA E2E-DB: muat data dummy 97 indikator ke Postgres uji (melalui trigger/constraint migrasi), baca balik dengan
// query yang sama seperti lapisan data aplikasi, hitung dengan engine TS, lalu bandingkan dengan hasil Excel.
// Jalankan dari root repo: NODE_PATH=/tmp/pgmod/node_modules bun scripts/imut-unit/qa/db_roundtrip.ts <qaDir>
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { computeYear, type EngineIndicator, type EngineMonthInput } from '../../../src/lib/imutUnit/engine';

const require = createRequire('/tmp/pgmod/');
const { Client } = require('pg');
const dir = process.argv[2];
const dummy = JSON.parse(fs.readFileSync(`${dir}/dummy.json`, 'utf8'));
const expected = JSON.parse(fs.readFileSync(`${dir}/expected.json`, 'utf8'));
const YEAR = 2026;

const c = new Client({ host: '/tmp/pgt', port: 54329, user: 'postgres', database: 't' });
await c.connect();
await c.query("select set_config('imut.skip_audit','on',false)");
await c.query('delete from imut_monthly_summaries; delete from imut_measurement_details; delete from imut_measurements');

const inds = (await c.query('select * from imut_indicators order by seq_no')).rows;
let nMeas = 0, nRows = 0, nDupFlag = 0;
for (const ind of inds) {
  const spec = ind.spec; const dateField = spec.calc.dateField as string | null;
  for (let m = 1; m <= 12; m++) {
    const mm = dummy[ind.code]?.months?.[m]; if (!mm) continue;
    const ins = await c.query(
      `insert into imut_measurements(indicator_id, unit_id, year, month, status, params, target_operator, target_value, version_number)
       values ($1,$2,$3,$4,'draft',$5,$6,$7,$8) returning id`,
      [ind.id, ind.unit_id, YEAR, m, JSON.stringify(mm.params ?? {}), ind.target_operator, ind.target_value, ind.current_version]);
    nMeas++;
    const mid = ins.rows[0].id;
    let no = 0;
    for (const r of mm.rows) {
      const obs = dateField && typeof r[dateField] === 'string' ? String(r[dateField]).slice(0, 10) : null;
      try {
        await c.query('insert into imut_measurement_details(measurement_id,row_no,obs_date,data) values ($1,$2,$3,$4)', [mid, ++no, obs, JSON.stringify(r)]);
      } catch (e: any) {
        if (e.code !== '23505') throw e;
        // baris identik secara kebetulan (data acak) → seperti di aplikasi, pengguna harus menegaskan "izinkan duplikat"
        await c.query('insert into imut_measurement_details(measurement_id,row_no,obs_date,data,allow_duplicate) values ($1,$2,$3,$4,true)', [mid, no, obs, JSON.stringify(r)]);
        nDupFlag++;
      }
      nRows++;
    }
  }
}

// baca balik seperti recomputeIndicatorYear
let fail = 0; const out: string[] = []; let summaries = 0;
const near = (a: number | null, b: any) => (b === null || b === undefined || b === '' ? a === null : a !== null && Math.abs(a - Number(b)) <= 1e-6 * Math.max(1, Math.abs(Number(b))));
for (const ind of inds) {
  const ms = (await c.query('select * from imut_measurements where indicator_id=$1 and year=$2 order by month', [ind.id, YEAR])).rows;
  const det = ms.length ? (await c.query('select * from imut_measurement_details where measurement_id = any($1) order by row_no, created_at', [ms.map((x: any) => x.id)])).rows : [];
  const inputs: (EngineMonthInput | undefined)[] = Array(12).fill(undefined);
  for (const m of ms) {
    const rows = det.filter((d: any) => d.measurement_id === m.id);
    inputs[m.month - 1] = { rows: rows.map((r: any) => ({ data: r.data, excluded: r.excluded })), params: m.params, targetOperator: m.target_operator, targetValue: m.target_value === null ? null : Number(m.target_value) };
  }
  const eng: EngineIndicator = { calc: ind.spec.calc, fields: ind.spec.fields, targetOperator: ind.target_operator, targetValue: ind.target_value === null ? null : Number(ind.target_value) };
  const res = computeYear(eng, inputs, YEAR, new Date(2026, 11, 31));
  // simpan ringkasan (sama dengan upsert di aplikasi)
  for (const m of ms) {
    const r = res.months[m.month - 1];
    await c.query(`insert into imut_monthly_summaries(indicator_id,unit_id,measurement_id,year,month,numerator,denominator,value,status,has_data,target_operator,target_value,row_count,extra,workflow_status)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
      on conflict (indicator_id,year,month) do update set numerator=excluded.numerator, value=excluded.value, status=excluded.status`,
      [ind.id, ind.unit_id, m.id, YEAR, m.month, r.numerator, r.denominator, r.value, r.status, r.hasData, m.target_operator, m.target_value, inputs[m.month - 1]!.rows.length, JSON.stringify(r.extra ?? {}), m.status]);
    summaries++;
  }
  const e = expected[ind.code]; const bad: string[] = [];
  res.months.forEach((r, i) => { if (!near(r.value, e.months[i])) bad.push(`M${i + 1} db=${r.value} xl=${e.months[i]}`); });
  if (!near(res.ytd.value, e.ytd)) bad.push(`YTD db=${res.ytd.value} xl=${e.ytd}`);
  const st = res.ytd.status === 'tercapai' ? 'TERCAPAI' : res.ytd.status === 'tidak_tercapai' ? 'TIDAK TERCAPAI' : '';
  if (String(e.status ?? '').toUpperCase() !== st) bad.push(`STATUS db=${st} xl=${e.status}`);
  if (bad.length) { fail++; out.push(`FAIL ${ind.code}: ${bad.slice(0, 3).join(' | ')}`); }
}
const cnt = (await c.query('select (select count(*) from imut_measurements) m, (select count(*) from imut_measurement_details) d, (select count(*) from imut_monthly_summaries) s, (select count(distinct indicator_id) from imut_measurements) i')).rows[0];
console.log(out.join('\n'));
console.log(`Dimuat: ${nMeas} pengukuran, ${nRows} baris (${nDupFlag} ditandai izinkan-duplikat). Di DB: pengukuran=${cnt.m}, detail=${cnt.d}, ringkasan=${cnt.s}, indikator berdata=${cnt.i}/97`);
console.log(`Indikator dibandingkan: ${inds.length}, gagal: ${fail}`);
await c.end();
