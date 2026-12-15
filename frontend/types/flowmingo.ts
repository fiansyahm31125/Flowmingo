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

export interface FeatureItem {
  id: string;
  title: string;
  description: string;
  module: string;
  status: FeatureStatus;
  parentId?: string | null;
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
  tags: string[];
  source: 'user' | 'mcp';
  updatedAt: string;
}

export interface SkillItem {
  id: string;
  name: string;
  description: string;
  triggers: string[];
  instructions: string;
  tags: string[];
  linkedModules: string[];
  source: 'user' | 'mcp';
  updatedAt: string;
}

export interface SavedProjectSnapshot {
  id: string;
  projectName: string;
  rootPath: string;
  selectedAgent: AgentId;
  features: FeatureItem[];
  wikis: WikiPage[];
  skills: SkillItem[];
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
  timestamp: string;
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
  features: FeatureItem[];
  wikis: WikiPage[];
  skills: SkillItem[];
  mcpLogs: McpActivityEntry[];
  savedProjects?: SavedProjectSnapshot[];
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
