export type AgentId =
  | 'antigravity'
  | 'claude-code'
  | 'cursor'
  | 'codex'
  | 'gemini-cli'
  | 'windsurf'
  | 'github-copilot'
  | 'opencode'
  | 'lainnya';

export type FeatureStatus = 'belum' | 'proses' | 'selesai';

export type FeaturePriority = 'rendah' | 'sedang' | 'tinggi';

export interface FeatureChecklistItem {
  id: string;
  text: string;
  done: boolean;
  startDate?: string;
  dueDate?: string;
}

export type ScreenType = 'page' | 'modal' | 'drawer' | 'tab' | 'component';

export type ScreenStatus = 'draft' | 'review' | 'approved' | 'implemented';

export type ScreenAssetState =
  | 'default'
  | 'loading'
  | 'empty'
  | 'error'
  | 'success'
  | 'custom';

export type ScreenViewport = 'desktop' | 'tablet' | 'mobile';

export type ScreenAnnotationElementType =
  | 'button'
  | 'input'
  | 'table'
  | 'text'
  | 'badge'
  | 'nav'
  | 'media'
  | 'other';

export interface ScreenAnnotation {
  id: string;
  assetId: string;
  number: number;
  x: number;
  y: number;
  label: string;
  elementType: ScreenAnnotationElementType;
  behavior: string;
  validation?: string | null;
  apiRef?: string | null;
  targetScreenId?: string | null;
}

export interface ScreenAsset {
  id: string;
  screenId: string;
  label: string;
  state: ScreenAssetState;
  viewport: ScreenViewport;
  /** BEFORE image (Desain Figma) */
  sourceType: 'upload' | 'paste' | 'url' | 'figma';
  dataUrl?: string | null;
  externalUrl?: string | null;
  /** AFTER image (Hasil Kodingan) */
  afterSourceType?: 'upload' | 'paste' | 'url' | null;
  afterDataUrl?: string | null;
  afterExternalUrl?: string | null;
  afterLabel?: string | null;
  /** Optional captions & cached Google Drive comparison link */
  beforeCaption?: string | null;
  afterCaption?: string | null;
  driveCompareUrl?: string | null;
  driveCompareFileId?: string | null;
  /** Visual similarity score (0..100) between Before (Figma) and After (code) */
  similarityScore?: number | null;
  similarityUpdatedAt?: string | null;
  isPrimary: boolean;
  order: number;
  annotations: ScreenAnnotation[];
}

export interface ScreenFlowLink {
  id: string;
  targetScreenId: string;
  label?: string | null;
}

export interface ScreenHotspot {
  id: string;
  x: number; // percent 0..100
  y: number; // percent 0..100
  width: number; // percent 1..100
  height: number; // percent 1..100
  targetScreenId: string;
  label?: string | null;
}

export interface ScreenItem {
  id: string;
  projectId?: string | null;
  module: string;
  type: ScreenType;
  title: string;
  slug: string;
  parentScreenId?: string | null;
  flowLinks?: ScreenFlowLink[];
  hotspots?: ScreenHotspot[];
  route?: string | null;
  triggerLabel?: string | null;
  summary: string;
  status: ScreenStatus;
  priority: FeaturePriority;
  tags: string[];
  featureIds: string[];
  wikiSlug?: string | null;
  figmaFrameUrl?: string | null;
  figmaNodeId?: string | null;
  figmaFrameSize?: string | null;
  fidelityGoal?: '1:1' | 'reference';
  dataContract?: string | null;
  acceptanceCriteria: FeatureChecklistItem[];
  assets: ScreenAsset[];
  position: { x: number; y: number };
  createdAt: string;
  updatedAt: string;
}

export type ActiveTab = 'features' | 'graph' | 'wiki' | 'skills' | 'mcp';

export interface AgentOption {
  id: AgentId;
  label: string;
  tagline: string;
  contextFormat: string;
  iconKey:
    | 'rocket'
    | 'terminal'
    | 'cursor'
    | 'blocks'
    | 'sparkles'
    | 'wind'
    | 'hub'
    | 'integration'
    | 'more';
}

