'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { MonthlySummary } from '@/types/imutUnit';
import { fetchSummaries } from '@/lib/imutUnitData';
import { buildIndicatorYears, type IndicatorYear } from '@/lib/imutUnit/analytics';
import type { StatusBasis } from '@/lib/imutUnit/engine';
import { useImut } from './ImutContext';

/** Memuat ringkasan bulanan tahun aktif untuk seluruh unit yang boleh dilihat, lalu menyusun matriks capaian per indikator. */
export function useImutYear(basis: StatusBasis) {
  const { year, indicators, visibleUnits, installed } = useImut();
  const [summaries, setSummaries] = useState<MonthlySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!installed) { setLoading(false); return; }
    setLoading(true); setError(null);
    try { setSummaries(await fetchSummaries({ year })); }
    catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, [year, installed]);
  useEffect(() => { void load(); }, [load]);

  const visibleIds = useMemo(() => new Set(visibleUnits.map((u) => u.id)), [visibleUnits]);
  const years = useMemo<IndicatorYear[]>(
    () => buildIndicatorYears(indicators.filter((i) => i.isActive && visibleIds.has(i.unitId)), summaries, basis),
    [indicators, visibleIds, summaries, basis],
  );
  return { years, summaries, loading, error, reload: load };
}
