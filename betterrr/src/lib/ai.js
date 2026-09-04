// AI-powered planning, ported from v1 and trimmed for the web-only v2 app.
// All calls go through a backend proxy (default: statechannel.org/api) that
// adds provider auth — the browser never holds a key. Without a reachable
// proxy the fetch 401s and we surface a friendly error instead of crashing.
//
// Three entry points:
//   generateAIIdeas({ ... })   → { ideas } | { error }    one scope, 3 ideas
//   generateAIPlan({ ... })    → { plan } | { error }     whole 4-week plan
//   generateAIProfile({ ... }) → { categories, loveLanguages } | { error }

import { flattenProfile } from './scoring.js';
import { getCadence } from './cadence.js';
import { pronouns } from './pronouns.js';

const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-4-8';
const DEFAULT_OPENAI_MODEL = 'gpt-5.6-terra';
const DEFAULT_PROVIDER = 'openai';
const DEFAULT_API_BASE_URL = 'https://statechannel.org/api';
const DEFAULT_OPENAI_IDEA_TIMEOUT_MS = 60000;
const DEFAULT_OPENAI_PLAN_TIMEOUT_MS = 180000;
const ANTHROPIC_OUTPUT_TOKEN_LIMIT = 32000;
const PROVIDER_ALIASES = {
  claude: 'anthropic',
  anthropic: 'anthropic',
  openai: 'openai',
  gpt: 'openai',
};

function envValue(name) {
  const viteEnv = typeof import.meta !== 'undefined' ? import.meta.env : undefined;
  return viteEnv?.[name] || globalThis.process?.env?.[name];
}

function apiUrl(path) {
  const base = envValue('VITE_API_BASE_URL') || envValue('API_BASE_URL') || DEFAULT_API_BASE_URL;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (!base) return normalizedPath;
  const cleanBase = String(base).replace(/\/+$/, '');
  if (cleanBase.endsWith('/api') && normalizedPath.startsWith('/api/')) {
    return `${cleanBase}${normalizedPath.slice(4)}`;
  }
  return `${cleanBase}${normalizedPath}`;
}

export function normalizeAIProvider(provider) {
  const normalized = String(provider || '').trim().toLowerCase();
  return PROVIDER_ALIASES[normalized] || DEFAULT_PROVIDER;
}

export function getDefaultAIProvider() {
  return normalizeAIProvider(envValue('VITE_AI_PROVIDER') || envValue('AI_PROVIDER') || DEFAULT_PROVIDER);
}

export function getDefaultAIModel(provider = getDefaultAIProvider()) {
  return normalizeAIProvider(provider) === 'openai' ? DEFAULT_OPENAI_MODEL : DEFAULT_ANTHROPIC_MODEL;
}

function resolveAIConfig({ provider, model, maxTokens }) {
  const selectedProvider = normalizeAIProvider(provider || getDefaultAIProvider());
  const providerModelEnv = selectedProvider === 'openai'
    ? (envValue('VITE_OPENAI_MODEL') || envValue('OPENAI_MODEL'))
    : (envValue('VITE_ANTHROPIC_MODEL') || envValue('ANTHROPIC_MODEL'));
  const selectedModel = model || envValue('VITE_AI_MODEL') || envValue('AI_MODEL') || providerModelEnv || getDefaultAIModel(selectedProvider);
  const tokenOverride = selectedProvider === 'openai'
    ? (envValue('VITE_OPENAI_MAX_OUTPUT_TOKENS') || envValue('OPENAI_MAX_OUTPUT_TOKENS'))
    : (envValue('VITE_ANTHROPIC_MAX_TOKENS') || envValue('ANTHROPIC_MAX_TOKENS'));
  const requestedMaxTokens = Number(tokenOverride);
  const providerDefaultMaxTokens = selectedProvider === 'openai' && maxTokens > 12000
    ? 12000
    : maxTokens;
  const uncappedMaxTokens = Number.isFinite(requestedMaxTokens) && requestedMaxTokens > 0
    ? requestedMaxTokens
    : providerDefaultMaxTokens;
  const resolvedMaxTokens = selectedProvider === 'anthropic'
    ? Math.min(uncappedMaxTokens, ANTHROPIC_OUTPUT_TOKEN_LIMIT)
    : uncappedMaxTokens;
  const timeoutOverride = selectedProvider === 'openai'
    ? (envValue('VITE_OPENAI_GENERATE_TIMEOUT_MS') || envValue('OPENAI_GENERATE_TIMEOUT_MS'))
    : undefined;
  const requestedTimeoutMs = Number(timeoutOverride);
  const providerDefaultTimeoutMs = maxTokens > 12000
    ? DEFAULT_OPENAI_PLAN_TIMEOUT_MS
    : DEFAULT_OPENAI_IDEA_TIMEOUT_MS;
  const resolvedTimeoutMs = Number.isFinite(requestedTimeoutMs) && requestedTimeoutMs > 0
    ? requestedTimeoutMs
    : providerDefaultTimeoutMs;
  if (selectedProvider === 'openai') {
    return {
      provider: selectedProvider,
      model: selectedModel,
      url: apiUrl('/api/openai/generate-text'),
      body: {
        model: selectedModel,
        prompt: '',
        maxOutputTokens: resolvedMaxTokens,
        timeoutMs: resolvedTimeoutMs,
      },
    };
  }

  return {
    provider: selectedProvider,
    model: selectedModel,
    url: apiUrl('/api/anthropic/v1/messages'),
    body: {
      model: selectedModel,
      max_tokens: resolvedMaxTokens,
      messages: [{ role: 'user', content: '' }],
    },
  };
}

