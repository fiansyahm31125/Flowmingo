import type {
  FeatureItem,
  FeatureStatus,
  SkillItem,
  WikiPage,
} from '../types/flowmingo';

export type GraphNodeKind = 'feature' | 'wiki' | 'module' | 'skill';

export interface GraphNode {
  id: string;
  rawId: string;
  kind: GraphNodeKind;
  label: string;
  status?: FeatureStatus;
  module?: string;
  folder?: string;
  tags?: string[];
  unresolved?: boolean;
  degree: number;
  x: number;
  y: number;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: 'module' | 'docs' | 'related' | 'wikilink' | 'hierarchy';
}

export interface KnowledgeGraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface BacklinkMatch {
  kind: 'wiki' | 'feature';
  id: string;
  title: string;
  subtitle: string;
}

export function slugify(input: string): string {
  const cleaned = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'item';
}

export function extractWikiLinks(markdown: string): string[] {
  const seen = new Set<string>();
  const links: string[] = [];
  const regex = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(markdown)) !== null) {
    const target = match[1].trim();
    if (target && !seen.has(target.toLowerCase())) {
      seen.add(target.toLowerCase());
      links.push(target);
    }
  }
  return links;
}

export interface OutgoingWikiLink {
  target: string;
  slug: string;
  exists: boolean;
  title: string;
}

export function getOutgoingWikiLinks(
  markdown: string,
  wikis: WikiPage[],
): OutgoingWikiLink[] {
  const bySlug = new Map<string, WikiPage>();
  for (const w of wikis) bySlug.set(w.slug, w);

  return extractWikiLinks(markdown).map((target) => {
    const slug = slugify(target);
    const existing = bySlug.get(slug);
    return {
      target,
      slug,
      exists: Boolean(existing),
      title: existing?.title ?? target,
    };
  });
}

export function getBacklinks(
  targetSlug: string,
  features: FeatureItem[],
  wikis: WikiPage[],
): BacklinkMatch[] {
  const normTarget = slugify(targetSlug);
  const matches: BacklinkMatch[] = [];

  for (const page of wikis) {
    if (page.slug === normTarget) continue;
    const links = extractWikiLinks(page.content);
    if (links.some((link) => slugify(link) === normTarget)) {
      matches.push({
        kind: 'wiki',
        id: page.slug,
        title: page.title,
        subtitle: page.tags.length > 0 ? page.tags.map((t) => `#${t}`).join(' ') : 'Halaman Wiki',
      });
    }
  }

  for (const feat of features) {
    if (feat.wikiSlug && slugify(feat.wikiSlug) === normTarget) {
      matches.push({
        kind: 'feature',
        id: feat.id,
        title: feat.title,
        subtitle: `${feat.module} · ${feat.status}`,
      });
    }
  }

  return matches;
}

export interface GraphForces {
  centerForce: number;
  repelForce: number;
  linkForce: number;
  linkDistance: number;
}

export const DEFAULT_GRAPH_FORCES: GraphForces = {
  centerForce: 0.015,
  repelForce: 6400,
  linkForce: 0.045,
  linkDistance: 132,
};

