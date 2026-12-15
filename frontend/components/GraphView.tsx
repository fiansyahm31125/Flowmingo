import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Circle,
  Clock3,
  Compass,
  Layers,
  Maximize2,
  Play,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Square,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  FeatureItem,
  FeatureStatus,
  SkillItem,
  WikiPage,
} from '../types/flowmingo';
import { nextFeatureStatus } from '../utils/flowmingo';
import {
  buildKnowledgeGraph,
  DEFAULT_GRAPH_FORCES,
  type GraphForces,
  type GraphNode,
} from '../utils/graph';

interface GraphViewProps {
  features: FeatureItem[];
  wikis: WikiPage[];
  skills?: SkillItem[];
  focusedNodeId: string | null;
  onSelectNodeId: (id: string | null) => void;
  onOpenWikiSlug: (slug: string) => void;
  onCreateWikiFromLink?: (title: string) => void;
  onUpdateFeatureStatus: (id: string, status: FeatureStatus) => void;
  onOpenFeaturesTab: () => void;
}

interface GraphGroupRule {
  id: string;
  query: string;
  color: string;
}

const GROUP_PALETTE = [
  '#F97316',
  '#38BDF8',
  '#22C55E',
  '#A78BFA',
  '#FB7185',
  '#F59E0B',
  '#14B8A6',
];

