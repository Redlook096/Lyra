import { DEFAULT_SYSTEM_INSTRUCTION } from "./constants";

type LlmProvider = 'openai';

const OPENAI_DEFAULT_MODEL = 'gpt-4o-mini';

const PROVIDER_STORAGE_KEY = 'omni_core_llm_provider';
const OPENAI_MODEL_STORAGE_KEY = 'omni_core_openai_model';

type ChatRole = 'system' | 'user' | 'assistant';
type ChatMessage = { role: ChatRole; content: string };

const STREAMING_DISABLED_STORAGE_KEY = 'omni_core_disable_streaming';

function isStreamingDisabled(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(STREAMING_DISABLED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function disableStreamingPermanently(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STREAMING_DISABLED_STORAGE_KEY, 'true');
  } catch {
    /* ignore */
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function getStoredProvider(): LlmProvider {
  return 'openai';
}

export function setStoredProvider(provider: LlmProvider) {
  localStorage.setItem(PROVIDER_STORAGE_KEY, provider);
}

export function getStoredModel(provider: LlmProvider = getStoredProvider()): string {
  void provider;
  const stored = localStorage.getItem(OPENAI_MODEL_STORAGE_KEY);
  return stored && stored.trim() ? stored.trim() : OPENAI_DEFAULT_MODEL;
}

export function setStoredModel(model: string, provider: LlmProvider = getStoredProvider()) {
  void provider;
  localStorage.setItem(OPENAI_MODEL_STORAGE_KEY, String(model ?? '').trim());
}

export function isQuotaExhaustedError(error: unknown): boolean {
  const s = String(error ?? '');
  return (
    s.includes('429') ||
    s.includes('RESOURCE_EXHAUSTED') ||
    s.toLowerCase().includes('rate limit')
  );
}

function isAuthError(error: unknown): boolean {
  const s = String(error ?? '');
  const l = s.toLowerCase();
  return (
    s.includes('401') ||
    l.includes('invalid api key') ||
    l.includes('incorrect api key') ||
    l.includes('unauthorized') ||
    l.includes('authentication') ||
    l.includes('api key') && l.includes('invalid')
  );
}

export function isApiKeyError(error: unknown): boolean {
  const s = String(error ?? '');
  if (s.includes('Missing API key')) return true;
  if (s.includes('Missing OPENAI_API_KEY')) return true;
  return isAuthError(error);
}

function buildHttpErrorMessage(status: number, bodyText: string): string {
  const s = bodyText || '';
  try {
    const parsed = JSON.parse(s) as unknown;
    if (isRecord(parsed) && isRecord(parsed.error) && typeof parsed.error.message === 'string') {
      return `API error ${status}: ${parsed.error.message}`;
    }
    if (isRecord(parsed) && typeof parsed.message === 'string') {
      return `API error ${status}: ${parsed.message}`;
    }
  } catch {
    /* ignore */
  }
  const compact = s.length > 1200 ? `${s.slice(0, 1200)}…` : s;
  return `API error ${status}: ${compact || 'No response body'}`;
}

function getClientConfig(provider: LlmProvider): {
  provider: LlmProvider;
  model: string;
  extraBody: Record<string, unknown>;
} {
  const model = getStoredModel(provider);
  return {
    provider,
    model,
    extraBody: {},
  };
}

async function fetchWithRetry(input: RequestInfo | URL, init: RequestInit, retries: number): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (e) {
    const msg = String((e as { message?: unknown })?.message ?? e);
    const shouldRetry =
      retries > 0 &&
      (msg.toLowerCase().includes('fetch failed') ||
        msg.toLowerCase().includes('failed to fetch') ||
        msg.toLowerCase().includes('networkerror') ||
        msg.toLowerCase().includes('aborted'));
    if (!shouldRetry) throw e;
    await new Promise((r) => setTimeout(r, 250));
    return fetchWithRetry(input, init, retries - 1);
  }
}

async function chatComplete(opts: {
  provider?: LlmProvider;
  messages: ChatMessage[];
  temperature?: number;
  stream?: boolean;
  model?: string;
  maxCompletionTokens?: number;
}): Promise<string> {
  const provider = opts.provider ?? getStoredProvider();
  const cfg = getClientConfig(provider);

  const res = await fetchWithRetry(`/api/llm/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      provider,
      model: opts.model ?? cfg.model,
      messages: opts.messages,
      stream: false,
      ...cfg.extraBody,
      temperature: opts.temperature ?? 0.7,
      max_completion_tokens: opts.maxCompletionTokens ?? 2048,
    }),
  }, 1);

  const bodyText = await res.text();
  if (!res.ok) throw new Error(buildHttpErrorMessage(res.status, bodyText));

  const json = JSON.parse(bodyText) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return String(json.choices?.[0]?.message?.content ?? '');
}

async function* chatStream(opts: {
  provider?: LlmProvider;
  messages: ChatMessage[];
  temperature?: number;
  model?: string;
  maxCompletionTokens?: number;
}): AsyncGenerator<string> {
  const provider = opts.provider ?? getStoredProvider();
  const cfg = getClientConfig(provider);

  const full = await chatComplete({
    provider,
    model: opts.model ?? cfg.model,
    messages: opts.messages,
    temperature: opts.temperature ?? 0.7,
    maxCompletionTokens: opts.maxCompletionTokens ?? 4096,
    stream: false,
  });
  const CHUNK = 72;
  for (let i = 0; i < full.length; i += CHUNK) {
    yield full.slice(i, i + CHUNK);
    await new Promise((r) => setTimeout(r, 12));
  }
}

export async function generateTitle(message: string): Promise<string> {
  try {
    const content = await chatComplete({
      temperature: 0.2,
      maxCompletionTokens: 64,
      messages: [
        {
          role: 'system',
          content:
            'You generate short chat titles. Reply with 1 to 4 words maximum. No quotes, no punctuation.',
        },
        { role: 'user', content: `Message: ${message}` },
      ],
    });
    const title = content.trim().replace(/[.?!:"'`]+/g, '').trim();
    return title || 'New Chat';
  } catch {
    return "New Chat";
  }
}

