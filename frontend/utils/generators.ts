import type {
  FeatureItem,
  FlowmingoWorkspaceState,
  SkillItem,
  WikiPage,
} from '../types/flowmingo';
import {
  buildFeatureTree,
  type FeatureTreeNode,
  getFeatureAncestors,
  getFeatureProgress,
} from './flowmingo';

export function formatSkillMd(skill: SkillItem): string {
  const triggerLine =
    skill.triggers.length > 0
      ? `\n  Triggers: ${skill.triggers.join(', ')}.`
      : '';
  const tagsYaml =
    skill.tags.length > 0
      ? `\nmetadata:\n  tags: [${skill.tags.map((t) => `"${t}"`).join(', ')}]`
      : '';
  return [
    '---',
    `name: ${skill.name}`,
    `description: >`,
    `  ${skill.description || 'Skill proyek Flowmingo.'}${triggerLine}${tagsYaml}`,
    '---',
    '',
    `# ${skill.name}`,
    '',
    skill.instructions.trim() || 'Tulis instruksi langkah kerja AI di sini.',
    '',
  ].join('\n');
}

export function buildFeatureWorkPrompt(
  feature: FeatureItem,
  allFeatures: FeatureItem[],
  wikis: WikiPage[],
  skills: SkillItem[],
): string {
  const ancestors = getFeatureAncestors(feature.id, allFeatures);
  const lineage =
    ancestors.length > 0
      ? `${ancestors.map((a) => a.title).join(' › ')} › ${feature.title}`
      : `${feature.title} (Root)`;
  const linkedWiki = feature.wikiSlug
    ? wikis.find((w) => w.slug === feature.wikiSlug) ?? null
    : null;
  const matchingSkills = skills.filter(
    (s) =>
      s.linkedModules.some(
        (m) => m.toLowerCase() === feature.module.toLowerCase(),
      ) ||
      s.tags.some((t) => t.toLowerCase() === feature.module.toLowerCase()),
  );

  const lines: string[] = [
    `Tolong kerjakan fitur berikut pada codebase proyek aktif:`,
    '',
    `## Target Fitur`,
    `- **Jalur Fitur**: ${lineage}`,
    `- **ID**: \`${feature.id}\``,
    `- **Modul**: ${feature.module}`,
    `- **Status Saat Ini**: ${feature.status}`,
  ];
  if (feature.description) {
    lines.push(`- **Deskripsi**: ${feature.description}`);
  }
  if (feature.files.length > 0) {
    lines.push(`- **Berkas Terkait**: ${feature.files.map((f) => `\`${f}\``).join(', ')}`);
  }

  if (linkedWiki) {
    lines.push(
      '',
      `## Konteks Wiki (\`[[${linkedWiki.title}]]\`)`,
      linkedWiki.content.slice(0, 900).trim(),
    );
  }

  if (matchingSkills.length > 0) {
    lines.push('', '## Skill / SOP Proyek yang Berlaku');
    for (const sk of matchingSkills.slice(0, 2)) {
      lines.push(`### ${sk.name}`, sk.instructions.trim());
    }
  }

  lines.push(
    '',
    '## Instruksi MCP Flowmingo',
    `1. Tandai status ke \`proses\` lewat \`set_feature_status({ id: "${feature.id}", status: "proses" })\`.`,
    '2. Implementasikan perubahan & verifikasi dengan test/build.',
    `3. Setelah selesai, ubah status ke \`selesai\` lewat \`set_feature_status({ id: "${feature.id}", status: "selesai" })\` dan perbarui catatan Wiki jika perlu.`,
  );

  return lines.join('\n');
}

export function buildSprintSummaryMarkdown(
  state: FlowmingoWorkspaceState,
): string {
  const progress = getFeatureProgress(state.features);
  const tree = buildFeatureTree(state.features);
  const lines: string[] = [
    `# Ringkasan Progres — ${state.projectName}`,
    '',
    `- **Total Fitur**: ${progress.total} (${progress.done} Selesai, ${progress.inProgress} Proses, ${progress.todo} Belum — **${progress.percent}%**)`,
    `- **Wiki**: ${state.wikis.length} halaman · **Skills**: ${state.skills.length} skill`,
    '',
    '## Pohon Fitur (Root → Sub-fitur)',
  ];

  function walk(nodes: FeatureTreeNode[]) {
    for (const node of nodes) {
      const indent = '  '.repeat(node.depth);
      const box =
        node.feature.status === 'selesai'
          ? '[x]'
          : node.feature.status === 'proses'
            ? '[-]'
            : '[ ]';
      lines.push(
        `${indent}- ${box} **${node.feature.title}** (\`${node.feature.module}\`, ${node.feature.status})`,
      );
      walk(node.children);
    }
  }

  walk(tree);
  return lines.join('\n');
}

export function buildAgentsMdMarkdown(state: FlowmingoWorkspaceState): string {
  const tree = buildFeatureTree(state.features);
  const lines: string[] = [
    `# AGENTS.md — ${state.projectName}`,
    '',
    'Panduan otomatis yang dihasilkan oleh **Flowmingo** untuk semua coding agent.',
    '',
    '## 1. Struktur Fitur Utama (Root)',
  ];

  for (const root of tree) {
    const subs = root.children.map((c) => c.feature.title).join(', ');
    lines.push(
      `- **${root.feature.title}** (\`${root.feature.module}\` · ${root.feature.status})${
        subs ? ` — Sub-fitur: ${subs}` : ''
      }`,
    );
  }

  if (state.skills.length > 0) {
    lines.push('', '## 2. Skills & Aturan Kerja (`SKILL.md`)');
    for (const sk of state.skills) {
      lines.push(
        `- **${sk.name}**: ${sk.description}${
          sk.triggers.length > 0 ? ` *(Trigger: ${sk.triggers.join(', ')})*` : ''
        }`,
      );
    }
  }

  if (state.wikis.length > 0) {
    lines.push('', '## 3. Indeks Dokumentasi Wiki');
    for (const w of state.wikis.slice(0, 12)) {
      lines.push(`- [[${w.title}]] (\`${w.slug}\`)`);
    }
  }

  lines.push(
    '',
    '## 4. Sinkronisasi MCP Flowmingo',
    '- Gunakan MCP server `flowmingo` (`http://127.0.0.1:4319/mcp`) untuk membaca `list_features`, `list_skills`, `get_skill`, dan memperbarui status melalui `set_feature_status` / `upsert_wiki`.',
  );

  return lines.join('\n');
}
