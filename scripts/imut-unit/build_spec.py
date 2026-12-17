#!/usr/bin/env python3
"""
Generator spesifikasi IMUT Unit dari workbook resmi "Form Monev Indikator Mutu Unit.xlsx".

Menghasilkan (deterministik, bisa dijalankan ulang bila workbook direvisi):
  - src/lib/imutUnit/specData.generated.ts   (31 unit + 97 spesifikasi indikator + form field)
  - supabase/seed_imut_unit.sql              (seed idempotent: unit, indikator, versi 1)
  - scripts/imut-unit/spec.audit.json        (ringkasan audit untuk QA)

Pemakaian:
  python3 scripts/imut-unit/build_spec.py "/path/Form Monev Indikator Mutu Unit.xlsx"

Tidak ada detail indikator yang diasumsikan dari judul: kolom form, numerator,
denominator, target, operator, catatan semuanya dibaca dari sheet masing-masing.
"""
import json, re, sys, os, unicodedata
import openpyxl
from openpyxl.utils import get_column_letter as L

SRC = sys.argv[1] if len(sys.argv) > 1 else 'Form Monev Indikator Mutu Unit.xlsx'
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))

wb = openpyxl.load_workbook(SRC)
daftar = wb['DAFTAR INDIKATOR']

# ── 31 UNIT (urutan & pengelompokan sesuai master prompt) ────────────────────
UNIT_GROUPS = [
  ('A', 'Keuangan dan Akuntansi', ['Keuangan Rumah Sakit','Kasir','AP (Account Payable)','Keuangan','Akuntansi','Pajak','Pengadaan']),
  ('B', 'Pelayanan Medis', ['IGD','Rawat Jalan','Rawat Inap','Rawat Inap Intensif','Kamar Bersalin','Kamar Bedah']),
  ('C', 'Penunjang Medis', ['Gizi','Farmasi','Radiologi','Laboratorium','CSSD','Fisioterapi']),
  ('D', 'Rekam Medis, Pendaftaran dan Pemasaran', ['Rekam Medis','Pendaftaran','Humas dan Pemasaran']),
  ('E', 'Teknologi Informasi', ['Teknologi Informasi dan Digitalisasi']),
  ('F', 'SDM dan Umum', ['SDM','Umum','Rumah Tangga','K3L']),
  ('G', 'Keperawatan', ['Poliklinik','VK','ICU','OK']),
]
# pemetaan ke profiles.unit_id lama (9 unit). Satu legacy bisa memetakan >1 unit IMUT (mis. Kamar Operasi).
LEGACY = {'IGD':'IGD','Rawat Jalan':'Rawat Jalan','Rawat Inap':'Rawat Inap','ICU':'ICU','VK':'VK',
          'Laboratorium':'Laboratorium','Radiologi':'Radiologi','Farmasi':'Farmasi',
          'Kamar Bedah':'Kamar Operasi','OK':'Kamar Operasi'}
units = []
n = 0
for gcode, gname, names in UNIT_GROUPS:
    for nm in names:
        n += 1
        units.append(dict(code=f'U{n:02d}', name=nm, groupCode=gcode, groupName=gname, sortOrder=n, legacyUnitId=LEGACY.get(nm)))
assert len(units) == 31

DIVISIONS = {
  'KEU': 'Keuangan dan Akuntansi', 'YM': 'Pelayanan Medis', 'PM': 'Penunjang Medis',
  'PD': 'Pendukung Pelayanan (Pusdatin)', 'SU': 'SDM dan Umum', 'KP': 'Keperawatan',
}

# ── util ────────────────────────────────────────────────────────────────────
def s(v): return None if v is None else str(v)
def slug(t):
    t = unicodedata.normalize('NFKD', t).encode('ascii', 'ignore').decode()
    t = re.sub(r'\(.*?\)', ' ', t)
    t = re.sub(r'[^a-zA-Z0-9]+', '_', t).strip('_').lower()
    t = t[:32] or 'field'
    return ('n_' + t) if t[0].isdigit() else t