export interface ProjectItem {
  id: string;
  name: string;
  description?: string;
  color: string;
  rootPath?: string;
  updatedAt: string;
}

export interface FeatureItem {
  id: string;
  title: string;
  description: string;
  module: string;
  projectId?: string | null;
  status: FeatureStatus;
  parentId?: string | null;
  startDate?: string;
  dueDate?: string;
  priority?: FeaturePriority;
  checklist?: FeatureChecklistItem[];
  files: string[];
  wikiSlug?: string | null;
  relatedFeatureIds: string[];
  source: 'user' | 'mcp';
  updatedAt: string;
}

export interface WikiPage {
  slug: string;
  title: string;
  content: string;
  folder?: string;
  tags: string[];
  source: 'user' | 'mcp';
  updatedAt: string;
}

export interface SkillItem {
  id: string;
  name: string;
  category?: string;
  description: string;
  triggers: string[];
  instructions: string;
  tags: string[];
  linkedModules: string[];
  source: 'user' | 'mcp';
  updatedAt: string;
}

export interface AttachmentPreviewPayload {
  fileName: string;
  resolvedPath: string;
  mimeType: string;
  kind: 'image' | 'video' | 'audio' | 'pdf' | 'text' | 'binary';
  sizeBytes: number;
  dataUrl?: string | null;
  textContent?: string | null;
  tooLarge: boolean;
}

export interface SavedProjectSnapshot {
  id: string;
  projectName: string;
  rootPath: string;
  selectedAgent: AgentId;
  features: FeatureItem[];
  wikis: WikiPage[];
  skills: SkillItem[];
  wikiFolders?: string[];
  mcpLogs: McpActivityEntry[];
  updatedAt: string;
}

export interface WikiSharePairing {
  email: string;
  role: 'writer' | 'reader';
  wikiSlugs: string[];
  fileId: string;
  updatedAt: string;
}

export interface SharedWikiSnapshot {
  format: string;
  fileId: string;
  link: string;
  ownerEmail: string;
  updatedAt: string;
  wikis: WikiPage[];
}

export interface McpActivityEntry {
  id: string;
  tool: string;
  summary: string;
  status?: 'ok' | 'denied';
  timestamp: string;
}

export type McpScope =
  | 'workspace'
  | 'projects'
  | 'savedProjects'
  | 'features'
  | 'wiki'
  | 'skills'
  | 'graph'
  | 'files'
  | 'logs';

export interface McpScopePermission {
  read: boolean;
  write: boolean;
}

export interface McpSettings {
  enabled: boolean;
  permissions: Record<McpScope, McpScopePermission>;
}

export interface McpServerStatus {
  running: boolean;
  port: number;
  endpoint: string;
  dataPath: string;
}

export interface FlowmingoWorkspaceState {
  projectName: string;
  rootPath: string;
  selectedAgent: AgentId;
  projects?: ProjectItem[];
  features: FeatureItem[];
  screens?: ScreenItem[];
  wikis: WikiPage[];
  wikiFolders?: string[];
  skills: SkillItem[];
  skillCategories?: string[];
  mcpLogs: McpActivityEntry[];
  mcpSettings?: McpSettings;
  savedProjects?: SavedProjectSnapshot[];
  appearance?: { mode: 'dark' | 'light'; style: string };
}

export type PrivacyMode = 'basic' | 'full';

export interface ProjectFileEntry {
  relativePath: string;
  extension: string;
  language: string;
  sizeBytes: number;
  lineCount: number;
}

export interface ProjectScanResult {
  rootPath: string;
  projectName: string;
  mode: PrivacyMode;
  totalFiles: number;
  totalBytes: number;
  ignoredSensitiveCount: number;
  detectedStacks: string[];
  files: ProjectFileEntry[];
}

export interface GoogleAccountProfile {
  sub: string;
  name?: string | null;
  email: string;
  picture?: string | null;
}

export interface GoogleOAuthStatus {
  configured: boolean;
  source: 'env' | 'embedded' | 'local' | 'none';
  clientIdPreview?: string | null;
}

export type DriveSyncState = 'idle' | 'saving' | 'saved' | 'error' | 'conflict';

export type AuthMode = 'drive' | 'local';
