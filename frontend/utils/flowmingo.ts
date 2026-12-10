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

export interface FeatureTreeNode {
  feature: FeatureItem;
  depth: number;
  parentTitle: string | null;
  ancestorTitles: string[];
  children: FeatureTreeNode[];
  subtreeStats: SubtreeStats;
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
