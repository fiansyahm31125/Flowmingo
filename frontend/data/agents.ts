import type { AgentOption } from '../types/flowmingo';

export const CODING_AGENTS: AgentOption[] = [
  {
    id: 'antigravity',
    label: 'Antigravity',
    tagline: 'Agentik IDE multi-file & subagent',
    contextFormat: 'AGENTS.md / Task Prompt',
    iconKey: 'rocket',
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    tagline: 'CLI agent berbasis terminal',
    contextFormat: 'CLAUDE.md / CLI Prompt',
    iconKey: 'terminal',
  },
  {
    id: 'cursor',
    label: 'Cursor',
    tagline: 'Editor AI dengan @file rules',
    contextFormat: '.cursor/rules / Composer',
    iconKey: 'cursor',
  },
  {
    id: 'codex',
    label: 'Codex',
    tagline: 'Agen eksekusi kode terstruktur',
    contextFormat: 'AGENTS.md / Patch Flow',
    iconKey: 'blocks',
  },
  {
    id: 'gemini-cli',
    label: 'Gemini CLI',
    tagline: 'Asisten CLI Gemini konteks besar',
    contextFormat: 'GEMINI.md / CLI Context',
    iconKey: 'sparkles',
  },
  {
    id: 'windsurf',
    label: 'Windsurf',
    tagline: 'Flow Cascade & edit lintas file',
    contextFormat: '.windsurfrules / Cascade',
    iconKey: 'wind',
  },
  {
    id: 'github-copilot',
    label: 'GitHub Copilot',
    tagline: 'Copilot Workspace & Agent Mode',
    contextFormat: '.github/copilot-instructions.md',
    iconKey: 'hub',
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    tagline: 'Terminal coding agent open-source',
    contextFormat: 'opencode.json / Context',
    iconKey: 'integration',
  },
  {
    id: 'lainnya',
    label: 'Lainnya',
    tagline: 'Agent kustom atau prompt manual',
    contextFormat: 'Markdown Context Pack',
    iconKey: 'more',
  },
];
