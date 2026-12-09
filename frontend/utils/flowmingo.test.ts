import { describe, expect, it } from 'vitest';
import { STARTER_FEATURES } from '../data/starterWorkspace';
import {
  filterFeatures,
  getFeatureProgress,
  nextFeatureStatus,
} from './flowmingo';

describe('flowmingo feature helpers', () => {
  it('cycles feature status cleanly: belum -> proses -> selesai -> belum', () => {
    expect(nextFeatureStatus('belum')).toBe('proses');
    expect(nextFeatureStatus('proses')).toBe('selesai');
    expect(nextFeatureStatus('selesai')).toBe('belum');
  });

  it('computes accurate feature completion counts and percentage', () => {
    const stats = getFeatureProgress(STARTER_FEATURES);
    expect(stats.total).toBe(6);
    expect(stats.done).toBe(4);
    expect(stats.inProgress).toBe(1);
    expect(stats.todo).toBe(1);
    expect(stats.percent).toBe(67);
  });

  it('filters features by query, status, and module', () => {
    const uiProses = filterFeatures(STARTER_FEATURES, '', 'proses', 'UI');
    expect(uiProses.map((f) => f.id)).toEqual(['graph-pengetahuan']);

    const byFile = filterFeatures(STARTER_FEATURES, 'mcp.rs', 'semua', 'semua');
    expect(byFile.map((f) => f.id)).toEqual(['server-mcp-lokal']);
  });
});