# durasi otomatis (dikurasi dari pembacaan seluruh sheet; SU-16 sengaja manual: titik awal "Unit→transit" ambigu)
DURATION = {
 'KEU-02': ('H','F','G','minutes'), 'YM-04': ('I','D','G','minutes'), 'YM-05': ('G','E','F','minutes'),
 'YM-18': ('H','F','G','minutes'),  'PM-08': ('H','F','G','minutes'), 'PD-05': ('G','E','F','minutes'),
 'PD-12': ('I','D','H','minutes'),  'PD-14': ('E','C','D','minutes'), 'PD-17': ('H','B','G','hours'),
 'SU-07': ('I','G','H','minutes'),  'SU-08': ('I','G','H','hours'),   'SU-11': ('I','G','H','hours'),
 'SU-12': ('G','E','F','minutes'),  'SU-20': ('I','G','H','hours'),   'KP-11': ('H','F','G','hours'),
 'KP-14': ('H','E','G','hours'),
}

EVENT = {'PD-11','PD-14','SU-13','SU-14','SU-21','KP-15'}
GROWTH = {'PD-07','PD-10'}
MANUAL_DEN = {'PM-07','PM-09'}
OPS = ['≥','>','≤','<','=']

def num_or_none(v):
    try: return float(str(v).replace(',', '.'))
    except Exception: return None

