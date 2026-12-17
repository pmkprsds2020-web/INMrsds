'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ImutAccess, ImutIndicator, ImutUnit } from '@/types/imutUnit';
import { emptyAccess, canViewAllUnits, canViewUnit } from '@/types/imutUnit';
import { fetchIndicators, fetchUnits, loadImutAccess } from '@/lib/imutUnitData';

interface ImutCtx {
  userId: string;
  userName: string;
  access: ImutAccess;
  installed: boolean;
  loading: boolean;
  error: string | null;
  units: ImutUnit[];
  /** unit yang boleh dilihat pengguna (semua bila admin/komite/direksi). */
  visibleUnits: ImutUnit[];
  indicators: ImutIndicator[];
  year: number;
  setYear: (y: number) => void;
  reload: () => Promise<void>;
  onNavigate: (tab: string) => void;
}

const Ctx = createContext<ImutCtx | null>(null);
export function useImut(): ImutCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useImut harus dipakai di dalam <ImutProvider>');
  return v;
}

export function ImutProvider({ userId, userName, role, onNavigate, children }: {
  userId: string; userName: string; role: string | null; onNavigate: (tab: string) => void; children: ReactNode;
}) {
  const [access, setAccess] = useState<ImutAccess>(emptyAccess());
  const [installed, setInstalled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [units, setUnits] = useState<ImutUnit[]>([]);
  const [indicators, setIndicators] = useState<ImutIndicator[]>([]);
  const [year, setYear] = useState<number>(new Date().getFullYear());

  const reload = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const { access: a, installed: ok } = await loadImutAccess(userId, role);
      setAccess(a); setInstalled(ok);
      if (ok) {
        const [u, i] = await Promise.all([fetchUnits(), fetchIndicators()]);
        setUnits(u); setIndicators(i);
      }
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, [userId, role]);

  useEffect(() => { void reload(); }, [reload]);

  const visibleUnits = useMemo(
    () => (canViewAllUnits(access) ? units : units.filter((u) => canViewUnit(access, u.id))).filter((u) => u.isActive || canViewAllUnits(access)),
    [units, access],
  );

  const value = useMemo<ImutCtx>(() => ({ userId, userName, access, installed, loading, error, units, visibleUnits, indicators, year, setYear, reload, onNavigate }),
    [userId, userName, access, installed, loading, error, units, visibleUnits, indicators, year, reload, onNavigate]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
