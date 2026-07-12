// The golem's hands: three file tools jailed to data/artifacts/<slipId>/.
// Nothing the model sends can name a path outside that directory.
import fs from 'node:fs';
import path from 'node:path';

const MAX_FILE_BYTES = 1024 * 1024;
const MAX_FILES = 20;

function safeJoin(root, relPath) {
  if (typeof relPath !== 'string' || !relPath || relPath.includes('\0')) return null;
  const normal = path.posix.normalize(relPath);
  if (path.posix.isAbsolute(normal) || normal === '..' || normal.startsWith('../')) return null;
  const abs = path.resolve(root, normal);
  if (abs !== root && !abs.startsWith(root + path.sep)) return null;
  return abs;
}

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      const parent = path.relative(dir, entry.parentPath || entry.path || dir);
      out.push(parent ? path.posix.join(parent.split(path.sep).join('/'), entry.name) : entry.name);
    }
  }
  return out.sort();
}

export function artifactPath(artifactsRoot, slipId, name) {
  const slipDir = safeJoin(path.resolve(artifactsRoot), slipId);
  if (!slipDir) return null;
  return safeJoin(slipDir, name);
}

export function createToolbox(artifactsRoot, slipId) {
  const root = path.resolve(artifactsRoot, slipId);

  const defs = [
    {
      name: 'write_file',
      description: 'Write a text file into this slip\'s artifact shelf. Call it to deliver any file the note asks for. Paths are relative; directories are created for you.',
      input_schema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'relative file path, e.g. plan.md' },
          content: { type: 'string' },
        },
        required: ['path', 'content'],
      },
    },
    {
      name: 'read_file',
      description: 'Read back a file previously written to this slip\'s artifact shelf.',
      input_schema: {
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
      },
    },
    {
      name: 'list_files',
      description: 'List the files currently on this slip\'s artifact shelf.',
      input_schema: { type: 'object', properties: {} },
    },
  ];

  async function exec(name, input = {}) {
    if (name === 'write_file') {
      const abs = safeJoin(root, input.path);
      if (!abs) throw new Error(`outside the workshop: ${String(input.path)}`);
      const content = String(input.content ?? '');
      if (Buffer.byteLength(content) > MAX_FILE_BYTES) throw new Error('too large: files are capped at 1 MB');
      const existing = walkFiles(root);
      const rel = path.relative(root, abs).split(path.sep).join('/');
      if (!existing.includes(rel) && existing.length >= MAX_FILES) {
        throw new Error(`too many files: a slip holds at most ${MAX_FILES}`);
      }
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, content);
      return `wrote ${rel} (${Buffer.byteLength(content)} bytes)`;
    }
    if (name === 'read_file') {
      const abs = safeJoin(root, input.path);
      if (!abs) throw new Error(`outside the workshop: ${String(input.path)}`);
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw new Error(`no such file: ${input.path}`);
      return fs.readFileSync(abs, 'utf8');
    }
    if (name === 'list_files') {
      const files = walkFiles(root);
      return files.length ? files.join('\n') : '(empty)';
    }
    throw new Error(`unknown tool: ${name}`);
  }

  return { defs, exec };
}
