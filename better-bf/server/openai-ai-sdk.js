import { generateText, streamText, stepCountIs, Output } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';
import { z } from 'zod';

const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com';
const DEFAULT_OPENAI_GENERATE_TIMEOUT_MS = 25000;
const OPENAI_STREAM_HEARTBEAT_MS = 10000;
const simpleIdeaSchema = z.object({
  title: z.string(),
  icon: z.string(),
  blurb: z.string(),
  duration: z.string(),
  cost: z.string(),
  tags: z.array(z.string()),
}).strict();
const spotSchema = z.object({
  name: z.string(),
  neighborhood: z.string(),
  url: z.string(),
  why: z.string(),
}).strict();
const plannedIdeaSchema = simpleIdeaSchema.extend({
  checklist: z.array(z.string()),
  spots: z.array(spotSchema),
}).strict();
const profileCategorySchema = z.object({
  loves: z.array(z.string()),
  likes: z.array(z.string()),
  dislikes: z.array(z.string()),
}).strict();
const profileSchema = z.object({
  categories: z.object({
    Food: profileCategorySchema,
    Activities: profileCategorySchema,
    Gaming: profileCategorySchema,
    Anime: profileCategorySchema,
    Movies: profileCategorySchema,
    Music: profileCategorySchema,
    Places: profileCategorySchema,
    Gifts: profileCategorySchema,
    Vibes: profileCategorySchema,
  }).strict(),
  loveLanguages: z.array(z.string()),
}).strict();

function planSchemaFor(body) {
  const specialIds = Array.isArray(body?.specialIds)
    ? body.specialIds.map(id => String(id || '').trim()).filter(Boolean)
    : [];
  const specialsShape = Object.fromEntries(
    specialIds.map(id => [id, z.array(plannedIdeaSchema)])
  );
  return z.object({
    big: z.array(plannedIdeaSchema),
    biweekly: z.array(plannedIdeaSchema),
    small: z.array(simpleIdeaSchema),
    specials: z.object(specialsShape).strict(),
  }).strict();
}

function normalizeBaseURL(baseURL = DEFAULT_OPENAI_BASE_URL) {
  const trimmed = String(baseURL || DEFAULT_OPENAI_BASE_URL).replace(/\/+$/, '');
  return /\/v\d+$/i.test(trimmed) ? trimmed : `${trimmed}/v1`;
}

function positiveInteger(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

function nonNegativeInteger(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : undefined;
}

function openAITimeoutError(timeoutMs) {
  const error = new Error(
    `OpenAI generation timed out after ${Math.max(1, Math.ceil(timeoutMs / 1000))}s. Try again, raise OPENAI_GENERATE_TIMEOUT_MS, lower the output token cap, or disable city web search for faster planning.`
  );
  error.status = 504;
  return error;
}

function isTimeoutLike(error) {
  let current = error;
  const seen = new Set();
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const name = String(current.name || '').toLowerCase();
    const code = String(current.code || '').toLowerCase();
    const message = String(current.message || '').toLowerCase();
    if (
      name.includes('timeout') ||
      code.includes('timeout') ||
      message.includes('timeout') ||
      message.includes('timed out')
    ) {
      return true;
    }
    current = current.cause;
  }
  return false;
}

function isGPT5ReasoningModel(model) {
  const id = String(model || '').toLowerCase();
  return id.startsWith('gpt-5') && !id.startsWith('gpt-5-chat');
}

function cleanWebSearchOptions(webSearch) {
  if (!webSearch || typeof webSearch !== 'object') return undefined;
  const out = {};
  if (webSearch.searchContextSize) out.searchContextSize = webSearch.searchContextSize;
  if (webSearch.userLocation && typeof webSearch.userLocation === 'object') {
    out.userLocation = {
      type: 'approximate',
      ...webSearch.userLocation,
    };
  }
  if (webSearch.filters && typeof webSearch.filters === 'object') {
    out.filters = webSearch.filters;
  }
  if (typeof webSearch.externalWebAccess === 'boolean') {
    out.externalWebAccess = webSearch.externalWebAccess;
  }
  return out;
}

