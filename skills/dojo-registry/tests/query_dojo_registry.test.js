const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildRequest,
  normalizeOptions,
  parseArgs,
  run
} = require('../scripts/query_dojo_registry.js');

test('buildRequest supports discover with current context', () => {
  const request = buildRequest('discover', {
    base_url: 'http://registry.test/',
    q: 'how do i validate a dojo node',
    limit: 3,
    current_context: 'dojo,dojo/validate'
  });

  assert.deepEqual(request, {
    baseUrl: 'http://registry.test',
    method: 'GET',
    path: '/v1/discover?q=how+do+i+validate+a+dojo+node&limit=3&current_context=dojo%2Cdojo%2Fvalidate',
    body: undefined
  });
});

test('buildRequest passes question and section through learn requests', () => {
  const request = buildRequest('learn', {
    base_url: 'http://registry.test',
    uri: 'dojo/skill',
    question: 'how do agents find info',
    section: 'bundle-workflow'
  });

  assert.deepEqual(request, {
    baseUrl: 'http://registry.test',
    method: 'GET',
    path: '/v1/learn/dojo/skill?section=bundle-workflow&question=how+do+agents+find+info',
    body: undefined
  });
});

test('buildRequest supports bundle routes', () => {
  const request = buildRequest('bundle', {
    base_url: 'http://registry.test',
    uri: 'dojo/skill'
  });

  assert.deepEqual(request, {
    baseUrl: 'http://registry.test',
    method: 'GET',
    path: '/v1/bundle/dojo/skill',
    body: undefined
  });
});

test('run sends POST bodies for agent-learn', async () => {
  const calls = [];
  global.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    return {
      status: 200,
      async json() {
        return { answer_nodes: [] };
      }
    };
  };

  const result = await run('agent-learn', {
    base_url: 'http://registry.test',
    q: 'what is the dojo knowledge layer',
    current_context: 'dojo'
  });

  assert.equal(result.method, 'POST');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://registry.test/v1/agent/learn');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    question: 'what is the dojo knowledge layer',
    current_context: ['dojo']
  });
});

test('normalizeOptions supports JSON input and underscore operation names', () => {
  const options = normalizeOptions(parseArgs([
    '--json',
    '{"operation":"agent_learn","question":"find info in dojo","current_context":["dojo","dojo/api"],"limit":"2"}'
  ]));

  assert.deepEqual(options, {
    operation: 'agent-learn',
    question: 'find info in dojo',
    current_context: ['dojo', 'dojo/api'],
    limit: 2
  });
});

test('buildRequest accepts explicit agent_context JSON', () => {
  const request = buildRequest('agent_ask', {
    base_url: 'http://registry.test',
    message: 'validate this manifest',
    agent_context: {
      capabilities: ['javascript'],
      has_env: ['DOJO_TOKEN'],
      workspace: 'dojo'
    }
  });

  assert.deepEqual(request, {
    baseUrl: 'http://registry.test',
    method: 'POST',
    path: '/v1/agent/ask',
    body: {
      message: 'validate this manifest',
      agent_context: {
        capabilities: ['javascript'],
        has_env: ['DOJO_TOKEN'],
        workspace: 'dojo'
      }
    }
  });
});

test('buildRequest rejects missing required fields', () => {
  assert.throws(() => buildRequest('discover', { base_url: 'http://registry.test' }), /q is required for discover/);
});
