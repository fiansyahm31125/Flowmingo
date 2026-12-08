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

export type PrivacyMode = 'basic' | 'full';

export type WizardStep = 1 | 2 | 3;

export type CodingTaskMode = 'fitur' | 'refactor' | 'debug' | 'arsitektur';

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

export interface FlowStepItem {
  id: string;
  title: string;
  detail: string;
  done: boolean;
}

export interface CodingSessionEntry {
  id: string;
  createdAt: string;
  taskMode: CodingTaskMode;
  goal: string;
  agentId: AgentId;
  privacyMode: PrivacyMode;
  pinnedFiles: string[];
  summary: string;
  steps: FlowStepItem[];
  impactedFiles: string[];
  verifyCommand: string;
  generatedPrompt: string;
}

export interface FlowmingoPersistedState {
  selectedAgent: AgentId;
  privacyMode: PrivacyMode;
  wizardStep: WizardStep;
  customIgnorePatterns: string[];
  extraContextNote: string;
  projectScan: ProjectScanResult | null;
  pinnedFiles: string[];
  sessions: CodingSessionEntry[];
}
