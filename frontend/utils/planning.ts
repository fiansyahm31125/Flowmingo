import type {
  FeatureItem,
  FeatureStatus,
  ScreenAnnotation,
  ScreenAsset,
  ScreenItem,
  ScreenStatus,
  ScreenType,
} from '../types/flowmingo';
import { normalizeFolderPath, remapNestedPath } from './folders';
import { slugify } from './graph';

export const SCREEN_TYPES: ScreenType[] = [
  'page',
  'modal',
  'drawer',
  'tab',
  'component',
];

export const SCREEN_STATUSES: ScreenStatus[] = [
  'draft',
  'review',
  'approved',
  'implemented',
];

export const SCREEN_TYPE_LABELS: Record<ScreenType, string> = {
  page: 'PAGE',
  modal: 'MODAL',
  drawer: 'DRAWER',
  tab: 'TAB',
  component: 'COMP',
};

export const SCREEN_STATUS_LABELS: Record<ScreenStatus, string> = {
  draft: 'Draft',
  review: 'Review',
  approved: 'Approved',
  implemented: 'Implemented',
};

export const PLANNING_COLLAPSED_STORAGE_KEY =
  'flowmingo.planning.collapsedModules.v1';

export interface PlanningEdge {
  id: string;
  source: string;
  target: string;
  kind: 'parent' | 'action' | 'flow';
  label?: string;
  linkId?: string;
}

export interface ScreenTreeNode {
  screen: ScreenItem;
  depth: number;
  children: ScreenTreeNode[];
}

export function createScreenId(): string {
  return `scr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createAssetId(): string {
  return `ast_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createAnnotationId(): string {
  return `ann_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createFlowLinkId(): string {
  return `flw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createHotspotId(): string {
  return `hst_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function isSafeAssetUrl(raw?: string | null): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (trimmed.startsWith('data:image/')) {
    return !trimmed.toLowerCase().startsWith('data:image/svg+xml;');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function parseFigmaFrameUrl(
  raw?: string | null,
): { fileKey: string; nodeId: string | null } | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    if (
      url.protocol !== 'https:' ||
      !(
        url.hostname === 'figma.com' ||
        url.hostname === 'www.figma.com' ||
        url.hostname.endsWith('.figma.com')
      )
    ) {
      return null;
    }
    const segs = url.pathname.split('/').filter(Boolean);
    const kindIdx = segs.findIndex((s) =>
      ['design', 'file', 'proto', 'board'].includes(s),
    );
    const fileKey = kindIdx >= 0 ? segs[kindIdx + 1] ?? '' : '';
    if (!fileKey) return null;
    const rawNodeId = url.searchParams.get('node-id')?.trim() || '';
    const nodeId = rawNodeId ? rawNodeId.replace(/-/g, ':') : null;
    return { fileKey, nodeId };
  } catch {
    return null;
  }
}

export function getAssetImageUrl(
  asset: ScreenAsset | null | undefined,
  slot: 'before' | 'after' = 'before',
): string | null {
  if (!asset) return null;
  if (slot === 'after') {
    if (asset.afterDataUrl && isSafeAssetUrl(asset.afterDataUrl)) {
      return asset.afterDataUrl;
    }
    if (asset.afterExternalUrl && isSafeAssetUrl(asset.afterExternalUrl)) {
      return asset.afterExternalUrl;
    }
    return null;
  }
  if (asset.dataUrl && isSafeAssetUrl(asset.dataUrl)) {
    return asset.dataUrl;
  }
  if (
    asset.externalUrl &&
    asset.sourceType !== 'figma' &&
    isSafeAssetUrl(asset.externalUrl)
  ) {
    return asset.externalUrl;
  }
  return null;
}

export function getPrimaryAsset(screen: ScreenItem): ScreenAsset | null {
  if (!screen.assets.length) return null;
  return (
    screen.assets.find((a) => a.isPrimary) ??
    [...screen.assets].sort((a, b) => a.order - b.order)[0] ??
    null
  );
}

export function countScreenAnnotations(screen: ScreenItem): number {
  return screen.assets.reduce((acc, a) => acc + a.annotations.length, 0);
}

export function renumberAnnotations(
  annotations: ScreenAnnotation[],
): ScreenAnnotation[] {
  return annotations.map((ann, idx) => ({
    ...ann,
    number: idx + 1,
  }));
}

export function clampPercent(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(Math.min(100, Math.max(0, val)) * 10) / 10;
}

export function getPlanningEdges(screens: ScreenItem[]): PlanningEdge[] {
  const validIds = new Set(screens.map((s) => s.id));
  const edges: PlanningEdge[] = [];
  const seen = new Set<string>();

  for (const screen of screens) {
    if (
      screen.parentScreenId &&
      screen.parentScreenId !== screen.id &&
      validIds.has(screen.parentScreenId)
    ) {
      const id = `parent:${screen.parentScreenId}->${screen.id}`;
      if (!seen.has(id)) {
        seen.add(id);
        edges.push({
          id,
          source: screen.parentScreenId,
          target: screen.id,
          kind: 'parent',
          label: screen.triggerLabel ?? undefined,
        });
      }
    }

    for (const link of screen.flowLinks ?? []) {
      if (
        link.targetScreenId &&
        link.targetScreenId !== screen.id &&
        validIds.has(link.targetScreenId)
      ) {
        const id = `flow:${screen.id}->${link.targetScreenId}:${link.id}`;
        if (!seen.has(id)) {
          seen.add(id);
          edges.push({
            id,
            source: screen.id,
            target: link.targetScreenId,
            kind: 'flow',
            label: link.label?.trim() || undefined,
            linkId: link.id,
          });
        }
      }
    }

    for (const asset of screen.assets) {
      for (const ann of asset.annotations) {
        if (
          ann.targetScreenId &&
          ann.targetScreenId !== screen.id &&
          validIds.has(ann.targetScreenId)
        ) {
          const id = `action:${screen.id}->${ann.targetScreenId}:${ann.number}`;
          if (!seen.has(id)) {
            seen.add(id);
            edges.push({
              id,
              source: screen.id,
              target: ann.targetScreenId,
              kind: 'action',
              label: `#${ann.number} ${ann.label}`.trim(),
            });
          }
        }
      }
    }
  }

  return edges;
}

