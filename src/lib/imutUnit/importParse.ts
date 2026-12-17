// Parsing lembar indikator dari workbook "Form Monev Indikator Mutu Unit.xlsx" (modul murni — tanpa React/DB agar bisa diuji).
import type { ImutIndicator } from '@/types/imutUnit';
import { stableStringify, validateRow } from '@/lib/imutUnit/validation';

export type ParsedStatus = 'ok' | 'error' | 'duplikat_file' | 'duplikat_db' | 'terkunci';
export interface ParsedRow {
  excelRow: number; month: number; data: Record<string, unknown>; obsDate: string | null; status: ParsedStatus; messages: string[]; key: string;
}

export const FIRST_DATA_ROW = 5;
export const MAX_DATA_ROW = 1004;

const p2 = (n: number) => String(n).padStart(2, '0');

function cellValue(v: unknown): unknown {
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    const o = v as Record<string, unknown>;
    if ('result' in o) return cellValue(o.result);                // rumus dengan hasil tersimpan (berkas disimpan oleh Excel)
    if ('formula' in o || 'sharedFormula' in o) return null;      // rumus tanpa hasil tersimpan → anggap kosong
    if ('error' in o) return null;                                // #N/A, #DIV/0! dst.
    if ('richText' in o && Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join('');
    if ('text' in o) return o.text;
    if ('hyperlink' in o) return o.text ?? o.hyperlink;
    return null;
  }
  return v;
}

export function convert(type: string, raw: unknown): unknown {
  let v = cellValue(raw);
  if (v === null || v === undefined || v === '') return null;
  if (type === 'date') {
    if (v instanceof Date) return `${v.getUTCFullYear()}-${p2(v.getUTCMonth() + 1)}-${p2(v.getUTCDate())}`;
    const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(String(v)); // dd/mm/yyyy
    if (m) return `${m[3]}-${p2(+m[2])}-${p2(+m[1])}`;
    return String(v).slice(0, 10);
  }
  if (type === 'datetime') {
    if (v instanceof Date) return `${v.getUTCFullYear()}-${p2(v.getUTCMonth() + 1)}-${p2(v.getUTCDate())}T${p2(v.getUTCHours())}:${p2(v.getUTCMinutes())}`;
    return String(v).replace(' ', 'T').slice(0, 16);
  }
  if (type === 'time') {
    if (v instanceof Date) return `${p2(v.getUTCHours())}:${p2(v.getUTCMinutes())}`;
    if (typeof v === 'number') { const mins = Math.round((v % 1) * 1440); return `${p2(Math.floor(mins / 60) % 24)}:${p2(mins % 60)}`; }
    const m = /^(\d{1,2}):(\d{2})/.exec(String(v)); return m ? `${p2(+m[1])}:${m[2]}` : String(v);
  }
  if (type === 'number') { const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : String(v); }
  if (type === 'bit') {
    const s = String(v).trim().toLowerCase();
    if (s === '1' || s === 'y' || s === 'ya' || s === 'true') return 1;
    if (s === '0' || s === 't' || s === 'tidak' || s === 'false') return 0;
    return String(v);
  }
  return typeof v === 'string' ? v.trim() : v;
}


/** Subset ExcelJS.Worksheet yang dipakai. */
export interface SheetLike { getCell(addr: string): { value: unknown } }

/** Membaca baris data dari lembar indikator + validasi per baris + deteksi duplikat dalam berkas. */
export function parseIndicatorSheet(ws: SheetLike, ind: ImutIndicator, year: number, month: number): ParsedRow[] {
  const inputFields = ind.fields.filter((f) => !f.computed && f.group !== 'hasil');
  const isTurnover = ind.calc.type === 'turnover';
  const dk = ind.calc.dateField;
  const parsed: ParsedRow[] = [];
  const seen = new Set<string>();
  for (let r = FIRST_DATA_ROW; r <= MAX_DATA_ROW; r++) {
    const data: Record<string, unknown> = {};
    let any = false;
    for (const f of inputFields) {
      const val = convert(f.type, ws.getCell(`${f.col}${r}`).value);
      if (val !== null) { data[f.key] = val; any = true; }
    }
    if (!any) continue;
    const messages: string[] = [];
    let m = month;
    let obsDate: string | null = null;
    if (isTurnover) {
      m = r - FIRST_DATA_ROW + 1;
      if (m > 12) continue;
    } else if (dk) {
      const d = typeof data[dk] === 'string' ? String(data[dk]).slice(0, 10) : null;
      obsDate = d;
      if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
        const [y, mm] = d.split('-').map(Number);
        if (y !== year) messages.push(`Tahun ${y} berbeda dari tahun aktif ${year}.`);
        m = mm;
      } else messages.push('Tanggal tidak terbaca / kosong.');
    }
    const errs = messages.length ? messages : validateRow(ind, data, year, m);
    const key = `${m}|${stableStringify(data)}`;
    let status: ParsedStatus = errs.length ? 'error' : 'ok';
    if (status === 'ok' && seen.has(key)) { status = 'duplikat_file'; errs.push('Duplikat dengan baris lain di berkas.'); }
    seen.add(key);
    parsed.push({ excelRow: r, month: m, data, obsDate, status, messages: errs, key });
  }
  return parsed;
}
