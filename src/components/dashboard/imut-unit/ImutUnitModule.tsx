'use client';

import { AlertTriangle, DatabaseZap } from 'lucide-react';
import { ImutProvider, useImut } from './ImutContext';
import { ImutDashboard } from './ImutDashboard';
import { ImutMasterIndicators } from './ImutMasterIndicators';
import { ImutInputForm } from './ImutInputForm';
import { ImutMonitoringMonthly, ImutMonitoringYearly } from './ImutMonitoring';
import { ImutAnalysisEval } from './ImutAnalysis';
import { ImutRtl } from './ImutRtl';
import { ImutReports } from './ImutReports';
import { ImutUnitAdmin } from './ImutUnitAdmin';
import { ImutAuditTrail } from './ImutAuditTrail';
import { LoadingBlock, ErrorBlock } from './imutUi';

/**
 * Titik integrasi modul INDIKATOR MUTU UNIT (IMUT Unit) ke src/app/page.tsx.
 * Tab yang dikenali (dari DashboardSidebar):
 *   imut-dashboard | imut-master | imut-input | imut-monthly | imut-yearly |
 *   imut-analysis | imut-rtl | imut-report | imut-units | imut-audit
 * Seluruh data memakai tabel imut_* (aditif). Hak akses ditegakkan RLS + RPC di database.
 */
interface Props { activeTab: string; userId: string; userName: string; role: string | null; onNavigate: (tab: string) => void }

function Body({ activeTab }: { activeTab: string }) {
  const { loading, installed, error, access, visibleUnits } = useImut();
  if (loading) return <LoadingBlock label="Memuat modul IMUT Unit…" />;
  if (error) return <ErrorBlock message={error} />;
  if (!installed) {
    return (
      <div className="mx-auto max-w-2xl rounded-lg border border-amber-300 bg-amber-50 p-6 text-sm text-amber-900">
        <p className="mb-2 flex items-center gap-2 font-semibold"><DatabaseZap className="h-5 w-5" />Database modul IMUT Unit belum disiapkan</p>
        <p>Jalankan dua berkas SQL berikut di Supabase SQL Editor (berurutan): <code>supabase/migration_imut_unit.sql</code> lalu <code>supabase/seed_imut_unit.sql</code>. Keduanya aman dijalankan ulang dan tidak mengubah data modul lain.</p>
      </div>
    );
  }
  const noAccess = !access.isAdmin && !access.isKomite && !access.isDireksi && visibleUnits.length === 0;
  const banner = noAccess ? (
    <div className="mb-4 flex gap-2 rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>Akun Anda belum ditugaskan ke unit kerja mana pun pada modul ini. Minta admin menambahkan penugasan di menu <b>Master Unit Kerja</b>.</span>
    </div>
  ) : null;

  let page;
  switch (activeTab) {
    case 'imut-master': page = <ImutMasterIndicators />; break;
    case 'imut-input': page = <ImutInputForm />; break;
    case 'imut-monthly': page = <ImutMonitoringMonthly />; break;
    case 'imut-yearly': page = <ImutMonitoringYearly />; break;
    case 'imut-analysis': page = <ImutAnalysisEval />; break;
    case 'imut-rtl': page = <ImutRtl />; break;
    case 'imut-report': page = <ImutReports />; break;
    case 'imut-units': page = <ImutUnitAdmin />; break;
    case 'imut-audit': page = <ImutAuditTrail />; break;
    default: page = <ImutDashboard />;
  }
  return <>{banner}{page}</>;
}

export function ImutUnitModule({ activeTab, userId, userName, role, onNavigate }: Props) {
  return (
    <ImutProvider userId={userId} userName={userName} role={role} onNavigate={onNavigate}>
      <Body activeTab={activeTab} />
    </ImutProvider>
  );
}
