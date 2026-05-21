import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import dotenv from 'dotenv';

import {
  generateAIIdeas,
  generateAIPlan,
  getDefaultAIModel,
  normalizeAIProvider,
} from '../src/lib/ai.js';
import { generateOpenAIText, openAIErrorPayload } from '../server/openai-ai-sdk.js';
import fs from 'fs';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '..', '.env') });
dotenv.config();

const profile = {
  partnerName: 'ash',
  userName: 'bob',
  birthday: '2026-04-24',
  anniversary: '2026-04-26',
  bio: "ash is an architect who collects vintage Pyrex and drags me to every indie bookstore in town. We met at a jazz show three years ago and still go to the same Sunday coffee spot - she always orders a cortado with a side of whatever pastry looks saddest. Hates mornings but tolerates them if there's a croissant involved. likes gaming and pokemon. likes anime. prefers to stay in",
  loveLanguages: [
    'Acts of service',
    'Quality time',
  ],
  categories: {
    Food: {
      loves: [
        'Spicy Thai',
        'Italian pasta',
        'Sushi',
        'Oat milk lattes',
        'Fresh berries',
        'Homemade pizza',
        'Tacos',
        'Cheese plates',
        'Wine',
        'Cocktails',
        'Matcha',
        'Croissants',
        'Sourdough',
      ],
      likes: [],
      dislikes: [],
    },
    Activities: {
      loves: [
        'Pottery class',
        'Hiking',
        'Bookstores',
        'Candlelit dinners',
        'Live music',
        "Farmer's markets",
        'Museums',
        'Art galleries',
        'Long drives',
        'Cooking together',
        'Beach days',
        'Road trips',
        'Board games',
        'Movie theaters',
        'Wine tastings',
        'Thrift shopping',
        'Yoga',
        'Bike rides',
        'Picnics',
        'Comedy shows',
        'Karaoke',
      ],
      likes: [],
      dislikes: [],
    },
    Gifts: {
      loves: [
        'Handwritten notes',
        'Flowers (peonies)',
        'Flowers (roses)',
        'Flowers (tulips)',
        'Books',
        'Candles (bergamot)',
        'Candles (vanilla)',
        'Ceramic mugs',
        'Skincare',
        'Art prints',
        'Plants',
        'Socks (cute)',
        'Stuffed animals',
      ],
      likes: [],
      dislikes: [],
    },
    Vibes: {
      loves: [
        'Cozy',
        'Curious',
        'Slow mornings',
        'Golden hour',
        'Rainy reading days',
        'Spontaneous',
        'Nature-forward',
        'Minimal',
        'Playful',
        'Romantic',
        'Adventurous',
        'Thoughtful',
        'Quiet nights in',
      ],
      likes: [],
      dislikes: [],
    },
  },
};

const usage = `Usage:
  npm run sim:ai -- [options]

Options:
  --provider anthropic|openai    Provider to call. Default: AI_PROVIDER or anthropic.
  --model MODEL                  Model to test. Can be repeated.
  --models A,B,C                 Comma-separated models to test.
  --mode ideas|plan|both         What to simulate. Default: ideas.
  --scope big|biweekly|small     Ideas scope. Default: big.
  --budget tight|moderate|relaxed|unlimited
  --small-cadence light|medium|high
  --dry-run                      Print request payloads and validate fake responses.
  --help                         Show this help.

Examples:
  npm run sim:ai -- --provider openai --model gpt-5.2 --mode ideas
  npm run sim:ai -- --provider openai --models gpt-5.2,gpt-4.1 --mode both
  npm run sim:ai -- --provider anthropic --model claude-opus-4-1-20250805 --dry-run`;

function readArgValue(argv, index, key) {
  const current = argv[index];
  if (current.includes('=')) return current.slice(current.indexOf('=') + 1);
  const next = argv[index + 1];
  if (!next || next.startsWith('--')) {
    throw new Error(`Missing value for --${key}`);
  }
  return next;
}

