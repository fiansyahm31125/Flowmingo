import { createStarterWorkspaceState } from '../data/starterWorkspace';
import type {
  FeatureItem,
  FeatureStatus,
  FlowmingoWorkspaceState,
} from '../types/flowmingo';

export function createInitialState(): FlowmingoWorkspaceState {
  return createStarterWorkspaceState();
}

export function nextFeatureStatus(current: FeatureStatus): FeatureStatus {
  if (current === 'belum') return 'proses';
  if (current === 'proses') return 'selesai';
  return 'belum';
}

export function getFeatureProgress(features: FeatureItem[]): {
  total: number;
  done: number;
  inProgress: number;
  todo: number;
  percent: number;
} {
  const total = features.length;
  const done = features.filter((f) => f.status === 'selesai').length;
  const inProgress = features.filter((f) => f.status === 'proses').length;
  const todo = features.filter((f) => f.status === 'belum').length;
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  return { total, done, inProgress, todo, percent };
}

export function filterFeatures(
  features: FeatureItem[],
  query: string,
  statusFilter: FeatureStatus | 'semua',
  moduleFilter: string,
): FeatureItem[] {
  const needle = query.trim().toLowerCase();
  return features.filter((feat) => {
    if (statusFilter !== 'semua' && feat.status !== statusFilter) return false;
    if (moduleFilter !== 'semua' && feat.module !== moduleFilter) return false;
    if (!needle) return true;
    return (
      feat.title.toLowerCase().includes(needle) ||
      feat.description.toLowerCase().includes(needle) ||
      feat.module.toLowerCase().includes(needle) ||
      feat.files.some((file) => file.toLowerCase().includes(needle))
    );
  });
}
