'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loader2, Plus, Trash2, UserPlus } from 'lucide-react';
import { toastError, toastSuccess } from '@/lib/toast-helpers';
import { IMUT_GLOBAL_ROLE_LABEL, IMUT_UNIT_ROLE_LABEL, type ImutUnit, type ImutUnitRole } from '@/types/imutUnit';
import { addAssignment, fetchAssignments, fetchSelectableUsers, removeAssignment, saveUnit, setGlobalRoles, type ImutAssignment } from '@/lib/imutUnitData';
import { useImut } from './ImutContext';
import { ErrorBlock, LoadingBlock, PageHeader } from './imutUi';

const SEL = 'h-9 rounded-md border bg-background px-2 text-sm';

function AssignDialog({ unit, onClose, onDone }: { unit: ImutUnit; onClose: () => void; onDone: () => void }) {
  const [users, setUsers] = useState<{ id: string; email: string; displayName: string }[]>([]);
  const [userId, setUserId] = useState(''); const [role, setRole] = useState<ImutUnitRole>('petugas'); const [q, setQ] = useState(''); const [saving, setSaving] = useState(false);
  useEffect(() => { fetchSelectableUsers().then(setUsers).catch((e) => toastError((e as Error).message)); }, []);
  const filtered = users.filter((u) => !q || `${u.displayName} ${u.email}`.toLowerCase().includes(q.toLowerCase())).slice(0, 80);
  async function save() {
    setSaving(true);
    try { await addAssignment(userId, unit.id, role); toastSuccess('Penugasan ditambahkan'); onDone(); }
    catch (e) { const m = (e as Error).message; toastError(/duplicate|23505|unique/i.test(m) ? 'Pengguna sudah memiliki peran tersebut pada unit ini.' : m); }
    finally { setSaving(false); }
  }
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Tambah penugasan — {unit.name}</DialogTitle><DialogDescription>Pengguna terdaftar ditugaskan ke unit dengan satu peran. Satu pengguna dapat memiliki beberapa unit/peran.</DialogDescription></DialogHeader>
        <div className="space-y-3">
          <div><Label className="mb-1 block text-xs">Cari pengguna</Label><Input className="h-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nama / email" /></div>
          <select size={6} className="w-full rounded-md border bg-background p-1 text-sm" value={userId} onChange={(e) => setUserId(e.target.value)}>
            {filtered.map((u) => <option key={u.id} value={u.id}>{u.displayName} — {u.email}</option>)}</select>
          <div><Label className="mb-1 block text-xs">Peran pada unit</Label>
            <select className={`${SEL} w-full`} value={role} onChange={(e) => setRole(e.target.value as ImutUnitRole)}>{(Object.keys(IMUT_UNIT_ROLE_LABEL) as ImutUnitRole[]).map((r) => <option key={r} value={r}>{IMUT_UNIT_ROLE_LABEL[r]}</option>)}</select></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose} disabled={saving}>Batal</Button><Button onClick={save} disabled={!userId || saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Tambah</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function UnitDialog({ unit, groups, onClose, onDone }: { unit: Partial<ImutUnit> | null; groups: [string, string][]; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(unit?.name ?? ''); const [group, setGroup] = useState(unit?.groupCode ?? groups[0]?.[0] ?? 'A'); const [active, setActive] = useState(unit?.isActive ?? true);
  const [order, setOrder] = useState(String(unit?.sortOrder ?? 99)); const [saving, setSaving] = useState(false);
  async function save() {
    if (!name.trim()) { toastError('Nama unit wajib diisi.'); return; }
    setSaving(true);
    try {
      await saveUnit({ ...unit, name, groupCode: group, groupName: groups.find(([c]) => c === group)?.[1] ?? group, isActive: active, sortOrder: Number(order) || 99 });
      toastSuccess('Unit disimpan'); onDone();
    } catch (e) { const m = (e as Error).message; toastError(/duplicate|23505|unique/i.test(m) ? 'Nama unit sudah ada.' : m); }
    finally { setSaving(false); }
  }
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{unit?.id ? 'Ubah unit kerja' : 'Tambah unit kerja'}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div><Label className="mb-1 block text-xs">Nama unit</Label><Input className="h-9" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div><Label className="mb-1 block text-xs">Kelompok</Label><select className={`${SEL} w-full`} value={group} onChange={(e) => setGroup(e.target.value)}>{groups.map(([c, n]) => <option key={c} value={c}>{c}. {n}</option>)}</select></div>
          <div><Label className="mb-1 block text-xs">Urutan tampil</Label><Input type="number" className="h-9" value={order} onChange={(e) => setOrder(e.target.value)} /></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />Unit aktif</label>
          <p className="text-xs text-muted-foreground">Unit yang sudah memiliki data tidak dihapus — nonaktifkan saja agar riwayat tetap utuh.</p>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose} disabled={saving}>Batal</Button><Button onClick={save} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Simpan</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ImutUnitAdmin() {
  const { units, indicators, access, reload } = useImut();
  const isAdmin = access.isAdmin;
  const [assignments, setAssignments] = useState<ImutAssignment[]>([]);
  const [loading, setLoading] = useState(true); const [error, setError] = useState<string | null>(null);
  const [assignFor, setAssignFor] = useState<ImutUnit | null>(null); const [unitEdit, setUnitEdit] = useState<Partial<ImutUnit> | null | undefined>(undefined);
  const [globalUsers, setGlobalUsers] = useState<{ id: string; email: string; displayName: string; imutRoles: string[] }[]>([]);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      setAssignments(await fetchAssignments());
      if (isAdmin) setGlobalUsers((await fetchSelectableUsers()).filter((u) => u.imutRoles.length > 0));
    } catch (e) { setError((e as Error).message); } finally { setLoading(false); }
  }, [isAdmin]);
  useEffect(() => { void load(); }, [load]);

  const groups = useMemo(() => Array.from(new Map(units.map((u) => [u.groupCode, u.groupName])).entries()), [units]);
  const countByUnit = useMemo(() => { const m = new Map<string, number>(); indicators.forEach((i) => m.set(i.unitId, (m.get(i.unitId) ?? 0) + 1)); return m; }, [indicators]);

  async function remove(a: ImutAssignment) {
    if (!window.confirm('Cabut penugasan ini?')) return;
    try { await removeAssignment(a.id); toastSuccess('Penugasan dicabut'); await load(); } catch (e) { toastError((e as Error).message); }
  }

  const [gUserId, setGUserId] = useState(''); const [gRole, setGRole] = useState<'komite_mutu' | 'direksi'>('komite_mutu'); const [allUsers, setAllUsers] = useState<{ id: string; email: string; displayName: string; imutRoles: string[] }[]>([]);
  useEffect(() => { if (isAdmin) fetchSelectableUsers().then(setAllUsers).catch(() => undefined); }, [isAdmin, globalUsers.length]);
  async function grantGlobal() {
    const u = allUsers.find((x) => x.id === gUserId); if (!u) return;
    const next = Array.from(new Set([...(u.imutRoles ?? []), gRole])) as ('komite_mutu' | 'direksi')[];
    try { await setGlobalRoles(u.id, next); toastSuccess('Peran global disimpan'); setGUserId(''); await load(); await reload(); } catch (e) { toastError((e as Error).message); }
  }
  async function revokeGlobal(userId: string, role: string, current: string[]) {
    try { await setGlobalRoles(userId, current.filter((r) => r !== role) as ('komite_mutu' | 'direksi')[]); toastSuccess('Peran dicabut'); await load(); } catch (e) { toastError((e as Error).message); }
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Master Unit Kerja" description={`${units.length} unit kerja dalam ${groups.length} kelompok. Penugasan menentukan unit yang dapat dilihat dan diisi setiap pengguna.`}
        actions={isAdmin ? <Button size="sm" onClick={() => setUnitEdit({})}><Plus className="mr-1 h-4 w-4" />Tambah unit</Button> : undefined} />
      {error && <ErrorBlock message={error} />}
      {loading ? <LoadingBlock /> : (
        <>
          {groups.map(([gc, gn]) => (
            <Card key={gc}><CardHeader className="pb-2"><CardTitle className="text-base">{gc}. {gn}</CardTitle></CardHeader>
              <CardContent className="divide-y">
                {units.filter((u) => u.groupCode === gc).map((u) => {
                  const asg = assignments.filter((a) => a.unitId === u.id);
                  return (
                    <div key={u.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0"><p className="text-sm font-medium">{u.name} {!u.isActive && <Badge variant="outline" className="ml-1 text-[10px]">Nonaktif</Badge>}</p>
                        <p className="text-xs text-muted-foreground">{countByUnit.get(u.id) ?? 0} indikator{u.legacyUnitId ? ` · terhubung unit lama “${u.legacyUnitId}”` : ''}</p>
                        <div className="mt-1 flex flex-wrap gap-1">{asg.length === 0 ? <span className="text-xs text-muted-foreground">Belum ada penugasan</span> : asg.map((a) => (
                          <Badge key={a.id} variant="secondary" className="gap-1 text-[11px]">{a.userName ?? a.userId.slice(0, 6)} · {IMUT_UNIT_ROLE_LABEL[a.role]}
                            {isAdmin && <button aria-label="Cabut" onClick={() => remove(a)} className="ml-0.5 text-red-600"><Trash2 className="h-3 w-3" /></button>}</Badge>))}</div>
                      </div>
                      {isAdmin && <div className="flex shrink-0 gap-2"><Button size="sm" variant="outline" onClick={() => setAssignFor(u)}><UserPlus className="mr-1 h-4 w-4" />Tugaskan</Button><Button size="sm" variant="ghost" onClick={() => setUnitEdit(u)}>Ubah</Button></div>}
                    </div>);
                })}
              </CardContent></Card>
          ))}
          {isAdmin && (
            <Card><CardHeader className="pb-2"><CardTitle className="text-base">Peran global (lintas unit)</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground">Komite Mutu dan Direksi dapat melihat semua unit. Komite Mutu juga mengubah target, memverifikasi, dan mengunci laporan. Admin diatur lewat profil (role = admin).</p>
                <div className="flex flex-wrap gap-2">
                  <select className={`${SEL} min-w-64`} value={gUserId} onChange={(e) => setGUserId(e.target.value)}><option value="">Pilih pengguna…</option>{allUsers.map((u) => <option key={u.id} value={u.id}>{u.displayName} — {u.email}</option>)}</select>
                  <select className={SEL} value={gRole} onChange={(e) => setGRole(e.target.value as 'komite_mutu' | 'direksi')}>{(Object.keys(IMUT_GLOBAL_ROLE_LABEL) as ('komite_mutu' | 'direksi')[]).map((r) => <option key={r} value={r}>{IMUT_GLOBAL_ROLE_LABEL[r]}</option>)}</select>
                  <Button size="sm" onClick={grantGlobal} disabled={!gUserId}>Berikan peran</Button>
                </div>
                <div className="flex flex-wrap gap-1">{globalUsers.length === 0 ? <span className="text-xs text-muted-foreground">Belum ada.</span> : globalUsers.flatMap((u) => u.imutRoles.map((r) => (
                  <Badge key={u.id + r} variant="secondary" className="gap-1 text-[11px]">{u.displayName} · {IMUT_GLOBAL_ROLE_LABEL[r as 'komite_mutu' | 'direksi'] ?? r}<button aria-label="Cabut" onClick={() => revokeGlobal(u.id, r, u.imutRoles)} className="ml-0.5 text-red-600"><Trash2 className="h-3 w-3" /></button></Badge>)))}</div>
              </CardContent></Card>
          )}
        </>
      )}
      {assignFor && <AssignDialog unit={assignFor} onClose={() => setAssignFor(null)} onDone={async () => { setAssignFor(null); await load(); }} />}
      {unitEdit !== undefined && <UnitDialog unit={unitEdit} groups={groups} onClose={() => setUnitEdit(undefined)} onDone={async () => { setUnitEdit(undefined); await reload(); }} />}
    </div>
  );
}
