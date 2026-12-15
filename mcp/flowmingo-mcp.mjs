#!/usr/bin/env node
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const DEFAULT_PORT = Number(process.env.FLOWMINGO_MCP_PORT || 4319);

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

function normalizeState(raw) {
  const obj = raw && typeof raw === 'object' ? { ...raw } : {};
  if (typeof obj.projectName !== 'string') obj.projectName = 'Proyek Aktif';
  if (typeof obj.rootPath !== 'string') obj.rootPath = '';
  if (typeof obj.selectedAgent !== 'string') obj.selectedAgent = 'antigravity';
  if (!Array.isArray(obj.features)) obj.features = [];
  if (!Array.isArray(obj.wikis)) obj.wikis = [];
  if (!Array.isArray(obj.wikiFolders)) obj.wikiFolders = [];
  if (!Array.isArray(obj.skills)) obj.skills = [];
  if (!Array.isArray(obj.mcpLogs)) obj.mcpLogs = [];
  return obj;
}

function loadStateFile() {
  try {
    if (fs.existsSync(DATA_PATH)) {
      return normalizeState(JSON.parse(fs.readFileSync(DATA_PATH, 'utf8')));
    }
  } catch {
    // Fallback to clean state
  }
  return normalizeState({});
}

function saveStateFile(state) {
  fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
  const tmpPath = `${DATA_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, DATA_PATH);
}

const TOOL_DEFINITIONS = [
  {
    name: 'list_features',
    description: 'Daftar fitur di proyek Flowmingo dalam struktur root -> sub-fitur beserta status (belum/proses/selesai), parentId, modul, dan berkas terkait.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['belum', 'proses', 'selesai'] },
        module: { type: 'string' },
        parentId: { type: 'string', description: "Filter berdasarkan ID induk, atau 'root' untuk fitur utama saja." },
      },
    },
  },
  {
    name: 'upsert_feature',
    description: 'Tambah atau perbarui satu fitur (root atau sub-fitur dengan parentId/parentTitle, serta mendukung array children bersarang) pada struktur proyek Flowmingo.',
    inputSchema: {
      type: 'object',
      required: ['title'],
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        module: { type: 'string' },
        status: { type: 'string', enum: ['belum', 'proses', 'selesai'] },
        parentId: { type: 'string', description: 'ID fitur root/induk jika ini sub-fitur.' },
        parentTitle: { type: 'string', description: 'Judul fitur root/induk (otomatis dislugifikasi menjadi parentId).' },
        children: { type: 'array', items: { type: 'object' }, description: 'Daftar sub-fitur bersarang di bawah fitur ini.' },
        files: { type: 'array', items: { type: 'string' } },
        wikiSlug: { type: 'string' },
        relatedFeatureIds: { type: 'array', items: { type: 'string' } },
        startDate: { type: 'string', description: 'Tanggal mulai YYYY-MM-DD.' },
        dueDate: { type: 'string', description: 'Tenggat waktu YYYY-MM-DD.' },
        priority: { type: 'string', enum: ['rendah', 'sedang', 'tinggi'] },
        checklist: { type: 'array', items: { type: 'object' }, description: 'Daftar sub-task checklist bertanggal.' },
      },
    },
  },
  {
    name: 'set_feature_status',
    description: 'Ubah status fitur (belum, proses, atau selesai) berdasarkan id atau judul fitur.',
    inputSchema: {
      type: 'object',
      required: ['status'],
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        status: { type: 'string', enum: ['belum', 'proses', 'selesai'] },
      },
    },
  },
  {
    name: 'sync_project_structure',
    description: 'Isi atau sinkronkan pohon struktur fitur (mendukung parentId maupun array children bersarang untuk root -> sub-fitur) dan halaman wiki dari codebase proyek yang sudah ada sekaligus.',
    inputSchema: {
      type: 'object',
      properties: {
        projectName: { type: 'string' },
        rootPath: { type: 'string' },
        features: { type: 'array', items: { type: 'object' } },
        wikis: { type: 'array', items: { type: 'object' } },
      },
    },
  },
  {
    name: 'list_wiki',
    description: 'Daftar seluruh halaman Wiki proyek beserta tag dan sumbernya.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_wiki',
    description: 'Baca isi halaman Wiki Markdown berdasarkan slug atau judul.',
    inputSchema: {
      type: 'object',
      required: ['slug'],
      properties: { slug: { type: 'string' } },
    },
  },
  {
    name: 'upsert_wiki',
    description: 'Buat atau perbarui halaman Wiki bergaya Obsidian (mendukung [[Wikilink]]) untuk dokumentasi proyek.',
    inputSchema: {
      type: 'object',
      required: ['title', 'content'],
      properties: {
        slug: { type: 'string' },
        title: { type: 'string' },
        content: { type: 'string' },
        folder: { type: 'string', description: 'Subfolder Obsidian Vault opsional (mis. Penjelasan).' },
        tags: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  {
    name: 'get_graph',
    description: 'Ambil graf hubungan antar fitur, modul, skill, dan [[Wikilink]] di proyek.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_skills',
    description: 'Daftar ringkas seluruh Skill (SKILL.md) proyek beserta trigger dan deskripsinya.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_skill',
    description: 'Baca instruksi lengkap SKILL.md berdasarkan id atau nama skill.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: { id: { type: 'string' } },
    },
  },
  {
    name: 'upsert_skill',
    description: 'Buat atau perbarui Skill (SKILL.md) proyek agar dapat dipakai semua coding agent.',
    inputSchema: {
      type: 'object',
      required: ['name', 'instructions'],
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        category: { type: 'string', description: 'Kelompok/grup skill (mis. UI, Develop, Testing, Docs).' },
        description: { type: 'string' },
        triggers: { type: 'array', items: { type: 'string' } },
        instructions: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        linkedModules: { type: 'array', items: { type: 'string' } },
      },
    },
  },
];

function appendLog(state, tool, summary) {
  state.mcpLogs.unshift({
    id: `mcp-${Date.now()}`,
    tool,
    summary,
    timestamp: new Date().toISOString(),
  });
  state.mcpLogs = state.mcpLogs.slice(0, 30);
}

function resolveParentId(args, selfId, inheritedParentId = null) {
  const rawInherited = inheritedParentId ? String(inheritedParentId).trim() : '';
  let candidate = null;
  if (rawInherited) {
    candidate = rawInherited;
  } else if (args?.parentId && String(args.parentId).trim()) {
    candidate = slugify(args.parentId);
  } else if (args?.parentTitle && String(args.parentTitle).trim()) {
    candidate = slugify(args.parentTitle);
  }
  return candidate && candidate !== selfId ? candidate : null;
}

function upsertFeature(state, args, inheritedParentId = null, inheritedModule = null) {
  const title = String(args?.title || '').trim();
  if (!title) throw new Error("Parameter 'title' wajib diisi.");
  const id = args?.id ? slugify(args.id) : slugify(title);
  const moduleName =
    String(args?.module || '').trim() ||
    String(inheritedModule || '').trim() ||
    'Umum';
  const item = {
    id,
    title,
    description: String(args?.description || '').trim(),
    module: moduleName,
    status: normalizeStatus(args?.status),
    parentId: resolveParentId(args, id, inheritedParentId),
    files: Array.isArray(args?.files) ? args.files.map((f) => String(f).trim()).filter(Boolean) : [],
    wikiSlug: args?.wikiSlug ? slugify(args.wikiSlug) : undefined,
    relatedFeatureIds: Array.isArray(args?.relatedFeatureIds)
      ? args.relatedFeatureIds.map((r) => slugify(r))
      : [],
    startDate: typeof args?.startDate === 'string' && args.startDate.trim() ? args.startDate.trim() : undefined,
    dueDate: typeof args?.dueDate === 'string' && args.dueDate.trim() ? args.dueDate.trim() : undefined,
    priority: ['rendah', 'sedang', 'tinggi'].includes(String(args?.priority || '').toLowerCase())
      ? String(args.priority).toLowerCase()
      : undefined,
    checklist: Array.isArray(args?.checklist) ? args.checklist : undefined,
    source: 'mcp',
    updatedAt: new Date().toISOString(),
  };
  const idx = state.features.findIndex(
    (f) => f.id === id || String(f.title || '').toLowerCase() === title.toLowerCase(),
  );
  if (idx >= 0) state.features[idx] = item;
  else state.features.push(item);
  return item;
}

function upsertFeatureTree(state, args, inheritedParentId = null, inheritedModule = null) {
  const item = upsertFeature(state, args, inheritedParentId, inheritedModule);
  let count = 1;
  if (Array.isArray(args?.children)) {
    for (const child of args.children) {
      if (child?.title && String(child.title).trim()) {
        const res = upsertFeatureTree(state, child, item.id, item.module);
        count += res.count;
      }
    }
  }
  return { item, count };
}

function upsertWiki(state, args) {
  const title = String(args?.title || '').trim();
  if (!title) throw new Error("Parameter 'title' wajib diisi.");
  const slug = args?.slug ? slugify(args.slug) : slugify(title);
  const folder = typeof args?.folder === 'string'
    ? args.folder.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
    : '';
  const page = {
    slug,
    title,
    content: String(args?.content || ''),
    folder: folder || undefined,
    tags: Array.isArray(args?.tags) ? args.tags.map((t) => String(t).trim()).filter(Boolean) : [],
    source: 'mcp',
    updatedAt: new Date().toISOString(),
  };
  if (folder) {
    if (!Array.isArray(state.wikiFolders)) state.wikiFolders = [];
    if (!state.wikiFolders.includes(folder)) state.wikiFolders.push(folder);
  }
  const idx = state.wikis.findIndex((w) => w.slug === slug);
  if (idx >= 0) state.wikis[idx] = page;
  else state.wikis.push(page);
  return page;
}

function upsertSkill(state, args) {
  const name = String(args?.name || '').trim();
  if (!name) throw new Error("Parameter 'name' wajib diisi.");
  const id = args?.id ? slugify(args.id) : slugify(name);
  const strArr = (val) =>
    Array.isArray(val) ? val.map((v) => String(v).trim()).filter(Boolean) : [];
  const skill = {
    id,
    name,
    category: typeof args?.category === 'string' && args.category.trim() ? args.category.trim() : undefined,
    description: String(args?.description || '').trim(),
    triggers: strArr(args?.triggers),
    instructions: String(args?.instructions || ''),
    tags: strArr(args?.tags),
    linkedModules: strArr(args?.linkedModules),
    source: 'mcp',
    updatedAt: new Date().toISOString(),
  };
  const idx = state.skills.findIndex((s) => s.id === id);
  if (idx >= 0) state.skills[idx] = skill;
  else state.skills.push(skill);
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
    if (f.parentId && String(f.parentId).trim()) {
      edges.push({
        source: `feature:${slugify(f.parentId)}`,
        target: `feature:${f.id}`,
        kind: 'hierarchy',
      });
    }
    if (f.wikiSlug) {
      edges.push({ source: `feature:${f.id}`, target: `wiki:${f.wikiSlug}`, kind: 'docs' });
    }
  }
  for (const m of modules) {
    nodes.push({ id: `module:${slugify(m)}`, kind: 'module', label: m });
  }
  for (const w of state.wikis) {
    nodes.push({ id: `wiki:${w.slug}`, kind: 'wiki', label: w.title });
    for (const target of extractWikiLinks(w.content)) {
      edges.push({ source: `wiki:${w.slug}`, target: `wiki:${slugify(target)}`, kind: 'wikilink' });
    }
  }
  return { nodes, edges };
}

function handleLocalJsonRpc(req) {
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
        serverInfo: { name: 'flowmingo-mcp-stdio', version: '0.1.14' },
      },
    };
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOL_DEFINITIONS } };

  if (method === 'tools/call') {
    const tool = req?.params?.name;
    const args = req?.params?.arguments || {};
    const state = loadStateFile();
    try {
      let payload;
      let mutated = false;
      if (tool === 'list_features') {
        const statusFilter = args.status ? normalizeStatus(args.status) : null;
        const modFilter = args.module ? String(args.module).toLowerCase() : null;
        const hasParentFilter = typeof args.parentId === 'string';
        const rawParentFilter = hasParentFilter ? args.parentId.trim() : '';
        const items = state.features.filter((f) => {
          const okStatus = !statusFilter || normalizeStatus(f.status) === statusFilter;
          const okMod = !modFilter || String(f.module || '').toLowerCase().includes(modFilter);
          let okParent = true;
          if (hasParentFilter) {
            const currentPid = f.parentId ? String(f.parentId).trim() : '';
            if (!rawParentFilter || rawParentFilter.toLowerCase() === 'root') {
              okParent = !currentPid;
            } else {
              okParent = Boolean(currentPid) && slugify(currentPid) === slugify(rawParentFilter);
            }
          }
          return okStatus && okMod && okParent;
        });
        payload = { projectName: state.projectName, total: items.length, features: items };
      } else if (tool === 'upsert_feature') {
        const res = upsertFeatureTree(state, args);
        payload = res.item;
        const subInfo = res.count > 1 ? ` + ${res.count - 1} sub-fitur` : '';
        appendLog(state, 'upsert_feature', `Fitur '${payload.title}' (${payload.status})${subInfo}`);
        mutated = true;
      } else if (tool === 'set_feature_status') {
        const nextStatus = normalizeStatus(args.status);
        const tid = args.id ? slugify(args.id) : null;
        const ttitle = args.title ? String(args.title).trim().toLowerCase() : null;
        const found = state.features.find(
          (f) => (tid && f.id === tid) || (ttitle && String(f.title || '').toLowerCase() === ttitle),
        );
        if (!found) throw new Error('Fitur tidak ditemukan.');
        found.status = nextStatus;
        found.updatedAt = new Date().toISOString();
        payload = found;
        appendLog(state, 'set_feature_status', `Status '${found.title}' -> ${nextStatus}`);
        mutated = true;
      } else if (tool === 'sync_project_structure') {
        if (args.projectName) state.projectName = String(args.projectName).trim();
        if (args.rootPath) state.rootPath = String(args.rootPath).trim();
        let fc = 0;
        let wc = 0;
        for (const f of Array.isArray(args.features) ? args.features : []) {
          if (f?.title && String(f.title).trim()) {
            const res = upsertFeatureTree(state, f);
            fc += res.count;
          }
        }
        for (const w of Array.isArray(args.wikis) ? args.wikis : []) {
          if (w?.title) { upsertWiki(state, w); wc += 1; }
        }
        appendLog(state, 'sync_project_structure', `Sinkronisasi ${fc} fitur & ${wc} halaman wiki`);
        payload = { syncedFeatures: fc, syncedWikis: wc, projectName: state.projectName };
        mutated = true;
      } else if (tool === 'list_wiki') {
        payload = {
          total: state.wikis.length,
          wikis: state.wikis.map((w) => ({ slug: w.slug, title: w.title, tags: w.tags, source: w.source, updatedAt: w.updatedAt })),
        };
      } else if (tool === 'get_wiki') {
        const slug = slugify(args.slug);
        const found = state.wikis.find((w) => w.slug === slug);
        if (!found) throw new Error(`Halaman wiki '${slug}' tidak ditemukan.`);
        payload = found;
      } else if (tool === 'upsert_wiki') {
        payload = upsertWiki(state, args);
        appendLog(state, 'upsert_wiki', `Wiki '${payload.title}'`);
        mutated = true;
      } else if (tool === 'get_graph') {
        payload = buildGraph(state);
      } else if (tool === 'list_skills') {
        payload = {
          total: state.skills.length,
          skills: state.skills.map((s) => ({
            id: s.id,
            name: s.name,
            description: s.description,
            triggers: s.triggers,
            tags: s.tags,
            linkedModules: s.linkedModules,
          })),
        };
      } else if (tool === 'get_skill') {
        const id = slugify(args.id);
        const found = state.skills.find((s) => s.id === id);
        if (!found) throw new Error(`Skill '${id}' tidak ditemukan.`);
        payload = found;
      } else if (tool === 'upsert_skill') {
        payload = upsertSkill(state, args);
        appendLog(state, 'upsert_skill', `Skill '${payload.name}'`);
        mutated = true;
      } else {
        throw new Error(`Tool MCP tidak dikenal: ${tool}`);
      }
      if (mutated) saveStateFile(state);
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
        result: { isError: true, content: [{ type: 'text', text: String(err.message || err) }] },
      };
    }
  }

  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method tidak didukung: ${method}` } };
}

function forwardToDesktopHttp(rawLine) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: DEFAULT_PORT,
        path: '/mcp',
        method: 'POST',
        timeout: 1200,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(rawLine, 'utf8'),
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode || 200, body: Buffer.concat(chunks).toString('utf8') }));
      },
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.write(rawLine);
    req.end();
  });
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  if (!process.env.FLOWMINGO_DATA_PATH) {
    try {
      const resp = await forwardToDesktopHttp(trimmed);
      if (resp.body && resp.status !== 202) {
        process.stdout.write(`${resp.body.trim()}\n`);
      }
      return;
    } catch {
      // Desktop app not running: fall back to direct local store
    }
  }

  try {
    const parsed = JSON.parse(trimmed);
    const result = handleLocalJsonRpc(parsed);
    if (result) {
      process.stdout.write(`${JSON.stringify(result)}\n`);
    }
  } catch {
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid JSON' } })}\n`);
  }
});