function parseArgs(argv) {
  const parsed = {
    budget: 'moderate',
    dryRun: false,
    mode: 'ideas',
    models: [],
    provider: process.env.AI_PROVIDER,
    scope: 'big',
    smallCadence: 'light',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      parsed.models.push(arg);
      continue;
    }

    const key = arg.slice(2).split('=')[0];
    if (key === 'help') parsed.help = true;
    else if (key === 'dry-run') parsed.dryRun = true;
    else if (key === 'provider') {
      parsed.provider = readArgValue(argv, i, key);
      if (!arg.includes('=')) i += 1;
    } else if (key === 'model') {
      parsed.models.push(readArgValue(argv, i, key));
      if (!arg.includes('=')) i += 1;
    } else if (key === 'models') {
      parsed.models.push(...readArgValue(argv, i, key).split(',').map(x => x.trim()).filter(Boolean));
      if (!arg.includes('=')) i += 1;
    } else if (key === 'mode') {
      parsed.mode = readArgValue(argv, i, key);
      if (!arg.includes('=')) i += 1;
    } else if (key === 'scope') {
      parsed.scope = readArgValue(argv, i, key);
      if (!arg.includes('=')) i += 1;
    } else if (key === 'budget') {
      parsed.budget = readArgValue(argv, i, key);
      if (!arg.includes('=')) i += 1;
    } else if (key === 'small-cadence') {
      parsed.smallCadence = readArgValue(argv, i, key);
      if (!arg.includes('=')) i += 1;
    } else {
      throw new Error(`Unknown option: --${key}`);
    }
  }

  parsed.provider = normalizeAIProvider(parsed.provider);
  if (parsed.models.length === 0) {
    const envModel = parsed.provider === 'openai'
      ? process.env.OPENAI_MODEL
      : process.env.ANTHROPIC_MODEL;
    parsed.models = [
      process.env.AI_MODEL || envModel || getDefaultAIModel(parsed.provider),
    ];
  }

  assert.match(parsed.mode, /^(ideas|plan|both)$/);
  assert.match(parsed.scope, /^(big|biweekly|small)$/);
  assert.match(parsed.budget, /^(tight|moderate|relaxed|unlimited)$/);
  assert.match(parsed.smallCadence, /^(light|medium|high)$/);

  return parsed;
}

function providerApiKeyName(provider) {
  return provider === 'openai' ? 'OPENAI_API_KEY' : 'ANTHROPIC_API_KEY';
}

function providerBaseUrl(provider) {
  if (provider === 'openai') return process.env.OPENAI_BASE_URL || 'https://api.openai.com';
  return process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';
}

function joinUrl(base, pathname) {
  return `${base.replace(/\/$/, '')}${pathname}`;
}

function upstreamPath(provider, url) {
  const textUrl = String(url);
  let pathname = textUrl;
  try {
    pathname = new URL(textUrl).pathname;
  } catch {
    pathname = textUrl;
  }
  if (provider === 'openai') {
    if (pathname.endsWith('/api/openai/generate-text')) return '/api/openai/generate-text';
    throw new Error(`OpenAI sim cannot route ${textUrl}`);
  }
  if (!pathname.startsWith('/api/anthropic')) throw new Error(`Anthropic sim cannot route ${textUrl}`);
  return pathname.replace(/^\/api\/anthropic/, '');
}

function providerHeaders(provider, existingHeaders = {}) {
  const headers = { ...existingHeaders, 'Content-Type': 'application/json' };
  const apiKey = process.env[providerApiKeyName(provider)];
  if (provider === 'openai') {
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  } else {
    if (apiKey) headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
  }
  return headers;
}

function redactHeaders(headers) {
  return Object.fromEntries(Object.entries(headers).map(([key, value]) => {
    if (/authorization|x-api-key/i.test(key)) return [key, value ? '<redacted>' : value];
    return [key, value];
  }));
}

