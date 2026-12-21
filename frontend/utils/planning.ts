import type {
  FeatureItem,
  FeatureStatus,
  ScreenAnnotation,
  ScreenAsset,
  ScreenItem,
  ScreenStatus,
  ScreenType,
} from '../types/flowmingo';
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
  kind: 'parent' | 'action';
  label?: string;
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

export function removeScreenCascade(
  screens: ScreenItem[],
  screenId: string,
): ScreenItem[] {
  return screens
    .filter((s) => s.id !== screenId)
    .map((s) => ({
      ...s,
      parentScreenId: s.parentScreenId === screenId ? null : s.parentScreenId,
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

  if (screen.acceptanceCriteria.length > 0) {
    lines.push('', '## Acceptance Criteria');
    for (const item of screen.acceptanceCriteria) {
      lines.push(`- [${item.done ? 'x' : ' '}] ${item.text}`);
    }
  }

  return lines.join('\n');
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