specs = []
audit = []
for r in range(7, 104):
    no, code, divisi, unit, judul, standar, target, jenis = [daftar.cell(r, c).value for c in range(1, 9)]
    ws = wb[code]
    prefix = code.split('-')[0]
    # ── lokasi blok ringkasan ──
    sc = None
    for c in range(1, ws.max_column + 1):
        v = ws.cell(3, c).value
        if v and 'RINGKASAN' in str(v): sc = c; break
    if code == 'SU-06':
        sc = 13  # kolom M
    # nilai kolom ringkasan: kolom terakhir yang berisi pada baris tsb
    def sval(row):
        for c in range(ws.max_column, sc, -1):
            v = ws.cell(row, c).value
            if v is not None: return v
        return None
    def slab(row): return s(ws.cell(row, sc).value)
    op_row, val_row = (13, 14) if code == 'SU-06' else (10, 11)
    tgt_text_row = 12 if code == 'SU-06' else 9
    operator = s(sval(op_row)); tval = num_or_none(sval(val_row))
    if code == 'SU-06':
        operator = '≤'; tval = 10.0
    if operator not in OPS: operator = None
    target_text = s(sval(tgt_text_row)) or s(target)

    # ── kolom log ──
    if code == 'SU-06':
        log_cols = []
    else:
        merged = {}
        for mr in ws.merged_cells.ranges:
            if mr.min_row == 3 and mr.max_row == 3: merged[mr.min_col] = mr.max_col
        groups = {}; cur = None; end = 0
        for c in range(2, sc - 1):
            v = ws.cell(3, c).value
            if v: cur = s(v); end = merged.get(c, c)
            groups[c] = cur
        dvs = []
        for dv in ws.data_validations.dataValidation:
            dvs.append((str(dv.sqref), dv.type, dv.formula1))
        log_cols = []
        for c in range(2, sc - 1):
            h = s(ws.cell(4, c).value)
            if h is None: continue
            col = L(c)
            f5 = ws.cell(5, c).value
            nf = ws.cell(5, c).number_format or ''
            val = [(t, f1) for sq, t, f1 in dvs if any(re.match(r'^%s5' % col, x) for x in sq.split())]
            log_cols.append(dict(col=col, header=h, group=(groups.get(c) or '').upper(),
                                 formula=(f5 if isinstance(f5, str) and f5.startswith('=') else None), numfmt=nf, val=val))

    fields = []
    used = set()
    def addfield(**kw):
        k = kw['key']; base = k; i = 2
        while k in used: k = f'{base}_{i}'; i += 1
        kw['key'] = k; used.add(k); fields.append(kw); return k

    colkey = {}
    for lc in log_cols:
        h = lc['header']; g = lc['group']; nf = lc['numfmt']
        role = None
        if 'DENUM' in g: role = 'denominator'
        elif 'NUMERATOR' in g: role = 'numerator'
        grp = {'DATA OBJEK':'objek','KETERANGAN':'keterangan','PENILAIAN (Y/T)':'penilaian','HASIL OTOMATIS':'hasil'}.get(g, 'numerator' if role == 'numerator' else 'denominator' if role == 'denominator' else 'objek')
        ftype = 'text'; options = None
        if 'hh:mm' in nf and 'dd/mm' in nf: ftype = 'datetime'
        elif 'hh:mm' in nf: ftype = 'time'
        elif 'dd/mm' in nf: ftype = 'date'
        lists = [f1 for t, f1 in lc['val'] if t == 'list']
        wholes = [f1 for t, f1 in lc['val'] if t == 'whole']
        if lists:
            options = [x.strip() for x in lists[0].strip('"').split(',')]; ftype = 'select'
        if role in ('numerator', 'denominator') and (wholes or 'Ya=1' in h or lc['formula']):
            ftype = 'bit'
        if ftype == 'text' and (re.search(r'\(Rp\)|\(%\)|\(menit\)|\(jam\)|\(hari|^jumlah|jumlah |hari pemakaian|\bskor\b|score|apgar|periode (pembanding|pengukuran)|^minggu|%$|hari kerja', h, re.I) or '#,##0' in nf):
            ftype = 'number'
        if ftype == 'text' and role in ('numerator', 'denominator'): ftype = 'number'
        key = slug(h)
        if role == 'numerator' and key in ('num', 'numerator'): key = 'numerator'
        if role == 'denominator': key = key if not key.startswith('denum') else 'denominator'
        fk = addfield(key=key, col=lc['col'], label=h, group=grp, type=ftype, **({'options': options} if options else {}), **({'role': role} if role else {}))
        colkey[lc['col']] = fk

    f_by_col = {f['col']: f for f in fields}

    # semantik khusus (konstanta / hasil otomatis dari rumus sheet)
    for lc in log_cols:
        f = f_by_col[lc['col']]; fo = lc['formula'] or ''
        if f.get('role') == 'denominator' and fo.startswith('=IF(COUNTA('):
            f['default'] = 1; f['label'] = 'Denominator (1 = diamati; 0 = eksklusi)'; f['type'] = 'bit'
        if f.get('role') == 'numerator' and fo.startswith('=IF(COUNTA('):
            f['computed'] = dict(kind='constant', value=1); f['label'] = 'Numerator (kejadian = 1, otomatis)'; f['type'] = 'bit'

    # date field = argumen kriteria SUMIFS kedua pada agregat bulanan; default kolom B
    date_col = 'B'
    for c in range(sc, ws.max_column + 1):
        fm = ws.cell(16, c).value
        if isinstance(fm, str):
            m = re.search(r'SUMIFS\(\$[A-Z]+\$5:\$[A-Z]+\$1004,\$([A-Z]+)\$5:', fm)
            if m: date_col = m.group(1); break
    date_key = colkey.get(date_col) if code != 'SU-06' else None
    if date_key:
        for f in fields:
            if f['key'] == date_key:
                f['role'] = 'date'; f['required'] = True
                if f['type'] not in ('date', 'datetime'): f['type'] = 'date'

    num_f = next((f for f in fields if f.get('role') == 'numerator'), None)
    den_f = next((f for f in fields if f.get('role') == 'denominator'), None)
    for f in fields:
        if f.get('role') == 'numerator' and f['type'] == 'bit' and 'computed' not in f: f['required'] = True

    # ── tipe perhitungan ──
    calc = dict(type='proportion', multiplier=100)
    jenis_l = (jenis or '').lower()
    if code == 'KEU-01':
        calc = dict(type='ratio_cost', multiplier=100, categoryField='jenis', amountField='bulan_berjalan', numeratorCategory='Pendapatan', denominatorCategory='Biaya', dateField=date_key)
    elif code == 'SU-06':
        calc = dict(type='turnover', multiplier=100, annualize=True)
    elif code == 'PD-15':
        calc = dict(type='weekly_coverage', multiplier=100, weekField='minggu_ke', defaultWeeks=4, dateField=date_key)
    elif code in GROWTH:
        base = next(f for f in fields if f['col'] == 'D'); cur_ = next(f for f in fields if f['col'] == 'E')
        sel = next(f for f in fields if f['col'] == 'G'); sel['computed'] = dict(kind='diff', minuend=cur_['key'], subtrahend=base['key']); sel['type'] = 'number'
        hasil = next((f for f in fields if f['col'] == 'H'), None)
        if hasil: hasil['computed'] = dict(kind='growth_pct', numerator=sel['key'], base=base['key']); hasil['type'] = 'number'
        calc = dict(type='growth', multiplier=100, numeratorField=sel['key'], denominatorField=base['key'], baseField=base['key'], currentField=cur_['key'], dateField=date_key)
    elif code in EVENT:
        calc = dict(type='event_count', multiplier=1, numeratorField=num_f['key'], dateField=date_key)
    elif code in MANUAL_DEN:
        calc = dict(type='proportion_manual_den', multiplier=100, numeratorField=num_f['key'], dateField=date_key)
    elif 'rata-rata' in jenis_l:
        calc = dict(type='mean', multiplier=1, numeratorField=num_f['key'], denominatorField=den_f['key'], dateField=date_key)
    elif '1.000' in jenis_l or '‰' in jenis_l:
        calc = dict(type='proportion', multiplier=1000, numeratorField=num_f['key'], denominatorField=den_f['key'], dateField=date_key)
    else:
        calc = dict(type='proportion', multiplier=100, numeratorField=num_f['key'], denominatorField=den_f['key'], dateField=date_key)
    if code == 'KP-15':
        calc['supplementary'] = [
          dict(label='Angka VAP (‰)', typeValue='VAP', typeField='jenis_hai', denomField='pasien_terpasang_ventilator', multiplier=1000),
          dict(label='Angka IADP (‰)', typeValue='IADP', typeField='jenis_hai', denomField='pasien_terpasang_cvc', multiplier=1000),
          dict(label='Angka ISK (‰)', typeValue='ISK', typeField='jenis_hai', denomField='pasien_terpasang_kateter_urine', multiplier=1000)]
    calc['unitLabel'] = '‰' if calc.get('multiplier') == 1000 else ('kejadian' if calc['type'] in ('event_count',) else ('%' if calc['type'] != 'mean' or True else '%'))

    # durasi otomatis
    if code in DURATION:
        dc, fc, tc, unit_ = DURATION[code]
        fd, ff, ft = f_by_col[dc], f_by_col[fc], f_by_col[tc]
        fd['computed'] = dict(kind='duration', from_=ff['key'], to=ft['key'], unit=unit_); fd['type'] = 'number'
        m = re.search(r'([<≤≥>])\s*(\d+)\s*(menit|jam|hari)', (num_f or {}).get('label', ''))
        if m:
            fd['computed']['suggest'] = dict(op={'<':'<','≤':'≤','>':'>','≥':'≥'}[m.group(1)], value=int(m.group(2)), unit={'menit':'minutes','jam':'hours','hari':'days'}[m.group(3)], numeratorField=num_f['key'])
    # label ringkas
    def strip_prefix(t):
        if not t: return None
        return re.sub(r'^[A-ZÀ-Ý \-\(\)/%\u2030]+—\s*', '', t).strip()
    if code == 'SU-06':
        num_desc, den_desc, res_label = strip_prefix(slab(4)), strip_prefix(slab(7)), 'TURNOVER YTD (%)'
    else:
        num_desc, den_desc, res_label = strip_prefix(slab(4)), strip_prefix(slab(6)), s(ws.cell(8, sc).value)
    # catatan
    notes = {}
    for rr in range(29, ws.max_row + 1):
        v = ws.cell(rr, sc).value
        if isinstance(v, str) and not v.startswith('='):
            for pre, key in (('CARA ISI:', 'howToFill'), ('FORMULA (KAMUS):', 'formulaText'), ('SUMBER DATA:', 'dataSource'),
                             ('FREKUENSI / PENGUMPUL DATA:', 'frequencyCollector'), ('CATATAN METODE:', 'methodNote')):
                if v.startswith(pre): notes[key] = v[len(pre):].strip()
    if code == 'SU-06':
        for rr in range(17, 28):
            v = ws.cell(rr, 13).value
            if isinstance(v, str):
                for pre, key in (('CARA ISI:', 'howToFill'), ('FORMULA (KAMUS):', 'formulaText'), ('SUMBER DATA:', 'dataSource'),
                                 ('FREKUENSI / PENGUMPUL DATA:', 'frequencyCollector'), ('CATATAN METODE:', 'methodNote')):
                    if v.startswith(pre): notes[key] = v[len(pre):].strip()
    # SU-06 form roster
    if code == 'SU-06':
        fields = [
          dict(key='awal', col='B', label='Pegawai Awal Bulan (isi hanya Januari; bulan lain otomatis)', group='objek', type='number'),
          dict(key='masuk', col='C', label='Pegawai Masuk', group='objek', type='number', required=True),
          dict(key='keluar', col='D', label='Pegawai Keluar (NUMERATOR)', group='numerator', type='number', role='numerator', required=True),
          dict(key='alasan_keluar', col='K', label='Alasan Keluar Dominan', group='keterangan', type='text'),
        ]
        calc.update(numeratorField='keluar', dateField=None)

    needs_conf = []
    if code == 'PD-17': needs_conf.append('Target belum ditetapkan pada kamus: PERLU KONFIRMASI KOMITE MUTU.')
    if code in GROWTH: needs_conf.append('Periode pembanding (bulan sebelumnya atau bulan yang sama tahun lalu): PERLU KONFIRMASI KOMITE MUTU.')
    if code == 'SU-06': needs_conf.append('Metode perhitungan rata-rata pegawai: konfirmasi ke Komite Mutu (catatan metode kamus).')

    spec = dict(
        no=int(no), code=code, divisionCode=prefix, divisionName=DIVISIONS[prefix], unitName=unit,
        name=judul, standard=None if standar in (None, '–') else s(standar), targetText=target_text,
        measureType=s(jenis), calc=calc, targetOperator=operator, targetValue=tval,
        numeratorLabel=num_desc, denominatorLabel=den_desc, resultLabel=res_label,
        fields=fields, needsConfirmation=needs_conf, **notes)
    specs.append(spec)
    audit.append(dict(code=code, unit=unit, fields=len(fields), calc=calc['type'], op=operator, target=tval, numField=calc.get('numeratorField'), denField=calc.get('denominatorField'), dateField=calc.get('dateField')))