function createAIRequest({ prompt, maxTokens, provider, model, webSearch, stream, jsonOutput, specialIds }) {
  const config = resolveAIConfig({ provider, model, maxTokens });
  if (config.provider === 'openai') {
    config.body.prompt = prompt;
    if (stream) config.body.stream = true;
    if (jsonOutput) config.body.output = String(jsonOutput);
    if (Array.isArray(specialIds) && specialIds.length > 0) {
      config.body.specialIds = specialIds.map(id => String(id || '').trim()).filter(Boolean);
    }
    if (webSearch) {
      config.body.webSearch = {
        searchContextSize: webSearch.searchContextSize || 'low',
        ...(webSearch.maxUses ? { maxUses: webSearch.maxUses } : {}),
        ...(webSearch.userLocation ? { userLocation: webSearch.userLocation } : {}),
      };
    }
  } else {
    config.body.messages[0].content = prompt;
    if (webSearch) {
      const tool = { type: 'web_search_20260209', name: 'web_search', allowed_callers: ['direct'] };
      if (webSearch.maxUses) tool.max_uses = webSearch.maxUses;
      if (webSearch.userLocation) tool.user_location = webSearch.userLocation;
      config.body.tools = [tool];
    }
    if (stream) config.body.stream = true;
  }
  return config;
}

async function readAnthropicStream(res) {
  const reader = res.body?.getReader?.();
  if (!reader) throw new Error('Streaming response had no readable body.');
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let text = '';
  const textBlocks = new Set();
  let stopError = null;

  const handleEvent = (event, dataStr) => {
    let data;
    try { data = JSON.parse(dataStr); } catch { return; }
    if (event === 'content_block_start' && data?.content_block?.type === 'text') {
      textBlocks.add(data.index);
    } else if (event === 'content_block_delta' && textBlocks.has(data.index)) {
      const delta = data.delta;
      if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
        text += delta.text;
      }
    } else if (event === 'error') {
      stopError = data?.error?.message || data?.message || 'AI stream error';
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep;
    while ((sep = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      let event = 'message';
      let dataLines = [];
      for (const line of chunk.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
      }
      if (dataLines.length) handleEvent(event, dataLines.join('\n'));
    }
  }
  if (stopError) return { text, error: stopError };
  return { text };
}

async function readOpenAIEventStream(res) {
  const reader = res.body?.getReader?.();
  if (!reader) throw new Error('Streaming response had no readable body.');
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let text = '';
  let finalEvent = null;
  let streamError = null;

  const handleLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let event;
    try { event = JSON.parse(trimmed); } catch { return; }
    if (event.type === 'text-delta' && typeof event.text === 'string') {
      text += event.text;
    } else if (event.type === 'finish') {
      finalEvent = event;
      if (typeof event.text === 'string') text = event.text;
    } else if (event.type === 'error') {
      streamError = event.error || event.message || 'AI stream error';
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let lineEnd;
    while ((lineEnd = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, lineEnd);
      buffer = buffer.slice(lineEnd + 1);
      handleLine(line);
    }
  }
  buffer += decoder.decode();
  if (buffer) handleLine(buffer);
  if (streamError) return { text, error: streamError };
  return {
    text,
    provider: finalEvent?.provider || 'openai',
    model: finalEvent?.model,
    raw: finalEvent || undefined,
  };
}

async function readResponseJson(res) {
  const raw = await res.text();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return { message: raw };
  }
}

