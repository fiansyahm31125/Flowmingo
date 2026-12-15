import { describe, expect, it } from 'vitest';
import { createStarterWorkspaceState } from '../data/starterWorkspace';
import {
  buildAgentsMdMarkdown,
  buildFeatureWorkPrompt,
  buildSprintSummaryMarkdown,
  formatSkillMd,
} from './generators';

describe('Flowmingo generators (SKILL.md, AI work prompt, Sprint summary, AGENTS.md)', () => {
  it('formats a SkillItem into valid SKILL.md YAML frontmatter', () => {
    const state = createStarterWorkspaceState();
    const md = formatSkillMd(state.skills[0]);
    expect(md).toContain('---');
    expect(md).toContain('name: clean-feature-delivery');
    expect(md).toContain('Triggers: kerjakan fitur');
    expect(md).toContain('## Alur Kerja');
  });

  it('builds a contextual AI work prompt including root lineage, wiki, and matching skill', () => {
    const state = createStarterWorkspaceState();
    const subFeature = state.features.find((f) => f.id === 'server-mcp-lokal')!;
    const prompt = buildFeatureWorkPrompt(
      subFeature,
      state.features,
      state.wikis,
      state.skills,
    );
    expect(prompt).toContain('Sistem MCP & Sinkronisasi Codebase › Server MCP Lokal');
    expect(prompt).toContain('[[Arsitektur MCP]]');
    expect(prompt).toContain('clean-feature-delivery');
    expect(prompt).toContain('set_feature_status');
  });

  it('generates Sprint progress summary and AGENTS.md markdown', () => {
    const state = createStarterWorkspaceState();
    const sprint = buildSprintSummaryMarkdown(state);
    expect(sprint).toContain('# Ringkasan Progres — Flowmingo Workspace');
    expect(sprint).toContain('Sistem MCP & Sinkronisasi Codebase');

    const agentsMd = buildAgentsMdMarkdown(state);
    expect(agentsMd).toContain('# AGENTS.md — Flowmingo Workspace');
    expect(agentsMd).toContain('clean-feature-delivery');
    expect(agentsMd).toContain('[[Arsitektur MCP]]');
  });
});