export function buildScreenTree(screens: ScreenItem[]): ScreenTreeNode[] {
  const byId = new Map<string, ScreenItem>();
  for (const s of screens) byId.set(s.id, s);

  const childrenMap = new Map<string, ScreenItem[]>();
  const roots: ScreenItem[] = [];

  for (const s of screens) {
    const pid = s.parentScreenId;
    if (pid && pid !== s.id && byId.has(pid)) {
      const list = childrenMap.get(pid) ?? [];
      list.push(s);
      childrenMap.set(pid, list);
    } else {
      roots.push(s);
    }
  }

  const visited = new Set<string>();
  const buildNode = (screen: ScreenItem, depth: number): ScreenTreeNode => {
    visited.add(screen.id);
    const kids = (childrenMap.get(screen.id) ?? []).filter(
      (k) => !visited.has(k.id),
    );
    return {
      screen,
      depth,
      children: kids.map((k) => buildNode(k, depth + 1)),
    };
  };

  return roots.map((r) => buildNode(r, 0));
}

export function moveScreenWithDisconnect(
  screens: ScreenItem[],
  screenId: string,
  targetModule: string,
  nextParentScreenId?: string | null,
): { screens: ScreenItem[]; disconnectedCount: number } {
  const moving = screens.find((s) => s.id === screenId);
  if (!moving) return { screens, disconnectedCount: 0 };

  const oldFolder = normalizeFolderPath(moving.module) || 'Umum';
  const newFolder = normalizeFolderPath(targetModule) || 'Umum';
  const folderChanged = oldFolder !== newFolder;

  // Build map of screenId -> normalized module after this move
  const folderById = new Map<string, string>();
  for (const s of screens) {
    folderById.set(
      s.id,
      s.id === screenId ? newFolder : normalizeFolderPath(s.module) || 'Umum',
    );
  }

  let disconnectedCount = 0;
  const now = new Date().toISOString();

  const updated = screens.map((s) => {
    if (s.id === screenId) {
      let parentId =
        nextParentScreenId !== undefined ? nextParentScreenId : s.parentScreenId ?? null;
      if (parentId === s.id) parentId = null;
      if (folderChanged && parentId && folderById.get(parentId) !== newFolder) {
        parentId = null;
        disconnectedCount += 1;
      }

      const flowLinks = folderChanged
        ? (s.flowLinks ?? []).filter((l) => {
            const keep = folderById.get(l.targetScreenId) === newFolder;
            if (!keep) disconnectedCount += 1;
            return keep;
          })
        : s.flowLinks;

      const hotspots = folderChanged
        ? (s.hotspots ?? []).filter((h) => {
            const keep = folderById.get(h.targetScreenId) === newFolder;
            if (!keep) disconnectedCount += 1;
            return keep;
          })
        : s.hotspots;

      const assets = folderChanged
        ? s.assets.map((asset) => ({
            ...asset,
            annotations: asset.annotations.map((ann) => {
              if (ann.targetScreenId && folderById.get(ann.targetScreenId) !== newFolder) {
                disconnectedCount += 1;
                return { ...ann, targetScreenId: null };
              }
              return ann;
            }),
          }))
        : s.assets;

      return {
        ...s,
        module: newFolder,
        parentScreenId: parentId,
        flowLinks,
        hotspots,
        assets,
        updatedAt: now,
      };
    }

    if (!folderChanged) return s;

    // Other screens: disconnect links pointing INTO the moved screen if they are in a different folder
    const otherFolder = folderById.get(s.id) ?? 'Umum';
    if (otherFolder === newFolder) return s;

    let changed = false;
    let parentId = s.parentScreenId ?? null;
    if (parentId === screenId) {
      parentId = null;
      disconnectedCount += 1;
      changed = true;
    }

    const flowLinks = (s.flowLinks ?? []).filter((l) => {
      if (l.targetScreenId === screenId) {
        disconnectedCount += 1;
        changed = true;
        return false;
      }
      return true;
    });

    const hotspots = (s.hotspots ?? []).filter((h) => {
      if (h.targetScreenId === screenId) {
        disconnectedCount += 1;
        changed = true;
        return false;
      }
      return true;
    });

    const assets = s.assets.map((asset) => {
      let assetChanged = false;
      const annotations = asset.annotations.map((ann) => {
        if (ann.targetScreenId === screenId) {
          disconnectedCount += 1;
          assetChanged = true;
          changed = true;
          return { ...ann, targetScreenId: null };
        }
        return ann;
      });
      return assetChanged ? { ...asset, annotations } : asset;
    });

    if (!changed) return s;
    return {
      ...s,
      parentScreenId: parentId,
      flowLinks,
      hotspots,
      assets,
      updatedAt: now,
    };
  });

  return { screens: updated, disconnectedCount };
}