function nodeMatchesGroupQuery(node: GraphNode, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return false;
  if (q.startsWith('tag:')) {
    const tag = q.slice(4).replace(/^#/, '').trim();
    return Boolean(tag && node.tags?.some((t) => t.toLowerCase().includes(tag)));
  }
  if (q.startsWith('#')) {
    const tag = q.slice(1).trim();
    return Boolean(tag && node.tags?.some((t) => t.toLowerCase().includes(tag)));
  }
  if (q.startsWith('folder:') || q.startsWith('path:')) {
    const pathPart = q.replace(/^(folder:|path:)/, '').trim().replace(/^\/+|\/+$/g, '');
    return Boolean(
      pathPart && (node.folder ?? '').toLowerCase().includes(pathPart),
    );
  }
  if (q.startsWith('module:')) {
    const mod = q.slice(7).trim();
    return Boolean(mod && (node.module ?? '').toLowerCase().includes(mod));
  }
  return (
    node.label.toLowerCase().includes(q) ||
    (node.folder ?? '').toLowerCase().includes(q) ||
    (node.module ?? '').toLowerCase().includes(q) ||
    Boolean(node.tags?.some((t) => t.toLowerCase().includes(q)))
  );
}

function getNodeColor(
  node: GraphNode,
  groups: GraphGroupRule[] = [],
): { fill: string; stroke: string; text: string } {
  for (const g of groups) {
    if (nodeMatchesGroupQuery(node, g.query)) {
      return { fill: `${g.color}33`, stroke: g.color, text: '#EFF0FF' };
    }
  }
  if (node.kind === 'module') {
    return { fill: '#4C1D95', stroke: '#A78BFA', text: '#EDE9FE' };
  }
  if (node.kind === 'skill') {
    return { fill: '#78350F', stroke: '#F59E0B', text: '#FEF3C7' };
  }
  if (node.kind === 'wiki') {
    if (node.unresolved) {
      return { fill: '#172036', stroke: '#94A3B8', text: '#CBD5E1' };
    }
    return { fill: '#0C4A6E', stroke: '#38BDF8', text: '#E0F2FE' };
  }
  if (node.status === 'selesai') {
    return { fill: '#003915', stroke: '#22C55E', text: '#6BFF8F' };
  }
  if (node.status === 'proses') {
    return { fill: '#552100', stroke: '#F97316', text: '#FFDBCA' };
  }
  return { fill: '#1E273E', stroke: '#64748B', text: '#CBD5E1' };
}

export function GraphView({
  features,
  wikis,
  skills = [],
  focusedNodeId,
  onSelectNodeId,
  onOpenWikiSlug,
  onCreateWikiFromLink,
  onUpdateFeatureStatus,
  onOpenFeaturesTab,
}: GraphViewProps) {
  const [showFeatures, setShowFeatures] = useState(true);
  const [showWikis, setShowWikis] = useState(true);
  const [showModules, setShowModules] = useState(true);
  const [showSkills, setShowSkills] = useState(true);
  const [showOrphans, setShowOrphans] = useState(true);
  const [hideUnresolved, setHideUnresolved] = useState(false);
  const [showArrows, setShowArrows] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [localGraphOnly, setLocalGraphOnly] = useState(false);
  const [layoutMode, setLayoutMode] = useState<'force' | 'radial'>('force');
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [nodeScale, setNodeScale] = useState(1);
  const [linkThickness, setLinkThickness] = useState(1.25);
  const [textFadeThreshold, setTextFadeThreshold] = useState(0.65);
  const [forces, setForces] = useState<GraphForces>(DEFAULT_GRAPH_FORCES);
  const [groups, setGroups] = useState<GraphGroupRule[]>([]);
  const [newGroupQuery, setNewGroupQuery] = useState('');
  const [newGroupColor, setNewGroupColor] = useState(GROUP_PALETTE[0]);

  const [animating, setAnimating] = useState(false);
  const [animCount, setAnimCount] = useState<number | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [nodeOverrides, setNodeOverrides] = useState<Record<string, { x: number; y: number }>>({});

  const dragRef = useRef<{
    type: 'pan' | 'node';
    nodeId?: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const graph = useMemo(
    () =>
      buildKnowledgeGraph(features, wikis, {
        showFeatures,
        showWikis,
        showModules,
        showSkills,
        showOrphans,
        hideUnresolved,
        skills,
        layout: layoutMode,
        forces,
        width: 960,
        height: 600,
      }),
    [
      features,
      wikis,
      skills,
      showFeatures,
      showWikis,
      showModules,
      showSkills,
      showOrphans,
      hideUnresolved,
      layoutMode,
      forces,
    ],
  );

  useEffect(() => {
    if (!animating) {
      setAnimCount(null);
      return;
    }
    const total = graph.nodes.length;
    if (total === 0) {
      setAnimating(false);
      return;
    }
    setAnimCount(1);
    const timer = window.setInterval(() => {
      setAnimCount((prev) => {
        const next = (prev ?? 0) + 1;
        if (next >= total) {
          setAnimating(false);
          return null;
        }
        return next;
      });
    }, 180);
    return () => window.clearInterval(timer);
  }, [animating, graph.nodes.length]);

  // Clear overrides when graph node set changes drastically
  useEffect(() => {
    setNodeOverrides((prev) => {
      const next: Record<string, { x: number; y: number }> = {};
      for (const n of graph.nodes) {
        if (prev[n.id]) next[n.id] = prev[n.id];
      }
      return next;
    });
  }, [graph.nodes]);

  const positionedNodes = useMemo(
    () =>
      graph.nodes.map((n) => ({
        ...n,
        x: nodeOverrides[n.id]?.x ?? n.x,
        y: nodeOverrides[n.id]?.y ?? n.y,
      })),
    [graph.nodes, nodeOverrides],
  );

  const nodeMap = useMemo(() => {
    const map = new Map<string, GraphNode>();
    for (const n of positionedNodes) map.set(n.id, n);
    return map;
  }, [positionedNodes]);

  const activeHighlightId = hoveredId ?? focusedNodeId;

  const connectedToActive = useMemo(() => {
    const set = new Set<string>();
    if (!activeHighlightId) return set;
    set.add(activeHighlightId);
    for (const edge of graph.edges) {
      if (edge.source === activeHighlightId) set.add(edge.target);
      if (edge.target === activeHighlightId) set.add(edge.source);
    }
    return set;
  }, [activeHighlightId, graph.edges]);

  const visibleNodeSet = useMemo(() => {
    let nodesList = positionedNodes;
    if (animCount !== null) {
      nodesList = nodesList.slice(0, animCount);
    }
    if (localGraphOnly && focusedNodeId) {
      const hop1 = new Set<string>([focusedNodeId]);
      for (const edge of graph.edges) {
        if (edge.source === focusedNodeId) hop1.add(edge.target);
        if (edge.target === focusedNodeId) hop1.add(edge.source);
      }
      nodesList = nodesList.filter((n) => hop1.has(n.id));
    }
    return new Set(nodesList.map((n) => n.id));
  }, [positionedNodes, animCount, localGraphOnly, focusedNodeId, graph.edges]);

  const renderedNodes = useMemo(
    () => positionedNodes.filter((n) => visibleNodeSet.has(n.id)),
    [positionedNodes, visibleNodeSet],
  );

  const renderedEdges = useMemo(
    () =>
      graph.edges.filter(
        (e) => visibleNodeSet.has(e.source) && visibleNodeSet.has(e.target),
      ),
    [graph.edges, visibleNodeSet],
  );

  const selectedNode = focusedNodeId ? nodeMap.get(focusedNodeId) ?? null : null;
  const selectedFeature =
    selectedNode?.kind === 'feature'
      ? features.find((f) => f.id === selectedNode.rawId) ?? null
      : null;
  const selectedParentFeature =
    selectedFeature?.parentId
      ? features.find((f) => f.id === selectedFeature.parentId) ?? null
      : null;
  const selectedChildFeatures = useMemo(
    () =>
      selectedFeature
        ? features.filter((f) => f.parentId === selectedFeature.id)
        : [],
    [features, selectedFeature],
  );
  const selectedWiki =
    selectedNode?.kind === 'wiki'
      ? wikis.find((w) => w.slug === selectedNode.rawId) ?? null
      : null;

  const needle = searchQuery.trim().toLowerCase();

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (drag.type === 'pan') {
      setPan({ x: drag.origX + dx, y: drag.origY + dy });
    } else if (drag.type === 'node' && drag.nodeId) {
      const id = drag.nodeId;
      setNodeOverrides((prev) => ({
        ...prev,
        [id]: { x: drag.origX + dx / zoom, y: drag.origY + dy / zoom },
      }));
    }
  }

  function handlePointerUp() {
    dragRef.current = null;
  }

  return (
    <div className="w-full max-w-7xl mx-auto flex flex-col gap-gutter-md flex-1">
      {/* Toolbar */}
      <div className="rounded-lg bg-surface-container border border-outline px-gutter-lg py-gutter-md flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-md text-on-surface">
            Obsidian Knowledge Graph
          </h1>
          <p className="font-body text-body-sm text-on-surface-variant">
            {positionedNodes.length} node · {graph.edges.length} koneksi. Seret node untuk merapikan atau klik node untuk melihat detail.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          <div className="flex items-center gap-1" role="group" aria-label="Filter tipe node">
            <button
              type="button"
              aria-pressed={showFeatures}
              onClick={() => setShowFeatures((v) => !v)}
              className={`px-2.5 py-1 rounded-full border font-label text-label-sm cursor-pointer ${
                showFeatures
                  ? 'bg-success-container text-on-success-container border-success/40'
                  : 'bg-surface-container-low text-on-surface-variant border-outline'
              }`}
            >
              Fitur
            </button>
            <button
              type="button"
              aria-pressed={showWikis}
              onClick={() => setShowWikis((v) => !v)}
              className={`px-2.5 py-1 rounded-full border font-label text-label-sm cursor-pointer ${
                showWikis
                  ? 'bg-[#0C4A6E] text-[#E0F2FE] border-[#38BDF8]/50'
                  : 'bg-surface-container-low text-on-surface-variant border-outline'
              }`}
            >
              Wiki
            </button>
            <button
              type="button"
              aria-pressed={showModules}
              onClick={() => setShowModules((v) => !v)}
              className={`px-2.5 py-1 rounded-full border font-label text-label-sm cursor-pointer ${
                showModules
                  ? 'bg-[#4C1D95] text-[#EDE9FE] border-[#A78BFA]/50'
                  : 'bg-surface-container-low text-on-surface-variant border-outline'
              }`}
            >
              Modul
            </button>
            <button
              type="button"
              aria-pressed={showSkills}
              onClick={() => setShowSkills((v) => !v)}
              className={`px-2.5 py-1 rounded-full border font-label text-label-sm cursor-pointer ${
                showSkills
                  ? 'bg-[#78350F] text-[#FEF3C7] border-[#F59E0B]/50'
                  : 'bg-surface-container-low text-on-surface-variant border-outline'
              }`}
            >
              Skill
            </button>
          </div>

          <div className="relative">
            <label htmlFor="graph-search" className="sr-only-live">
              Cari node di graph
            </label>
            <Search
              className="w-3.5 h-3.5 text-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="graph-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Sorot node..."
              className="w-40 rounded-md bg-surface-container-low border border-outline pl-8 pr-2.5 py-1 font-body text-body-sm text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>

          <div className="flex items-center gap-1 border border-outline rounded-md bg-surface-container-low p-0.5">
            <button
              type="button"
              onClick={() => {
                setLayoutMode((m) => (m === 'force' ? 'radial' : 'force'));
                setNodeOverrides({});
              }}
              title="Ganti mode tata letak Graph (Force / Radial)"
              className="px-2 py-1 rounded font-label text-[11px] text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer"
            >
              {layoutMode === 'force' ? 'Force' : 'Radial'}
            </button>
            <button
              type="button"
              aria-pressed={showLabels}
              onClick={() => setShowLabels((v) => !v)}
              title="Tampilkan/sembunyikan label teks node"
              className={`px-2 py-1 rounded font-label text-[11px] cursor-pointer ${
                showLabels
                  ? 'bg-primary/20 text-primary'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Label
            </button>
            {focusedNodeId && (
              <button
                type="button"
                aria-pressed={localGraphOnly}
                onClick={() => setLocalGraphOnly((v) => !v)}
                title="Local Graph: hanya tampilkan node terpilih & tetangga terdekat"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded font-label text-[11px] cursor-pointer ${
                  localGraphOnly
                    ? 'bg-primary text-on-primary'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <Compass className="w-3 h-3" aria-hidden="true" />
                <span>Local</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setAnimating((a) => !a)}
              title="Animate: putar simulasi pertumbuhan graph secara bertahap"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded font-label text-[11px] cursor-pointer ${
                animating
                  ? 'bg-primary text-on-primary'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {animating ? (
                <Square className="w-3 h-3" aria-hidden="true" />
              ) : (
                <Play className="w-3 h-3" aria-hidden="true" />
              )}
              <span>{animating ? 'Stop' : 'Animate'}</span>
            </button>
            <button
              type="button"
              aria-pressed={settingsOpen}
              onClick={() => setSettingsOpen((o) => !o)}
              title="Pengaturan Graph ala Obsidian (Groups, Display, Forces)"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded font-label text-[11px] cursor-pointer ${
                settingsOpen
                  ? 'bg-primary text-on-primary'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <Settings2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-1 border border-outline rounded-md bg-surface-container-low p-0.5">
            <button
              type="button"
              aria-label="Perkecil graph"
              onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.15).toFixed(2))))}
              className="p-1.5 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer"
            >
              <ZoomOut className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Reset zoom dan posisi"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
                setNodeOverrides({});
              }}
              className="px-2 py-1 rounded font-code text-label-sm text-on-surface-variant hover:text-on-surface cursor-pointer inline-flex items-center gap-1"
            >
              <Maximize2 className="w-3 h-3" aria-hidden="true" />
              <span>{Math.round(zoom * 100)}%</span>
            </button>
            <button
              type="button"
              aria-label="Perbesar graph"
              onClick={() => setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}
              className="p-1.5 rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high cursor-pointer"
            >
              <ZoomIn className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Canvas + Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md flex-1 min-h-[520px]">
        <div className="lg:col-span-9 rounded-lg bg-surface-container-low border border-outline relative overflow-hidden min-h-[520px]">
          <svg
            role="img"
            aria-label="Peta graf hubungan fitur, modul, dan wiki"
            className="w-full h-full min-h-[540px] cursor-grab active:cursor-grabbing select-none"
            viewBox="0 0 960 600"
            onWheel={(e) => {
              e.preventDefault();
              const delta = e.deltaY < 0 ? 0.1 : -0.1;
              setZoom((z) => Math.max(0.45, Math.min(2.4, Number((z + delta).toFixed(2)))));
            }}
            onPointerDown={(e) => {
              if (e.target === e.currentTarget) {
                onSelectNodeId(null);
                dragRef.current = {
                  type: 'pan',
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: pan.x,
                  origY: pan.y,
                };
              }
            }}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
          >
            <defs>
              <pattern id="obsidian-dots" width="28" height="28" patternUnits="userSpaceOnUse">
                <circle cx="2" cy="2" r="1.1" fill="var(--color-outline-variant)" opacity="0.45" />
              </pattern>
              <radialGradient id="graph-ambient" cx="50%" cy="50%" r="55%">
                <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.09" />
                <stop offset="100%" stopColor="var(--color-surface-container-low)" stopOpacity="0" />
              </radialGradient>
              <filter id="node-glow" x="-40%" y="-40%" width="180%" height="180%">
                <feGaussianBlur stdDeviation="3.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
              <marker
                id="arrow-hierarchy"
                viewBox="0 0 10 10"
                refX="18"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#FB923C" />
              </marker>
              <marker
                id="arrow-wikilink"
                viewBox="0 0 10 10"
                refX="17"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M 0 2 L 8 5 L 0 8 z" fill="#38BDF8" />
              </marker>
            </defs>
            <rect width="960" height="600" fill="url(#obsidian-dots)" />
            <rect width="960" height="600" fill="url(#graph-ambient)" pointerEvents="none" />

            <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
              {/* Curved Quadratic Bézier Edges */}
              {renderedEdges.map((edge) => {
                const src = nodeMap.get(edge.source);
                const dst = nodeMap.get(edge.target);
                if (!src || !dst) return null;
                const isLit =
                  !activeHighlightId ||
                  edge.source === activeHighlightId ||
                  edge.target === activeHighlightId;
                const strokeColor =
                  edge.kind === 'hierarchy'
                    ? '#FB923C'
                    : edge.kind === 'wikilink'
                      ? '#38BDF8'
                      : edge.kind === 'docs'
                        ? '#F97316'
                        : edge.kind === 'module'
                          ? '#A78BFA'
                          : '#64748B';
                const mx = (src.x + dst.x) / 2;
                const my = (src.y + dst.y) / 2;
                const dx = dst.x - src.x;
                const dy = dst.y - src.y;
                const curveOffset = edge.kind === 'hierarchy' ? 0.08 : 0.14;
                const cx = mx - dy * curveOffset;
                const cy = my + dx * curveOffset;
                const pathD = `M ${src.x} ${src.y} Q ${cx} ${cy} ${dst.x} ${dst.y}`;

                return (
                  <path
                    key={edge.id}
                    d={pathD}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={
                      (edge.kind === 'hierarchy'
                        ? isLit && activeHighlightId
                          ? 2.2
                          : 1.5
                        : isLit && activeHighlightId
                          ? 1.8
                          : 1.05) * linkThickness
                    }
                    strokeDasharray={edge.kind === 'related' ? '5 4' : undefined}
                    markerEnd={
                      !showArrows
                        ? undefined
                        : edge.kind === 'hierarchy'
                          ? 'url(#arrow-hierarchy)'
                          : edge.kind === 'wikilink'
                            ? 'url(#arrow-wikilink)'
                            : undefined
                    }
                    strokeOpacity={isLit ? (activeHighlightId ? 0.92 : 0.56) : 0.08}
                  />
                );
              })}

              {/* Nodes (Obsidian Visual Map style) */}
              {renderedNodes.map((node) => {
                const colors = getNodeColor(node, groups);
                const baseR =
                  node.kind === 'module'
                    ? 14
                    : node.kind === 'skill'
                      ? 11
                      : 7.5 + Math.min(9, node.degree * 1.35);
                const radius = baseR * nodeScale;
                const isSelected = focusedNodeId === node.id;
                const isHovered = hoveredId === node.id;
                const matchesSearch = !needle || node.label.toLowerCase().includes(needle);
                const isLit =
                  (!activeHighlightId || connectedToActive.has(node.id)) && matchesSearch;
                const shortLabel =
                  node.label.length > 22 ? `${node.label.slice(0, 20)}…` : node.label;
                const pillWidth = Math.max(46, shortLabel.length * 6.3 + 12);
                const labelVisible =
                  isSelected ||
                  isHovered ||
                  (showLabels && zoom >= textFadeThreshold);

                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x}, ${node.y})`}
                    opacity={isLit ? 1 : 0.16}
                    className="cursor-pointer"
                    onPointerEnter={() => setHoveredId(node.id)}
                    onPointerLeave={() => setHoveredId(null)}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSelectNodeId(node.id);
                      dragRef.current = {
                        type: 'node',
                        nodeId: node.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        origX: node.x,
                        origY: node.y,
                      };
                    }}
                  >
                    {(isSelected || isHovered) && (
                      <circle
                        r={radius + 7}
                        fill="none"
                        stroke={colors.stroke}
                        strokeWidth={isSelected ? 2.4 : 1.5}
                        strokeOpacity={isSelected ? 0.9 : 0.55}
                        filter="url(#node-glow)"
                      />
                    )}
                    {node.kind === 'skill' ? (
                      <rect
                        x={-radius * 0.85}
                        y={-radius * 0.85}
                        width={radius * 1.7}
                        height={radius * 1.7}
                        rx={3}
                        transform="rotate(45)"
                        fill={colors.fill}
                        stroke={colors.stroke}
                        strokeWidth={isSelected ? 2.6 : 1.8}
                        filter={isSelected || isHovered ? 'url(#node-glow)' : undefined}
                      />
                    ) : (
                      <circle
                        r={radius}
                        fill={colors.fill}
                        stroke={colors.stroke}
                        strokeWidth={isSelected ? 2.6 : 1.9}
                        strokeDasharray={node.unresolved ? '3 3' : undefined}
                        filter={
                          node.kind === 'module' || isSelected || isHovered
                            ? 'url(#node-glow)'
                            : undefined
                        }
                      />
                    )}
                    {node.kind === 'module' && (
                      <text
                        y={3.5}
                        textAnchor="middle"
                        fill={colors.text}
                        fontSize="9"
                        fontWeight="700"
                        style={{ pointerEvents: 'none' }}
                      >
                        {node.degree}
                      </text>
                    )}
                    {labelVisible && (
                      <g transform={`translate(0, ${radius + 14})`} style={{ pointerEvents: 'none' }}>
                        <rect
                          x={-pillWidth / 2}
                          y={-10}
                          width={pillWidth}
                          height={15}
                          rx={4}
                          fill="var(--color-surface-container)"
                          fillOpacity={isSelected || isHovered ? 0.96 : 0.78}
                          stroke={isSelected ? colors.stroke : 'var(--color-outline)'}
                          strokeWidth={isSelected ? 1 : 0.6}
                        />
                        <text
                          y={1}
                          textAnchor="middle"
                          fill="var(--color-on-surface)"
                          fontSize="10.5"
                          fontWeight={isSelected || isHovered ? '600' : '500'}
                        >
                          {shortLabel}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </g>
          </svg>

          {/* Obsidian-style Graph Settings Overlay (Filters, Groups, Display, Forces) */}
          {settingsOpen && (
            <div
              aria-label="Pengaturan Obsidian Graph"
              className="flow-scroll absolute top-3 right-3 w-72 max-h-[480px] overflow-y-auto rounded-lg bg-surface-container/95 backdrop-blur border border-outline-variant p-3 shadow-[0_18px_40px_-8px_rgba(0,0,0,0.75)] flex flex-col gap-3 z-20 text-body-sm"
            >
              <div className="flex items-center justify-between border-b border-outline pb-1.5">
                <span className="font-title text-title-sm text-on-surface">
                  Pengaturan Visual Map
                </span>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  className="p-0.5 text-on-surface-variant hover:text-on-surface cursor-pointer"
                  aria-label="Tutup pengaturan graph"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Filters */}
              <div className="flex flex-col gap-1.5">
                <span className="font-code text-[10px] uppercase tracking-wider text-on-surface-variant">
                  Filters
                </span>
                <label className="flex items-center justify-between text-[12px] text-on-surface cursor-pointer">
                  <span>Tampilkan Orphan (0 koneksi)</span>
                  <input
                    type="checkbox"
                    checked={showOrphans}
                    onChange={(e) => setShowOrphans(e.target.checked)}
                    className="accent-primary"
                  />
                </label>
                <label className="flex items-center justify-between text-[12px] text-on-surface cursor-pointer">
                  <span>Hanya File yang Sudah Ada</span>
                  <input
                    type="checkbox"
                    checked={hideUnresolved}
                    onChange={(e) => setHideUnresolved(e.target.checked)}
                    className="accent-primary"
                  />
                </label>
              </div>

              {/* Groups (Color Coding) */}
              <div className="flex flex-col gap-1.5 border-t border-outline pt-2">
                <span className="font-code text-[10px] uppercase tracking-wider text-on-surface-variant">
                  Groups (Pewarnaan Tag / Folder)
                </span>
                {groups.map((g) => (
                  <div
                    key={g.id}
                    className="flex items-center gap-1.5 rounded bg-surface-container-low border border-outline px-2 py-1"
                  >
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: g.color }}
                    />
                    <span className="flex-1 font-code text-[11px] text-on-surface truncate">
                      {g.query}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setGroups((prev) => prev.filter((item) => item.id !== g.id))
                      }
                      className="text-on-surface-variant hover:text-error cursor-pointer"
                      aria-label={`Hapus grup ${g.query}`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const clean = newGroupQuery.trim();
                    if (!clean) return;
                    setGroups((prev) => [
                      ...prev,
                      {
                        id: `grp-${Date.now().toString(36)}`,
                        query: clean,
                        color: newGroupColor,
                      },
                    ]);
                    setNewGroupQuery('');
                  }}
                  className="flex items-center gap-1"
                >
                  <input
                    type="color"
                    value={newGroupColor}
                    onChange={(e) => setNewGroupColor(e.target.value)}
                    aria-label="Warna grup"
                    className="w-6 h-6 rounded border border-outline bg-transparent cursor-pointer shrink-0"
                  />
                  <input
                    type="text"
                    value={newGroupQuery}
                    onChange={(e) => setNewGroupQuery(e.target.value)}
                    placeholder="tag:#api atau folder:Insomnia"
                    className="flex-1 min-w-0 rounded bg-surface-container-low border border-outline px-2 py-1 font-code text-[11px] text-on-surface"
                  />
                  <button
                    type="submit"
                    disabled={!newGroupQuery.trim()}
                    aria-label="Tambah grup warna"
                    className="p-1 rounded bg-primary text-on-primary cursor-pointer disabled:opacity-45"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </form>
              </div>

              {/* Display */}
              <div className="flex flex-col gap-1.5 border-t border-outline pt-2">
                <span className="font-code text-[10px] uppercase tracking-wider text-on-surface-variant">
                  Display
                </span>
                <label className="flex items-center justify-between text-[12px] text-on-surface cursor-pointer">
                  <span>Tampilkan Panah (Arrows)</span>
                  <input
                    type="checkbox"
                    checked={showArrows}
                    onChange={(e) => setShowArrows(e.target.checked)}
                    className="accent-primary"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[11px] text-on-surface-variant">
                  <span>Ukuran Node ({nodeScale.toFixed(1)}x)</span>
                  <input
                    type="range"
                    min="0.6"
                    max="1.8"
                    step="0.1"
                    value={nodeScale}
                    onChange={(e) => setNodeScale(Number(e.target.value))}
                    className="accent-primary"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[11px] text-on-surface-variant">
                  <span>Ketebalan Garis ({linkThickness.toFixed(1)}x)</span>
                  <input
                    type="range"
                    min="0.5"
                    max="2.5"
                    step="0.1"
                    value={linkThickness}
                    onChange={(e) => setLinkThickness(Number(e.target.value))}
                    className="accent-primary"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[11px] text-on-surface-variant">
                  <span>Text Fade Threshold ({Math.round(textFadeThreshold * 100)}%)</span>
                  <input
                    type="range"
                    min="0.4"
                    max="1.4"
                    step="0.05"
                    value={textFadeThreshold}
                    onChange={(e) => setTextFadeThreshold(Number(e.target.value))}
                    className="accent-primary"
                  />
                </label>
              </div>

              {/* Forces */}
              <div className="flex flex-col gap-1.5 border-t border-outline pt-2">
                <div className="flex items-center justify-between">
                  <span className="font-code text-[10px] uppercase tracking-wider text-on-surface-variant">
                    Forces (Fisika Node)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setForces(DEFAULT_GRAPH_FORCES);
                      setNodeOverrides({});
                    }}
                    className="inline-flex items-center gap-1 text-[10px] text-primary hover:underline cursor-pointer"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    <span>Reset</span>
                  </button>
                </div>
                <label className="flex flex-col gap-0.5 text-[11px] text-on-surface-variant">
                  <span>Center Force ({forces.centerForce.toFixed(3)})</span>
                  <input
                    type="range"
                    min="0.004"
                    max="0.06"
                    step="0.002"
                    value={forces.centerForce}
                    onChange={(e) =>
                      setForces((f) => ({ ...f, centerForce: Number(e.target.value) }))
                    }
                    className="accent-primary"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[11px] text-on-surface-variant">
                  <span>Repel Force ({forces.repelForce})</span>
                  <input
                    type="range"
                    min="1800"
                    max="12000"
                    step="200"
                    value={forces.repelForce}
                    onChange={(e) =>
                      setForces((f) => ({ ...f, repelForce: Number(e.target.value) }))
                    }
                    className="accent-primary"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[11px] text-on-surface-variant">
                  <span>Link Force ({forces.linkForce.toFixed(3)})</span>
                  <input
                    type="range"
                    min="0.01"
                    max="0.12"
                    step="0.005"
                    value={forces.linkForce}
                    onChange={(e) =>
                      setForces((f) => ({ ...f, linkForce: Number(e.target.value) }))
                    }
                    className="accent-primary"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[11px] text-on-surface-variant">
                  <span>Link Distance ({forces.linkDistance}px)</span>
                  <input
                    type="range"
                    min="60"
                    max="220"
                    step="4"
                    value={forces.linkDistance}
                    onChange={(e) =>
                      setForces((f) => ({ ...f, linkDistance: Number(e.target.value) }))
                    }
                    className="accent-primary"
                  />
                </label>
              </div>
            </div>
          )}

          {/* Legend */}
          <div className="absolute bottom-3 left-3 flex flex-wrap items-center gap-3 rounded-md bg-surface-container/90 border border-outline px-3 py-1.5 font-label text-[11px] text-on-surface-variant">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-success" />
              Selesai
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-primary" />
              Proses
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#64748B]" />
              Belum
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#38BDF8]" />
              Wiki
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full border border-dashed border-[#94A3B8] bg-[#172036]" />
              Wiki Baru
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#A78BFA]" />
              Modul
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B]" />
              Skill
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-[#FB923C]" />
              Root → Sub-fitur
            </span>
          </div>
        </div>

        {/* Right Inspector */}
        <aside
          aria-label="Inspektor node graph"
          className="lg:col-span-3 rounded-lg bg-surface-container border border-outline p-gutter-md flex flex-col gap-gutter-md"
        >
          {!selectedNode ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-gutter-md gap-2">
              <Layers className="w-6 h-6 text-primary" aria-hidden="true" />
              <p className="font-title text-title-sm text-on-surface">
                Pilih Node pada Graph
              </p>
              <p className="font-body text-body-sm text-on-surface-variant">
                Klik node Fitur, Wiki, atau Modul untuk melihat relasi, mengubah status, atau melompat ke halaman Wiki terkait.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-1">
                <span className="font-label text-label-sm uppercase text-primary">
                  {selectedNode.kind === 'feature'
                    ? 'Fitur Proyek'
                    : selectedNode.kind === 'wiki'
                      ? selectedNode.unresolved
                        ? 'Wiki Belum Dibuat'
                        : 'Halaman Wiki'
                      : selectedNode.kind === 'skill'
                        ? 'Skill AI (SKILL.md)'
                        : 'Modul Codebase'}
                </span>
                <h2 className="font-title text-title-md text-on-surface">
                  {selectedNode.label}
                </h2>
                <p className="font-code text-body-sm text-on-surface-variant">
                  {selectedNode.degree} koneksi langsung
                </p>
              </div>

              {selectedFeature && (
                <div className="flex flex-col gap-gutter-sm">
                  {selectedParentFeature && (
                    <button
                      type="button"
                      onClick={() => onSelectNodeId(`feature:${selectedParentFeature.id}`)}
                      className="text-left px-2.5 py-1.5 rounded bg-burnt-orange-tint/40 border border-primary/40 text-body-sm text-on-surface hover:border-primary cursor-pointer"
                    >
                      <span className="block font-label text-[10px] uppercase text-primary">
                        Induk (Root)
                      </span>
                      <span className="font-label text-label-sm truncate block">
                        ↳ Bagian dari: {selectedParentFeature.title}
                      </span>
                    </button>
                  )}

                  {selectedChildFeatures.length > 0 && (
                    <div className="flex flex-col gap-1">
                      <span className="font-label text-[11px] text-on-surface-variant">
                        Sub-fitur ({selectedChildFeatures.length}):
                      </span>
                      <ul className="flex flex-col gap-1">
                        {selectedChildFeatures.map((child) => (
                          <li key={child.id}>
                            <button
                              type="button"
                              onClick={() => onSelectNodeId(`feature:${child.id}`)}
                              className="w-full text-left px-2.5 py-1 rounded bg-surface-container-low border border-outline hover:border-primary/60 font-body text-body-sm text-on-surface cursor-pointer truncate"
                            >
                              ↳ {child.title}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {selectedFeature.description && (
                    <p className="font-body text-body-sm text-on-surface-variant">
                      {selectedFeature.description}
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      onUpdateFeatureStatus(
                        selectedFeature.id,
                        nextFeatureStatus(selectedFeature.status),
                      )
                    }
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-md hover:border-primary cursor-pointer"
                  >
                    {selectedFeature.status === 'selesai' ? (
                      <CheckCircle2 className="w-4 h-4 text-success" aria-hidden="true" />
                    ) : selectedFeature.status === 'proses' ? (
                      <Clock3 className="w-4 h-4 text-primary" aria-hidden="true" />
                    ) : (
                      <Circle className="w-4 h-4 text-on-surface-variant" aria-hidden="true" />
                    )}
                    <span>Status: {selectedFeature.status.toUpperCase()} (Klik ubah)</span>
                  </button>

                  {selectedFeature.wikiSlug && (
                    <button
                      type="button"
                      onClick={() => onOpenWikiSlug(selectedFeature.wikiSlug!)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-primary text-on-primary font-label text-label-md hover:bg-burnt-orange-glow cursor-pointer"
                    >
                      <BookOpen className="w-4 h-4" aria-hidden="true" />
                      <span>Buka Dokumentasi Wiki</span>
                    </button>
                  )}
                </div>
              )}

              {selectedWiki && (
                <div className="flex flex-col gap-gutter-sm">
                  <p className="font-body text-body-sm text-on-surface-variant line-clamp-4">
                    {selectedWiki.content}
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenWikiSlug(selectedWiki.slug)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-primary text-on-primary font-label text-label-md hover:bg-burnt-orange-glow cursor-pointer"
                  >
                    <BookOpen className="w-4 h-4" aria-hidden="true" />
                    <span>Buka Halaman di Wiki</span>
                  </button>
                </div>
              )}

              {selectedNode.kind === 'wiki' && selectedNode.unresolved && !selectedWiki && (
                <div className="flex flex-col gap-gutter-sm">
                  <p className="font-body text-body-sm text-on-surface-variant">
                    Tautan <code>[[{selectedNode.label}]]</code> sudah ditulis di catatan lain, tetapi halaman wikinya belum dibuat.
                  </p>
                  {onCreateWikiFromLink && (
                    <button
                      type="button"
                      onClick={() => onCreateWikiFromLink(selectedNode.label)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-primary text-on-primary font-label text-label-md hover:bg-burnt-orange-glow cursor-pointer"
                    >
                      <Plus className="w-4 h-4" aria-hidden="true" />
                      <span>Buat Halaman Wiki Ini</span>
                    </button>
                  )}
                </div>
              )}

              {selectedNode.kind === 'module' && (
                <button
                  type="button"
                  onClick={onOpenFeaturesTab}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-md hover:border-primary cursor-pointer"
                >
                  <Layers className="w-4 h-4" aria-hidden="true" />
                  <span>Lihat Fitur di Tab Fitur</span>
                </button>
              )}

              <div className="pt-gutter-sm border-t border-outline flex flex-col gap-1.5">
                <span className="font-label text-label-sm text-on-surface-variant">
                  Terhubung ke:
                </span>
                <ul className="flow-scroll max-h-48 overflow-y-auto flex flex-col gap-1">
                  {[...connectedToActive]
                    .filter((id) => id !== selectedNode.id)
                    .map((id) => {
                      const target = nodeMap.get(id);
                      if (!target) return null;
                      return (
                        <li key={id}>
                          <button
                            type="button"
                            onClick={() => onSelectNodeId(id)}
                            className="w-full text-left px-2.5 py-1.5 rounded bg-surface-container-low border border-outline hover:border-primary/60 font-body text-body-sm text-on-surface cursor-pointer truncate"
                          >
                            {target.label}
                          </button>
                        </li>
                      );
                    })}
                </ul>
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