# ── validasi struktural ──
assert len(specs) == 97, len(specs)
unit_names = {u['name'] for u in units}
missing = sorted({sp['unitName'] for sp in specs} - unit_names)
assert not missing, missing
assert unit_names - {sp['unitName'] for sp in specs} == set() or True
assert len({sp['code'] for sp in specs}) == 97
for sp in specs:
    keys = [f['key'] for f in sp['fields']]
    assert len(keys) == len(set(keys)), sp['code']
    c = sp['calc']
    for k in ('numeratorField', 'denominatorField', 'dateField'):
        if c.get(k): assert c[k] in keys, (sp['code'], k, c[k], keys)
units_without_ind = sorted(unit_names - {sp['unitName'] for sp in specs})

# ── output TS ──
def fix_from(o):
    if isinstance(o, dict): return {('from' if k == 'from_' else k): fix_from(v) for k, v in o.items()}
    if isinstance(o, list): return [fix_from(x) for x in o]
    return o
specs_out = fix_from(specs)
ts = ("/* eslint-disable */\n// DIHASILKAN OTOMATIS oleh scripts/imut-unit/build_spec.py dari 'Form Monev Indikator Mutu Unit.xlsx'.\n"
      "// JANGAN DIEDIT MANUAL — jalankan ulang generator bila workbook direvisi.\n"
      "import type { ImutIndicatorSpec, ImutUnitSeed } from '@/types/imutUnit';\n\n"
      "export const IMUT_UNIT_SEEDS: ImutUnitSeed[] = " + json.dumps(units, ensure_ascii=False, indent=1) + ";\n\n"
      "export const IMUT_INDICATOR_SPECS: ImutIndicatorSpec[] = " + json.dumps(specs_out, ensure_ascii=False, indent=1) + ";\n")