function extractOpenAIText(data) {
  if (typeof data.text === 'string') return data.text;
  if (typeof data.output_text === 'string') return data.output_text;
  return (data.output || [])
    .flatMap(item => item.content || [])
    .filter(part => part.type === 'output_text' || part.type === 'text')
    .map(part => part.text)
    .join('\n');
}

function extractAnthropicText(data) {
  return (data.content || [])
    .filter(b => b.type === 'text')
    .map(b => b.text)
    .join('\n');
}

function getAIErrorMessage(res, data, provider = getDefaultAIProvider()) {
  const rawMessage = data?.error?.message || (typeof data?.error === 'string' ? data.error : undefined) || data?.message;
  if (typeof rawMessage === 'string') {
    const message = rawMessage.trim();
    if (/credit balance|low to access|balance is too low|insufficient credits/i.test(message)) {
      const providerName = normalizeAIProvider(provider) === 'openai' ? 'OpenAI' : 'Anthropic';
      return `AI request failed due to ${providerName} billing/credit limits. Top up your ${providerName} account or use a different API key.`;
    }
    return message;
  }
  if (res.status === 401) {
    const providerName = normalizeAIProvider(provider) === 'openai' ? 'OpenAI' : 'Anthropic';
    return `AI generation needs a ${providerName} API key in this deployment. Add one via a backend proxy and set VITE_API_BASE_URL.`;
  }
  return `AI request failed (${res.status}). Try again in a moment.`;
}

async function requestAIText({ prompt, maxTokens, provider, model, webSearch, stream, jsonOutput, specialIds, fetchFn = globalThis.fetch }) {
  if (typeof fetchFn !== 'function') {
    return { error: 'AI generation needs a fetch implementation.' };
  }

  const selectedProvider = normalizeAIProvider(provider || getDefaultAIProvider());
  const useStream = !!stream;
  const request = createAIRequest({
    prompt,
    maxTokens,
    provider: selectedProvider,
    model,
    webSearch,
    stream: useStream,
    jsonOutput: selectedProvider === 'openai' ? jsonOutput : false,
    specialIds,
  });
  const res = await fetchFn(request.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request.body),
  });

  if (!res.ok) {
    const data = await readResponseJson(res);
    return { error: getAIErrorMessage(res, data, request.provider) };
  }

  if (useStream) {
    try {
      // Proxies sometimes answer a stream request with plain JSON — handle both.
      const contentType = res.headers?.get?.('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await readResponseJson(res);
        const text = request.provider === 'openai' ? extractOpenAIText(data) : extractAnthropicText(data);
        if (!text) return { error: 'AI returned no text.' };
        return { text, provider: request.provider, model: request.model, raw: data };
      }
      const { text, error, raw } = request.provider === 'openai'
        ? await readOpenAIEventStream(res)
        : await readAnthropicStream(res);
      if (error) return { error };
      if (!text) return { error: 'AI stream returned no text.' };
      return { text, provider: request.provider, model: raw?.model || request.model, raw };
    } catch (err) {
      return { error: `AI stream interrupted — ${err?.message || 'network error'}.` };
    }
  }

  const data = await readResponseJson(res);
  const text = request.provider === 'openai'
    ? extractOpenAIText(data)
    : extractAnthropicText(data);
  return { text, provider: request.provider, model: request.model, raw: data };
}

/* ── JSON extraction (tolerates preamble / code fences) ─────────────── */

function extractJsonArray(raw) {
  if (!raw) return '';
  const stripped = raw.replace(/```json\s*/gi, '').replace(/```/g, '');
  const start = stripped.indexOf('[');
  if (start < 0) return '';
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < stripped.length; i++) {
    const ch = stripped[i];
    if (escape) { escape = false; continue; }
    if (ch === '\\') { escape = true; continue; }
    if (ch === '"') { inString = !inString; continue; }
    if (inString) continue;
    if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) return stripped.slice(start, i + 1);
    }
  }
  return '';
}