function fakeIdeas() {
  return JSON.stringify([
    {
      title: 'Indie bookstore coffee crawl',
      icon: '📚',
      blurb: 'Start at the Sunday cortado spot, then browse indie bookstores for architecture and Pokemon finds.',
      duration: '3h',
      cost: '$35-60',
      tags: ['bookstores', 'coffee', 'quality time'],
    },
    {
      title: 'Vintage Pyrex pizza night',
      icon: '🍕',
      blurb: 'Make homemade pizza and plate dessert in a thrifted Pyrex piece picked for her collection.',
      duration: '2h',
      cost: '$25-45',
      tags: ['homemade pizza', 'vintage pyrex', 'quiet nights in'],
    },
    {
      title: 'Cozy anime tasting board',
      icon: '🍣',
      blurb: 'Build a sushi and matcha snack board for an anime night that keeps the date fully at home.',
      duration: '2h',
      cost: '$40-70',
      tags: ['sushi', 'anime', 'cozy'],
    },
  ]);
}

function fakePlan() {
  return JSON.stringify({
    big: [
      {
        title: 'Jazz anniversary bookstore loop',
        icon: '🎷',
        blurb: 'Revisit the jazz-show origin story, then end with an indie bookstore stop and cortados.',
        duration: '4h',
        cost: '$120-180',
        tags: ['live music', 'bookstores', 'coffee'],
        checklist: ['Reserve jazz seats', 'Pick a nearby bookstore', 'Plan coffee stop', 'Bring a handwritten note'],
      },
      {
        title: 'Pottery and Pyrex shelf date',
        icon: '🏺',
        blurb: 'Take a pottery class, then rearrange a small display shelf for her vintage Pyrex collection.',
        duration: '3h',
        cost: '$90-140',
        tags: ['pottery class', 'vintage pyrex', 'acts of service'],
        checklist: ['Book class', 'Clear shelf space', 'Buy museum putty', 'Set aside display cloth'],
      },
      {
        title: 'Rainy reading tasting menu',
        icon: '☔',
        blurb: 'Create a quiet night in with bookstore picks, Thai takeout, and a pastry flight.',
        duration: '3h',
        cost: '$70-110',
        tags: ['rainy reading days', 'thai', 'quiet nights in'],
        checklist: ['Pick up books', 'Order Thai', 'Buy pastries', 'Set cozy lighting'],
      },
    ],
    biweekly: [
      {
        title: 'Cortado pastry bracket',
        icon: '☕',
        blurb: 'Run a low-key pastry bracket around her beloved cortado order.',
        duration: '2h',
        cost: '$25-45',
        tags: ['coffee', 'croissants', 'playful'],
        checklist: ['Choose three bakeries', 'Print scorecard', 'Time pickup', 'Pack napkins'],
      },
      {
        title: 'Pokemon board-game night',
        icon: '🎮',
        blurb: 'Blend her gaming and Pokemon likes into a cozy stay-in challenge night.',
        duration: '2h',
        cost: '$15-35',
        tags: ['gaming', 'pokemon', 'cozy'],
        checklist: ['Set up game', 'Buy snacks', 'Queue anime', 'Prep prize'],
      },
      {
        title: 'Golden-hour architecture walk',
        icon: '🏛️',
        blurb: 'Walk a route with interesting buildings before sunset, then grab sushi nearby.',
        duration: '2.5h',
        cost: '$60-90',
        tags: ['architecture', 'golden hour', 'sushi'],
        checklist: ['Map route', 'Check sunset time', 'Reserve sushi', 'Bring camera'],
      },
    ],
    small: [
      {
        title: 'Sad pastry rescue',
        icon: '🥐',
        blurb: 'Bring home the saddest-looking pastry with her usual cortado order.',
        duration: '10 min',
        cost: '$8-12',
        tags: ['croissants', 'coffee'],
      },
      {
        title: 'Pyrex hunt text',
        icon: '💬',
        blurb: 'Send a photo of a thrifted Pyrex find and ask if it belongs in the collection.',
        duration: '2 min',
        cost: 'Free',
        tags: ['vintage pyrex', 'thoughtful'],
      },
      {
        title: 'Anime queue note',
        icon: '📝',
        blurb: 'Leave a handwritten note with three anime picks for the next quiet night in.',
        duration: '5 min',
        cost: 'Free',
        tags: ['anime', 'handwritten notes'],
      },
      {
        title: 'Bookstore bookmark',
        icon: '🔖',
        blurb: 'Tuck a tiny bookstore date invite into her current read.',
        duration: '4 min',
        cost: 'Free',
        tags: ['bookstores', 'quality time'],
      },
    ],
    specials: {},
  });
}

