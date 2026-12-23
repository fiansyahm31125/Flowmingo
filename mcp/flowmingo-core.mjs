// Flowmingo MCP core: the tools run directly against flowmingo_state.json, mirroring src-tauri/src/mcp.rs.
// Used by flowmingo-mcp.mjs (stdio transport) when the desktop app is not running, and by tests.
// Tool definitions, scopes and default permissions come from ./tools.json (shared with Rust and the UI).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER_VERSION = '0.1.43';
const CATALOG = JSON.parse(
  fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'tools.json'), 'utf8'),
);
const SCOPES = CATALOG.scopes;
const TOOLS = CATALOG.tools;
const AGENTS = ['antigravity', 'claude-code', 'cursor', 'codex', 'gemini-cli', 'windsurf', 'github-copilot', 'opencode', 'lainnya'];

function resolveDefaultDataPath() {
  if (process.env.FLOWMINGO_DATA_PATH) {
    return process.env.FLOWMINGO_DATA_PATH;
  }
  const home = os.homedir();
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    return path.join(appData, 'com.flowmingo.desktop', 'flowmingo_state.json');
  }
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'com.flowmingo.desktop', 'flowmingo_state.json');
  }
  const xdg = process.env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  return path.join(xdg, 'com.flowmingo.desktop', 'flowmingo_state.json');
}

const DATA_PATH = resolveDefaultDataPath();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function slugify(input) {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'item';
}

function normalizeStatus(raw) {
  const s = String(raw || 'belum').trim().toLowerCase();
  if (['selesai', 'done', 'completed', 'finished'].includes(s)) return 'selesai';
  if (['proses', 'in_progress', 'progress', 'doing', 'wip'].includes(s)) return 'proses';
  return 'belum';
}

const nowIso = () => new Date().toISOString();
const has = (obj, key) => obj != null && Object.prototype.hasOwnProperty.call(obj, key);
const argStr = (args, key) => (typeof args?.[key] === 'string' && args[key].trim() ? args[key].trim() : null);
const strList = (val) => (Array.isArray(val) ? val.map((v) => String(v).trim()).filter(Boolean) : []);
const optStr = (val) => (typeof val === 'string' && val.trim() ? val.trim() : null);
let idCounter = 0;
const newItemId = (prefix) => `${prefix}-${Date.now().toString(16)}${(idCounter++).toString(16)}`;

function normalizeFolder(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
  return cleaned || null;
}

function remapFolderPath(currentPath, oldPrefix, newPrefix) {
  if (currentPath === oldPrefix) return newPrefix;
  if (currentPath.startsWith(`${oldPrefix}/`)) {
    return `${newPrefix}${currentPath.slice(oldPrefix.length)}`;
  }
  return currentPath;
}

function ensureInArray(state, key, value) {
  if (!Array.isArray(state[key])) state[key] = [];
  if (!state[key].includes(value)) state[key].push(value);
}