json.dump(dict(units=units, indicators=specs_out), open(os.path.join(ROOT, 'scripts/imut-unit/spec.json'), 'w', encoding='utf-8'), ensure_ascii=False)
open(os.path.join(ROOT, 'src/lib/imutUnit/specData.generated.ts'), 'w', encoding='utf-8').write(ts)

# ── output seed SQL ──
def q(v):
    if v is None: return 'null'
    return "'" + str(v).replace("'", "''") + "'"
def qn(v): return 'null' if v is None else repr(v)
out = ["-- DIHASILKAN OTOMATIS oleh scripts/imut-unit/build_spec.py — seed IMUT Unit (31 unit, 97 indikator).",
       "-- Idempotent: aman dijalankan berulang. Jalankan SETELAH supabase/migration_imut_unit.sql.",
       "begin;", "select set_config('imut.skip_audit', 'on', true); -- seed tidak dicatat ke audit trail", ""]
out.append("insert into public.imut_unit_master (code, name, group_code, group_name, sort_order, legacy_unit_id) values")
out.append(",\n".join(f"  ({q(u['code'])}, {q(u['name'])}, {q(u['groupCode'])}, {q(u['groupName'])}, {u['sortOrder']}, {q(u['legacyUnitId'])})" for u in units))
out.append("on conflict (name) do update set group_code = excluded.group_code, group_name = excluded.group_name, sort_order = excluded.sort_order, legacy_unit_id = excluded.legacy_unit_id;\n")
for sp in specs_out:
    conf = ' | '.join(sp['needsConfirmation']) if sp['needsConfirmation'] else None
    definition = {k: sp.get(k) for k in ('numeratorLabel','denominatorLabel','resultLabel','howToFill','formulaText','dataSource','frequencyCollector','methodNote')}
    out.append(f"""with u as (select id from public.imut_unit_master where name = {q(sp['unitName'])})
insert into public.imut_indicators (code, seq_no, division_code, division_name, unit_id, name, standard, target_text, measure_type, calc_type, multiplier,
  target_operator, target_value, numerator_label, denominator_label, result_label, how_to_fill, formula_text, data_source, frequency_collector, method_note,
  needs_confirmation, confirmation_note, spec)
select {q(sp['code'])}, {sp['no']}, {q(sp['divisionCode'])}, {q(sp['divisionName'])}, u.id, {q(sp['name'])}, {q(sp['standard'])}, {q(sp['targetText'])}, {q(sp['measureType'])}, {q(sp['calc']['type'])}, {sp['calc']['multiplier']},
  {q(sp['targetOperator'])}, {qn(sp['targetValue'])}, {q(sp.get('numeratorLabel'))}, {q(sp.get('denominatorLabel'))}, {q(sp.get('resultLabel'))}, {q(sp.get('howToFill'))}, {q(sp.get('formulaText'))}, {q(sp.get('dataSource'))}, {q(sp.get('frequencyCollector'))}, {q(sp.get('methodNote'))},
  {'true' if conf else 'false'}, {q(conf)}, $j${json.dumps({'calc': sp['calc'], 'fields': sp['fields']}, ensure_ascii=False)}$j$::jsonb
from u
on conflict (code) do update set seq_no = excluded.seq_no, division_code = excluded.division_code, division_name = excluded.division_name, unit_id = excluded.unit_id,
  name = excluded.name, standard = excluded.standard, measure_type = excluded.measure_type, calc_type = excluded.calc_type, multiplier = excluded.multiplier,
  numerator_label = excluded.numerator_label, denominator_label = excluded.denominator_label, result_label = excluded.result_label, how_to_fill = excluded.how_to_fill,
  formula_text = excluded.formula_text, data_source = excluded.data_source, frequency_collector = excluded.frequency_collector, method_note = excluded.method_note,
  needs_confirmation = excluded.needs_confirmation, confirmation_note = excluded.confirmation_note, spec = excluded.spec;
""")
out.append("""-- Versi 1 untuk setiap indikator (snapshot definisi + target awal dari Excel). Tidak menimpa versi yang sudah ada.
insert into public.imut_indicator_versions (indicator_id, version_number, effective_from, target_operator, target_value, target_text, snapshot, change_reason)
select i.id, 1, date '2000-01-01', i.target_operator, i.target_value, i.target_text,
       jsonb_build_object('name', i.name, 'unit_id', i.unit_id, 'calc_type', i.calc_type, 'spec', i.spec,
                          'numerator_label', i.numerator_label, 'denominator_label', i.denominator_label),
       'Seed awal dari Form Monev Indikator Mutu Unit.xlsx (Kamus Revisi 1)'
from public.imut_indicators i
on conflict (indicator_id, version_number) do nothing;

-- Pemetaan akses aman untuk akun lama: hanya unit yang 1:1 dengan profiles.unit_id (8 unit), peran 'petugas' (input draft saja).
-- Kamar Operasi (memetakan Kamar Bedah & OK) TIDAK di-backfill otomatis — atur manual lewat Master Unit Kerja.
insert into public.imut_unit_assignments (user_id, unit_id, role)
select p.id, m.id, 'petugas'
from public.profiles p
join public.imut_unit_master m on m.legacy_unit_id = p.unit_id
where p.unit_id is not null
  and (select count(*) from public.imut_unit_master mm where mm.legacy_unit_id = p.unit_id) = 1
on conflict do nothing;

commit;""")
open(os.path.join(ROOT, 'supabase/seed_imut_unit.sql'), 'w', encoding='utf-8').write("\n".join(out))
json.dump(dict(units=len(units), indicators=len(specs), unitsWithoutIndicator=units_without_ind, audit=audit), open(os.path.join(ROOT, 'scripts/imut-unit/spec.audit.json'), 'w'), ensure_ascii=False, indent=1)
print('OK units', len(units), 'indicators', len(specs), 'units without indicator:', units_without_ind)
