export interface FolderTreeNode<TItem> {
  path: string;
  name: string;
  depth: number;
  children: FolderTreeNode<TItem>[];
  directItems: TItem[];
  totalCount: number;
}

export function normalizeFolderPath(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\/+|\/+$/g, '');
}

export function listAncestorPaths(folderPath: string): string[] {
  const clean = normalizeFolderPath(folderPath);
  if (!clean) return [];
  const parts = clean.split('/').filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    out.push(parts.slice(0, i + 1).join('/'));
  }
  return out;
}

export function collectOrderedFolderPaths(
  explicitPaths: string[],
  itemPaths: Array<string | undefined | null>,
): string[] {
  const set = new Set<string>();
  const addWithAncestors = (raw?: string | null) => {
    const clean = normalizeFolderPath(raw);
    if (!clean) return;
    for (const anc of listAncestorPaths(clean)) {
      set.add(anc);
    }
  };
  for (const p of explicitPaths) addWithAncestors(p);
  for (const p of itemPaths) addWithAncestors(p);
  return [...set];
}

export function buildFolderTree<TItem>(
  orderedPaths: string[],
  itemsByPath: Map<string, TItem[]>,
  fallbackRootName?: string,
): FolderTreeNode<TItem>[] {
  const nodeMap = new Map<string, FolderTreeNode<TItem>>();
  const roots: FolderTreeNode<TItem>[] = [];

  const ensureNode = (fullPath: string): FolderTreeNode<TItem> | null => {
    const clean = normalizeFolderPath(fullPath) || fallbackRootName || '';
    if (!clean) return null;
    const existing = nodeMap.get(clean);
    if (existing) return existing;

    const parts = clean.split('/').filter(Boolean);
    const name = parts[parts.length - 1] || clean;
    const depth = Math.max(0, parts.length - 1);
    const node: FolderTreeNode<TItem> = {
      path: clean,
      name,
      depth,
      children: [],
      directItems: itemsByPath.get(clean) ?? [],
      totalCount: 0,
    };
    nodeMap.set(clean, node);

    if (parts.length > 1) {
      const parentPath = parts.slice(0, -1).join('/');
      const parent = ensureNode(parentPath);
      if (parent && !parent.children.some((c) => c.path === clean)) {
        parent.children.push(node);
      }
    } else {
      roots.push(node);
    }
    return node;
  };

  for (const p of orderedPaths) {
    ensureNode(p);
  }
  for (const p of itemsByPath.keys()) {
    ensureNode(p);
  }

  const computeTotal = (n: FolderTreeNode<TItem>): number => {
    let sum = n.directItems.length;
    for (const c of n.children) sum += computeTotal(c);
    n.totalCount = sum;
    return sum;
  };
  for (const r of roots) computeTotal(r);
  return roots;
}

export function remapNestedPath(
  currentPath: string,
  oldPrefix: string,
  newPrefix: string,
): string {
  const cleanCur = normalizeFolderPath(currentPath);
  const cleanOld = normalizeFolderPath(oldPrefix);
  const cleanNew = normalizeFolderPath(newPrefix);
  if (!cleanCur || !cleanOld || !cleanNew) return cleanCur;
  if (cleanCur === cleanOld) return cleanNew;
  const slashPrefix = `${cleanOld}/`;
  if (cleanCur.startsWith(slashPrefix)) {
    return `${cleanNew}${cleanCur.slice(cleanOld.length)}`;
  }
  return cleanCur;
}

export const WIKI_COLLAPSED_STORAGE_KEY = 'flowmingo.wiki.collapsedFolders.v1';
export const SKILL_COLLAPSED_STORAGE_KEY = 'flowmingo.skills.collapsedFolders.v1';

export function loadCollapsedFolders(
  storageKey: string,
): Record<string, boolean> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const out: Record<string, boolean> = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      const clean = normalizeFolderPath(key);
      if (clean && val === true) {
        out[clean] = true;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveCollapsedFolders(
  storageKey: string,
  map: Record<string, boolean>,
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const compact: Record<string, boolean> = {};
    for (const [key, val] of Object.entries(map)) {
      const clean = normalizeFolderPath(key);
      if (clean && val === true) {
        compact[clean] = true;
      }
    }
    window.localStorage.setItem(storageKey, JSON.stringify(compact));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function remapCollapsedFolders(
  map: Record<string, boolean>,
  oldPrefix: string,
  newPrefix: string,
): Record<string, boolean> {
  const cleanOld = normalizeFolderPath(oldPrefix);
  const cleanNew = normalizeFolderPath(newPrefix);
  if (!cleanOld || !cleanNew || cleanOld === cleanNew) return map;
  const slashPrefix = `${cleanOld}/`;
  const next: Record<string, boolean> = {};
  for (const [key, val] of Object.entries(map)) {
    if (!val) continue;
    const cleanKey = normalizeFolderPath(key);
    if (!cleanKey) continue;
    if (cleanKey === cleanOld || cleanKey.startsWith(slashPrefix)) {
      const mapped = remapNestedPath(cleanKey, cleanOld, cleanNew);
      if (mapped) next[mapped] = true;
    } else {
      next[cleanKey] = true;
    }
  }
  return next;
}

export function removeCollapsedFolders(
  map: Record<string, boolean>,
  folderPrefix: string,
): Record<string, boolean> {
  const clean = normalizeFolderPath(folderPrefix);
  if (!clean) return map;
  const slashPrefix = `${clean}/`;
  const next: Record<string, boolean> = {};
  for (const [key, val] of Object.entries(map)) {
    if (!val) continue;
    const cleanKey = normalizeFolderPath(key);
    if (cleanKey && cleanKey !== clean && !cleanKey.startsWith(slashPrefix)) {
      next[cleanKey] = true;
    }
  }
  return next;
}
