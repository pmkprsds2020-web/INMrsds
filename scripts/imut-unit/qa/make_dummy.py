#!/usr/bin/env python3
"""
QA: mengisi data dummy ke SALINAN workbook (97 sheet), menghitung ulang dengan LibreOffice,
lalu menyimpan (a) data dummy per indikator/bulan dan (b) hasil Excel (REKAP BULANAN) ke JSON.
Hasilnya dibandingkan dengan engine TypeScript oleh scripts/imut-unit/qa/compare.ts.

Pemakaian: python3 make_dummy.py <workbook.xlsx> <outdir> [seed]
"""
import json, os, random, subprocess, sys, datetime, shutil
import openpyxl
from openpyxl.utils import column_index_from_string as CI, get_column_letter as L

SRC, OUT = sys.argv[1], sys.argv[2]
SEED = int(sys.argv[3]) if len(sys.argv) > 3 else 7
YEAR = 2026
os.makedirs(OUT, exist_ok=True)
rnd = random.Random(SEED)
spec = json.load(open(os.path.join(os.path.dirname(__file__), '..', 'spec.json')))['indicators']

wb = openpyxl.load_workbook(SRC)
wb['DAFTAR INDIKATOR']['C4'] = YEAR
dummy = {}   # code -> {'months': {m: {'rows': [...], 'params': {...}}}}

def rand_day(m):
    return datetime.date(YEAR, m, rnd.randint(1, 28))

def val_for(f, m, ctx):
    t = f['type']
    if f.get('role') == 'date' or t == 'date':
        return rand_day(m)
    if t == 'datetime':
        return datetime.datetime(YEAR, m, rnd.randint(1, 28), rnd.randint(0, 23), rnd.choice([0, 15, 30, 45]))
    if t == 'time':
        return datetime.time(rnd.randint(0, 23), rnd.choice([0, 15, 30, 45]))
    if t == 'select':
        return rnd.choice(f['options'])
    if t == 'number':
        return rnd.randint(1, 60)
    if t == 'bit':
        return rnd.choice([0, 1, 1])
    return f'x{rnd.randint(1,99)}'

for ind in spec:
    code = ind['code']; ws = wb[code]; c = ind['calc']; fields = ind['fields']
    dummy[code] = {'months': {}}
    if code == 'SU-06':
        awal = 300
        for m in range(1, 13):
            masuk = rnd.randint(0, 6); keluar = rnd.randint(0, 4)
            r = 4 + m
            ws.cell(r, 3).value = masuk; ws.cell(r, 4).value = keluar
            if m == 1: ws.cell(r, 2).value = awal
            dummy[code]['months'][m] = {'rows': [{'awal': awal if m == 1 else None, 'masuk': masuk, 'keluar': keluar}], 'params': {}}
        continue
    row_ptr = 5
    for m in range(1, 13):
        n = rnd.randint(2, 7)
        rows = []; params = {}
        for _ in range(n):
            data = {}
            for f in fields:
                if f.get('computed'):
                    continue  # kolom rumus di Excel
                v = val_for(f, m, None)
                data[f['key']] = v
            # tipe spesifik
            if c['type'] == 'ratio_cost':
                data['jenis'] = rnd.choice(['Pendapatan', 'Biaya'])
                data['bulan_berjalan'] = rnd.randint(1, 900) * 1000
            if c['type'] == 'weekly_coverage':
                data['minggu_ke'] = rnd.randint(1, 4)
            if c['type'] == 'growth':
                data[c['baseField']] = rnd.randint(50, 200); data[c['currentField']] = rnd.randint(40, 260)
            if code == 'KP-15':
                data['jenis_hai'] = rnd.choice(['VAP', 'IADP', 'ISK']); data['kasus_baru'] = rnd.choice([0, 1, 1])
            # eksklusi acak pada tipe proporsi dengan denominator bit (default 1)
            denf = next((f for f in fields if f.get('role') == 'denominator' and f['type'] == 'bit' and f.get('default') == 1), None)
            if denf is not None:
                if rnd.random() < 0.15:
                    data[denf['key']] = 0
                    nf = c.get('numeratorField')
                    if nf: data[nf] = 0
                else:
                    data[denf['key']] = 1
            # numerator number (PM-01, PM-02): menjaga num <= den untuk PM-01
            if code == 'PM-01':
                data['jumlah_porsi'] = rnd.randint(5, 30); data['porsi_tepat_waktu'] = rnd.randint(0, data['jumlah_porsi'])
            if code == 'PM-02':
                data['rata_rata_sisa'] = 0 if data.get('denominator') == 0 else rnd.randint(0, 100)
            if code in ('KP-06', 'KP-16'):
                data['jumlah_pasien_terpasang_infus'] = rnd.randint(10, 40)
            # tulis ke sheet
            for f in fields:
                if f['key'] not in data: continue
                ws.cell(row_ptr, CI(f['col'])).value = data[f['key']]
            rows.append({k: (v.isoformat() if isinstance(v, (datetime.date, datetime.datetime)) else (v.strftime('%H:%M') if isinstance(v, datetime.time) else v)) for k, v in data.items()})
            row_ptr += 1
        # parameter manual (agregat)
        if c['type'] == 'proportion_manual_den':
            # kolom agregat berjudul DENUMERATOR tanpa rumus di baris 15+m
            for cc in range(1, ws.max_column + 1):
                if str(ws.cell(15, cc).value or '').startswith('DENUMERATOR'):
                    nnum = sum(1 for r in rows)
                    d = nnum + rnd.randint(5, 80)
                    ws.cell(15 + m, cc).value = d; params['manualDenominator'] = d; break
        if c['type'] == 'weekly_coverage':
            w = rnd.choice([4, 5])
            for cc in range(1, ws.max_column + 1):
                if str(ws.cell(15, cc).value or '').startswith('JUMLAH MINGGU'):
                    ws.cell(15 + m, cc).value = w; params['weeks'] = w; break
        dummy[code]['months'][m] = {'rows': rows, 'params': params}

xin = os.path.join(OUT, 'dummy_in.xlsx')
wb.save(xin)
json.dump(dummy, open(os.path.join(OUT, 'dummy.json'), 'w'), ensure_ascii=False)
# hitung ulang via LibreOffice
calc_dir = os.path.join(OUT, 'calc'); shutil.rmtree(calc_dir, ignore_errors=True); os.makedirs(calc_dir)
subprocess.run(['soffice', '--headless', '--calc', '--convert-to', 'xlsx', '--outdir', calc_dir, xin], check=True, capture_output=True, timeout=300)
wbv = openpyxl.load_workbook(os.path.join(calc_dir, 'dummy_in.xlsx'), data_only=True)
rk = wbv['REKAP BULANAN']
expected = {}
for r in range(5, 102):
    code = rk.cell(r, 2).value
    if not code: continue
    expected[code] = dict(operator=rk.cell(r, 5).value, target=rk.cell(r, 6).value,
                          months=[rk.cell(r, c).value for c in range(7, 19)], ytd=rk.cell(r, 19).value, status=rk.cell(r, 20).value)
json.dump(expected, open(os.path.join(OUT, 'expected.json'), 'w'), ensure_ascii=False, default=str)
print('dummy+expected OK', len(expected))