export function moveFolderWithDisconnect(
  screens: ScreenItem[],
  fromFolder: string,
  targetParentFolder: string,
): { screens: ScreenItem[]; disconnectedCount: number; newPath: string } {
  const cleanFrom = normalizeFolderPath(fromFolder);
  if (!cleanFrom) return { screens, disconnectedCount: 0, newPath: '' };
  const leaf = cleanFrom.split('/').pop() || cleanFrom;
  const cleanTargetParent = normalizeFolderPath(targetParentFolder);
  const newPath = cleanTargetParent ? `${cleanTargetParent}/${leaf}` : leaf;

  if (newPath === cleanFrom || newPath.startsWith(`${cleanFrom}/`)) {
    return { screens, disconnectedCount: 0, newPath: cleanFrom };
  }

  const slashFrom = `${cleanFrom}/`;
  const inSubtree = new Set<string>();
  for (const s of screens) {
    const mod = normalizeFolderPath(s.module) || 'Umum';
    if (mod === cleanFrom || mod.startsWith(slashFrom)) {
      inSubtree.add(s.id);
    }
  }

  let disconnectedCount = 0;
  const now = new Date().toISOString();
  const next = screens.map((s) => {
    const mod = normalizeFolderPath(s.module) || 'Umum';
    const isMoved = inSubtree.has(s.id);
    const mappedMod = isMoved ? remapNestedPath(mod, cleanFrom, newPath) : mod;

    let changed = isMoved && mappedMod !== mod;
    let parentId = s.parentScreenId ?? null;
    if (parentId && isMoved !== inSubtree.has(parentId)) {
      parentId = null;
      disconnectedCount += 1;
      changed = true;
    }

    const flowLinks = (s.flowLinks ?? []).filter((l) => {
      if (isMoved !== inSubtree.has(l.targetScreenId)) {
        disconnectedCount += 1;
        changed = true;
        return false;
      }
      return true;
    });

    const hotspots = (s.hotspots ?? []).filter((h) => {
      if (isMoved !== inSubtree.has(h.targetScreenId)) {
        disconnectedCount += 1;
        changed = true;
        return false;
      }
      return true;
    });

    const assets = s.assets.map((asset) => {
      let assetChanged = false;
      const annotations = asset.annotations.map((ann) => {
        if (ann.targetScreenId && isMoved !== inSubtree.has(ann.targetScreenId)) {
          disconnectedCount += 1;
          assetChanged = true;
          changed = true;
          return { ...ann, targetScreenId: null };
        }
        return ann;
      });
      return assetChanged ? { ...asset, annotations } : asset;
    });

    if (!changed) return s;
    return {
      ...s,
      module: mappedMod,
      parentScreenId: parentId,
      flowLinks,
      hotspots,
      assets,
      updatedAt: now,
    };
  });

  return { screens: next, disconnectedCount, newPath };
}

