import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Compass,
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

function nodeRadius(node: GraphNode): number {
  if (node.kind === 'module') return 14;
  if (node.kind === 'skill') return 11;
  return 7.5 + Math.min(9, node.degree * 1.35);
}

const shortenLabel = (label: string) => (label.length > 22 ? `${label.slice(0, 20)}…` : label);
const labelPillWidth = (label: string) => Math.max(46, shortenLabel(label).length * 6.3 + 12);

export function GraphView({
  features,
  wikis,
  skills = [],
  focusedNodeId,
  onSelectNodeId,
  onOpenWikiSlug,
  onCreateWikiFromLink,
}: GraphViewProps) {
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
  // Track the canvas aspect so the SVG viewBox fills the whole panel instead of a centered 960x600 box.
  const canvasRef = useRef<HTMLDivElement>(null);
  const [canvasAspect, setCanvasAspect] = useState(960 / 600);
  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setCanvasAspect(width / height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const viewBox = useMemo(() => {
    const w = canvasAspect >= 1.6 ? 600 * canvasAspect : 960;
    const h = canvasAspect >= 1.6 ? 600 : 960 / canvasAspect;
    return { x: 480 - w / 2, y: 300 - h / 2, w, h };
  }, [canvasAspect]);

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
        showFeatures: false,
        showWikis: true,
        showModules: false,
        showSkills: false,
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

  const fitToView = useCallback(
    (nodes: Array<{ x: number; y: number }>) => {
      if (nodes.length === 0) {
        setZoom(1);
        setPan({ x: 0, y: 0 });
        return;
      }
      const pad = 70; // room for labels under nodes
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const n of nodes) {
        minX = Math.min(minX, n.x);
        maxX = Math.max(maxX, n.x);
        minY = Math.min(minY, n.y);
        maxY = Math.max(maxY, n.y);
      }
      const bw = maxX - minX + pad * 2;
      const bh = maxY - minY + pad * 2;
      const nextZoom = Math.max(
        0.45,
        Math.min(1.25, Number(Math.min(viewBox.w / bw, viewBox.h / bh).toFixed(2))),
      );
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      setZoom(nextZoom);
      setPan({ x: 480 - cx * nextZoom, y: 300 - cy * nextZoom });
    },
    [viewBox.w, viewBox.h],
  );

  // Fit once per node-set size (first open, nodes added/removed), not on every drag.
  const fittedForRef = useRef<string>('');
  useEffect(() => {
    const key = `${graph.nodes.length}:${Math.round(viewBox.w)}`;
    if (fittedForRef.current === key) return;
    fittedForRef.current = key;
    fitToView(positionedNodes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph.nodes.length, viewBox.w, fitToView]);

  const nodeMap = useMemo(() => {
    const map = new Map<string, GraphNode>();
    for (const n of positionedNodes) map.set(n.id, n);
    return map;
  }, [positionedNodes]);

  // A focused id from another tab (e.g. a feature) may not exist in this graph; ignoring it
  // keeps every node from being dimmed with no way to clear the selection.
  const rawActiveId = hoveredId ?? focusedNodeId;
  const activeHighlightId = rawActiveId && nodeMap.has(rawActiveId) ? rawActiveId : null;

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

  // Labels stop growing past 100% zoom, so zooming in makes room for more of them.
  const labelScale = 1 / Math.max(1, zoom);
  const freeLabels = useMemo(() => {
    const shown = new Set<string>();
    if (!showLabels || zoom < textFadeThreshold) return shown;
    const boxes: { l: number; r: number; t: number; b: number }[] = [];
    // Best-connected nodes claim their label space first.
    for (const n of [...renderedNodes].sort((a, b) => b.degree - a.degree)) {
      const half = (labelPillWidth(n.label) / 2) * labelScale;
      const top = n.y + nodeRadius(n) * nodeScale + 4 * labelScale;
      const box = { l: n.x - half, r: n.x + half, t: top, b: top + 15 * labelScale };
      if (boxes.some((o) => box.l < o.r && box.r > o.l && box.t < o.b && box.b > o.t)) continue;
      // Node circles are drawn over earlier labels, so a covered label is unreadable too.
      const covered = renderedNodes.some((o) => {
        if (o === n) return false;
        const r = nodeRadius(o) * nodeScale;
        return box.l < o.x + r && box.r > o.x - r && box.t < o.y + r && box.b > o.y - r;
      });
      if (covered) continue;
      boxes.push(box);
      shown.add(n.id);
    }
    return shown;
  }, [renderedNodes, showLabels, zoom, textFadeThreshold, labelScale, nodeScale]);

  const renderedEdges = useMemo(
    () =>
      graph.edges.filter(
        (e) => visibleNodeSet.has(e.source) && visibleNodeSet.has(e.target),
      ),
    [graph.edges, visibleNodeSet],
  );

  const selectedNode = focusedNodeId ? nodeMap.get(focusedNodeId) ?? null : null;
  const selectedWiki =
    selectedNode?.kind === 'wiki'
      ? wikis.find((w) => w.slug === selectedNode.rawId) ?? null
      : null;

  const needle = searchQuery.trim().toLowerCase();

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    // Screen pixels -> SVG units (the viewBox scales with the panel size).
    const unitsPerPx = viewBox.w / Math.max(1, canvasRef.current?.clientWidth ?? viewBox.w);
    const dx = (e.clientX - drag.startX) * unitsPerPx;
    const dy = (e.clientY - drag.startY) * unitsPerPx;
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
    <div className="w-full flex flex-col flex-1 min-h-0 h-full overflow-hidden">
      {/* Pure Full-Canvas Obsidian Graph */}
      <div ref={canvasRef} className="flex-1 min-h-0 rounded-lg bg-surface-container-low border border-outline relative overflow-hidden">
          <svg
            role="img"
            aria-label="Peta graf hubungan antar halaman wiki"
            className="w-full h-full block cursor-grab active:cursor-grabbing select-none"
            viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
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
            <rect x="-3000" y="-3000" width="7000" height="7000" fill="url(#obsidian-dots)" pointerEvents="none" />
            <rect x="-3000" y="-3000" width="7000" height="7000" fill="url(#graph-ambient)" pointerEvents="none" />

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
                const radius = nodeRadius(node) * nodeScale;
                const isSelected = focusedNodeId === node.id;
                const isHovered = hoveredId === node.id;
                const matchesSearch = !needle || node.label.toLowerCase().includes(needle);
                const isLit =
                  (!activeHighlightId || connectedToActive.has(node.id)) && matchesSearch;
                const shortLabel = shortenLabel(node.label);
                const pillWidth = labelPillWidth(node.label);
                const labelVisible =
                  isSelected ||
                  isHovered ||
                  freeLabels.has(node.id);

                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x}, ${node.y})`}
                    opacity={isLit ? 1 : 0.16}
                    className="cursor-pointer"
                    onPointerEnter={() => setHoveredId(node.id)}
                    onPointerLeave={() => setHoveredId(null)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (node.kind === 'wiki') {
                        if (node.unresolved) {
                          onCreateWikiFromLink?.(node.label);
                        } else {
                          onOpenWikiSlug(node.rawId);
                        }
                      }
                    }}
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
                      <g
                        transform={`translate(0, ${radius + 14 * labelScale}) scale(${labelScale})`}
                        style={{ pointerEvents: 'none' }}>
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
              className="flow-scroll absolute top-16 right-3 w-72 max-h-[calc(100%-80px)] overflow-y-auto rounded-lg bg-surface-container/95 backdrop-blur border border-outline-variant p-3 shadow-[0_18px_40px_-8px_rgba(0,0,0,0.75)] flex flex-col gap-3 z-20 text-body-sm"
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

          {/* Floating toolbar */}
          <div className="absolute top-3 left-3 right-3 z-10 flex flex-wrap items-start gap-2 pointer-events-none">
            <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-lg bg-surface-container/95 backdrop-blur border border-outline p-1.5 pl-3 shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
              <span className="hidden sm:inline font-title text-title-sm text-on-surface" title={`${positionedNodes.length} node · ${graph.edges.length} tautan`}>
                Graph <span className="font-code text-[11px] text-on-surface-variant">{positionedNodes.length}</span>
              </span>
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
                  className="w-48 h-8 rounded-md bg-surface border border-outline pl-8 pr-2.5 font-body text-body-sm text-on-surface placeholder:text-on-surface-variant/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
              </div>

              <div className="flex items-center gap-1 rounded-md bg-surface p-0.5">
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

            </div>
            <div className="flex-1" />
  <div className="pointer-events-auto hidden md:flex flex-wrap items-center gap-3 rounded-lg bg-surface-container/95 backdrop-blur border border-outline px-3 py-2 font-label text-[11px] text-on-surface-variant">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#38BDF8]" />
                Halaman Wiki
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full border border-dashed border-[#94A3B8] bg-[#172036]" />
                Wiki Baru ([[link]])
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-[#38BDF8]" />
                Tautan Wikilink
              </span>
            </div>
          </div>

          <div className="absolute bottom-3 left-3 z-10 flex items-center gap-1 rounded-lg bg-surface-container/95 backdrop-blur border border-outline p-1 shadow-lg">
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
              aria-label="Paskan graph ke layar dan reset posisi node"
              title="Paskan ke layar"
              onClick={() => {
                setNodeOverrides({});
                fitToView(graph.nodes);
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

          {/* Non-intrusive Compact Bottom-Right Selected Node Bar */}
          {selectedNode && (
            <div
              role="region"
              aria-label="Aksi node terpilih"
              className="absolute bottom-3 right-3 z-10 flex items-center gap-2 max-w-[calc(100%-190px)] rounded-lg bg-surface-container/95 backdrop-blur border border-outline-variant px-2.5 py-1.5 shadow-lg"
            >
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full shrink-0 ${
                  selectedNode.unresolved
                    ? 'border border-dashed border-[#94A3B8] bg-[#172036]'
                    : 'bg-[#38BDF8]'
                }`}
              />
              <span
                className="font-title text-[12px] text-on-surface truncate max-w-[200px]"
                title={selectedNode.label}
              >
                {selectedNode.label}
              </span>
              <span className="hidden sm:inline font-code text-[10.5px] text-on-surface-variant shrink-0">
                · {selectedNode.degree}
              </span>
              {selectedWiki ? (
                <button
                  type="button"
                  onClick={() => onOpenWikiSlug(selectedWiki.slug)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-primary text-on-primary font-label text-[11px] hover:bg-burnt-orange-glow cursor-pointer shrink-0"
                >
                  <BookOpen className="w-3 h-3" aria-hidden="true" />
                  <span>Buka</span>
                </button>
              ) : selectedNode.unresolved && onCreateWikiFromLink ? (
                <button
                  type="button"
                  onClick={() => onCreateWikiFromLink(selectedNode.label)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-primary text-on-primary font-label text-[11px] hover:bg-burnt-orange-glow cursor-pointer shrink-0"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                  <span>Buat Wiki</span>
                </button>
              ) : null}
              <button
                type="button"
                aria-pressed={localGraphOnly}
                onClick={() => setLocalGraphOnly((v) => !v)}
                title={localGraphOnly ? 'Tampilkan semua node' : 'Isolasi tetangga node ini'}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-label text-[11px] cursor-pointer shrink-0 ${
                  localGraphOnly
                    ? 'bg-primary/15 border-primary text-primary'
                    : 'border-outline text-on-surface-variant hover:text-on-surface hover:border-outline-variant'
                }`}
              >
                <Compass className="w-3 h-3" aria-hidden="true" />
                <span className="hidden md:inline">
                  {localGraphOnly ? 'Semua' : 'Local'}
                </span>
              </button>
              <button
                type="button"
                aria-label="Tutup pilihan node"
                onClick={() => onSelectNodeId(null)}
                className="p-0.5 rounded text-on-surface-variant hover:text-on-surface cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
      </div>
    </div>
  );
}
