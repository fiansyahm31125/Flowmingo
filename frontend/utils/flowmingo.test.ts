import { describe, expect, it } from 'vitest';
import { SAMPLE_DEMO_PROJECT } from '../data/agents';
import {
  buildAgentPrompt,
  buildSyncCommand,
  estimateTokens,
  filterProjectFiles,
  generateCodingBlueprint,
} from './flowmingo';

describe('flowmingo core helpers', () => {
  it('builds CLI sync commands with accurate privacy flags', () => {
    expect(buildSyncCommand('antigravity', 'basic')).toBe(
      'npx @flowmingo/cli sync --agent antigravity --mode basic --ignore-env',
    );
    expect(buildSyncCommand('claude-code', 'full')).toBe(
      'npx @flowmingo/cli sync --agent claude-code --mode full --encrypted-context',
    );
  });

  it('builds an Indonesian AI coding prompt mentioning agent, privacy mode, and pinned files', () => {
    const prompt = buildAgentPrompt({
      agentId: 'cursor',
      privacyMode: 'basic',
      projectScan: SAMPLE_DEMO_PROJECT,
      pinnedFiles: ['frontend/App.tsx', 'src-tauri/src/main.rs'],
      goal: 'Tambahkan filter file berdasarkan ekstensi',
      taskMode: 'fitur',
    });

    expect(prompt).toContain('Cursor');
    expect(prompt).toContain('Basic Sync');
    expect(prompt).toContain('@frontend/App.tsx');
    expect(prompt).toContain('@src-tauri/src/main.rs');
    expect(prompt).toContain('Tambahkan filter file berdasarkan ekstensi');
  });

  it('generates a coding blueprint with 3 actionable steps and stack-aware verify command', () => {
    const blueprint = generateCodingBlueprint({
      agentId: 'antigravity',
      privacyMode: 'full',
      taskMode: 'debug',
      goal: 'Perbaiki error path traversal saat membaca file',
      projectScan: SAMPLE_DEMO_PROJECT,
      pinnedFiles: ['src-tauri/src/main.rs'],
    });

    expect(blueprint.steps).toHaveLength(3);
    expect(blueprint.steps.every((s) => s.done === false)).toBe(true);
    expect(blueprint.impactedFiles).toEqual(['src-tauri/src/main.rs']);
    expect(blueprint.verifyCommand).toContain('cargo test');
    expect(blueprint.generatedPrompt).toContain('Antigravity');
  });

  it('filters project files by path or language case-insensitively', () => {
    const rustFiles = filterProjectFiles(SAMPLE_DEMO_PROJECT.files, 'rust');
    expect(rustFiles.map((f) => f.relativePath)).toEqual(['src-tauri/src/main.rs']);

    const allFiles = filterProjectFiles(SAMPLE_DEMO_PROJECT.files, '   ');
    expect(allFiles).toHaveLength(SAMPLE_DEMO_PROJECT.files.length);
  });

  it('estimates token counts deterministically', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('12345678')).toBe(2);
  });
});