export function renamePlanningFolder(
  screens: ScreenItem[],
  fromFolder: string,
  newFullPath: string,
): ScreenItem[] {
  const cleanFrom = normalizeFolderPath(fromFolder);
  const cleanTo = normalizeFolderPath(newFullPath);
  if (!cleanFrom || !cleanTo || cleanFrom === cleanTo) return screens;
  const slashFrom = `${cleanFrom}/`;
  const now = new Date().toISOString();
  return screens.map((s) => {
    const mod = normalizeFolderPath(s.module) || 'Umum';
    if (mod === cleanFrom || mod.startsWith(slashFrom)) {
      return {
        ...s,
        module: remapNestedPath(mod, cleanFrom, cleanTo),
        updatedAt: now,
      };
    }
    return s;
  });
}

export function removeScreenCascade(
  screens: ScreenItem[],
  screenId: string,
): ScreenItem[] {
  return screens
    .filter((s) => s.id !== screenId)
    .map((s) => ({
      ...s,
      parentScreenId: s.parentScreenId === screenId ? null : s.parentScreenId,
      flowLinks: (s.flowLinks ?? []).filter((l) => l.targetScreenId !== screenId),
      hotspots: (s.hotspots ?? []).filter((h) => h.targetScreenId !== screenId),
      assets: s.assets.map((asset) => ({
        ...asset,
        annotations: asset.annotations.map((ann) =>
          ann.targetScreenId === screenId
            ? { ...ann, targetScreenId: null }
            : ann,
        ),
      })),
    }));
}

export function screenStatusToFeatureStatus(
  status: ScreenStatus,
): FeatureStatus {
  if (status === 'implemented') return 'selesai';
  if (status === 'approved' || status === 'review') return 'proses';
  return 'belum';
}