function aiSdkErrorMessage(error) {
  return error?.cause?.message || error?.message || 'OpenAI request failed.';
}

function textFromContent(content) {
  if (!Array.isArray(content)) return '';
  return content
    .filter(part => part?.type === 'text' && typeof part.text === 'string')
    .map(part => part.text)
    .join('\n');
}

function emptyTextError({ finishReason, rawFinishReason, steps }) {
  const finish = rawFinishReason || finishReason || 'unknown';
  const toolCalls = steps?.reduce((sum, step) => sum + (step.toolCalls?.length || 0), 0) || 0;
  const stepCount = steps?.length || 0;
  const error = new Error(
    `OpenAI returned no text (finish reason: ${finish}, steps: ${stepCount}, tool calls: ${toolCalls}). Try again or raise VITE_OPENAI_MAX_OUTPUT_TOKENS.`
  );
  error.status = 502;
  throw error;
}

function outputSpecFor(body, webSearchOptions) {
  if (webSearchOptions) return undefined;
  const kind = String(body?.output || body?.responseFormat || body?.response_format || '').trim().toLowerCase();
  if (kind === 'ideas') {
    return Output.array({
      element: simpleIdeaSchema,
      name: 'ideas',
      description: 'Three to five date or gesture ideas.',
    });
  }
  if (kind === 'plan') {
    return Output.object({
      schema: planSchemaFor(body),
      name: 'plan',
      description: 'A complete 4-week relationship plan.',
    });
  }
  if (kind === 'profile') {
    return Output.object({
      schema: profileSchema,
      name: 'relationship_profile',
      description: 'Structured relationship planning preferences.',
    });
  }
  if (kind === 'json') return Output.json();
  return undefined;
}

function stringifyOutput(output) {
  return output === undefined ? '' : JSON.stringify(output);
}

function createOpenAITextCall({ body, apiKey, baseURL, fetchFn, timeoutMs, abortSignal }) {
  if (!apiKey) {
    const error = new Error('Missing OpenAI API key on the server. Set OPENAI_API_KEY to enable AI planning.');
    error.status = 401;
    throw error;
  }

  const prompt = String(body?.prompt || '').trim();
  if (!prompt) {
    const error = new Error('Missing prompt for OpenAI generation.');
    error.status = 400;
    throw error;
  }

  const model = String(body?.model || 'gpt-5.4').trim();
  const maxOutputTokens = positiveInteger(body?.maxOutputTokens ?? body?.max_output_tokens);
  const maxRetries = nonNegativeInteger(body?.maxRetries ?? body?.max_retries);
  const requestTimeoutMs = positiveInteger(body?.timeoutMs ?? body?.timeout_ms)
    || positiveInteger(timeoutMs)
    || DEFAULT_OPENAI_GENERATE_TIMEOUT_MS;
  const openai = createOpenAI({
    apiKey,
    baseURL: normalizeBaseURL(baseURL),
    ...(fetchFn ? { fetch: fetchFn } : {}),
  });
  const webSearchOptions = cleanWebSearchOptions(body?.webSearch);
  const maxToolCalls = positiveInteger(body?.webSearch?.maxUses);
  const outputSpec = outputSpecFor(body, webSearchOptions);
  const stopWhen = webSearchOptions
    ? stepCountIs(Math.min(Math.max((maxToolCalls || 8) + 1, 2), 12))
    : stepCountIs(1);

  return {
    model,
    requestTimeoutMs,
    jsonOutput: !!outputSpec,
    call: {
      model: openai(model),
      prompt,
      maxRetries: maxRetries ?? 0,
      stopWhen,
      timeout: { totalMs: requestTimeoutMs },
      ...(abortSignal ? { abortSignal } : {}),
      ...(maxOutputTokens ? { maxOutputTokens } : {}),
      ...(outputSpec ? { output: outputSpec } : {}),
      ...(webSearchOptions ? {
        tools: {
          web_search: openai.tools.webSearch(webSearchOptions),
        },
      } : {}),
      providerOptions: {
        openai: {
          store: false,
          ...(maxToolCalls ? { maxToolCalls } : {}),
          ...(isGPT5ReasoningModel(model) ? {
            reasoningEffort: 'low',
            textVerbosity: 'low',
          } : {}),
        },
      },
    },
  };
}