function fakeResponseBody(provider, requestBody) {
  const prompt = provider === 'openai'
    ? requestBody?.prompt
    : requestBody?.messages?.[0]?.content;
  const text = String(prompt || '').includes('4-week stretch') ? fakePlan() : fakeIdeas();

  if (provider === 'openai') {
    return { text, provider: 'openai', model: requestBody?.model };
  }
  return { content: [{ type: 'text', text }] };
}

function createSimFetch({ provider, dryRun }) {
  return async (url, opts = {}) => {
    const requestBody = opts.body ? JSON.parse(opts.body) : {};
    const pathname = upstreamPath(provider, url);
    const headers = providerHeaders(provider, opts.headers);
    const apiKey = process.env[providerApiKeyName(provider)];
    const upstreamUrl = provider === 'openai'
      ? 'ai-sdk:@ai-sdk/openai'
      : joinUrl(providerBaseUrl(provider), pathname);

    if (dryRun) {
      console.log(JSON.stringify({
        dryRun: true,
        provider,
        upstreamUrl,
        headers: redactHeaders(headers),
        body: requestBody,
      }, null, 2));
      return new Response(JSON.stringify(fakeResponseBody(provider, requestBody)), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (!apiKey) {
      return new Response(JSON.stringify({
        error: `Missing ${providerApiKeyName(provider)}. Set it in better-bf/.env or the shell.`,
      }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (provider === 'openai') {
      try {
        const result = await generateOpenAIText({
          body: requestBody,
          apiKey,
          baseURL: process.env.OPENAI_BASE_URL,
          timeoutMs: process.env.OPENAI_GENERATE_TIMEOUT_MS,
        });
        return new Response(JSON.stringify(result), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (error) {
        const { status, body } = openAIErrorPayload(error);
        return new Response(JSON.stringify(body), {
          status,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    return fetch(upstreamUrl, {
      ...opts,
      headers,
    });
  };
}

function summarizeIdeas(ideas) {
  for (const idea of ideas) {
    console.log(`  - ${idea.icon} ${idea.title} (${idea.duration}, ${idea.cost})`);
  }
}

function summarizePlan(plan) {
  console.log(`  big: ${plan.big.length}, biweekly: ${plan.biweekly.length}, small: ${plan.small.length}`);
  console.log(`  first big: ${plan.big[0]?.icon || ''} ${plan.big[0]?.title || '(none)'}`);
}

async function runModel({ provider, model, mode, scope, budget, smallCadence, dryRun }) {
  const fetchFn = createSimFetch({ provider, dryRun });
  console.log(`\n${provider}:${model}`);

  if (mode === 'ideas' || mode === 'both') {
    const result = await generateAIIdeas({
      bio: profile.bio,
      profile,
      scope,
      budget,
      provider,
      model,
      fetchFn,
    });
    if (result.error) throw new Error(`ideas failed: ${result.error}`);
    assert.equal(result.ideas.length, 3);
    console.log('ideas ok');
    summarizeIdeas(result.ideas);
  }

  if (mode === 'plan' || mode === 'both') {
    const result = await generateAIPlan({
      profile,
      budget,
      smallCadence,
      specials: [],
      provider,
      model,
      fetchFn,
    });
    if (result.error) throw new Error(`plan failed: ${result.error}`);
    await fs.promises.writeFile(path.join(__dirname, `plan_${provider}_${model}_${Date.now()}.json`), JSON.stringify(result, null, 2));
    
    assert.equal(result.plan.big.length, 3);
    assert.ok(result.plan.biweekly.length >= 3 && result.plan.biweekly.length <= 5);
    assert.ok(result.plan.small.length > 0);
    console.log('plan ok');
    summarizePlan(result.plan);
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(usage);
    return;
  }

  for (const model of options.models) {
    await runModel({ ...options, model });
  }
}

main().catch(error => {
  console.error(error?.stack || error?.message || error);
  process.exitCode = 1;
});