export async function generateSuggestions(
  history: { id: string; title: string; messages: { role: string; content: string }[] }[],
): Promise<{ iconName: string; text: string; subtext: string; prompt: string; autoSend: boolean }[]> {
  try {
    let context = "";
    if (history && history.length > 0) {
      const mostRecentSession = history[0];
      const recentMessages = mostRecentSession.messages?.slice(-4) || [];
      const recentSessions = history.slice(0, 3);
      context = "Recent chat topics:\n" + recentSessions.map((s) => `- ${s.title}`).join("\n");
      if (recentMessages.length > 0) {
        context += "\n\nMost recent conversation context:\n";
        context += recentMessages
          .map(
            (m: { role: string; content: string }) =>
              `${m.role === 'user' ? 'User' : 'AI'}: ${m.content.substring(0, 100)}...`,
          )
          .join("\n");
      }
    }

    const prompt = `
Generate 3 advanced, highly useful AI tools/functions based on the user's recent activity.
${context ? `Context:\n${context}\n\nCreate 3 advanced analytical or generative functions tailored to this context.` : 'Create 3 generally useful advanced functions (e.g., Code Refactoring Engine, Data Anomaly Detector, Semantic Translator).'}

Each function must have:
- iconName: One of: 'Code', 'Zap', 'BarChart', 'FileText', 'Bug', 'Languages', 'Lightbulb', 'MessageSquare'
- text: Tool name
- subtext: 3-5 words
- prompt: A highly structured system command prompt (multi-step, specific formatting)
- autoSend: boolean

Return ONLY valid JSON: {"suggestions":[{...},{...},{...}]}
`.trim();

    const text = await chatComplete({
      temperature: 0.6,
      maxCompletionTokens: 900,
      messages: [{ role: 'user', content: prompt }],
    });

    const parsed = JSON.parse(text) as unknown;
    if (!isRecord(parsed)) return [];
    const suggestions = parsed.suggestions;
    if (!Array.isArray(suggestions) || suggestions.length !== 3) return [];
    const out: { iconName: string; text: string; subtext: string; prompt: string; autoSend: boolean }[] = [];
    for (const s of suggestions) {
      if (!isRecord(s)) continue;
      out.push({
        iconName: String(s.iconName ?? ''),
        text: String(s.text ?? ''),
        subtext: String(s.subtext ?? ''),
        prompt: String(s.prompt ?? ''),
        autoSend: Boolean(s.autoSend),
      });
    }
    if (out.length === 3) return out;
  } catch {
    return [];
  }
  return [];
}

export async function detectCodeIntent(message: string): Promise<boolean> {
  try {
    const text = await chatComplete({
      temperature: 0.0,
      maxCompletionTokens: 8,
      messages: [
        {
          role: 'user',
          content: `Does the following user message explicitly ask to generate, write, or create computer code, a script, a web component, or a software application? Answer ONLY "true" or "false".\n\nMessage: "${message}"`,
        },
      ],
    });
    return text.trim().toLowerCase() === 'true';
  } catch {
    return false;
  }
}

export type StreamChatImageAttachment = { mimeType: string; dataBase64: string };