function serializeSource(source) {
  return {
    sourceType: source.sourceType,
    id: source.id,
    title: source.title,
    url: source.url,
    providerMetadata: source.providerMetadata,
  };
}

export function openAIErrorPayload(error) {
  const message = aiSdkErrorMessage(error);
  const status = Number(error?.statusCode || error?.status || error?.response?.status);
  return {
    status: Number.isFinite(status) ? status : 502,
    body: { error: message },
  };
}

export async function generateOpenAIText({ body, apiKey, baseURL, fetchFn, timeoutMs, abortSignal }) {
  const { call, model, requestTimeoutMs, jsonOutput } = createOpenAITextCall({
    body,
    apiKey,
    baseURL,
    fetchFn,
    timeoutMs,
    abortSignal,
  });

  let result;
  try {
    result = await generateText(call);
  } catch (error) {
    if (isTimeoutLike(error)) throw openAITimeoutError(requestTimeoutMs);
    throw error;
  }
  const generatedJson = jsonOutput ? result.output : undefined;
  const text = (stringifyOutput(generatedJson) || result.text || textFromContent(result.content)).trim();
  if (!text) {
    emptyTextError({
      finishReason: result.finishReason,
      rawFinishReason: result.rawFinishReason,
      steps: result.steps,
    });
  }

  return {
    text,
    model,
    provider: 'openai',
    usage: result.usage,
    totalUsage: result.totalUsage,
    finishReason: result.finishReason,
    rawFinishReason: result.rawFinishReason,
    ...(jsonOutput ? { json: generatedJson } : {}),
    sources: result.sources || [],
  };
}

export async function streamOpenAIText({ body, apiKey, baseURL, fetchFn, timeoutMs, abortSignal, onEvent }) {
  const { call, model, requestTimeoutMs, jsonOutput } = createOpenAITextCall({
    body,
    apiKey,
    baseURL,
    fetchFn,
    timeoutMs,
    abortSignal,
  });
  const send = typeof onEvent === 'function' ? onEvent : () => {};
  let heartbeat;

  try {
    send({ type: 'start', provider: 'openai', model });
    heartbeat = setInterval(() => {
      send({ type: 'ping', at: Date.now() });
    }, OPENAI_STREAM_HEARTBEAT_MS);
    heartbeat.unref?.();

    const result = streamText(call);
    let text = '';
    let usage;
    let totalUsage;
    let finishReason;
    let rawFinishReason;
    const steps = [];
    const sources = [];

    for await (const part of result.fullStream) {
      if (part.type === 'text-delta') {
        text += part.text;
        send({ type: 'text-delta', text: part.text });
      } else if (part.type === 'source') {
        const source = serializeSource(part);
        sources.push(source);
        send({ type: 'source', source });
      } else if (part.type === 'finish-step') {
        usage = part.usage;
        finishReason = part.finishReason;
        rawFinishReason = part.rawFinishReason;
        steps.push(part);
      } else if (part.type === 'finish') {
        finishReason = part.finishReason;
        rawFinishReason = part.rawFinishReason;
        totalUsage = part.totalUsage;
      } else if (part.type === 'error') {
        throw part.error;
      }
    }

    const generatedJson = jsonOutput ? await result.output : undefined;
    text = (stringifyOutput(generatedJson) || text).trim();
    if (!text) emptyTextError({ finishReason, rawFinishReason, steps });

    const final = {
      type: 'finish',
      text,
      model,
      provider: 'openai',
      usage,
      totalUsage,
      finishReason,
      rawFinishReason,
      ...(jsonOutput ? { json: generatedJson } : {}),
      sources,
    };
    send(final);
    return final;
  } catch (error) {
    if (isTimeoutLike(error)) throw openAITimeoutError(requestTimeoutMs);
    throw error;
  } finally {
    if (heartbeat) clearInterval(heartbeat);
  }
}
