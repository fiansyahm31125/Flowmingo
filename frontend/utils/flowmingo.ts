import { createStarterWorkspaceState } from '../data/starterWorkspace';
import type {
  FeatureItem,
  FeatureStatus,
  FlowmingoWorkspaceState,
} from '../types/flowmingo';

export interface SubtreeStats {
  total: number;
  done: number;
  inProgress: number;
  todo: number;
}

export interface FeatureTimeline {
  earliestDate: string | null;
  latestDate: string | null;
  subtaskEarliest: string | null;
  subtaskLatest: string | null;
  durationDays: number | null;
  dateCount: number;
  fromSubtasks: boolean;
}

export interface FeatureTreeNode {
  feature: FeatureItem;
  depth: number;
  parentTitle: string | null;
  ancestorTitles: string[];
  children: FeatureTreeNode[];
  subtreeStats: SubtreeStats;
  timeline: FeatureTimeline;
  matchedDirectly: boolean;
}

export interface FeatureParentOption {
  id: string;
  label: string;
  depth: number;
  module: string;
}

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

function cleanParentId(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

/**
 * Returns the ordered chain of ancestor features from root-most down to immediate parent.
 * Safe against cycles and missing parents.
 */
export function getFeatureAncestors(
  featureId: string,
  features: FeatureItem[],
): FeatureItem[] {
  const byId = new Map<string, FeatureItem>();
  for (const feat of features) {
    byId.set(feat.id, feat);
  }

  const start = byId.get(featureId);
  if (!start) return [];

  const ancestors: FeatureItem[] = [];
  const visited = new Set<string>([featureId]);
  let cursor = cleanParentId(start.parentId);

  while (cursor) {
    if (visited.has(cursor)) break;
    const parent = byId.get(cursor);
    if (!parent) break;
    ancestors.unshift(parent);
    visited.add(cursor);
    cursor = cleanParentId(parent.parentId);
  }

  return ancestors;
}

/**
 * Checks whether setting `proposedParentId` as parent of `featureId` would create a cycle.
 */
export function wouldCreateCycle(
  featureId: string,
  proposedParentId: string | null | undefined,
  features: FeatureItem[],
): boolean {
  const targetParent = cleanParentId(proposedParentId);
  if (!targetParent) return false;
  if (targetParent === featureId) return true;

  const byId = new Map<string, FeatureItem>();
  for (const feat of features) {
    byId.set(feat.id, feat);
  }

  const visited = new Set<string>([featureId]);
  let cursor: string | null = targetParent;
  while (cursor) {
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    const node = byId.get(cursor);
    if (!node) break;
    cursor = cleanParentId(node.parentId);
  }

  return false;
}

function breaksCycleWithMap(
  featureId: string,
  parentId: string,
  byId: Map<string, FeatureItem>,
): boolean {
  const visited = new Set<string>([featureId]);
  let cursor: string | null = parentId;
  while (cursor) {
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    const parent = byId.get(cursor);
    if (!parent) return false;
    cursor = cleanParentId(parent.parentId);
  }
  return false;
}

function computeSubtreeStats(children: FeatureTreeNode[]): SubtreeStats {
  const stats: SubtreeStats = { total: 0, done: 0, inProgress: 0, todo: 0 };
  for (const child of children) {
    stats.total += 1 + child.subtreeStats.total;
    if (child.feature.status === 'selesai') stats.done += 1;
    else if (child.feature.status === 'proses') stats.inProgress += 1;
    else stats.todo += 1;

    stats.done += child.subtreeStats.done;
    stats.inProgress += child.subtreeStats.inProgress;
    stats.todo += child.subtreeStats.todo;
  }
  return stats;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validIsoDate(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, 10);
  return ISO_DATE_RE.test(trimmed) ? trimmed : null;
}

export function computeFeatureTimeline(
  featureId: string,
  features: FeatureItem[],
): FeatureTimeline {
  const byId = new Map<string, FeatureItem>();
  const childrenMap = new Map<string, FeatureItem[]>();
  for (const f of features) {
    byId.set(f.id, f);
    const pid = cleanParentId(f.parentId);
    if (pid && pid !== f.id) {
      const list = childrenMap.get(pid) ?? [];
      list.push(f);
      childrenMap.set(pid, list);
    }
  }

  const root = byId.get(featureId);
  if (!root) {
    return {
      earliestDate: null,
      latestDate: null,
      subtaskEarliest: null,
      subtaskLatest: null,
      durationDays: null,
      dateCount: 0,
      fromSubtasks: false,
    };
  }

  const allDates: string[] = [];
  const subtaskDates: string[] = [];
  const visited = new Set<string>([root.id]);

  const ownStart = validIsoDate(root.startDate);
  const ownDue = validIsoDate(root.dueDate);
  if (ownStart) allDates.push(ownStart);
  if (ownDue) allDates.push(ownDue);

  for (const chk of root.checklist ?? []) {
    const cs = validIsoDate(chk.startDate);
    const cd = validIsoDate(chk.dueDate);
    if (cs) {
      allDates.push(cs);
      subtaskDates.push(cs);
    }
    if (cd) {
      allDates.push(cd);
      subtaskDates.push(cd);
    }
  }

  const stack = [...(childrenMap.get(root.id) ?? [])];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (visited.has(cur.id)) continue;
    visited.add(cur.id);
    const sd = validIsoDate(cur.startDate);
    const dd = validIsoDate(cur.dueDate);
    if (sd) {
      allDates.push(sd);
      subtaskDates.push(sd);
    }
    if (dd) {
      allDates.push(dd);
      subtaskDates.push(dd);
    }
    for (const chk of cur.checklist ?? []) {
      const cs = validIsoDate(chk.startDate);
      const cd = validIsoDate(chk.dueDate);
      if (cs) {
        allDates.push(cs);
        subtaskDates.push(cs);
      }
      if (cd) {
        allDates.push(cd);
        subtaskDates.push(cd);
      }
    }
    for (const child of childrenMap.get(cur.id) ?? []) {
      if (!visited.has(child.id)) stack.push(child);
    }
  }

  allDates.sort();
  subtaskDates.sort();

  const earliestDate = allDates.length > 0 ? allDates[0] : null;
  const latestDate = allDates.length > 0 ? allDates[allDates.length - 1] : null;
  const subtaskEarliest = subtaskDates.length > 0 ? subtaskDates[0] : null;
  const subtaskLatest =
    subtaskDates.length > 0 ? subtaskDates[subtaskDates.length - 1] : null;

  let durationDays: number | null = null;
  if (earliestDate && latestDate) {
    const startMs = Date.parse(`${earliestDate}T00:00:00Z`);
    const endMs = Date.parse(`${latestDate}T00:00:00Z`);
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs)) {
      durationDays = Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1);
    }
  }

  return {
    earliestDate,
    latestDate,
    subtaskEarliest,
    subtaskLatest,
    durationDays,
    dateCount: allDates.length,
    fromSubtasks: subtaskDates.length > 0,
  };
}

