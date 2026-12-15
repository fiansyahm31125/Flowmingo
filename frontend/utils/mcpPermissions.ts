import catalog from '../../mcp/tools.json';
import type { McpScope, McpScopePermission, McpSettings } from '../types/flowmingo';

export interface McpScopeDefinition {
  id: McpScope;
  label: string;
  description: string;
  hasWrite: boolean;
  defaultRead: boolean;
  defaultWrite: boolean;
}

export interface McpToolDefinition {
  name: string;
  scope: McpScope;
  access: 'read' | 'write';
  risky?: boolean;
  description: string;
}

export const MCP_SCOPES = catalog.scopes as McpScopeDefinition[];
export const MCP_TOOLS = catalog.tools as McpToolDefinition[];

export function toolsForScope(scope: McpScope): McpToolDefinition[] {
  return MCP_TOOLS.filter((t) => t.scope === scope);
}

function buildPermissions(
  pick: (scope: McpScopeDefinition) => McpScopePermission,
): Record<McpScope, McpScopePermission> {
  const out = {} as Record<McpScope, McpScopePermission>;
  for (const scope of MCP_SCOPES) {
    const p = pick(scope);
    out[scope.id] = { read: p.read, write: scope.hasWrite && p.read && p.write };
  }
  return out;
}

export function defaultMcpSettings(): McpSettings {
  return {
    enabled: true,
    permissions: buildPermissions((s) => ({ read: s.defaultRead, write: s.defaultWrite })),
  };
}

/** Every scope readable and writable: the "Aktifkan semua" preset. */
export function allEnabledMcpSettings(): McpSettings {
  return { enabled: true, permissions: buildPermissions(() => ({ read: true, write: true })) };
}

export function readOnlyMcpSettings(current: McpSettings): McpSettings {
  return {
    enabled: true,
    permissions: buildPermissions((s) => ({ read: current.permissions[s.id]?.read ?? s.defaultRead, write: false })),
  };
}

export function normalizeMcpSettings(raw: unknown): McpSettings {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<McpSettings>;
  const saved = (obj.permissions ?? {}) as Partial<Record<McpScope, Partial<McpScopePermission>>>;
  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
    permissions: buildPermissions((s) => ({
      read: typeof saved[s.id]?.read === 'boolean' ? Boolean(saved[s.id]?.read) : s.defaultRead,
      write: typeof saved[s.id]?.write === 'boolean' ? Boolean(saved[s.id]?.write) : s.defaultWrite,
    })),
  };
}

export function setScopePermission(
  settings: McpSettings,
  scope: McpScope,
  access: 'read' | 'write',
  value: boolean,
): McpSettings {
  const current = settings.permissions[scope] ?? { read: false, write: false };
  // Turning write on implies read; turning read off implies write off.
  const next =
    access === 'read'
      ? { read: value, write: value ? current.write : false }
      : { read: value ? true : current.read, write: value };
  return normalizeMcpSettings({
    ...settings,
    permissions: { ...settings.permissions, [scope]: next },
  });
}

export function isAllEnabled(settings: McpSettings): boolean {
  return (
    settings.enabled &&
    MCP_SCOPES.every((s) => settings.permissions[s.id]?.read && (!s.hasWrite || settings.permissions[s.id]?.write))
  );
}

export function countEnabledTools(settings: McpSettings): number {
  if (!settings.enabled) return 0;
  return MCP_TOOLS.filter((t) => {
    const p = settings.permissions[t.scope];
    return Boolean(p?.read) && (t.access === 'read' || Boolean(p?.write));
  }).length;
}