function extractWikiLinks(markdown) {
  const seen = new Set();
  const out = [];
  const regex = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g;
  let match;
  while ((match = regex.exec(String(markdown || ''))) !== null) {
    const target = match[1].trim();
    if (target && !seen.has(target.toLowerCase())) {
      seen.add(target.toLowerCase());
      out.push(target);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// State & permissions
// ---------------------------------------------------------------------------

function normalizeMcpSettings(raw) {
  const permissions = {};
  for (const scope of SCOPES) {
    const saved = raw?.permissions?.[scope.id] ?? {};
    const read = typeof saved.read === 'boolean' ? saved.read : Boolean(scope.defaultRead);
    const writeRaw = typeof saved.write === 'boolean' ? saved.write : Boolean(scope.defaultWrite);
    permissions[scope.id] = { read, write: Boolean(scope.hasWrite) && read && writeRaw };
  }
  return { enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : true, permissions };
}

function normalizeState(raw) {
  const obj = raw && typeof raw === 'object' ? { ...raw } : {};
  if (typeof obj.projectName !== 'string') obj.projectName = 'Proyek Aktif';
  if (typeof obj.rootPath !== 'string') obj.rootPath = '';
  if (typeof obj.selectedAgent !== 'string') obj.selectedAgent = 'antigravity';
  for (const key of ['features', 'wikis', 'wikiFolders', 'skills', 'mcpLogs']) {
    if (!Array.isArray(obj[key])) obj[key] = [];
  }
  obj.mcpSettings = normalizeMcpSettings(obj.mcpSettings);
  return obj;
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function readStateFileWithRetry(file) {
  let lastErr;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      lastErr = err;
      // Windows reports EBUSY/EPERM while another process swaps the file; a half-written
      // file gives a parse error. Both are usually gone a few ms later.
      sleepSync(40 * (attempt + 1));
    }
  }
  throw lastErr;
}

// Never treat an unreadable file as "empty": the next write would wipe the real workspace.
function loadStateFile() {
  if (!fs.existsSync(DATA_PATH)) return normalizeState({});
  try {
    return normalizeState(readStateFileWithRetry(DATA_PATH));
  } catch (primaryErr) {
    const backup = path.join(path.dirname(DATA_PATH), 'flowmingo_state.backup.json');
    try {
      if (fs.existsSync(backup)) return normalizeState(readStateFileWithRetry(backup));
    } catch {
      // fall through
    }
    throw new Error(
      `File workspace tidak bisa dibaca (${primaryErr?.message ?? primaryErr}). Perubahan dibatalkan agar data tidak tertimpa.`,
    );
  }
}

function saveStateFile(state) {
  fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
  // Unique temp name: two bridges (e.g. Claude Code + Cursor) must not share one temp file.
  const tmpPath = `${DATA_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  try {
    fs.renameSync(tmpPath, DATA_PATH);
  } catch (err) {
    try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    throw err;
  }
}

function scopeAllowed(state, scope, write) {
  const settings = state.mcpSettings;
  if (settings?.enabled === false) return false;
  const perm = settings?.permissions?.[scope];
  return Boolean(perm?.read) && (!write || Boolean(perm?.write));
}

const toolAllowed = (state, meta) => scopeAllowed(state, meta.scope, meta.access === 'write');
const scopeLabel = (id) => SCOPES.find((s) => s.id === id)?.label ?? id;

function toolDefinitions(state) {
  return TOOLS.filter((t) => toolAllowed(state, t)).map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: t.inputSchema,
    annotations: { readOnlyHint: t.access === 'read', destructiveHint: Boolean(t.risky) },
  }));
}

function appendLog(state, tool, summary, status = 'ok') {
  state.mcpLogs.unshift({ id: newItemId('mcp'), tool, summary, status, timestamp: nowIso() });
  state.mcpLogs = state.mcpLogs.slice(0, 30);
}

// ---------------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------------

function findFeatureIndex(state, id, title) {
  const raw = typeof id === 'string' ? id.trim() : '';
  if (raw) {
    const slug = slugify(raw);
    const i = state.features.findIndex((f) => f.id === raw || f.id === slug);
    if (i >= 0) return i;
  }
  const t = typeof title === 'string' ? title.trim().toLowerCase() : '';
  if (t) return state.features.findIndex((f) => String(f.title || '').trim().toLowerCase() === t);
  return -1;
}

function requireFeatureIndex(state, args, idKey) {
  const id = argStr(args, idKey);
  const title = idKey === 'id' ? argStr(args, 'title') : null;
  const i = findFeatureIndex(state, id, title);
  if (i < 0) throw new Error(`Fitur '${id || title || ''}' tidak ditemukan.`);
  return i;
}

const parentMatches = (pid, id) => {
  const p = String(pid || '').trim();
  return Boolean(p) && (p === id || slugify(p) === id);
};

function descendantIds(state, rootId) {
  const out = [];
  const stack = [rootId];
  while (stack.length) {
    const current = stack.pop();
    for (const f of state.features) {
      if (parentMatches(f.parentId, current) && f.id !== rootId && !out.includes(f.id)) {
        out.push(f.id);
        stack.push(f.id);
      }
    }
  }
  return out;
}

function findByIdOrName(list, raw, idKey, nameKey) {
  const r = String(raw || '').trim();
  const slug = slugify(r);
  let i = list.findIndex((x) => x[idKey] === r || x[idKey] === slug);
  if (i < 0) i = list.findIndex((x) => String(x[nameKey] || '').trim().toLowerCase() === r.toLowerCase());
  return i;
}

const wikiIndex = (state, raw) => findByIdOrName(state.wikis, raw, 'slug', 'title');
const skillIndex = (state, raw) => findByIdOrName(state.skills, raw, 'id', 'name');

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

function managedProjects(state) {
  if (Array.isArray(state.projects) && state.projects.length > 0) return state.projects.map((p) => ({ ...p }));
  return [{
    id: slugify(state.projectName),
    name: state.projectName,
    description: 'Proyek default workspace',
    color: '#F97316',
    rootPath: state.rootPath,
    updatedAt: nowIso(),
  }];
}

function materializeProjects(state) {
  state.projects = managedProjects(state);
}

const projectIndex = (projects, raw) => findByIdOrName(projects, raw, 'id', 'name');

function projectStats(state, projectId) {
  const feats = state.features.filter((f) => f.projectId === projectId);
  const done = feats.filter((f) => normalizeStatus(f.status) === 'selesai').length;
  const proses = feats.filter((f) => normalizeStatus(f.status) === 'proses').length;
  return {
    features: feats.length,
    selesai: done,
    proses,
    percentDone: feats.length ? Math.round((done * 100) / feats.length) : 0,
  };
}

function currentSnapshot(state) {
  return {
    id: slugify(state.projectName),
    projectName: state.projectName,
    rootPath: state.rootPath,
    selectedAgent: state.selectedAgent,
    features: state.features,
    wikis: state.wikis,
    skills: state.skills,
    mcpLogs: state.mcpLogs,
    updatedAt: nowIso(),
  };
}

function carryAppFields(prev, next) {
  for (const key of ['appearance', 'mcpSettings', 'skillCategories']) {
    if (prev[key] != null) next[key] = prev[key];
  }
  return next;
}

// ---------------------------------------------------------------------------
// Upserts (merge: omitted fields are kept)
// ---------------------------------------------------------------------------

function normalizeChecklist(items) {
  return items
    .map((v) => {
      const text = String(v?.text ?? v?.title ?? '').trim();
      if (!text) return null;
      const { title: _ignored, ...rest } = v;
      return { ...rest, id: optStr(v.id) ?? newItemId('cl'), text, done: v.done === true };
    })
    .filter(Boolean);
}

function upsertFeature(state, args, parent = null) {
  const title = argStr(args, 'title') ?? 'Fitur Tanpa Nama';
  const candidateId = argStr(args, 'id') ? slugify(args.id) : slugify(title);
  const idx = findFeatureIndex(state, candidateId, title);
  const isNew = idx < 0;
  const item = isNew ? {} : { ...state.features[idx] };
  const id = item.id || candidateId;
  item.id = id;
  item.title = title;

  if (typeof args.description === 'string') item.description = args.description.trim();
  else if (isNew) item.description = '';

  if (argStr(args, 'module')) item.module = argStr(args, 'module');
  else if (isNew) item.module = String(parent?.module || '').trim() || 'Umum';

  if (typeof args.status === 'string') item.status = normalizeStatus(args.status);
  else if (isNew) item.status = 'belum';

  if (parent) {
    item.parentId = parent.id && parent.id !== id ? parent.id : null;
  } else if (has(args, 'parentId') || has(args, 'parentTitle')) {
    const raw = argStr(args, 'parentId') ? slugify(args.parentId) : argStr(args, 'parentTitle') ? slugify(args.parentTitle) : null;
    item.parentId = raw && raw !== id ? raw : null;
  } else if (isNew) {
    item.parentId = null;
  }

  if (has(args, 'projectId')) item.projectId = optStr(args.projectId);
  else if (isNew) item.projectId = typeof parent?.projectId === 'string' ? parent.projectId : null;

  if (Array.isArray(args.files)) item.files = strList(args.files);
  else if (isNew) item.files = [];

  if (has(args, 'wikiSlug')) item.wikiSlug = optStr(args.wikiSlug) ? slugify(args.wikiSlug) : null;
  else if (isNew) item.wikiSlug = null;

  if (Array.isArray(args.relatedFeatureIds)) item.relatedFeatureIds = strList(args.relatedFeatureIds).map(slugify);
  else if (isNew) item.relatedFeatureIds = [];

  for (const key of ['startDate', 'dueDate']) {
    if (has(args, key)) {
      if (optStr(args[key])) item[key] = optStr(args[key]);
      else delete item[key];
    }
  }

  if (has(args, 'priority')) {
    const pr = String(args.priority || '').trim().toLowerCase();
    if (['rendah', 'sedang', 'tinggi'].includes(pr)) item.priority = pr;
    else delete item.priority;
  }

  if (Array.isArray(args.checklist)) item.checklist = normalizeChecklist(args.checklist);
  else if (isNew) item.checklist = [];

  if (isNew) item.source = 'mcp';
  item.updatedAt = nowIso();

  if (isNew) state.features.push(item);
  else state.features[idx] = item;
  return item;
}

function upsertFeatureTree(state, args, parent = null) {
  const item = upsertFeature(state, args, parent);
  let count = 1;
  for (const child of Array.isArray(args?.children) ? args.children : []) {
    if (argStr(child, 'title')) count += upsertFeatureTree(state, child, item).count;
  }
  return { item, count };
}

function upsertWiki(state, args) {
  const title = argStr(args, 'title') ?? 'Catatan';
  const slug = argStr(args, 'slug') ? slugify(args.slug) : slugify(title);
  const idx = state.wikis.findIndex((w) => w.slug === slug);
  const isNew = idx < 0;
  const page = isNew ? {} : { ...state.wikis[idx] };
  page.slug = slug;
  page.title = title;
  if (typeof args.content === 'string') page.content = args.content;
  else if (isNew) page.content = '';
  if (has(args, 'folder')) {
    const folder = normalizeFolder(args.folder);
    if (folder) {
      ensureInArray(state, 'wikiFolders', folder);
      page.folder = folder;
    } else {
      delete page.folder;
    }
  }
  if (Array.isArray(args.tags)) page.tags = strList(args.tags);
  else if (isNew) page.tags = [];
  if (isNew) page.source = 'mcp';
  page.updatedAt = nowIso();
  if (isNew) state.wikis.push(page);
  else state.wikis[idx] = page;
  return page;
}

function upsertSkill(state, args) {
  const name = argStr(args, 'name') ?? 'skill-baru';
  const id = argStr(args, 'id') ? slugify(args.id) : slugify(name);
  const idx = state.skills.findIndex((s) => s.id === id);
  const isNew = idx < 0;
  const skill = isNew ? {} : { ...state.skills[idx] };
  skill.id = id;
  skill.name = name;
  if (has(args, 'category')) {
    const cat = normalizeFolder(args.category);
    if (cat) {
      if (cat !== 'Umum') ensureInArray(state, 'skillCategories', cat);
      skill.category = cat;
    } else {
      delete skill.category;
    }
  }
  if (typeof args.description === 'string') skill.description = args.description.trim();
  else if (isNew) skill.description = '';
  if (typeof args.instructions === 'string') skill.instructions = args.instructions;
  else if (isNew) skill.instructions = '';
  for (const key of ['triggers', 'tags', 'linkedModules']) {
    if (Array.isArray(args[key])) skill[key] = strList(args[key]);
    else if (isNew) skill[key] = [];
  }
  if (isNew) skill.source = 'mcp';
  skill.updatedAt = nowIso();
  if (isNew) state.skills.push(skill);
  else state.skills[idx] = skill;
  return skill;
}

function buildGraph(state) {
  const nodes = [];
  const edges = [];
  const modules = new Set();
  for (const f of state.features) {
    nodes.push({ id: `feature:${f.id}`, kind: 'feature', label: f.title, status: normalizeStatus(f.status), module: f.module });
    if (f.module) {
      modules.add(f.module);
      edges.push({ source: `module:${slugify(f.module)}`, target: `feature:${f.id}`, kind: 'module' });
    }
    if (f.wikiSlug) edges.push({ source: `feature:${f.id}`, target: `wiki:${f.wikiSlug}`, kind: 'docs' });
    if (f.parentId && String(f.parentId).trim()) {
      edges.push({ source: `feature:${slugify(f.parentId)}`, target: `feature:${f.id}`, kind: 'hierarchy' });
    }
    for (const rel of Array.isArray(f.relatedFeatureIds) ? f.relatedFeatureIds : []) {
      if (rel) edges.push({ source: `feature:${f.id}`, target: `feature:${rel}`, kind: 'related' });
    }
  }
  for (const m of modules) nodes.push({ id: `module:${slugify(m)}`, kind: 'module', label: m });
  for (const w of state.wikis) {
    nodes.push({ id: `wiki:${w.slug}`, kind: 'wiki', label: w.title });
    for (const target of extractWikiLinks(w.content)) {
      edges.push({ source: `wiki:${w.slug}`, target: `wiki:${slugify(target)}`, kind: 'wikilink' });
    }
  }
  return { nodes, edges };
}

function snippet(content, needle) {
  const pos = content.toLowerCase().indexOf(needle);
  if (pos < 0) return content.slice(0, 160);
  const start = Math.max(0, pos - 70);
  return `${start > 0 ? '…' : ''}${content.slice(start, start + 160).replace(/\n/g, ' ')}`;
}

// ---------------------------------------------------------------------------
// Tool handlers: each returns { payload, mutated }
// ---------------------------------------------------------------------------

const read = (payload) => ({ payload, mutated: false });
const wrote = (payload) => ({ payload, mutated: true });

const HANDLERS = {
  get_workspace: (s) => read({
    projectName: s.projectName,
    rootPath: s.rootPath,
    selectedAgent: s.selectedAgent,
    counts: {
      features: s.features.length,
      wikis: s.wikis.length,
      skills: s.skills.length,
      projects: managedProjects(s).length,
      savedProjects: Array.isArray(s.savedProjects) ? s.savedProjects.length : 0,
    },
  }),
  get_summary: (s, a) => {
    const today = argStr(a, 'today') ?? nowIso().slice(0, 10);
    const pid = argStr(a, 'projectId');
    const feats = s.features.filter((f) => !pid || f.projectId === pid);
    const byStatus = { belum: 0, proses: 0, selesai: 0 };
    const checklist = { done: 0, total: 0 };
    const overdue = [];
    const highPriorityOpen = [];
    for (const f of feats) {
      const st = normalizeStatus(f.status);
      byStatus[st] += 1;
      if (Array.isArray(f.checklist)) {
        checklist.total += f.checklist.length;
        checklist.done += f.checklist.filter((c) => c.done === true).length;
      }
      const brief = { id: f.id, title: f.title, status: st, dueDate: f.dueDate ?? null, priority: f.priority ?? null };
      if (st !== 'selesai') {
        if (typeof f.dueDate === 'string' && f.dueDate && f.dueDate < today) overdue.push(brief);
        if (f.priority === 'tinggi') highPriorityOpen.push(brief);
      }
    }
    return read({
      projectName: s.projectName,
      projectId: pid,
      today,
      total: feats.length,
      byStatus,
      percentDone: feats.length ? Math.round((byStatus.selesai * 100) / feats.length) : 0,
      checklist,
      overdue,
      highPriorityOpen,
    });
  },
  update_workspace: (s, a) => {
    const changed = [];
    if (argStr(a, 'projectName')) { s.projectName = argStr(a, 'projectName'); changed.push('nama'); }
    if (typeof a.rootPath === 'string') { s.rootPath = a.rootPath.trim(); changed.push('folder'); }
    if (argStr(a, 'selectedAgent')) {
      const agent = argStr(a, 'selectedAgent');
      if (!AGENTS.includes(agent)) throw new Error(`Agent '${agent}' tidak dikenal.`);
      s.selectedAgent = agent;
      changed.push('agent');
    }
    if (!changed.length) throw new Error('Tidak ada field yang diubah.');
    appendLog(s, 'update_workspace', `Workspace diperbarui (${changed.join(', ')})`);
    return wrote({ projectName: s.projectName, rootPath: s.rootPath, selectedAgent: s.selectedAgent });
  },

  list_projects: (s) => {
    const projects = managedProjects(s).map((p) => ({ ...p, stats: projectStats(s, p.id) }));
    return read({
      total: projects.length,
      projects,
      featuresWithoutProject: s.features.filter((f) => typeof f.projectId !== 'string').length,
    });
  },
  get_project: (s, a) => {
    const raw = argStr(a, 'id');
    if (!raw) throw new Error("Parameter 'id' wajib diisi.");
    const projects = managedProjects(s);
    const i = projectIndex(projects, raw);
    if (i < 0) throw new Error(`Proyek '${raw}' tidak ditemukan.`);
    const p = projects[i];
    return read({ ...p, stats: projectStats(s, p.id), features: s.features.filter((f) => f.projectId === p.id) });
  },
  upsert_project: (s, a) => {
    const name = argStr(a, 'name');
    if (!name) throw new Error("Parameter 'name' wajib diisi.");
    materializeProjects(s);
    const explicitId = argStr(a, 'id');
    const idx = explicitId ? projectIndex(s.projects, explicitId) : projectIndex(s.projects, name);
    const isNew = idx < 0;
    const item = isNew ? {} : { ...s.projects[idx] };
    if (isNew) {
      const base = explicitId ? slugify(explicitId) : slugify(name);
      item.id = s.projects.some((p) => p.id === base) ? newItemId(base) : base;
      item.description = '';
      item.color = '#F97316';
    }
    item.name = name;
    if (typeof a.description === 'string') item.description = a.description.trim();
    if (argStr(a, 'color')) item.color = argStr(a, 'color');
    if (typeof a.rootPath === 'string') item.rootPath = a.rootPath.trim();
    item.updatedAt = nowIso();
    if (isNew) s.projects.push(item);
    else s.projects[idx] = item;
    appendLog(s, 'upsert_project', `Proyek '${name}' ${isNew ? 'ditambahkan' : 'diperbarui'}`);
    return wrote(item);
  },
  delete_project: (s, a) => {
    const raw = argStr(a, 'id');
    if (!raw) throw new Error("Parameter 'id' wajib diisi.");
    materializeProjects(s);
    const i = projectIndex(s.projects, raw);
    if (i < 0) throw new Error(`Proyek '${raw}' tidak ditemukan.`);
    if (s.projects.length <= 1) throw new Error('Proyek terakhir tidak bisa dihapus.');
    const [removed] = s.projects.splice(i, 1);
    let released = 0;
    for (const f of s.features) {
      if (f.projectId === removed.id) { f.projectId = null; released += 1; }
    }
    appendLog(s, 'delete_project', `Proyek '${removed.name}' dihapus (${released} fitur dilepas)`);
    return wrote({ deleted: removed, releasedFeatures: released });
  },
  assign_feature_project: (s, a) => {
    const i = requireFeatureIndex(s, a, 'featureId');
    let target = null;
    const raw = optStr(a.projectId);
    if (raw) {
      const projects = managedProjects(s);
      const pi = projectIndex(projects, raw);
      if (pi < 0) throw new Error(`Proyek '${raw}' tidak ditemukan.`);
      materializeProjects(s);
      target = projects[pi].id;
    }
    const fid = s.features[i].id;
    const ids = [fid, ...(a.includeChildren === false ? [] : descendantIds(s, fid))];
    const now = nowIso();
    for (const f of s.features) {
      if (ids.includes(f.id)) { f.projectId = target; f.updatedAt = now; }
    }
    appendLog(s, 'assign_feature_project', `${ids.length} fitur -> proyek ${target ?? '(tanpa proyek)'}`);
    return wrote({ featureIds: ids, projectId: target });
  },

  list_saved_projects: (s) => {
    const list = (Array.isArray(s.savedProjects) ? s.savedProjects : []).map((p) => ({
      id: p.id,
      projectName: p.projectName,
      rootPath: p.rootPath,
      selectedAgent: p.selectedAgent,
      features: Array.isArray(p.features) ? p.features.length : 0,
      wikis: Array.isArray(p.wikis) ? p.wikis.length : 0,
      updatedAt: p.updatedAt,
    }));
    return read({ activeProject: s.projectName, total: list.length, savedProjects: list });
  },
  switch_project: (s, a) => {
    const raw = argStr(a, 'id');
    if (!raw) throw new Error("Parameter 'id' wajib diisi.");
    const list = Array.isArray(s.savedProjects) ? s.savedProjects : [];
    const slug = slugify(raw);
    const target = list.find(
      (p) => p.id === raw || p.id === slug || String(p.projectName || '').trim().toLowerCase() === raw.toLowerCase(),
    );
    if (!target) throw new Error(`Proyek tersimpan '${raw}' tidak ditemukan.`);
    const snapshot = currentSnapshot(s);
    const others = list.filter((p) => p.id !== target.id && p.id !== snapshot.id);
    const wikis = Array.isArray(target.wikis) ? target.wikis : [];
    const next = carryAppFields(s, {
      projectName: target.projectName,
      rootPath: target.rootPath,
      selectedAgent: target.selectedAgent,
      features: target.features,
      wikis,
      wikiFolders: [...new Set(wikis.map((w) => w.folder).filter(Boolean))],
      skills: target.skills,
      mcpLogs: target.mcpLogs,
      savedProjects: [snapshot, ...others],
    });
    replaceState(s, normalizeState(next));
    appendLog(s, 'switch_project', `Berpindah ke proyek '${s.projectName}'`);
    return wrote({ activeProject: s.projectName, rootPath: s.rootPath });
  },
  create_project: (s, a) => {
    const name = argStr(a, 'name');
    if (!name) throw new Error("Parameter 'name' wajib diisi.");
    const snapshot = currentSnapshot(s);
    const newId = slugify(name);
    const others = (Array.isArray(s.savedProjects) ? s.savedProjects : []).filter(
      (p) => p.id !== snapshot.id && p.id !== newId,
    );
    const next = carryAppFields(s, {
      projectName: name,
      rootPath: typeof a.rootPath === 'string' ? a.rootPath.trim() : '',
      selectedAgent: s.selectedAgent,
      features: [],
      wikis: [{
        slug: 'welcome',
        title: 'Welcome',
        content: `# ${name}\n\nCatatan awal untuk proyek *${name}*. Tulis tautan [[arsitektur]] untuk membuat halaman wiki baru.\n`,
        tags: ['welcome'],
        source: 'mcp',
        updatedAt: nowIso(),
      }],
      wikiFolders: [],
      skills: s.skills,
      mcpLogs: [],
      savedProjects: [snapshot, ...others],
    });
    replaceState(s, normalizeState(next));
    appendLog(s, 'create_project', `Proyek baru '${name}' dibuat`);
    return wrote({ activeProject: name, rootPath: s.rootPath });
  },
  delete_saved_project: (s, a) => {
    const raw = argStr(a, 'id');
    if (!raw) throw new Error("Parameter 'id' wajib diisi.");
    const list = Array.isArray(s.savedProjects) ? s.savedProjects : [];
    const slug = slugify(raw);
    const idx = list.findIndex(
      (p) => p.id === raw || p.id === slug || String(p.projectName || '').toLowerCase() === raw.toLowerCase(),
    );
    if (idx < 0) throw new Error(`Proyek tersimpan '${raw}' tidak ditemukan.`);
    const [removed] = list.splice(idx, 1);
    s.savedProjects = list;
    appendLog(s, 'delete_saved_project', `Proyek tersimpan '${removed.projectName}' dihapus`);
    return wrote({ deleted: removed.id, projectName: removed.projectName });
  },

  list_features: (s, a) => {
    const statusFilter = typeof a.status === 'string' ? normalizeStatus(a.status) : null;
    const modFilter = argStr(a, 'module')?.toLowerCase() ?? null;
    const hasParent = typeof a.parentId === 'string';
    const rawParent = hasParent ? a.parentId.trim() : '';
    const projectFilter = argStr(a, 'projectId');
    const priorityFilter = argStr(a, 'priority')?.toLowerCase() ?? null;
    const query = argStr(a, 'query')?.toLowerCase() ?? null;
    const items = s.features.filter((f) => {
      if (statusFilter && normalizeStatus(f.status) !== statusFilter) return false;
      if (modFilter && !String(f.module || '').toLowerCase().includes(modFilter)) return false;
      if (hasParent) {
        const current = String(f.parentId || '').trim();
        if (!rawParent || rawParent.toLowerCase() === 'root') {
          if (current) return false;
        } else if (!current || slugify(current) !== slugify(rawParent)) {
          return false;
        }
      }
      if (projectFilter) {
        const current = String(f.projectId || '').trim();
        if (projectFilter.toLowerCase() === 'none' ? Boolean(current) : current !== projectFilter) return false;
      }
      if (priorityFilter && f.priority !== priorityFilter) return false;
      if (query && !`${f.title || ''}\n${f.description || ''}`.toLowerCase().includes(query)) return false;
      return true;
    });
    return read({ projectName: s.projectName, total: items.length, features: items });
  },
  get_feature: (s, a) => {
    const f = { ...s.features[requireFeatureIndex(s, a, 'id')] };
    f.children = s.features
      .filter((c) => parentMatches(c.parentId, f.id))
      .map((c) => ({ id: c.id, title: c.title, status: c.status }));
    if (f.wikiSlug) {
      const wi = wikiIndex(s, f.wikiSlug);
      if (wi >= 0) f.wiki = s.wikis[wi];
    }
    return read(f);
  },
  upsert_feature: (s, a) => {
    if (!argStr(a, 'title')) throw new Error("Parameter 'title' wajib diisi.");
    const parentRaw = argStr(a, 'parentId') ?? argStr(a, 'parentTitle');
    const pi = parentRaw ? findFeatureIndex(s, parentRaw, parentRaw) : -1;
    const parent = pi >= 0 ? { ...s.features[pi] } : null;
    const { item, count } = upsertFeatureTree(s, a, parent);
    const subInfo = count > 1 ? ` + ${count - 1} sub-fitur` : '';
    appendLog(s, 'upsert_feature', `Fitur '${item.title}' (${item.status})${subInfo}`);
    return wrote(item);
  },
  set_feature_status: (s, a) => {
    const status = normalizeStatus(a.status);
    const f = s.features[requireFeatureIndex(s, a, 'id')];
    f.status = status;
    f.updatedAt = nowIso();
    appendLog(s, 'set_feature_status', `Status '${f.title}' -> ${status}`);
    return wrote(f);
  },
  delete_feature: (s, a) => {
    const removed = s.features[requireFeatureIndex(s, a, 'id')];
    const cascade = a.cascade === true;
    const gone = [removed.id, ...(cascade ? descendantIds(s, removed.id) : [])];
    s.features = s.features.filter((f) => !gone.includes(f.id));
    for (const f of s.features) {
      if (!cascade && parentMatches(f.parentId, removed.id)) f.parentId = removed.parentId ?? null;
      if (Array.isArray(f.relatedFeatureIds)) f.relatedFeatureIds = f.relatedFeatureIds.filter((r) => !gone.includes(r));
    }
    appendLog(s, 'delete_feature', `Fitur '${removed.title}' dihapus (${gone.length} item)`);
    return wrote({ deletedIds: gone });
  },
  upsert_checklist_item: (s, a) => {
    const f = s.features[requireFeatureIndex(s, a, 'featureId')];
    if (!Array.isArray(f.checklist)) f.checklist = [];
    const itemId = argStr(a, 'itemId');
    let entry = itemId ? f.checklist.find((c) => c.id === itemId) : null;
    if (!entry) {
      const text = argStr(a, 'text');
      if (!text) throw new Error("Parameter 'text' wajib untuk item baru.");
      entry = { id: itemId ?? newItemId('cl'), text, done: false };
      f.checklist.push(entry);
    }
    if (argStr(a, 'text')) entry.text = argStr(a, 'text');
    if (typeof a.done === 'boolean') entry.done = a.done;
    for (const key of ['startDate', 'dueDate']) {
      if (has(a, key)) {
        if (optStr(a[key])) entry[key] = optStr(a[key]);
        else delete entry[key];
      }
    }
    f.updatedAt = nowIso();
    appendLog(s, 'upsert_checklist_item', `Checklist '${entry.text}' pada '${f.title}'`);
    return wrote(entry);
  },
  toggle_checklist_item: (s, a) => checklistAction(s, a, 'toggle_checklist_item'),
  delete_checklist_item: (s, a) => checklistAction(s, a, 'delete_checklist_item'),
  sync_project_structure: (s, a) => {
    if (argStr(a, 'projectName')) s.projectName = argStr(a, 'projectName');
    if (argStr(a, 'rootPath')) s.rootPath = argStr(a, 'rootPath');
    let fc = 0;
    let wc = 0;
    for (const f of Array.isArray(a.features) ? a.features : []) {
      if (argStr(f, 'title')) fc += upsertFeatureTree(s, f).count;
    }
    for (const w of Array.isArray(a.wikis) ? a.wikis : []) {
      if (argStr(w, 'title')) { upsertWiki(s, w); wc += 1; }
    }
    appendLog(s, 'sync_project_structure', `Sinkronisasi ${fc} fitur & ${wc} halaman wiki`);
    return wrote({ syncedFeatures: fc, syncedWikis: wc, projectName: s.projectName });
  },

  list_wiki: (s, a) => {
    const folder = normalizeFolder(a.folder);
    const wikis = s.wikis
      .filter((w) => !folder || w.folder === folder || (w.folder && w.folder.startsWith(`${folder}/`)))
      .map((w) => ({ slug: w.slug, title: w.title, folder: w.folder ?? null, tags: w.tags, source: w.source, updatedAt: w.updatedAt }));
    return read({ total: wikis.length, wikis });
  },
  get_wiki: (s, a) => {
    const i = wikiIndex(s, a.slug);
    if (i < 0) throw new Error(`Halaman wiki '${slugify(a.slug)}' tidak ditemukan.`);
    return read(s.wikis[i]);
  },
  search_wiki: (s, a) => {
    const q = argStr(a, 'query')?.toLowerCase();
    if (!q) throw new Error("Parameter 'query' wajib diisi.");
    const limit = Math.min(Math.max(Number(a.limit) || 20, 1), 100);
    const results = s.wikis
      .filter((w) =>
        String(w.title || '').toLowerCase().includes(q) ||
        String(w.content || '').toLowerCase().includes(q) ||
        strList(w.tags).some((t) => t.toLowerCase().includes(q)))
      .slice(0, limit)
      .map((w) => ({ slug: w.slug, title: w.title, folder: w.folder ?? null, snippet: snippet(String(w.content || ''), q) }));
    return read({ query: q, total: results.length, results });
  },
  list_wiki_folders: (s) => read({
    folders: [...new Set([...strList(s.wikiFolders), ...s.wikis.map((w) => w.folder).filter(Boolean)])],
  }),
  upsert_wiki_folder: (s, a) => {
    const folder = normalizeFolder(a.folder);
    if (!folder) throw new Error("Parameter 'folder' wajib diisi.");
    ensureInArray(s, 'wikiFolders', folder);
    appendLog(s, 'upsert_wiki_folder', `Folder wiki '${folder}' dibuat`);
    return wrote({ folder });
  },
  rename_wiki_folder: (s, a) => {
    const oldName = normalizeFolder(a.oldName);
    const newName = normalizeFolder(a.newName);
    if (!oldName || !newName) throw new Error("Parameter 'oldName' dan 'newName' wajib diisi.");
    if (oldName === newName) return wrote({ oldName, newName, updatedWikis: 0 });
    const renamePath = (p) =>
      p === oldName ? newName : p.startsWith(`${oldName}/`) ? `${newName}${p.slice(oldName.length)}` : p;
    s.wikiFolders = [...new Set([...strList(s.wikiFolders).map(renamePath), newName])];
    let updatedWikis = 0;
    for (const w of s.wikis) {
      if (w.folder && (w.folder === oldName || w.folder.startsWith(`${oldName}/`))) {
        w.folder = renamePath(w.folder);
        w.updatedAt = nowIso();
        updatedWikis += 1;
      }
    }
    appendLog(s, 'rename_wiki_folder', `Folder wiki '${oldName}' -> '${newName}' (${updatedWikis} halaman)`);
    return wrote({ oldName, newName, updatedWikis });
  },
  delete_wiki_folder: (s, a) => {
    const folder = normalizeFolder(a.folder);
    if (!folder) throw new Error("Parameter 'folder' wajib diisi.");
    const deletePages = a.deletePages === true;
    s.wikiFolders = strList(s.wikiFolders).filter((f) => f !== folder && !f.startsWith(`${folder}/`));
    let affected = 0;
    if (deletePages) {
      const removedSlugs = [];
      s.wikis = s.wikis.filter((w) => {
        const hit = w.folder === folder || (w.folder && w.folder.startsWith(`${folder}/`));
        if (hit) { removedSlugs.push(w.slug); affected += 1; }
        return !hit;
      });
      for (const f of s.features) {
        if (f.wikiSlug && removedSlugs.includes(f.wikiSlug)) f.wikiSlug = null;
      }
    } else {
      for (const w of s.wikis) {
        if (w.folder === folder || (w.folder && w.folder.startsWith(`${folder}/`))) {
          delete w.folder;
          w.updatedAt = nowIso();
          affected += 1;
        }
      }
    }
    appendLog(s, 'delete_wiki_folder', `Folder wiki '${folder}' dihapus (${affected} halaman ${deletePages ? 'dihapus' : 'ke root'})`);
    return wrote({ deleted: folder, deletePages, affectedWikis: affected });
  },
  upsert_wiki: (s, a) => {
    if (!argStr(a, 'title')) throw new Error("Parameter 'title' wajib diisi.");
    const page = upsertWiki(s, a);
    appendLog(s, 'upsert_wiki', `Wiki '${page.title}'`);
    return wrote(page);
  },
  move_wiki: (s, a) => {
    const raw = argStr(a, 'slug');
    if (!raw) throw new Error("Parameter 'slug' wajib diisi.");
    const i = wikiIndex(s, raw);
    if (i < 0) throw new Error(`Halaman wiki '${raw}' tidak ditemukan.`);
    const folder = normalizeFolder(a.folder);
    const page = s.wikis[i];
    if (folder) { ensureInArray(s, 'wikiFolders', folder); page.folder = folder; } else delete page.folder;
    page.updatedAt = nowIso();
    appendLog(s, 'move_wiki', `Wiki '${page.title}' -> ${folder ?? '(root)'}`);
    return wrote({ slug: page.slug, folder: page.folder ?? null });
  },
  delete_wiki: (s, a) => {
    const raw = argStr(a, 'slug');
    if (!raw) throw new Error("Parameter 'slug' wajib diisi.");
    const i = wikiIndex(s, raw);
    if (i < 0) throw new Error(`Halaman wiki '${raw}' tidak ditemukan.`);
    const [removed] = s.wikis.splice(i, 1);
    for (const f of s.features) if (f.wikiSlug === removed.slug) f.wikiSlug = null;
    appendLog(s, 'delete_wiki', `Wiki '${removed.title}' dihapus`);
    return wrote({ deleted: removed.slug });
  },

  list_skills: (s, a) => {
    const cat = normalizeFolder(a.category)?.toLowerCase() ?? null;
    const skills = s.skills
      .filter((k) => {
        if (!cat) return true;
        const sc = String(normalizeFolder(k.category) || '').toLowerCase();
        return sc === cat || sc.startsWith(`${cat}/`);
      })
      .map((k) => ({
        id: k.id, name: k.name, category: k.category ?? null, description: k.description,
        triggers: k.triggers, tags: k.tags, linkedModules: k.linkedModules,
      }));
    return read({ total: skills.length, skills });
  },
  get_skill: (s, a) => {
    const i = skillIndex(s, a.id);
    if (i < 0) throw new Error(`Skill '${slugify(a.id)}' tidak ditemukan.`);
    return read(s.skills[i]);
  },
  list_skill_categories: (s) => read({
    categories: [...new Set([...strList(s.skillCategories), ...s.skills.map((k) => k.category).filter(Boolean)])],
  }),
  upsert_skill_category: (s, a) => {
    const name = normalizeFolder(a.name);
    if (!name) throw new Error("Parameter 'name' wajib diisi.");
    ensureInArray(s, 'skillCategories', name);
    appendLog(s, 'upsert_skill_category', `Kategori skill '${name}' dibuat`);
    return wrote({ name });
  },
  rename_skill_category: (s, a) => {
    const oldName = normalizeFolder(a.oldName);
    const newName = normalizeFolder(a.newName);
    if (!oldName || !newName) throw new Error("Parameter 'oldName' dan 'newName' wajib diisi.");
    if (oldName === 'Umum') throw new Error("Kategori bawaan 'Umum' tidak bisa diubah namanya.");
    if (oldName === newName) return wrote({ oldName, newName, updatedSkills: 0 });
    const cur = strList(s.skillCategories);
    const hadOld = cur.some((c) => c === oldName || c.startsWith(`${oldName}/`));
    const mapped = cur.map((c) => remapFolderPath(c, oldName, newName));
    s.skillCategories = [...new Set(hadOld ? mapped : [...mapped, newName])];
    let updatedSkills = 0;
    for (const k of s.skills) {
      const curCat = normalizeFolder(k.category) || 'Umum';
      if (curCat === oldName || curCat.startsWith(`${oldName}/`)) {
        k.category = remapFolderPath(curCat, oldName, newName);
        k.updatedAt = nowIso();
        updatedSkills += 1;
      }
    }
    appendLog(s, 'rename_skill_category', `Kategori skill '${oldName}' -> '${newName}' (${updatedSkills} skill)`);
    return wrote({ oldName, newName, updatedSkills });
  },
  delete_skill_category: (s, a) => {
    const name = normalizeFolder(a.name);
    if (!name) throw new Error("Parameter 'name' wajib diisi.");
    if (name === 'Umum') throw new Error("Kategori bawaan 'Umum' tidak bisa dihapus.");
    const moveTo = normalizeFolder(a.moveTo) ?? 'Umum';
    s.skillCategories = strList(s.skillCategories).filter((c) => c !== name && !c.startsWith(`${name}/`));
    if (moveTo !== 'Umum') ensureInArray(s, 'skillCategories', moveTo);
    let movedSkills = 0;
    for (const k of s.skills) {
      const curCat = normalizeFolder(k.category) || 'Umum';
      if (curCat === name || curCat.startsWith(`${name}/`)) {
        k.category = moveTo;
        k.updatedAt = nowIso();
        movedSkills += 1;
      }
    }
    appendLog(s, 'delete_skill_category', `Kategori skill '${name}' dihapus (${movedSkills} skill -> '${moveTo}')`);
    return wrote({ deleted: name, moveTo, movedSkills });
  },
  upsert_skill: (s, a) => {
    if (!argStr(a, 'name')) throw new Error("Parameter 'name' wajib diisi.");
    const skill = upsertSkill(s, a);
    appendLog(s, 'upsert_skill', `Skill '${skill.name}'`);
    return wrote(skill);
  },
  move_skill: (s, a) => {
    const raw = argStr(a, 'id');
    if (!raw) throw new Error("Parameter 'id' wajib diisi.");
    const i = skillIndex(s, raw);
    if (i < 0) throw new Error(`Skill '${raw}' tidak ditemukan.`);
    const cat = normalizeFolder(a.category) ?? 'Umum';
    const skill = s.skills[i];
    if (cat !== 'Umum') ensureInArray(s, 'skillCategories', cat);
    skill.category = cat;
    skill.updatedAt = nowIso();
    appendLog(s, 'move_skill', `Skill '${skill.name}' -> '${cat}'`);
    return wrote({ id: skill.id, category: skill.category });
  },
  delete_skill: (s, a) => {
    const raw = argStr(a, 'id');
    if (!raw) throw new Error("Parameter 'id' wajib diisi.");
    const i = skillIndex(s, raw);
    if (i < 0) throw new Error(`Skill '${raw}' tidak ditemukan.`);
    const [removed] = s.skills.splice(i, 1);
    appendLog(s, 'delete_skill', `Skill '${removed.name}' dihapus`);
    return wrote({ deleted: removed.id });
  },

  get_graph: (s) => read(buildGraph(s)),
  scan_project: () => {
    throw new Error('Akses file proyek hanya tersedia saat aplikasi desktop Flowmingo berjalan.');
  },
  read_project_file: () => {
    throw new Error('Akses file proyek hanya tersedia saat aplikasi desktop Flowmingo berjalan.');
  },
  list_mcp_logs: (s, a) => {
    const limit = Math.min(Math.max(Number(a.limit) || 30, 1), 100);
    const logs = s.mcpLogs.slice(0, limit);
    return read({ total: logs.length, logs });
  },
  list_screen_comparisons: (s, a) => {
    const screenFilter = argStr(a, 'screenId');
    const modFilter = argStr(a, 'module')?.toLowerCase() ?? null;
    const minSim = typeof a.minSimilarity === 'number' ? a.minSimilarity : null;
    const maxSim = typeof a.maxSimilarity === 'number' ? a.maxSimilarity : null;
    const screens = Array.isArray(s.screens) ? s.screens : [];
    const items = [];
    for (const scr of screens) {
      if (screenFilter && scr.id !== screenFilter && scr.slug !== screenFilter) continue;
      if (modFilter && !String(scr.module || '').toLowerCase().includes(modFilter)) continue;
      for (const ast of Array.isArray(scr.assets) ? scr.assets : []) {
        const score = typeof ast.similarityScore === 'number' ? ast.similarityScore : null;
        if (minSim !== null && (score === null || score < minSim)) continue;
        if (maxSim !== null && (score === null || score > maxSim)) continue;
        items.push({
          screenId: scr.id,
          title: scr.title,
          module: scr.module ?? null,
          type: scr.type ?? 'page',
          status: scr.status ?? 'draft',
          fidelityGoal: scr.fidelityGoal ?? '1:1',
          figmaFrameUrl: scr.figmaFrameUrl ?? null,
          figmaNodeId: scr.figmaNodeId ?? null,
          assetId: ast.id,
          label: ast.label ?? '',
          state: ast.state ?? 'default',
          viewport: ast.viewport ?? 'desktop',
          hasBefore: Boolean(ast.dataUrl || ast.externalUrl),
          hasAfter: Boolean(ast.afterDataUrl || ast.afterExternalUrl),
          beforeCaption: ast.beforeCaption ?? null,
          afterCaption: ast.afterCaption ?? null,
          driveCompareUrl: ast.driveCompareUrl ?? null,
          similarityScore: score,
          similarityUpdatedAt: ast.similarityUpdatedAt ?? null,
        });
      }
    }
    return read({ total: items.length, comparisons: items });
  },
  list_screen_flows: (s, a) => {
    const modFilter = (argStr(a, 'module') || '').toLowerCase();
    const screens = Array.isArray(s.screens) ? s.screens : [];
    const filtered = modFilter
      ? screens.filter((scr) => String(scr.module || '').toLowerCase().includes(modFilter))
      : screens;
    const nodes = filtered.map((scr) => ({
      id: scr.id,
      slug: scr.slug ?? null,
      title: scr.title,
      module: scr.module ?? null,
      type: scr.type ?? 'page',
      status: scr.status ?? 'draft',
      parentScreenId: scr.parentScreenId ?? null,
      figmaFrameUrl: scr.figmaFrameUrl ?? null,
      figmaNodeId: scr.figmaNodeId ?? null,
      position: scr.position ?? { x: 40, y: 40 },
      flowLinks: Array.isArray(scr.flowLinks) ? scr.flowLinks : [],
    }));
    const edges = [];
    for (const scr of filtered) {
      if (scr.parentScreenId) {
        edges.push({ source: scr.parentScreenId, target: scr.id, kind: 'parent', label: scr.triggerLabel ?? null });
      }
      for (const link of Array.isArray(scr.flowLinks) ? scr.flowLinks : []) {
        if (link?.targetScreenId) {
          edges.push({
            id: link.id ?? null,
            source: scr.id,
            target: link.targetScreenId,
            kind: 'flow',
            label: link.label ?? null,
          });
        }
      }
    }
    return read({ totalScreens: nodes.length, totalEdges: edges.length, screens: nodes, edges });
  },
  upsert_screen_flow: (s, a) => {
    const srcRef = argStr(a, 'sourceScreenId');
    const tgtRef = argStr(a, 'targetScreenId');
    if (!srcRef || !tgtRef) throw new Error("Parameter 'sourceScreenId' dan 'targetScreenId' wajib diisi.");
    const screens = Array.isArray(s.screens) ? s.screens : [];
    const src = screens.find((x) => x.id === srcRef || x.slug === srcRef);
    const tgt = screens.find((x) => x.id === tgtRef || x.slug === tgtRef);
    if (!src) throw new Error(`Screen asal '${srcRef}' tidak ditemukan.`);
    if (!tgt) throw new Error(`Screen tujuan '${tgtRef}' tidak ditemukan.`);
    if (src.id === tgt.id) throw new Error('Screen asal dan tujuan tidak boleh sama.');
    if (!Array.isArray(src.flowLinks)) src.flowLinks = [];
    const label = typeof a.label === 'string' ? a.label.trim() : null;
    const existing = src.flowLinks.find((l) => l.targetScreenId === tgt.id);
    if (existing) {
      if (label !== null) existing.label = label;
      src.updatedAt = nowIso();
      appendLog(s, 'upsert_screen_flow', `Flow '${src.title}' -> '${tgt.title}' diperbarui`);
      return wrote({ sourceScreenId: src.id, targetScreenId: tgt.id, link: existing, updated: true });
    }
    const link = { id: newItemId('flw'), targetScreenId: tgt.id, label: label || '' };
    src.flowLinks.push(link);
    src.updatedAt = nowIso();
    appendLog(s, 'upsert_screen_flow', `Flow '${src.title}' -> '${tgt.title}' dibuat`);
    return wrote({ sourceScreenId: src.id, targetScreenId: tgt.id, link, updated: false });
  },
  remove_screen_flow: (s, a) => {
    const srcRef = argStr(a, 'sourceScreenId');
    const tgtRef = argStr(a, 'targetScreenId');
    if (!srcRef || !tgtRef) throw new Error("Parameter 'sourceScreenId' dan 'targetScreenId' wajib diisi.");
    const screens = Array.isArray(s.screens) ? s.screens : [];
    const src = screens.find((x) => x.id === srcRef || x.slug === srcRef);
    if (!src) throw new Error(`Screen asal '${srcRef}' tidak ditemukan.`);
    const tgt = screens.find((x) => x.id === tgtRef || x.slug === tgtRef);
    const tgtId = tgt ? tgt.id : tgtRef;
    const before = Array.isArray(src.flowLinks) ? src.flowLinks.length : 0;
    src.flowLinks = (Array.isArray(src.flowLinks) ? src.flowLinks : []).filter((l) => l.targetScreenId !== tgtId);
    const removed = before - src.flowLinks.length;
    if (removed > 0) {
      src.updatedAt = nowIso();
      appendLog(s, 'remove_screen_flow', `Flow '${src.title}' -> '${tgtId}' dihapus`);
    }
    return wrote({ sourceScreenId: src.id, targetScreenId: tgtId, removed });
  },
  clear_mcp_logs: (s) => {
    const cleared = Array.isArray(s.mcpLogs) ? s.mcpLogs.length : 0;
    s.mcpLogs = [];
    return wrote({ cleared });
  },
};

