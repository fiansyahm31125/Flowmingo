import { describe, expect, it } from 'vitest';
import {
  isNewerVersion,
  mergeReleaseNotes,
  normalizeVersion,
  parseGitHubRelease,
} from './releaseNotes';

describe('releaseNotes helpers', () => {
  it('normalizes version tags and compares semver numerically', () => {
    expect(normalizeVersion('v0.1.0')).toBe('0.1.0');
    expect(normalizeVersion(' V1.2.10 ')).toBe('1.2.10');

    expect(isNewerVersion('0.2.0', '0.1.0')).toBe(true);
    expect(isNewerVersion('0.1.10', '0.1.2')).toBe(true);
    expect(isNewerVersion('0.1.0', '0.1.0')).toBe(false);
    expect(isNewerVersion('0.1.0', '0.2.0')).toBe(false);
  });

  it('parses markdown release notes into new, improved, and fixed categories', () => {
    const parsed = parseGitHubRelease({
      tag: 'v0.2.0',
      name: 'Flowmingo v0.2.0',
      publishedAt: '2026-12-09T08:00:00Z',
      body: [
        '## New Features',
        '- Dukungan ekspor Markdown',
        '## Improvements',
        '- Kecepatan pemindaian folder meningkat',
        '## Bug Fixes',
        '- Perbaiki scroll panel berkas',
      ].join('\n'),
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.version).toBe('0.2.0');
    expect(parsed?.date).toBe('2026-12-09');
    expect(parsed?.items).toEqual([
      { category: 'new', text: 'Dukungan ekspor Markdown' },
      { category: 'improved', text: 'Kecepatan pemindaian folder meningkat' },
      { category: 'fixed', text: 'Perbaiki scroll panel berkas' },
    ]);
  });

  it('merges remote releases with embedded notes and pins current version first', () => {
    const merged = mergeReleaseNotes(
      [
        {
          tag: 'v0.2.0',
          name: 'Flowmingo v0.2.0',
          body: '- Fitur terbaru',
        },
      ],
      '0.1.0',
    );

    expect(merged[0]?.version).toBe('0.1.0');
    expect(merged[1]?.version).toBe('0.2.0');
  });
});
