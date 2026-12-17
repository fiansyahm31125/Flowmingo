import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialState } from './flowmingo';
import {
  isDriveConflictError,
  parseDriveLinkId,
  resolveInitialDriveWorkspace,
  restoreSavedSession,
} from './driveAuth';

const mockInvoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
}));

afterEach(() => {
  mockInvoke.mockReset();
  vi.unstubAllGlobals();
});

describe('driveAuth helpers', () => {
  it('uses remote Drive workspace when present without initial re-upload', () => {
    const local = createInitialState();
    const remote = {
      ...createInitialState(),
      projectName: 'Proyek Cloud Drive',
    };

    const result = resolveInitialDriveWorkspace(remote, local);
    expect(result.needsInitialUpload).toBe(false);
    expect(result.workspace.projectName).toBe('Proyek Cloud Drive');
  });

  it('migrates existing local workspace when Google Drive has no saved file yet', () => {
    const local = {
      ...createInitialState(),
      projectName: 'Proyek Lokal Tersimpan',
    };

    const result = resolveInitialDriveWorkspace(null, local);
    expect(result.needsInitialUpload).toBe(true);
    expect(result.workspace.projectName).toBe('Proyek Lokal Tersimpan');
  });

  it('falls back to starter workspace when both remote and local are empty', () => {
    const result = resolveInitialDriveWorkspace(null, null);
    expect(result.needsInitialUpload).toBe(true);
    expect(result.workspace.projectName).toBe('Flowmingo Workspace');
    expect(result.workspace.features.length).toBeGreaterThan(0);
  });

  it('detects Google Drive optimistic-locking conflict errors reliably', () => {
    expect(
      isDriveConflictError(
        new Error(
          'Workspace di Google Drive berubah di jendela atau perangkat lain.',
        ),
      ),
    ).toBe(true);
    expect(isDriveConflictError('HTTP 412 PRECONDITION_FAILED')).toBe(true);
    expect(isDriveConflictError('Network timeout')).toBe(false);
  });

  it('extracts Google Drive file IDs from share links and raw IDs', () => {
    expect(
      parseDriveLinkId(
        'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing',
      ),
    ).toBe('1AbCdEfGhIjKlMnOpQrStUvWxYz');
    expect(
      parseDriveLinkId('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz'),
    ).toBe('1AbCdEfGhIjKlMnOpQrStUvWxYz');
    expect(parseDriveLinkId('1AbCdEfGhIjKlMnOpQrStUvWxYz')).toBe(
      '1AbCdEfGhIjKlMnOpQrStUvWxYz',
    );
    expect(parseDriveLinkId('https://example.com/file/12345678')).toBeNull();
  });

  it('restores saved Drive session cleanly and falls back offline without forcing logout', async () => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
    const profile = {
      sub: 'sub-1',
      name: 'User',
      email: 'user@example.com',
      emailVerified: true,
      picture: null,
    };

    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'google_restore_session') {
        return {
          mode: 'drive',
          profile,
          hasRefreshToken: true,
          tokenRevoked: false,
        };
      }
      if (cmd === 'load_state') {
        return { ...createInitialState(), projectName: 'Offline Cache' };
      }
      if (cmd === 'drive_load_workspace') {
        throw new Error('Gagal menyegarkan sesi Google Drive (periksa koneksi internet).');
      }
      return null;
    });

    const restored = await restoreSavedSession();
    expect(restored).not.toBeNull();
    expect(restored?.mode).toBe('drive');
    expect(restored?.profile?.email).toBe('user@example.com');
    expect(restored?.driveConnected).toBe(true);
    expect(restored?.workspace.projectName).toBe('Offline Cache');
    expect(restored?.driveError).toContain('koneksi internet');
  });

  it('restores local mode without prompting login again when previously continued locally', async () => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'google_restore_session') {
        return { mode: 'local', profile: null, hasRefreshToken: false, tokenRevoked: false };
      }
      if (cmd === 'load_state') {
        return { ...createInitialState(), projectName: 'Local Project' };
      }
      return null;
    });

    const restored = await restoreSavedSession();
    expect(restored?.mode).toBe('local');
    expect(restored?.workspace.projectName).toBe('Local Project');
  });
});