function checklistAction(s, a, name) {
  const f = s.features[requireFeatureIndex(s, a, 'featureId')];
  const itemId = argStr(a, 'itemId');
  if (!itemId) throw new Error("Parameter 'itemId' wajib diisi.");
  if (!Array.isArray(f.checklist)) throw new Error('Fitur ini belum punya checklist.');
  const pos = f.checklist.findIndex((c) => c.id === itemId);
  if (pos < 0) throw new Error(`Item checklist '${itemId}' tidak ditemukan.`);
  let payload;
  if (name === 'delete_checklist_item') {
    const [removed] = f.checklist.splice(pos, 1);
    appendLog(s, name, `Checklist '${removed.text}' dihapus`);
    payload = { deleted: removed };
  } else {
    const entry = f.checklist[pos];
    entry.done = typeof a.done === 'boolean' ? a.done : !entry.done;
    appendLog(s, name, `Checklist '${entry.text}' -> ${entry.done ? 'selesai' : 'belum'}`);
    payload = entry;
  }
  f.updatedAt = nowIso();
  return wrote(payload);
}

function replaceState(target, next) {
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, next);
}

const RESOURCES = [
  ['flowmingo://workspace', 'Info Workspace Aktif', 'workspace'],
  ['flowmingo://projects', 'Daftar Proyek', 'projects'],
  ['flowmingo://features', 'Daftar Fitur Proyek', 'features'],
  ['flowmingo://wiki', 'Semua Halaman Wiki', 'wiki'],
  ['flowmingo://skills', 'Semua Skill Proyek (SKILL.md)', 'skills'],
  ['flowmingo://graph', 'Knowledge Graph Fitur & Wiki', 'graph'],
];

