import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Circle,
  Clock3,
  Layers,
  Maximize2,
  Plus,
  Search,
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
import { buildKnowledgeGraph, type GraphNode } from '../utils/graph';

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

function getNodeColor(node: GraphNode): { fill: string; stroke: string; text: string } {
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
        skills,
        width: 820,
        height: 520,
      }),
    [features, wikis, skills, showFeatures, showWikis, showModules, showSkills],
  );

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
            className="w-full h-full min-h-[520px] cursor-grab active:cursor-grabbing select-none"
            viewBox="0 0 820 520"
            onWheel={(e) => {
              e.preventDefault();
              const delta = e.deltaY < 0 ? 0.1 : -0.1;
              setZoom((z) => Math.max(0.55, Math.min(2, Number((z + delta).toFixed(2)))));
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
              <pattern id="obsidian-dots" width="24" height="24" patternUnits="userSpaceOnUse">
                <circle cx="2" cy="2" r="1" fill="#292F48" />
              </pattern>
              <marker
                id="arrow-hierarchy"
                viewBox="0 0 10 10"
                refX="18"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#FB923C" />
              </marker>
            </defs>
            <rect width="820" height="520" fill="url(#obsidian-dots)" />

            <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
              {/* Edges */}
              {graph.edges.map((edge) => {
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
                        : '#475569';
                return (
                  <line
                    key={edge.id}
                    x1={src.x}
                    y1={src.y}
                    x2={dst.x}
                    y2={dst.y}
                    stroke={strokeColor}
                    strokeWidth={
                      edge.kind === 'hierarchy'
                        ? isLit && activeHighlightId
                          ? 2.4
                          : 1.6
                        : isLit && activeHighlightId
                          ? 2
                          : 1.2
                    }
                    strokeDasharray={edge.kind === 'related' ? '4 4' : undefined}
                    markerEnd={
                      edge.kind === 'hierarchy' ? 'url(#arrow-hierarchy)' : undefined
                    }
                    strokeOpacity={isLit ? 0.8 : 0.15}
                  />
                );
              })}

              {/* Nodes */}
              {positionedNodes.map((node) => {
                const colors = getNodeColor(node);
                const radius = node.kind === 'module' ? 14 : 9 + Math.min(8, node.degree * 1.6);
                const isSelected = focusedNodeId === node.id;
                const matchesSearch = !needle || node.label.toLowerCase().includes(needle);
                const isLit =
                  (!activeHighlightId || connectedToActive.has(node.id)) && matchesSearch;

                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x}, ${node.y})`}
                    opacity={isLit ? 1 : 0.22}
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
                    {isSelected && (
                      <circle
                        r={radius + 6}
                        fill="none"
                        stroke="#F97316"
                        strokeWidth={2}
                        strokeOpacity={0.85}
                      />
                    )}
                    <circle
                      r={radius}
                      fill={colors.fill}
                      stroke={colors.stroke}
                      strokeWidth={isSelected ? 2.6 : 1.8}
                      strokeDasharray={node.unresolved ? '3 3' : undefined}
                    />
                    <text
                      y={radius + 14}
                      textAnchor="middle"
                      fill="#EFF0FF"
                      fontSize="11"
                      fontWeight={isSelected ? '600' : '500'}
                      style={{ pointerEvents: 'none' }}
                    >
                      {node.label.length > 24 ? `${node.label.slice(0, 22)}…` : node.label}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>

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
