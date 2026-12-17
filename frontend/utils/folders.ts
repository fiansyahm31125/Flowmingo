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
