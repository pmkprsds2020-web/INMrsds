'use client';

import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Loader2, AlertTriangle } from 'lucide-react';
import {
  ACHIEVEMENT_LABEL, ACHIEVEMENT_STYLE, WORKFLOW_LABEL, WORKFLOW_STYLE,
  type AchievementStatus, type WorkflowStatus,
} from '@/types/imutUnit';
import { useImut } from './ImutContext';

export function AchievementBadge({ status, className = '' }: { status: AchievementStatus; className?: string }) {
  return <Badge variant="outline" className={`text-[10px] font-medium whitespace-nowrap ${ACHIEVEMENT_STYLE[status].badge} ${className}`}>{ACHIEVEMENT_LABEL[status]}</Badge>;
}

export function WorkflowBadge({ status }: { status: WorkflowStatus }) {
  return <Badge variant="outline" className={`text-[10px] font-medium whitespace-nowrap ${WORKFLOW_STYLE[status]}`}>{WORKFLOW_LABEL[status]}</Badge>;
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground max-w-3xl">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function LoadingBlock({ label = 'Memuat…' }: { label?: string }) {
  return <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{label}</div>;
}

export function ErrorBlock({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>{message}</span>
    </div>
  );
}

export function EmptyBlock({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">{children}</div>;
}

/** Pilihan tahun: tahun berjalan ± beberapa tahun. */
export function YearSelect() {
  const { year, setYear } = useImut();
  const now = new Date().getFullYear();
  const years = Array.from({ length: 7 }, (_, i) => now - 3 + i);
  if (!years.includes(year)) years.push(year);
  return (
    <select aria-label="Tahun" className="h-9 rounded-md border bg-background px-2 text-sm" value={year} onChange={(e) => setYear(Number(e.target.value))}>
      {years.sort().map((y) => <option key={y} value={y}>{y}</option>)}
    </select>
  );
}
