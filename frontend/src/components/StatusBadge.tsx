import type { ReviewStatus } from '../types.ts';

const STATUS_CONFIG: Record<
  ReviewStatus,
  { label: string; className: string; icon: string }
> = {
  pending: {
    label: 'Pendente',
    className: 'badge badge-pending',
    icon: 'M12 2a10 10 0 100 20 10 10 0 000-20zm1 10V6h-2v7l5 3 1-1.7-4-2.3z',
  },
  processing: {
    label: 'Processando',
    className: 'badge badge-processing',
    icon: 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.66-5.66l1.41-1.41M4.93 19.07l1.41-1.41m0-11.32L4.93 4.93m14.14 14.14l-1.41-1.41',
  },
  retry_waiting: {
    label: 'Aguardando Retry',
    className: 'badge badge-retry',
    icon: 'M4 12a8 8 0 018-8 8 8 0 016.95 4M20 4v4h-4M20 12a8 8 0 01-8 8 8 8 0 01-6.95-4M4 20v-4h4',
  },
  completed: {
    label: 'Concluído',
    className: 'badge badge-completed',
    icon: 'M5 13l4 4L19 7',
  },
  failed: {
    label: 'Falhou',
    className: 'badge badge-failed',
    icon: 'M6 6l12 12M18 6L6 18',
  },
};

export function StatusBadge({ status }: { status: ReviewStatus }) {
  const config = STATUS_CONFIG[status];
  return (
    <span className={config.className}>
      <svg
        width="11"
        height="11"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ flexShrink: 0 }}
        aria-hidden="true"
      >
        <path d={config.icon} />
      </svg>
      {config.label}
    </span>
  );
}