export async function* streamChat(
  history: { role: 'user' | 'model'; content: string }[],
  newMessage: string,
  customPersona?: string,
  isRegeneration: boolean = false,
  creativityLevel: 'low' | 'medium' | 'high' = 'medium',
  imageAttachments?: StreamChatImageAttachment[],
): AsyncGenerator<string> {
  let finalSystemInstruction = customPersona
    ? `${DEFAULT_SYSTEM_INSTRUCTION}\n\nCURRENT PERSONA/SYSTEM OVERRIDE: ${customPersona}`
    : DEFAULT_SYSTEM_INSTRUCTION;

  if (isRegeneration) {
    finalSystemInstruction += `\n\n[INSTRUCTION]: Regenerate this response. Change the structure or angle. If the previous answer was too long, make this one concise. If it was too short, expand.`;
  }

  const isCanvasRequest = /^\s*\[Canvas:/i.test(newMessage);
  if (isCanvasRequest) {
    finalSystemInstruction += `\n\n**CRITICAL — Canvas mode (\`[Canvas: ...\`):**
- Output **one** fenced code block first (then optional one-line summary). No filler before the fence.
- **Websites & apps** (HTML, CSS, JavaScript, TypeScript, JSX, TSX): use the matching fence language. The app shows a **live browser preview** for these.
- **Python** and other non-web languages: use a \`\`\`python\`\`\` fenced block (or the correct language tag). Execution runs in the **terminal** (remote runner), **not** in a browser preview.
- Make the snippet **complete and runnable**; fix imports and syntax so it executes without errors.
- IMPORTANT (game UI): Do **not** include a mission checklist / completed-task list UI (checkboxes with step text) and do **not** include an "Instruction:" footer block. Keep the canvas UI minimal (controls only).`;
  }

  finalSystemInstruction += `\n\nCRITICAL DESIGN RULES TO AVOID AI TROPES:
1. Color palette: Pick 1 dominant color, 1 accent, 1 neutral. Use that combo everywhere. Avoid high-saturation pink + purple unless specifically requested. Use muted earth tones for cozy/vintage, black + electric cyan/magenta for cyber/tech.
2. Gradients & glow: Avoid smooth pink->purple gradients or radial glows unless dreamy/vaporwave is requested.
3. Typography: Pair a characterful heading font with a neutral readable body font. Use rounded/bubbly for cute, condensed/mono for futuristic, elegant serif for luxury.
4. Imagery & photo treatment: Use color tints, duotone, or heavy color overlays to make photos match the palette.
5. Shapes & geometry: Soft rounded corners/blobs for friendly, sharp edges/grids for technical, circular avatars/pill buttons for approachable.
6. Shadows, depth & glass: Soft colorful shadows + frosted glass for modern. Heavy flat shadows or none for minimalist/brutalist.
7. Microcopy & voice: Use consistent phrasing across buttons, errors, and tooltips. Avoid generic "Let's go!" unless casual/young.
8. UI components & affordances: Floating action buttons/big rounded CTAs for app-like. Tiny text links/thin borders for sophisticated/luxury.
9. Motion & interaction: Smooth hover glows, subtle parallax for polished. Fast snappy transitions for utilitarian.
10. Textures & filters: Grain/VHS scanlines for nostalgic/retro. Clean gradients for modern minimal.
11. Consistency & repetition: Reuse the same color tint, corner radius, and icon style. Consistency makes a vibe read as intentional.`;

  const historyForModel = history.filter((msg, index) => {
    if (index === history.length - 1 && msg.role === 'user' && msg.content === newMessage) {
      return false;
    }
    return true;
  });

  const temperatureMap: Record<typeof creativityLevel, number> = {
    low: 0.2,
    medium: 0.7,
    high: 1.1,
  };

  let userContent = newMessage;
  if (imageAttachments && imageAttachments.length > 0) {
    userContent += `\n\n[Note: ${imageAttachments.length} image attachment(s) were provided, but this model runs in text-only mode here.]`;
  }

  const messages: GroqMessage[] = [
    { role: 'system', content: finalSystemInstruction },
    ...historyForModel.map((m) => ({
      role: m.role === 'model' ? 'assistant' : 'user',
      content: m.content,
    })),
    { role: 'user', content: userContent },
  ];

  const MAX_REQ_CHARS = 1_600_000;
  while (messages.length > 2) {
    const size = JSON.stringify({ messages }).length;
    if (size <= MAX_REQ_CHARS) break;
    messages.splice(1, 1);
  }

  for await (const chunk of chatStream({
    messages,
    temperature: temperatureMap[creativityLevel],
    maxCompletionTokens: 4096,
  })) {
    yield chunk;
  }
}