export function buildFeatureFromScreen(
  screen: ScreenItem,
  existingFeature?: FeatureItem | null,
): FeatureItem {
  const now = new Date().toISOString();
  const baseId = existingFeature?.id ?? `feat-${slugify(screen.title)}-${screen.id.slice(-4)}`;
  return {
    id: baseId,
    title: screen.title,
    description: [
      screen.summary || `Implementasi ${SCREEN_TYPE_LABELS[screen.type]} ${screen.title}`,
      screen.route ? `Route: ${screen.route}` : '',
      screen.triggerLabel ? `Trigger: ${screen.triggerLabel}` : '',
      screen.dataContract ? `API/Data Contract:\n${screen.dataContract}` : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
    module: screen.module || 'Umum',
    projectId: screen.projectId ?? null,
    status: existingFeature?.status ?? screenStatusToFeatureStatus(screen.status),
    parentId: existingFeature?.parentId ?? null,
    startDate: existingFeature?.startDate,
    dueDate: existingFeature?.dueDate,
    priority: screen.priority,
    checklist: screen.acceptanceCriteria.map((c) => ({ ...c })),
    files: existingFeature?.files ?? [],
    wikiSlug: screen.wikiSlug ?? existingFeature?.wikiSlug ?? null,
    relatedFeatureIds: existingFeature?.relatedFeatureIds ?? [],
    source: existingFeature?.source ?? 'user',
    updatedAt: now,
  };
}

export function formatPlanningSpecMarkdown(
  screen: ScreenItem,
  allScreens: ScreenItem[],
  features: FeatureItem[] = [],
): string {
  const screenById = new Map(allScreens.map((s) => [s.id, s]));
  const lines: string[] = [];
  lines.push(`# [${SCREEN_TYPE_LABELS[screen.type]}] ${screen.title}`);
  lines.push('');
  lines.push(`- **Modul:** ${screen.module || 'Umum'}`);
  lines.push(`- **Tipe:** ${screen.type}`);
  lines.push(`- **Status:** ${SCREEN_STATUS_LABELS[screen.status]}`);
  lines.push(`- **Prioritas:** ${screen.priority}`);
  if (screen.route) lines.push(`- **Route:** \`${screen.route}\``);
  if (screen.triggerLabel) lines.push(`- **Trigger:** ${screen.triggerLabel}`);
  if (screen.parentScreenId) {
    const parent = screenById.get(screen.parentScreenId);
    if (parent) lines.push(`- **Induk:** ${parent.title} (${parent.type})`);
  }
  if (screen.tags.length > 0) {
    lines.push(`- **Tags:** ${screen.tags.map((t) => `#${t}`).join(' ')}`);
  }
  if (screen.featureIds.length > 0) {
    const linked = screen.featureIds
      .map((id) => features.find((f) => f.id === id)?.title ?? id)
      .join(', ');
    lines.push(`- **Feature Terkait:** ${linked}`);
  }
  if (screen.wikiSlug) {
    lines.push(`- **Wiki:** [[${screen.wikiSlug}]]`);
  }
  if (screen.figmaFrameUrl || screen.figmaNodeId) {
    const goal = screen.fidelityGoal === 'reference' ? 'Referensi visual' : '1:1 Pixel-Accurate';
    lines.push(`- **Target Fidelity:** ${goal}`);
    if (screen.figmaFrameUrl) {
      lines.push(`- **Figma Frame URL:** ${screen.figmaFrameUrl}`);
    }
    if (screen.figmaNodeId) {
      lines.push(`- **Figma Node ID:** \`${screen.figmaNodeId}\``);
    }
    if (screen.figmaFrameSize) {
      lines.push(`- **Ukuran Frame:** \`${screen.figmaFrameSize}\``);
    }
  }

  if (screen.summary.trim()) {
    lines.push('', '## Deskripsi & User Flow', '', screen.summary.trim());
  }

  if (screen.dataContract?.trim()) {
    lines.push('', '## Data / API Contract', '', '```', screen.dataContract.trim(), '```');
  }

  if (screen.assets.length > 0) {
    lines.push('', '## Mockup & Anotasi Komponen');
    for (const asset of [...screen.assets].sort((a, b) => a.order - b.order)) {
      const hasBefore = Boolean(asset.dataUrl || asset.externalUrl);
      const hasAfter = Boolean(asset.afterDataUrl || asset.afterExternalUrl);
      lines.push(
        '',
        `### ${asset.label} (${asset.state} · ${asset.viewport})${asset.isPrimary ? ' — Primary' : ''}`,
      );
      lines.push(
        `- **Before (Figma):** ${hasBefore ? asset.externalUrl || 'Terlampir (gambar lokal)' : 'Belum ada'}`,
      );
      lines.push(
        `- **After (Hasil Kodingan):** ${hasAfter ? asset.afterExternalUrl || 'Terlampir (screenshot lokal)' : 'Belum ada'}`,
      );
      if (typeof asset.similarityScore === 'number') {
        lines.push(`- **Tingkat Kemiripan:** ${asset.similarityScore.toFixed(1)}%`);
      }
      if (asset.driveCompareUrl) {
        lines.push(`- **Link Drive Comparison:** ${asset.driveCompareUrl}`);
      }
      if (asset.annotations.length === 0) {
        lines.push('- *(Belum ada pin anotasi)*');
      } else {
        for (const ann of asset.annotations) {
          const target = ann.targetScreenId
            ? screenById.get(ann.targetScreenId)
            : null;
          lines.push(
            `${ann.number}. **${ann.label}** \`[${ann.elementType}]\` (${ann.x}%, ${ann.y}%)`,
          );
          if (ann.behavior) lines.push(`   - Perilaku: ${ann.behavior}`);
          if (ann.validation) lines.push(`   - Validasi: ${ann.validation}`);
          if (ann.apiRef) lines.push(`   - API/Event: \`${ann.apiRef}\``);
          if (target) lines.push(`   - Navigasi ke: **${target.title}** (${target.type})`);
        }
      }
    }
  }

  if ((screen.flowLinks ?? []).length > 0) {
    lines.push('', '## Alur Navigasi (Flow Board)');
    for (const link of screen.flowLinks ?? []) {
      const target = screenById.get(link.targetScreenId);
      if (!target) continue;
      const lbl = link.label?.trim() ? ` — *${link.label.trim()}*` : '';
      lines.push(`- → **${target.title}** (${target.type})${lbl}`);
    }
  }

  if (screen.acceptanceCriteria.length > 0) {
    lines.push('', '## Acceptance Criteria');
    for (const item of screen.acceptanceCriteria) {
      lines.push(`- [${item.done ? 'x' : ' '}] ${item.text}`);
    }
  }

  return lines.join('\n');
}

export function computePixelDiffCanvasDataUrl(
  beforeSrc: string,
  afterSrc: string,
): Promise<string> {
  return Promise.all([loadHtmlImage(beforeSrc), loadHtmlImage(afterSrc)]).then(
    ([beforeImg, afterImg]) => {
      const w = Math.min(960, Math.max(beforeImg.width || 640, afterImg.width || 640));
      const h = Math.min(640, Math.max(beforeImg.height || 400, afterImg.height || 400));
      const c1 = document.createElement('canvas');
      const c2 = document.createElement('canvas');
      const out = document.createElement('canvas');
      c1.width = c2.width = out.width = w;
      c1.height = c2.height = out.height = h;
      const ctx1 = c1.getContext('2d');
      const ctx2 = c2.getContext('2d');
      const ctxOut = out.getContext('2d');
      if (!ctx1 || !ctx2 || !ctxOut) {
        throw new Error('Canvas tidak tersedia untuk mode Diff.');
      }
      ctx1.fillStyle = '#ffffff';
      ctx1.fillRect(0, 0, w, h);
      ctx2.fillStyle = '#ffffff';
      ctx2.fillRect(0, 0, w, h);
      ctx1.drawImage(beforeImg, 0, 0, w, h);
      ctx2.drawImage(afterImg, 0, 0, w, h);
      const d1 = ctx1.getImageData(0, 0, w, h).data;
      const d2 = ctx2.getImageData(0, 0, w, h).data;
      const outImg = ctxOut.createImageData(w, h);
      const od = outImg.data;
      for (let i = 0; i < d1.length; i += 4) {
        const diff =
          (Math.abs(d1[i] - d2[i]) +
            Math.abs(d1[i + 1] - d2[i + 1]) +
            Math.abs(d1[i + 2] - d2[i + 2])) /
          3;
        if (diff > 18) {
          // Highlight differing pixels in vivid magenta/red
          od[i] = 244;
          od[i + 1] = 63;
          od[i + 2] = 94;
          od[i + 3] = Math.min(255, Math.round(120 + diff * 0.9));
        } else {
          // Dim matching background pixels to neutral slate grayscale
          const lum = Math.round((d1[i] * 0.3 + d1[i + 1] * 0.59 + d1[i + 2] * 0.11) * 0.45);
          od[i] = lum;
          od[i + 1] = lum;
          od[i + 2] = lum + 12;
          od[i + 3] = 255;
        }
      }
      ctxOut.putImageData(outImg, 0, 0);
      return out.toDataURL('image/png');
    },
  );
}

export function autoLayoutFlowBoard(screens: ScreenItem[]): ScreenItem[] {
  if (screens.length === 0) return screens;
  const colW = 240;
  const rowH = 195;
  const startX = 40;
  const startY = 40;
  const colsPerRow = 4;

  // Group screens by normalized module path, preserving first-seen order
  const groups = new Map<string, ScreenItem[]>();
  for (const s of screens) {
    const key = normalizeFolderPath(s.module) || 'Umum';
    const list = groups.get(key) ?? [];
    list.push(s);
    groups.set(key, list);
  }

  const posMap = new Map<string, { x: number; y: number }>();
  let cursorY = startY;
  for (const list of groups.values()) {
    // Place root screens first within each group
    const sorted = [...list].sort((a, b) => {
      const aRoot = a.parentScreenId ? 1 : 0;
      const bRoot = b.parentScreenId ? 1 : 0;
      if (aRoot !== bRoot) return aRoot - bRoot;
      return a.title.localeCompare(b.title);
    });
    sorted.forEach((s, idx) => {
      const col = idx % colsPerRow;
      const row = Math.floor(idx / colsPerRow);
      posMap.set(s.id, {
        x: startX + col * colW,
        y: cursorY + row * rowH,
      });
    });
    const rowsUsed = Math.max(1, Math.ceil(sorted.length / colsPerRow));
    cursorY += rowsUsed * rowH + 40;
  }

  const now = new Date().toISOString();
  return screens.map((s) => {
    const pos = posMap.get(s.id);
    return pos ? { ...s, position: pos, updatedAt: now } : s;
  });
}

export function getSimilarityMeta(score: number): {
  label: string;
  barClass: string;
  textClass: string;
} {
  if (score >= 90) {
    return {
      label: 'Sangat Mirip (1:1)',
      barClass: 'bg-success',
      textClass: 'text-on-success-container',
    };
  }
  if (score >= 70) {
    return {
      label: 'Cukup Mirip',
      barClass: 'bg-primary',
      textClass: 'text-primary',
    };
  }
  return {
    label: 'Perlu Revisi',
    barClass: 'bg-error',
    textClass: 'text-error',
  };
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat gambar untuk perbandingan.'));
    img.src = src;
  });
}

