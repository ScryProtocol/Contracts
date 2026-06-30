#!/usr/bin/env node

const { readFileSync } = require('fs');
const { resolve } = require('path');

const DEFAULT_BASE_URL = process.env.DOJO_REGISTRY_URL || 'http://localhost:3000';

function parseArgs(argv) {
  const flags = {};
  const positionals = [];

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) {
      positionals.push(token);
      continue;
    }

    const key = token.slice(2).replace(/-/g, '_');
    const next = argv[index + 1];
    if (!next || next.startsWith('--')) {
      flags[key] = true;
      continue;
    }

    flags[key] = next;
    index += 1;
  }

  return { positionals, flags };
}

function appendParams(path, params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length) search.set(key, value.join(','));
      continue;
    }
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}

function normalizeBaseUrl(baseUrl) {
  return String(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

function parseJsonField(field, value) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') return value;

  try {
    return JSON.parse(value);
  } catch (_error) {
    throw new Error(`${field} must be valid JSON`);
  }
}

function parseObjectField(field, value) {
  const parsed = parseJsonField(field, value);
  if (parsed === undefined) return undefined;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${field} must be a JSON object`);
  }
  return parsed;
}

function parseList(value) {
  if (Array.isArray(value)) {
    return value.flatMap(entry => parseList(entry));
  }

  if (value === undefined || value === null || value === '') return [];

  if (typeof value === 'string' && value.trim().startsWith('[')) {
    const parsed = parseJsonField('list', value);
    if (!Array.isArray(parsed)) throw new Error('list JSON must be an array');
    return parsed.flatMap(entry => parseList(entry));
  }

  return String(value)
    .split(',')
    .map(entry => entry.trim())
    .filter(Boolean);
}

function parseBooleanField(value) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;

  const normalized = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  throw new Error('boolean flag must be true or false');
}

function parseIntegerField(value, field) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'number') return value;
  const parsed = Number.parseInt(String(value), 10);
  if (Number.isNaN(parsed)) throw new Error(`${field} must be an integer`);
  return parsed;
}

function normalizeOperation(operation) {
  if (operation === 'agent_ask') return 'agent-ask';
  if (operation === 'agent_learn') return 'agent-learn';
  return operation;
}

function normalizeOptions(parsed) {
  const { positionals, flags } = parsed;
  const jsonOptions = parseObjectField('json', flags.json) || {};
  const inputFileOptions = flags.input_file
    ? parseObjectField('input_file', readFileSync(resolve(flags.input_file), 'utf8'))
    : {};

  const options = {
    ...jsonOptions,
    ...inputFileOptions,
    ...flags
  };

  delete options.help;
  delete options.json;
  delete options.input_file;

  if (positionals[0] && !options.operation) {
    options.operation = positionals[0];
  }

  options.operation = normalizeOperation(options.operation);

  if (options.tags !== undefined) options.tags = parseList(options.tags);
  if (options.current_context !== undefined) options.current_context = parseList(options.current_context);
  if (options.capabilities !== undefined) options.capabilities = parseList(options.capabilities);
  if (options.has_env !== undefined) options.has_env = parseList(options.has_env);
  if (options.agent_context !== undefined) options.agent_context = parseObjectField('agent_context', options.agent_context);
  if (options.executable !== undefined) options.executable = parseBooleanField(options.executable);
  if (options.limit !== undefined) options.limit = parseIntegerField(options.limit, 'limit');
  if (options.offset !== undefined) options.offset = parseIntegerField(options.offset, 'offset');
  if (options.depth !== undefined) options.depth = parseIntegerField(options.depth, 'depth');

  return options;
}

function requireField(value, field, operation) {
  if (value === undefined || value === null || value === '') {
    throw new Error(`${field} is required for ${operation}`);
  }
}

function firstValue(...values) {
  return values.find(value => value !== undefined && value !== null && value !== '');
}

function requiredFieldName(operation, mapping) {
  return firstValue(...mapping, mapping[mapping.length - 1]);
}

function buildRequest(operation, flags = {}) {
  operation = normalizeOperation(operation);

  if (!operation) {
    throw new Error('operation required: index|ecosystems|resolve|discover|search|skill|tree|learn|bundle|backlinks|graph|alias|agent-ask|agent-learn');
  }

  const baseUrl = normalizeBaseUrl(flags.base_url);
  let method = 'GET';
  let path = '/v1';
  let body;

  switch (operation) {
    case 'index':
      path = '/v1';
      break;
    case 'ecosystems':
      path = '/v1/ecosystems';
      break;
    case 'resolve': {
      const value = firstValue(flags.need, flags.q, flags.question);
      requireField(value, requiredFieldName(operation, [
        flags.need !== undefined ? 'need' : undefined,
        flags.q !== undefined ? 'q' : undefined,
        flags.question !== undefined ? 'question' : undefined,
        'need'
      ]), operation);
      path = appendParams('/v1/resolve', {
        need: value,
        eco: firstValue(flags.eco, flags.ecosystem),
        type: flags.type,
        tags: flags.tags,
        mode: flags.mode,
        executable: flags.executable,
        limit: flags.limit,
        offset: flags.offset
      });
      break;
    }
    case 'discover': {
      const value = firstValue(flags.q, flags.need, flags.question);
      requireField(value, requiredFieldName(operation, [
        flags.q !== undefined ? 'q' : undefined,
        flags.need !== undefined ? 'need' : undefined,
        flags.question !== undefined ? 'question' : undefined,
        'q'
      ]), operation);
      path = appendParams('/v1/discover', {
        q: value,
        limit: flags.limit,
        current_context: parseList(flags.current_context)
      });
      break;
    }
    case 'search': {
      const value = firstValue(flags.q, flags.question);
      requireField(value, requiredFieldName(operation, [
        flags.q !== undefined ? 'q' : undefined,
        flags.question !== undefined ? 'question' : undefined,
        'q'
      ]), operation);
      path = appendParams('/v1/search', {
        q: value,
        eco: firstValue(flags.eco, flags.ecosystem),
        type: flags.type,
        tags: flags.tags,
        mode: flags.mode,
        executable: flags.executable,
        limit: flags.limit,
        offset: flags.offset
      });
      break;
    }
    case 'skill':
      requireField(flags.uri, 'uri', operation);
      path = `/v1/skills/${flags.uri}`;
      break;
    case 'tree': {
      const value = firstValue(flags.uri, flags.ecosystem, flags.eco);
      requireField(value, requiredFieldName(operation, [
        flags.uri !== undefined ? 'uri' : undefined,
        flags.ecosystem !== undefined ? 'ecosystem' : undefined,
        flags.eco !== undefined ? 'eco' : undefined,
        'uri'
      ]), operation);
      path = appendParams(`/v1/tree/${value}`, { depth: flags.depth });
      break;
    }
    case 'learn':
      requireField(flags.uri, 'uri', operation);
      path = appendParams(`/v1/learn/${flags.uri}`, {
        section: flags.section,
        question: flags.question
      });
      break;
    case 'bundle':
      requireField(flags.uri, 'uri', operation);
      path = `/v1/bundle/${flags.uri}`;
      break;
    case 'backlinks':
      requireField(flags.uri, 'uri', operation);
      path = `/v1/backlinks/${flags.uri}`;
      break;
    case 'graph':
      requireField(flags.uri, 'uri', operation);
      path = appendParams(`/v1/graph/${flags.uri}`, { depth: flags.depth });
      break;
    case 'alias': {
      const value = firstValue(flags.alias, flags.uri);
      requireField(value, requiredFieldName(operation, [
        flags.alias !== undefined ? 'alias' : undefined,
        flags.uri !== undefined ? 'uri' : undefined,
        'alias'
      ]), operation);
      path = `/v1/alias/${encodeURIComponent(value)}`;
      break;
    }
    case 'agent-ask': {
      const value = firstValue(flags.message, flags.q, flags.need);
      requireField(value, requiredFieldName(operation, [
        flags.message !== undefined ? 'message' : undefined,
        flags.q !== undefined ? 'q' : undefined,
        flags.need !== undefined ? 'need' : undefined,
        'message'
      ]), operation);
      method = 'POST';
      path = '/v1/agent/ask';
      const explicitAgentContext = flags.agent_context || {};
      body = {
        message: value,
        agent_context: {
          ...explicitAgentContext,
          capabilities: explicitAgentContext.capabilities || parseList(flags.capabilities),
          has_env: explicitAgentContext.has_env || parseList(flags.has_env)
        }
      };
      break;
    }
    case 'agent-learn': {
      const value = firstValue(flags.question, flags.q, flags.need);
      requireField(value, requiredFieldName(operation, [
        flags.question !== undefined ? 'question' : undefined,
        flags.q !== undefined ? 'q' : undefined,
        flags.need !== undefined ? 'need' : undefined,
        'question'
      ]), operation);
      method = 'POST';
      path = '/v1/agent/learn';
      body = {
        question: value,
        current_context: parseList(flags.current_context)
      };
      break;
    }
    default:
      throw new Error(`unsupported operation: ${operation}`);
  }

  return { baseUrl, method, path, body };
}

async function run(operation, flags = {}) {
  const { baseUrl, method, path, body } = buildRequest(operation, flags);
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });

  const data = await response.json().catch(() => ({ error: `Non-JSON response for ${path}` }));
  return {
    status: response.status,
    method,
    url: `${baseUrl}${path}`,
    data
  };
}

async function main(argv = process.argv.slice(2)) {
  const parsed = parseArgs(argv);
  if (parsed.flags.help) {
    console.log([
      'Usage:',
      '  node skills/dojo-registry/scripts/query_dojo_registry.js <operation> [--flag value]',
      '  node skills/dojo-registry/scripts/query_dojo_registry.js --json \'{"operation":"agent_learn","question":"what is dojo"}\'',
      '',
      'Notes:',
      '  - Arrays accept comma-separated values or JSON arrays.',
      '  - Use --input-file with a JSON object for repeatable agent calls.',
      '  - agent_context accepts a JSON object.'
    ].join('\n'));
    return;
  }

  const options = normalizeOptions(parsed);
  const result = await run(options.operation, options);
  console.log(JSON.stringify(result, null, 2));
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  DEFAULT_BASE_URL,
  parseArgs,
  appendParams,
  normalizeBaseUrl,
  parseList,
  normalizeOptions,
  buildRequest,
  run
};