export interface GraphBuildOptions {
  showFeatures?: boolean;
  showWikis?: boolean;
  showModules?: boolean;
  showSkills?: boolean;
  showOrphans?: boolean;
  hideUnresolved?: boolean;
  skills?: SkillItem[];
  layout?: 'force' | 'radial';
  forces?: Partial<GraphForces>;
  width?: number;
  height?: number;
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

export function buildKnowledgeGraph(
  features: FeatureItem[],
  wikis: WikiPage[],
  options: GraphBuildOptions = {},
): KnowledgeGraphData {
  const showFeatures = options.showFeatures ?? true;
  const showWikis = options.showWikis ?? true;
  const showModules = options.showModules ?? true;
  const showSkills = options.showSkills ?? true;
  const showOrphans = options.showOrphans ?? true;
  const hideUnresolved = options.hideUnresolved ?? false;
  const skills = options.skills ?? [];
  const layout = options.layout ?? 'force';
  const forces: GraphForces = {
    ...DEFAULT_GRAPH_FORCES,
    ...(options.forces ?? {}),
  };
  const width = options.width ?? 960;
  const height = options.height ?? 600;

  const nodeMap = new Map<string, GraphNode>();
  const rawEdges: GraphEdge[] = [];
  const edgeKeys = new Set<string>();

  const addEdge = (source: string, target: string, kind: GraphEdge['kind']) => {
    if (source === target) return;
    if (!nodeMap.has(source) || !nodeMap.has(target)) return;
    const key = `${source}->${target}:${kind}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    rawEdges.push({ id: key, source, target, kind });
  };

  if (showModules) {
    const modules = new Set(
      features.map((f) => f.module.trim()).filter(Boolean),
    );
    for (const mod of modules) {
      const modSlug = slugify(mod);
      const id = `module:${modSlug}`;
      nodeMap.set(id, {
        id,
        rawId: mod,
        kind: 'module',
        label: mod,
        degree: 0,
        x: 0,
        y: 0,
      });
    }
  }

  if (showFeatures) {
    for (const feat of features) {
      const id = `feature:${feat.id}`;
      nodeMap.set(id, {
        id,
        rawId: feat.id,
        kind: 'feature',
        label: feat.title,
        status: feat.status,
        module: feat.module,
        degree: 0,
        x: 0,
        y: 0,
      });
    }
  }

  if (showWikis) {
    for (const page of wikis) {
      const id = `wiki:${page.slug}`;
      nodeMap.set(id, {
        id,
        rawId: page.slug,
        kind: 'wiki',
        label: page.title,
        folder: page.folder,
        tags: page.tags,
        degree: 0,
        x: 0,
        y: 0,
      });
    }
  }

  if (showFeatures) {
    for (const feat of features) {
      const fid = `feature:${feat.id}`;
      if (showModules && feat.module.trim()) {
        addEdge(`module:${slugify(feat.module)}`, fid, 'module');
      }
      if (feat.parentId && feat.parentId.trim()) {
        addEdge(`feature:${slugify(feat.parentId)}`, fid, 'hierarchy');
      }
      if (showWikis && feat.wikiSlug) {
        addEdge(fid, `wiki:${slugify(feat.wikiSlug)}`, 'docs');
      }
      for (const rel of feat.relatedFeatureIds) {
        addEdge(fid, `feature:${slugify(rel)}`, 'related');
      }
    }
  }

  if (showWikis) {
    for (const page of wikis) {
      const wid = `wiki:${page.slug}`;
      for (const target of extractWikiLinks(page.content)) {
        const targetSlug = slugify(target);
        const targetId = `wiki:${targetSlug}`;
        if (!nodeMap.has(targetId)) {
          if (hideUnresolved) continue;
          nodeMap.set(targetId, {
            id: targetId,
            rawId: targetSlug,
            kind: 'wiki',
            label: target,
            unresolved: true,
            degree: 0,
            x: 0,
            y: 0,
          });
        }
        addEdge(wid, targetId, 'wikilink');
      }
    }
  }

  if (showSkills && skills.length > 0) {
    for (const sk of skills) {
      const sid = `skill:${sk.id}`;
      nodeMap.set(sid, {
        id: sid,
        rawId: sk.id,
        kind: 'skill',
        label: sk.name,
        degree: 0,
        x: 0,
        y: 0,
      });
      if (showModules) {
        for (const mod of sk.linkedModules) {
          const cleanMod = mod.trim();
          if (cleanMod) {
            addEdge(sid, `module:${slugify(cleanMod)}`, 'related');
          }
        }
      }
    }
  }

  let nodes = [...nodeMap.values()];
  for (const edge of rawEdges) {
    const src = nodeMap.get(edge.source);
    const dst = nodeMap.get(edge.target);
    if (src) src.degree += 1;
    if (dst) dst.degree += 1;
  }

  if (!showOrphans) {
    nodes = nodes.filter((n) => n.degree > 0);
  }

  // Deterministic initial circle placement grouped by kind
  const cx = width / 2;
  const cy = height / 2;
  const baseRadius = Math.min(width, height) * 0.36;
  const byKind = {
    module: nodes.filter((n) => n.kind === 'module'),
    feature: nodes.filter((n) => n.kind === 'feature'),
    wiki: nodes.filter((n) => n.kind === 'wiki'),
    skill: nodes.filter((n) => n.kind === 'skill'),
  };

  const placeRing = (list: GraphNode[], ringRadius: number, phase: number) => {
    list.forEach((node, idx) => {
      const angle = (idx / Math.max(1, list.length)) * Math.PI * 2 + phase;
      node.x = cx + Math.cos(angle) * ringRadius;
      node.y = cy + Math.sin(angle) * ringRadius;
    });
  };

  placeRing(byKind.module, baseRadius * 0.42, 0.2);
  placeRing(byKind.feature, baseRadius * 0.88, 0.6);
  placeRing(byKind.wiki, baseRadius * 1.18, 1.1);
  placeRing(byKind.skill, baseRadius * 1.28, 1.8);

  if (layout === 'radial') {
    for (const node of nodes) {
      node.x = Math.max(64, Math.min(width - 64, node.x));
      node.y = Math.max(54, Math.min(height - 54, node.y));
    }
    return { nodes, edges: rawEdges };
  }

  // Deterministic force-directed relaxation with configurable Obsidian-style Forces
  const repulsion = forces.repelForce;
  const springLen = forces.linkDistance;
  const springK = forces.linkForce;
  const centerPull = forces.centerForce;
  const minSeparation = Math.max(48, Math.round(springLen * 0.54));
  const iterations = 115;

  const indexById = new Map<string, number>();
  nodes.forEach((n, idx) => indexById.set(n.id, idx));

  for (let step = 0; step < iterations; step++) {
    const dispX = new Float64Array(nodes.length);
    const dispY = new Float64Array(nodes.length);

    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        let dx = nodes[i].x - nodes[j].x;
        let dy = nodes[i].y - nodes[j].y;
        let distSq = dx * dx + dy * dy;
        if (distSq < 1) {
          const jitter = (hashSeed(nodes[i].id + nodes[j].id) - 0.5) * 2 || 1;
          dx = jitter;
          dy = 1;
          distSq = dx * dx + dy * dy;
        }
        const dist = Math.sqrt(distSq);
        let force = repulsion / distSq;
        if (dist < minSeparation) {
          force += (minSeparation - dist) * 0.65;
        }
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        dispX[i] += fx;
        dispY[i] += fy;
        dispX[j] -= fx;
        dispY[j] -= fy;
      }
    }

    for (const edge of rawEdges) {
      const si = indexById.get(edge.source);
      const ti = indexById.get(edge.target);
      if (si === undefined || ti === undefined) continue;
      const dx = nodes[ti].x - nodes[si].x;
      const dy = nodes[ti].y - nodes[si].y;
      const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
      const targetLen =
        edge.kind === 'hierarchy'
          ? 92
          : edge.kind === 'module'
            ? 118
            : springLen;
      const k = edge.kind === 'hierarchy' ? 0.07 : springK;
      const delta = (dist - targetLen) * k;
      const fx = (dx / dist) * delta;
      const fy = (dy / dist) * delta;
      dispX[si] += fx;
      dispY[si] += fy;
      dispX[ti] -= fx;
      dispY[ti] -= fy;
    }

    for (let i = 0; i < nodes.length; i++) {
      const hubPull = nodes[i].kind === 'module' ? centerPull * 1.4 : centerPull;
      dispX[i] += (cx - nodes[i].x) * hubPull;
      dispY[i] += (cy - nodes[i].y) * hubPull;

      const maxStep = 16 * (1 - step / (iterations + 12));
      const mag = Math.sqrt(dispX[i] * dispX[i] + dispY[i] * dispY[i]);
      if (mag > 0) {
        const clamped = Math.min(mag, maxStep);
        nodes[i].x = Math.max(64, Math.min(width - 64, nodes[i].x + (dispX[i] / mag) * clamped));
        nodes[i].y = Math.max(54, Math.min(height - 54, nodes[i].y + (dispY[i] / mag) * clamped));
      }
    }
  }

  return { nodes, edges: rawEdges };
}
