import { describe, expect, it } from 'vitest';
import { createInitialState } from './flowmingo';
import {
  isDriveConflictError,
  parseDriveLinkId,
  resolveInitialDriveWorkspace,
} from './driveAuth';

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
});