export async function computeImageSimilarityPercent(
  beforeSrc: string,
  afterSrc: string,
): Promise<number> {
  const [beforeImg, afterImg] = await Promise.all([
    loadHtmlImage(beforeSrc),
    loadHtmlImage(afterSrc),
  ]);
  const w = 160;
  const h = 100;
  const c1 = document.createElement('canvas');
  const c2 = document.createElement('canvas');
  c1.width = w;
  c1.height = h;
  c2.width = w;
  c2.height = h;
  const ctx1 = c1.getContext('2d');
  const ctx2 = c2.getContext('2d');
  if (!ctx1 || !ctx2) {
    throw new Error('Canvas tidak tersedia di browser.');
  }
  ctx1.fillStyle = '#ffffff';
  ctx1.fillRect(0, 0, w, h);
  ctx2.fillStyle = '#ffffff';
  ctx2.fillRect(0, 0, w, h);
  ctx1.drawImage(beforeImg, 0, 0, w, h);
  ctx2.drawImage(afterImg, 0, 0, w, h);
  const d1 = ctx1.getImageData(0, 0, w, h).data;
  const d2 = ctx2.getImageData(0, 0, w, h).data;
  let totalDiff = 0;
  const pixels = w * h;
  for (let i = 0; i < d1.length; i += 4) {
    const dr = Math.abs(d1[i] - d2[i]);
    const dg = Math.abs(d1[i + 1] - d2[i + 1]);
    const db = Math.abs(d1[i + 2] - d2[i + 2]);
    totalDiff += (dr + dg + db) / (3 * 255);
  }
  const similarity = Math.max(0, Math.min(100, (1 - totalDiff / pixels) * 100));
  return Math.round(similarity * 10) / 10;
}

