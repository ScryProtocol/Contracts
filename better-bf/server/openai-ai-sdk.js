import { generateText, stepCountIs } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';

const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com';
const DEFAULT_OPENAI_GENERATE_TIMEOUT_MS = 25000;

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

function emptyTextError(result) {
  const finish = result?.rawFinishReason || result?.finishReason || 'unknown';
  const toolCalls = result?.steps?.reduce((sum, step) => sum + (step.toolCalls?.length || 0), 0) || 0;
  const stepCount = result?.steps?.length || 0;
  const error = new Error(
    `OpenAI returned no text (finish reason: ${finish}, steps: ${stepCount}, tool calls: ${toolCalls}). Try again or raise VITE_OPENAI_MAX_OUTPUT_TOKENS.`
  );
  error.status = 502;
  throw error;
}

export function openAIErrorPayload(error) {
  const message = aiSdkErrorMessage(error);
  const status = Number(error?.statusCode || error?.status || error?.response?.status);
  return {
    status: Number.isFinite(status) ? status : 502,
    body: { error: message },
  };
}

export async function generateOpenAIText({ body, apiKey, baseURL, fetchFn, timeoutMs }) {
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
  const stopWhen = webSearchOptions
    ? stepCountIs(Math.min(Math.max((maxToolCalls || 8) + 1, 2), 12))
    : stepCountIs(1);

  let result;
  try {
    result = await generateText({
      model: openai(model),
      prompt,
      maxRetries: maxRetries ?? 0,
      stopWhen,
      timeout: { totalMs: requestTimeoutMs },
      ...(maxOutputTokens ? { maxOutputTokens } : {}),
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
    });
  } catch (error) {
    if (isTimeoutLike(error)) throw openAITimeoutError(requestTimeoutMs);
    throw error;
  }
  const text = (result.text || textFromContent(result.content)).trim();
  if (!text) emptyTextError(result);

  return {
    text,
    model,
    provider: 'openai',
    usage: result.usage,
    totalUsage: result.totalUsage,
    finishReason: result.finishReason,
    rawFinishReason: result.rawFinishReason,
    sources: result.sources || [],
  };
}
