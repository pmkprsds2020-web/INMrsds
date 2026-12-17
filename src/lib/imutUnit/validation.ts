import { MONTH_NAMES, type ImutIndicator } from '@/types/imutUnit';
import { applyComputedFields, toNum } from '@/lib/imutUnit/engine';

export const isBlank = (v: unknown) => v === undefined || v === null || v === '';
export const HIDDEN_GROUPS = new Set(['hasil']);
export const dateKeyOf = (ind: ImutIndicator) => ind.calc.dateField ?? null;

export function toDateOnly(v: unknown): string | null {
  if (typeof v !== 'string' || !v) return null;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(v);
  return m ? m[1] : null;
}

/** JSON dengan urutan kunci stabil — untuk membandingkan baris (deteksi duplikat). */
export function stableStringify(o: unknown): string {
  if (Array.isArray(o)) return `[${o.map(stableStringify).join(',')}]`;
  if (o && typeof o === 'object') return `{${Object.keys(o as object).sort().map((k) => `${JSON.stringify(k)}:${stableStringify((o as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(o);
}

/** Validasi satu baris sebelum disimpan. */
export function validateRow(ind: ImutIndicator, data: Record<string, unknown>, year: number, month: number): string[] {
  const errs: string[] = [];
  const merged = applyComputedFields(ind.fields, data);
  for (const f of ind.fields) {
    if (HIDDEN_GROUPS.has(f.group)) continue;
    const v = f.computed ? merged[f.key] : data[f.key];
    if (f.required && !f.computed && isBlank(v)) errs.push(`${f.label} wajib diisi.`);
    if (isBlank(v)) continue;
    if (f.type === 'number') { const n = toNum(v); if (n === null) errs.push(`${f.label} harus berupa angka.`); else if (n < 0 && !f.computed) errs.push(`${f.label} tidak boleh negatif.`); }
    if (f.type === 'bit' && !(Number(v) === 0 || Number(v) === 1)) errs.push(`${f.label} harus 0 atau 1.`);
    if (f.type === 'select' && f.options && !f.options.includes(String(v))) errs.push(`${f.label}: pilihan tidak valid.`);
  }
  const dk = dateKeyOf(ind);
  if (dk) {
    const d = toDateOnly(data[dk]);
    if (!d) errs.push('Tanggal pengukuran wajib diisi.');
    else {
      const [y, m] = d.split('-').map(Number);
      if (y !== year || m !== month) errs.push(`Tanggal harus berada di ${MONTH_NAMES[month - 1]} ${year}.`);
    }
  }
  // urutan waktu: selesai tidak boleh sebelum mulai bila keduanya datetime lengkap
  for (const f of ind.fields) {
    if (f.computed?.kind === 'duration' && merged[f.key] !== null && merged[f.key] !== undefined && Number(merged[f.key]) < 0) errs.push(`${f.label}: waktu selesai lebih awal dari waktu mulai.`);
  }
  // numerator tidak melebihi denominator pada indikator berbasis jumlah (PM-01: porsi tepat waktu ≤ jumlah porsi)
  if (ind.calc.type === 'proportion') {
    const nf = ind.fields.find((f) => f.key === ind.calc.numeratorField); const df = ind.fields.find((f) => f.key === ind.calc.denominatorField);
    if (nf?.type === 'number' && df?.type === 'number') {
      const n = toNum(merged[nf.key]); const d = toNum(merged[df.key]);
      if (n !== null && d !== null && n > d) errs.push(`${nf.label} tidak boleh lebih besar dari ${df.label}.`);
    }
  }
  return errs;
}

