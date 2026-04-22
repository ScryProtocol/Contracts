// AI-powered idea generation using the Claude API.
//
// In the Claude.ai artifact runtime, this works out of the box — the API
// endpoint authenticates the request automatically, no key needed. In a
// standalone deployment (local Vite dev, static host), you'll need to
// proxy through a backend that adds an Authorization header. Without
// that, the fetch returns 401 and we surface a friendly error instead
// of crashing.

import { flattenProfile } from './scoring.js';

const MODEL = 'claude-sonnet-4-20250514';

// Build the prompt. We keep it tight and ask for JSON-only output.
function buildPrompt({ bio, profile, scope, budget }) {
  const { loves, likes, dislikes } = flattenProfile(profile);
  const ll = profile?.loveLanguages || [];
  const partnerName = profile?.partnerName || 'her';

  const scopeHint = scope === 'big'      ? 'big date — monthly highlight, 3-5 hours'
                  : scope === 'biweekly' ? 'biweekly date — ~2-3 hours'
                  :                        'small gesture — 5-30 minutes';

  return `You are helping someone plan thoughtful dates and gestures for their partner, ${partnerName}. Based on this bio and profile, suggest 3 fresh, specific ${scopeHint} ideas. Ground each one in details from the bio, likes, dislikes — avoid generic suggestions.

Bio:
${bio || '(none provided)'}

She loves: ${loves.join(', ') || '(none listed)'}
She likes: ${likes.join(', ') || '(none listed)'}
She dislikes: ${dislikes.join(', ') || '(none listed)'}
Love languages: ${ll.join(', ') || '(none listed)'}

Scope: ${scopeHint}
Budget: ${budget} (tight ≈ frugal, moderate ≈ normal spending, relaxed ≈ comfortable, unlimited ≈ no cap)

Return ONLY valid JSON in this exact shape, no markdown, no backticks, no preamble:
[
  {"title": "short title", "icon": "🌹", "blurb": "1-2 sentence description with a specific detail from the bio", "duration": "e.g. 3h", "cost": "e.g. $60-80", "tags": ["lowercase", "matching", "keywords"]},
  ...
]

Rules:
- 3 ideas, always
- Each idea must reference something specific from the bio or likes if possible
- Tags should match her stated loves/likes where possible, plus 1-2 from the bio
- Cost format: "$40", "$40-80", or "Free"
- Icon: single emoji, fits the idea
- Avoid anything in her dislikes list`;
}

// Strip potential ```json fences and whitespace, then JSON.parse. Returns null on failure.
function safeParseIdeas(raw) {
  if (!raw) return null;
  const cleaned = raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter(x => x && typeof x.title === 'string');
  } catch {
    return null;
  }
}

// Main entry point. Returns { ideas: [...] } or { error: '...' }.
export async function generateAIIdeas({ bio, profile, scope, budget }) {
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1000,
        messages: [{ role: 'user', content: buildPrompt({ bio, profile, scope, budget }) }],
      }),
    });

    if (!res.ok) {
      if (res.status === 401) {
        return { error: 'AI generation needs an API key in this deployment. Add one via a backend proxy to enable.' };
      }
      return { error: `AI request failed (${res.status}). Try again in a moment.` };
    }

    const data = await res.json();
    // Response shape: { content: [{ type: 'text', text: '…' }, …] }
    const text = (data.content || [])
      .filter(b => b.type === 'text')
      .map(b => b.text)
      .join('\n');

    const ideas = safeParseIdeas(text);
    if (!ideas || ideas.length === 0) {
      return { error: 'Got a response but couldn\'t parse it as ideas. Try again.' };
    }

    // Stamp each idea with an id, custom flag, and an aiGenerated marker.
    const stamped = ideas.slice(0, 3).map((i, idx) => ({
      id: `ai_${scope}_${Date.now()}_${idx}`,
      title: i.title,
      icon: i.icon || '✨',
      blurb: i.blurb || '',
      duration: i.duration || (scope === 'big' ? '3h' : scope === 'biweekly' ? '2h' : '15 min'),
      cost: i.cost || 'Varies',
      tags: Array.isArray(i.tags) ? i.tags.map(t => String(t).toLowerCase()) : [],
      custom: true,
      aiGenerated: true,
    }));

    return { ideas: stamped };
  } catch (err) {
    return { error: `Couldn't reach the AI — ${err?.message || 'network error'}.` };
  }
}