const SHORT_MONTHS_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

export function formatShortDateId(isoDate: string): string {
  const clean = validIsoDate(isoDate);
  if (!clean) return isoDate;
  const [y, m, d] = clean.split('-').map(Number);
  const mon = SHORT_MONTHS_ID[(m || 1) - 1] ?? String(m);
  const currentYear = new Date().getFullYear();
  return y === currentYear ? `${d} ${mon}` : `${d} ${mon} ${y}`;
}

export function buildFeatureTree(features: FeatureItem[]): FeatureTreeNode[] {
  const byId = new Map<string, FeatureItem>();
  for (const feat of features) {
    byId.set(feat.id, feat);
  }

  const childrenMap = new Map<string, FeatureItem[]>();
  const roots: FeatureItem[] = [];

  for (const feat of features) {
    const pid = cleanParentId(feat.parentId);
    const hasValidParent =
      pid !== null &&
      pid !== feat.id &&
      byId.has(pid) &&
      !breaksCycleWithMap(feat.id, pid, byId);

    if (hasValidParent && pid) {
      const list = childrenMap.get(pid) ?? [];
      list.push(feat);
      childrenMap.set(pid, list);
    } else {
      roots.push(feat);
    }
  }

  const visitedBuild = new Set<string>();

  function buildNode(
    feat: FeatureItem,
    depth: number,
    ancestorTitles: string[],
  ): FeatureTreeNode {
    visitedBuild.add(feat.id);
    const rawChildren = childrenMap.get(feat.id) ?? [];
    const childAncestors = [...ancestorTitles, feat.title];
    const children = rawChildren
      .filter((child) => !visitedBuild.has(child.id))
      .map((child) => buildNode(child, depth + 1, childAncestors));

    const parentTitle =
      ancestorTitles.length > 0 ? ancestorTitles[ancestorTitles.length - 1] : null;

    return {
      feature: feat,
      depth,
      parentTitle,
      ancestorTitles,
      children,
      subtreeStats: computeSubtreeStats(children),
      timeline: computeFeatureTimeline(feat.id, features),
      matchedDirectly: true,
    };
  }

  return roots.map((root) => buildNode(root, 0, []));
}