export async function renderBeforeAfterCompositePng(input: {
  title: string;
  beforeSrc: string | null;
  afterSrc: string | null;
  beforeLabel: string;
  afterLabel: string;
  beforeCaption?: string | null;
  afterCaption?: string | null;
  similarityScore?: number | null;
}): Promise<string> {
  const [beforeImg, afterImg] = await Promise.all([
    input.beforeSrc ? loadHtmlImage(input.beforeSrc).catch(() => null) : Promise.resolve(null),
    input.afterSrc ? loadHtmlImage(input.afterSrc).catch(() => null) : Promise.resolve(null),
  ]);

  const panelW = 720;
  const panelH = 440;
  const pad = 24;
  const gap = 20;
  const headerH = 58;
  const captionH = 40;
  const footerH = typeof input.similarityScore === 'number' ? 38 : 0;

  const canvas = document.createElement('canvas');
  canvas.width = pad * 2 + panelW * 2 + gap;
  canvas.height = headerH + panelH + captionH + pad + footerH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak tersedia.');

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(`Before vs After — ${input.title}`, pad, 34);

  const drawPanel = (
    x: number,
    img: HTMLImageElement | null,
    tag: string,
    color: string,
    caption?: string | null,
  ) => {
    ctx.fillStyle = color;
    ctx.font = 'bold 13px monospace';
    ctx.fillText(tag, x, headerH + 14);
    const boxY = headerH + 22;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.fillRect(x, boxY, panelW, panelH - 22);
    ctx.strokeRect(x, boxY, panelW, panelH - 22);

    if (img) {
      const innerW = panelW - 16;
      const innerH = panelH - 38;
      const scale = Math.min(innerW / img.width, innerH / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(
        img,
        x + 8 + (innerW - dw) / 2,
        boxY + 8 + (innerH - dh) / 2,
        dw,
        dh,
      );
    } else {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '14px sans-serif';
      ctx.fillText('Belum ada gambar', x + panelW / 2 - 58, boxY + (panelH - 22) / 2);
    }

    if (caption) {
      ctx.fillStyle = '#334155';
      ctx.font = '13px sans-serif';
      ctx.fillText(caption.slice(0, 90), x + 4, boxY + panelH - 2);
    }
  };

  drawPanel(pad, beforeImg, `BEFORE · ${input.beforeLabel}`, '#b45309', input.beforeCaption);
  drawPanel(pad + panelW + gap, afterImg, `AFTER · ${input.afterLabel}`, '#15803d', input.afterCaption);

  if (typeof input.similarityScore === 'number') {
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(
      `Tingkat Kemiripan: ${input.similarityScore.toFixed(1)}% (${getSimilarityMeta(input.similarityScore).label})`,
      pad,
      canvas.height - 16,
    );
  }

  return canvas.toDataURL('image/png');
}

export async function compressImageFileToDataUrl(
  file: File,
  maxWidth = 1280,
  quality = 0.78,
): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });

  if (file.type === 'image/svg+xml' || !file.type.startsWith('image/')) {
    return rawUrl;
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal memuat pratinjau gambar.'));
      el.src = rawUrl;
    });
    const scale = img.width > maxWidth ? maxWidth / img.width : 1;
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawUrl;
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/webp', quality);
  } catch {
    return rawUrl;
  }
}