function readResource(state, uri) {
  switch (uri) {
    case 'flowmingo://workspace': return HANDLERS.get_workspace(state).payload;
    case 'flowmingo://projects': return managedProjects(state);
    case 'flowmingo://features': return state.features;
    case 'flowmingo://wiki': return state.wikis;
    case 'flowmingo://skills': return state.skills;
    default: return buildGraph(state);
  }
}

// ---------------------------------------------------------------------------
// JSON-RPC
// ---------------------------------------------------------------------------

export function handleLocalJsonRpc(req, stateArg) {
  const id = req?.id ?? null;
  const method = req?.method || '';
  if (method.startsWith('notifications/') || (req?.id === undefined && method === 'initialized')) {
    return null;
  }
  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: { listChanged: true }, resources: { subscribe: false, listChanged: false } },
        serverInfo: { name: 'flowmingo-mcp-stdio', version: SERVER_VERSION },
      },
    };
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };

  const persist = !stateArg;
  let state;
  try {
    state = stateArg ? stateArg : loadStateFile();
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      result: { isError: true, content: [{ type: 'text', text: String(err?.message ?? err) }] },
    };
  }
  if (stateArg) replaceState(state, normalizeState(state));

  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: toolDefinitions(state) } };

  if (method === 'tools/call') {
    const tool = req?.params?.name;
    const args = req?.params?.arguments || {};
    const meta = TOOLS.find((t) => t.name === tool);
    if (meta && !toolAllowed(state, meta)) {
      const msg = state.mcpSettings?.enabled === false
        ? 'Akses MCP sedang dimatikan di Flowmingo › MCP.'
        : `Akses '${scopeLabel(meta.scope)}' (${meta.access === 'write' ? 'tulis' : 'baca'}) dimatikan di Flowmingo › MCP › Akses Fitur MCP.`;
      appendLog(state, tool, `Ditolak: ${msg}`, 'denied');
      if (persist) saveStateFile(state);
      return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: msg }] } };
    }
    try {
      const handler = HANDLERS[tool];
      if (!handler) throw new Error(`Tool MCP tidak dikenal: ${tool}`);
      const { payload, mutated } = handler(state, args);
      if (mutated && persist) saveStateFile(state);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
          structuredContent: payload,
        },
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        result: { isError: true, content: [{ type: 'text', text: String(err?.message || err) }] },
      };
    }
  }

  if (method === 'resources/list') {
    const resources = RESOURCES.filter(([, , scope]) => scopeAllowed(state, scope, false)).map(([uri, name]) => ({
      uri, name, mimeType: 'application/json',
    }));
    return { jsonrpc: '2.0', id, result: { resources } };
  }
  if (method === 'resources/read') {
    const uri = req?.params?.uri || '';
    const entry = RESOURCES.find(([u]) => u === uri);
    if (!entry) return { jsonrpc: '2.0', id, error: { code: -32602, message: `Resource tidak dikenal: ${uri}` } };
    if (!scopeAllowed(state, entry[2], false)) {
      return { jsonrpc: '2.0', id, error: { code: -32603, message: `Akses resource ${uri} dimatikan di Flowmingo › MCP.` } };
    }
    const text = JSON.stringify(readResource(state, uri), null, 2);
    return { jsonrpc: '2.0', id, result: { contents: [{ uri, mimeType: 'application/json', text }] } };
  }

  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method tidak didukung: ${method}` } };
}