function extractJsonObject(raw) {
  if (!raw) return '';
  const stripped = raw.replace(/```json\s*/gi, '').replace(/```/g, '');
  const start = stripped.indexOf('{');
  if (start < 0) return '';
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < stripped.length; i++) {
    const ch = stripped[i];
    if (escape) { escape = false; continue; }
    if (ch === '\\') { escape = true; continue; }
    if (ch === '"') { inString = !inString; continue; }
    if (inString) continue;
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return stripped.slice(start, i + 1);
    }
  }
  return '';
}

function safeParseIdeas(raw) {
  if (!raw) return null;
  const candidate = extractJsonArray(raw) || raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(candidate);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter(x => x && typeof x.title === 'string');
  } catch {
    return null;
  }
}

function safeParsePlan(raw) {
  const candidate = extractJsonObject(raw);
  if (!candidate) return null;
  try {
    const parsed = JSON.parse(candidate);
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Array.isArray(parsed.big) || !Array.isArray(parsed.biweekly) || !Array.isArray(parsed.small)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/* ── idea stamping ──────────────────────────────────────────────────── */

function sanitizeSpotUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return u.toString();
  } catch {
    return '';
  }
}

function stampIdea(scope, raw, idx) {
  const checklist = Array.isArray(raw.checklist)
    ? raw.checklist.map(x => String(x)).filter(Boolean).slice(0, 8)
    : undefined;
  const spots = Array.isArray(raw.spots)
    ? raw.spots
        .map(s => s && typeof s === 'object'
          ? {
              name: String(s.name || '').trim(),
              neighborhood: String(s.neighborhood || '').trim(),
              url: sanitizeSpotUrl(s.url),
              why: String(s.why || '').trim(),
            }
          : null)
        .filter(s => s && s.name)
        .slice(0, 3)
    : undefined;
  return {
    id: `ai_${scope}_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    title: String(raw.title || 'Untitled'),
    icon: raw.icon || '✨',
    blurb: raw.blurb || '',
    duration: raw.duration || (scope === 'big' ? '3h' : scope === 'biweekly' ? '2h' : '15 min'),
    cost: raw.cost || 'Varies',
    tags: Array.isArray(raw.tags) ? raw.tags.map(t => String(t).toLowerCase()) : [],
    ...(checklist && checklist.length > 0 ? { checklist } : {}),
    ...(spots && spots.length > 0 ? { spots } : {}),
    custom: true,
    aiGenerated: true,
  };
}

/* ── prompt builders ────────────────────────────────────────────────── */

function profileBlock(profile) {
  const { loves, likes, dislikes } = flattenProfile(profile);
  const ll = profile?.loveLanguages || [];
  const p = pronouns(profile);
  return `Bio:
${profile?.bio || '(none provided)'}

${p.subjCap} loves: ${loves.join(', ') || '(none listed)'}
${p.subjCap} likes: ${likes.join(', ') || '(none listed)'}
${p.subjCap} dislikes: ${dislikes.join(', ') || '(none listed)'}
Love languages: ${ll.join(', ') || '(none listed)'}`;
}

function buildIdeasPrompt({ profile, scope, budget, wish, city }) {
  const p = pronouns(profile);
  const partnerName = profile?.partnerName || p.obj;

  const scopeHint = scope === 'big'      ? 'big date — monthly highlight, 3-5 hours'
                  : scope === 'biweekly' ? 'biweekly date — ~2-3 hours'
                  :                        'small gesture — 5-30 minutes';

  const wishLine = wish && wish.trim()
    ? `User's wish for THIS date (lean hard into it): ${wish.trim()}`
    : '';

  const spotsRule = city
    ? `- spots: USE THE web_search TOOL to find 3 REAL, currently-operating venues in ${city} that genuinely fit this idea AND match ${p.poss} taste. Each spot: { "name": "Exact business name from search", "neighborhood": "specific neighborhood in ${city}", "url": "the venue's actual website or a high-quality listing URL from web_search results — never invent", "why": "1 short sentence why this real place fits THIS idea + ${p.poss} taste" }. Vary vibe across the 3. If the idea is stay-at-home or roaming-everywhere, return "spots": []. DO NOT fabricate venue names or URLs.`
    : `- spots: ONLY when the idea naturally happens at an outside venue, return up to 3 venue archetypes — name a TYPE of place (e.g. "natural-wine bar with patio"). Each spot: { "name": "Type of place", "neighborhood": "vibe/area cue", "url": "", "why": "1 short sentence why it fits" }. Otherwise "spots": [].`;

  return `You are helping someone plan thoughtful dates and gestures for their ${p.partner}, ${partnerName}. Based on this bio and profile, suggest 3 fresh, specific ${scopeHint} ideas. Ground each one in details from the bio, likes, dislikes — avoid generic suggestions.

${profileBlock(profile)}

Scope: ${scopeHint}
City: ${city || '(not set — suggest venue archetypes instead of named places)'}
Budget: ${budget} (tight ≈ frugal, moderate ≈ normal spending, relaxed ≈ comfortable, unlimited ≈ no cap)
${wishLine}

Return ONLY valid JSON in this exact shape, no markdown, no backticks, no preamble:
[
  {
    "title": "short title",
    "icon": "🌹",
    "blurb": "1-2 sentence description with a specific detail from the bio",
    "duration": "e.g. 3h",
    "cost": "e.g. $60-80",
    "tags": ["lowercase", "matching", "keywords"],
    "checklist": ["Book X", "Pick up Y", "Set the mood"],
    "spots": [{"name": "...", "neighborhood": "...", "url": "https://...", "why": "..."}]
  }
]

Rules:
- 3 ideas, always
- IMPORTANT: Be super creative with the ideas, supercreative mode on! Ideas do not need to be directly related to the stated loves/likes but should still feel personalized and thoughtful based on the profile. Avoid generic, widely-known date ideas — aim for super unique, memorable ones that would surprise and delight.
- Checklist (big/biweekly only): 3-6 short, concrete prep items specific to THIS idea — booking, shopping, timing, atmosphere, gifts. No filler like "confirm with ${p.obj}".
- Each idea must reference something specific from the bio or likes if possible
${wish && wish.trim() ? `- Honor the user's wish above first; the bio shapes HOW, not WHAT` : ''}
- Tags should match ${p.poss} stated loves/likes where possible, plus 1-2 from the bio
- Cost format: "$40", "$40-80", or "Free"
- Icon: single emoji, fits the idea
- Avoid anything in ${p.poss} dislikes list
${spotsRule}
- Dont use '—' in the text
- After any web_search calls, your FINAL message must be the JSON array only — no commentary, no markdown fences.`;
}

function buildPlanPrompt({ profile, budget, smallCadence, specials }) {
  const p = pronouns(profile);
  const partnerName = profile?.partnerName || p.obj;
  const cadence = getCadence(smallCadence);
  const smallCount = cadence.perWeek * 4;
  const city = (profile?.city || '').trim();
  const specialBlock = specials.length === 0 ? '(none)' : specials.map(s =>
    `- "${s.id}" (${s.kind}, in ${s.daysUntil} days)`
  ).join('\n');

  const spotsRule = city
    ? `- spots (big/biweekly/special, ONLY when the idea naturally happens at an outside venue — skip for stay-at-home or roaming-everywhere ideas by setting "spots": []): USE THE web_search TOOL to find 3 REAL, currently-operating venues in ${city} that genuinely fit this idea AND match ${p.poss} taste. Search queries should combine the idea + ${city} + a relevant detail (e.g. "best natural wine bars Williamsburg Brooklyn"). Each spot: { "name": "Exact business name from search", "neighborhood": "specific neighborhood in ${city}", "url": "the venue's actual website or a high-quality listing URL (Yelp, Eater, official site) taken from web_search results — never invent", "why": "1 short sentence why this real place fits THIS idea + ${p.poss} taste" }. Vary vibe across the 3 (cozy / lively / hidden-gem). If web_search can't surface 3 strong fits, return fewer rather than invent — DO NOT fabricate venue names or URLs.`
    : `- spots (big/biweekly/special, ONLY when the idea happens at an outside venue — skip stay-at-home ideas with "spots": []): 3 venue archetypes the user can search for locally — name a TYPE of place (e.g. "natural-wine bar with patio", "indie bookstore café"). Each spot: { "name": "Type of place", "neighborhood": "vibe/area cue", "why": "1 short sentence why it fits THIS idea + ${p.poss} taste" }. Vary vibe across the 3. Omit url (set to "").`;

  return `You are planning a thoughtful 4-week stretch of dates and gestures for ${partnerName}. Author every idea fresh, grounded in details from the bio and likes — avoid generic suggestions and avoid anything in ${p.poss} dislikes.

${profileBlock(profile)}

City: ${city || '(not set — suggest venue archetypes instead of named places)'}
Budget: ${budget} (tight ≈ frugal, moderate ≈ normal, relaxed ≈ comfortable, unlimited ≈ no cap)
Small-gesture cadence: ${cadence.label} (${cadence.perWeek}/week → need ${smallCount} small ideas)
Upcoming specials in the window:
${specialBlock}
- IMPORTANT: Make 3 date options for big, 5 for biweekly. For any special events, make 3 options each.
Return ONLY valid JSON in this exact shape — no markdown, no backticks, no preamble:
{
  "big": [{"title": "...", "icon": "🌹", "blurb": "...", "duration": "3h", "cost": "$120", "tags": ["lowercase"], "checklist": ["Book X", "Pick up Y", "Set the mood"], "spots": [{"name": "...", "neighborhood": "...", "url": "https://...", "why": "..."}]}],
  "biweekly": [{"title": "...", "icon": "💖", "blurb": "...", "duration": "2h", "cost": "$60-80", "tags": ["lowercase"], "checklist": ["Book X"], "spots": []}],
  "small": [{"title": "descriptive title", "icon": "🌹", "blurb": "1-2 sentence description with a specific detail from the bio", "duration": "10 min", "cost": "Free", "tags": ["lowercase", "matching", "keywords"]}],
  "specials": { ${specials.map(s => `"${s.id}": [{"title": "...", "icon": "💝", "blurb": "...", "duration": "3h", "cost": "$80-120", "tags": ["lowercase"], "checklist": ["Book X"], "spots": []}]`).join(', ') || ''} }
}
- IMPORTANT: Be super creative with the ideas, supercreative mode on! Ideas do not need to be directly related to the stated loves/likes but should still feel personalized and thoughtful based on the profile. Avoid generic, widely-known date ideas — aim for super unique, memorable ones that would surprise and delight.
- IMPORTANT: Make the ideas feel distinct from each other — not just variations on the same theme. Make each date focus on only ONE specific idea or like, not combinations that end up feeling muddled. If the profile mentions a love of cooking and a love of jazz, don't suggest "dinner and a jazz show" for every idea — lean into cooking for one idea, jazz for another. NOT this-and-that, just THIS, celebrated in a unique way.
- small: 1-10 min gestures (note, coffee, flower, playlist, foot rub) — vary the modes
- specials: tailor to ${partnerName}'s ${specials.map(s => s.kind).join(' / ') || 'special'} — bigger gestures, longer prep
- Checklist (big/biweekly/special only): 4-6 short, concrete prep items specific to THIS idea — booking, shopping, timing, atmosphere, gifts. No filler like "confirm with ${p.obj}". Specials get 5-6 items (more prep), biweekly gets 3-4.
${spotsRule}
- Each idea must reference a specific detail from ${p.poss} bio or likes when possible
- Tags should match ${p.poss} loves/likes
- Cost format: "$40", "$40-80", or "Free"
- Icon: single emoji
- Avoid anything in ${p.poss} dislikes
- Dont use '—' in the text
- After any web_search calls, your FINAL message must be the JSON object only — no commentary, no "Here's the plan", no markdown fences.`;
}

function buildPlanRepairPrompt(raw) {
  return `Convert this AI planner response into one valid JSON object for the app. Preserve the original ideas, venue names, URLs, checklists, and wording when possible. Fill any missing string fields with "" and any missing arrays with [].

Required shape:
{
  "big": [{"title": "", "icon": "", "blurb": "", "duration": "", "cost": "", "tags": [], "checklist": [], "spots": [{"name": "", "neighborhood": "", "url": "", "why": ""}]}],
  "biweekly": [{"title": "", "icon": "", "blurb": "", "duration": "", "cost": "", "tags": [], "checklist": [], "spots": []}],
  "small": [{"title": "", "icon": "", "blurb": "", "duration": "", "cost": "", "tags": []}],
  "specials": {}
}

Rules:
- Return JSON only.
- Keep exactly the top-level keys shown above.
- Keep big and biweekly as date ideas with checklist and spots arrays.
- Keep small as quick gestures without checklist or spots.
- specials is an object whose values are arrays of date ideas with checklist and spots.

Raw response:
${raw || '(empty)'}`;
}

async function repairOpenAIPlanJson({ raw, model, specialIds, fetchFn }) {
  const { text, error } = await requestAIText({
    prompt: buildPlanRepairPrompt(raw),
    maxTokens: 16000,
    provider: 'openai',
    model,
    stream: true,
    jsonOutput: 'plan',
    specialIds,
    fetchFn,
  });
  if (error) return { error };
  return { parsed: safeParsePlan(text) };
}

/* ── public API ─────────────────────────────────────────────────────── */

// 3 ideas for one scope. Returns { ideas } or { error }.
export async function generateAIIdeas({ profile, scope, budget, wish, provider, model, fetchFn }) {
  try {
    const selectedProvider = normalizeAIProvider(provider || getDefaultAIProvider());
    const city = String(profile?.city || '').trim();
    const useWebSearch = !!city;
    const webSearch = useWebSearch
      ? (selectedProvider === 'openai'
          ? { maxUses: 3, searchContextSize: 'low' }
          : { maxUses: 4 })
      : undefined;
    const { text, error } = await requestAIText({
      prompt: buildIdeasPrompt({ profile, scope, budget, wish, city }),
      maxTokens: useWebSearch ? 6000 : 1500,
      provider: selectedProvider,
      model,
      webSearch,
      stream: true,
      jsonOutput: selectedProvider === 'openai' && !useWebSearch ? 'ideas' : false,
      fetchFn,
    });
    if (error) return { error };

    const ideas = safeParseIdeas(text);
    if (!ideas || ideas.length === 0) {
      return { error: 'Got a response but couldn\'t parse it as ideas. Try again.' };
    }
    return { ideas: ideas.map((raw, idx) => stampIdea(scope, raw, idx)) };
  } catch (err) {
    return { error: `Couldn't reach the AI — ${err?.message || 'network error'}.` };
  }
}

// Whole-month plan: one call authors every idea the next 4 weeks need.
// Returns { plan } or { error }. Plan shape:
//   { big: [3], biweekly: [≤5], small: [N], specials: { [eventId]: [≤3] } }
export async function generateAIPlan({ profile, budget, smallCadence, specials = [], provider, model, fetchFn }) {
  try {
    const cadence = getCadence(smallCadence);
    const smallCount = cadence.perWeek * 4;
    const city = String(profile?.city || '').trim();
    const selectedProvider = normalizeAIProvider(provider || getDefaultAIProvider());
    const useWebSearch = !!city;
    const webSearch = selectedProvider === 'openai'
      ? { maxUses: 4, searchContextSize: 'low' }
      : { maxUses: 8 };
    const { text, error } = await requestAIText({
      prompt: buildPlanPrompt({ profile, budget, smallCadence, specials }),
      maxTokens: 50000,
      provider: selectedProvider,
      model,
      webSearch: useWebSearch ? webSearch : undefined,
      stream: true,
      jsonOutput: selectedProvider === 'openai' && !useWebSearch ? 'plan' : false,
      specialIds: specials.map(s => s.id),
      fetchFn,
    });
    if (error) return { error };

    let parsed = safeParsePlan(text);
    if (!parsed && selectedProvider === 'openai' && useWebSearch) {
      const repaired = await repairOpenAIPlanJson({ raw: text, model, specialIds: specials.map(s => s.id), fetchFn });
      if (repaired.error) return { error: repaired.error };
      parsed = repaired.parsed;
    }
    if (!parsed) return { error: 'Got a response but couldn\'t parse it as a plan. Try again.' };

    const plan = {
      big: parsed.big.slice(0, 3).map((r, i) => stampIdea('big', r, i)),
      biweekly: parsed.biweekly.slice(0, 5).map((r, i) => stampIdea('biweekly', r, i)),
      small: parsed.small.slice(0, smallCount).map((r, i) => stampIdea('small', r, i)),
      specials: {},
    };
    if (parsed.specials && typeof parsed.specials === 'object') {
      for (const evtId of Object.keys(parsed.specials)) {
        const arr = parsed.specials[evtId];
        if (Array.isArray(arr)) {
          plan.specials[evtId] = arr.slice(0, 3).map((r, i) => stampIdea('special', r, i));
        }
      }
    }
    return { plan };
  } catch (err) {
    return { error: `Couldn't reach the AI — ${err?.message || 'network error'}.` };
  }
}

/* ── onboarding profile generator ───────────────────────────────────── */
// Reads a freeform bio + minimal context and infers the structured profile
// fields the planner needs (per-category loves/likes/dislikes + love
// languages).

const PROFILE_CATEGORIES = ['Food', 'Activities', 'Gaming', 'Anime', 'Movies', 'Music', 'Places', 'Gifts', 'Vibes'];
const PROFILE_LOVE_LANGUAGES = ['Acts of service', 'Quality time', 'Physical touch', 'Words of affirmation', 'Gifts'];

function countProfileSelections(categories) {
  const { loves, likes, dislikes } = flattenProfile({ categories });
  return loves.length + likes.length + dislikes.length;
}

function formatProfileSelections(categories) {
  const { loves, likes, dislikes } = flattenProfile({ categories });
  return `${loves.length ? `Loves: ${loves.join(', ')}` : 'Loves: (none listed)'}
${likes.length ? `Likes: ${likes.join(', ')}` : 'Likes: (none listed)'}
${dislikes.length ? `Dislikes: ${dislikes.join(', ')}` : 'Dislikes: (none listed)'}`;
}

function buildProfilePrompt({ bio, partnerKind, partnerName, categories }) {
  const p = pronouns({ partnerKind });
  const name = partnerName || p.objCap;
  return `You're filling in a relationship profile for ${name} (${p.partner}) so a date-planner app can match ideas. Read the bio and selected likes, then infer ${p.poss} preferences across these categories: ${PROFILE_CATEGORIES.join(', ')}.

Bio:
${bio || '(none provided)'}

Selected preferences already entered by the user:
${formatProfileSelections(categories)}

For each category, list a few short tags grouped as loves (strong yes), likes (positive), and dislikes (avoid). Treat the selected preferences as high-confidence signals and do not contradict them. Tags should be 1-3 words, lowercase-ish, broad enough to match many ideas (e.g. "coffee", "indie bookstores", "horror movies"). If the bio and selected preferences don't suggest anything for a category, return empty arrays for that category. Don't invent dislikes that aren't hinted at.

Also pick 1-2 love languages from this exact list: ${PROFILE_LOVE_LANGUAGES.join(', ')}. Use the bio and selected preferences to choose; if unclear, pick one safe default like "Quality time".

Return ONLY valid JSON in this exact shape — no markdown, no backticks, no preamble:
{
  "categories": {
    ${PROFILE_CATEGORIES.map(c => `"${c}": {"loves": [], "likes": [], "dislikes": []}`).join(',\n    ')}
  },
  "loveLanguages": ["Quality time"]
}`;
}

function safeParseProfile(raw) {
  const candidate = extractJsonObject(raw);
  if (!candidate) return null;
  try {
    const parsed = JSON.parse(candidate);
    if (!parsed || typeof parsed !== 'object') return null;
    if (!parsed.categories || typeof parsed.categories !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

function normalizeTagList(arr) {
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const s = String(item || '').trim();
    if (!s) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

export async function generateAIProfile({ bio, partnerKind, partnerName, categories, provider, model, fetchFn }) {
  if ((!bio || !bio.trim()) && countProfileSelections(categories) === 0) {
    return { error: "Add a short bio or a few likes first — that's what the AI reads." };
  }
  try {
    const { text, error } = await requestAIText({
      prompt: buildProfilePrompt({ bio, partnerKind, partnerName, categories }),
      maxTokens: 4000,
      provider,
      model,
      jsonOutput: normalizeAIProvider(provider || getDefaultAIProvider()) === 'openai' ? 'profile' : false,
      fetchFn,
    });
    if (error) return { error };

    const parsed = safeParseProfile(text);
    if (!parsed) return { error: "Got a response but couldn't parse it as a profile. Try again." };

    const normalizedCategories = {};
    for (const cat of PROFILE_CATEGORIES) {
      const c = parsed.categories[cat] || {};
      const loves = normalizeTagList(c.loves);
      const likes = normalizeTagList(c.likes).filter(x => !loves.includes(x));
      const dislikes = normalizeTagList(c.dislikes).filter(x => !loves.includes(x) && !likes.includes(x));
      normalizedCategories[cat] = { loves, likes, dislikes };
    }

    const llRaw = Array.isArray(parsed.loveLanguages) ? parsed.loveLanguages : [];
    const loveLanguages = llRaw
      .map(x => PROFILE_LOVE_LANGUAGES.find(ll => ll.toLowerCase() === String(x).trim().toLowerCase()))
      .filter(Boolean)
      .slice(0, 2);

    return { categories: normalizedCategories, loveLanguages };
  } catch (err) {
    return { error: `Couldn't reach the AI — ${err?.message || 'network error'}.` };
  }
}