export function featureMatchesFilter(
  feat: FeatureItem,
  query: string,
  statusFilter: FeatureStatus | 'semua',
  moduleFilter: string,
): boolean {
  const needle = query.trim().toLowerCase();
  if (statusFilter !== 'semua' && feat.status !== statusFilter) return false;
  if (moduleFilter !== 'semua' && feat.module !== moduleFilter) return false;
  if (!needle) return true;
  return (
    feat.title.toLowerCase().includes(needle) ||
    feat.description.toLowerCase().includes(needle) ||
    feat.module.toLowerCase().includes(needle) ||
    feat.files.some((file) => file.toLowerCase().includes(needle))
  );
}

export function filterFeatures(
  features: FeatureItem[],
  query: string,
  statusFilter: FeatureStatus | 'semua',
  moduleFilter: string,
): FeatureItem[] {
  return features.filter((feat) =>
    featureMatchesFilter(feat, query, statusFilter, moduleFilter),
  );
}

/**
 * Filters a feature tree while retaining ancestor root branches when any descendant matches,
 * so users always see which root feature a matching sub-feature belongs to.
 */
export function filterFeatureTree(
  features: FeatureItem[],
  query: string,
  statusFilter: FeatureStatus | 'semua',
  moduleFilter: string,
): FeatureTreeNode[] {
  const tree = buildFeatureTree(features);
  const needle = query.trim().toLowerCase();
  const hasFilter =
    Boolean(needle) || statusFilter !== 'semua' || moduleFilter !== 'semua';

  if (!hasFilter) return tree;

  function pruneNode(node: FeatureTreeNode): FeatureTreeNode | null {
    const direct = featureMatchesFilter(
      node.feature,
      needle,
      statusFilter,
      moduleFilter,
    );
    const prunedChildren = node.children
      .map(pruneNode)
      .filter((n): n is FeatureTreeNode => n !== null);

    if (!direct && prunedChildren.length === 0) {
      return null;
    }

    return {
      ...node,
      children: prunedChildren,
      subtreeStats: computeSubtreeStats(prunedChildren),
      matchedDirectly: direct,
    };
  }

  return tree.map(pruneNode).filter((n): n is FeatureTreeNode => n !== null);
}

export function flattenFeatureOptions(
  features: FeatureItem[],
  excludeFeatureId?: string,
): FeatureParentOption[] {
  const tree = buildFeatureTree(features);
  const options: FeatureParentOption[] = [];

  function walk(nodes: FeatureTreeNode[]) {
    for (const node of nodes) {
      if (node.feature.id === excludeFeatureId) {
        continue;
      }
      options.push({
        id: node.feature.id,
        label: node.feature.title,
        depth: node.depth,
        module: node.feature.module,
      });
      walk(node.children);
    }
  }

  walk(tree);
  return options;
}
