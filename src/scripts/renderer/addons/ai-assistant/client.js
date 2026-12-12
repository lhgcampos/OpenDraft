import { isNativeApp } from '../../services/platform.js';
import { t } from '../../i18n/index.js';


export const DEFAULT_OLLAMA_URL = 'http://localhost:11434';
export const DEFAULT_UNSLOTH_URL = 'http://localhost:8080/v1';
export const DEFAULT_OPENAI_URL = 'http://localhost:1234/v1';

export function normalizeBaseUrl(raw) {
  return raw.trim().replace(/\/+$/, '');
}

function endpoint(settings) {
  const base = normalizeBaseUrl(settings.baseUrl);
  return settings.provider === 'ollama'
    ? `${base}/api/chat`
    : `${base}/chat/completions`;
}

export function isLocalHost(raw) {
  try {
    const host = new URL(raw).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return true;
  }
}

export function describeNetworkError(settings, err) {
  const base = normalizeBaseUrl(settings.baseUrl);
  const message = err instanceof Error ? err.message : String(err);
  if (/failed to fetch|networkerror|load failed/i.test(message)) {
    if (isNativeApp() && !isLocalHost(base)) {
      return t('addons:assistant.error.unreachableDesktop', { base });
    }
    return t('addons:assistant.error.unreachable', { base });
  }
  return t('addons:assistant.error.model', { message });
}

async function readError(response) {
  let body = '';
  try {
    body = (await response.text()).slice(0, 400);
  } catch {
    // The status alone still says something useful.
  }
  return `HTTP ${response.status}${body ? `: ${body}` : ''}`;
}

/** A readable error; 401/403 get the one instruction that fixes them. */
async function httpError(response) {
  if (response.status === 401 || response.status === 403) {
    return new Error(t('addons:assistant.error.apiKeyRequired'));
  }
  return new Error(await readError(response));
}

function asRecord(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value
    : {};
}

function parseArguments(value) {
  if (typeof value === 'string') {
    try {
      return asRecord(JSON.parse(value));
    } catch {
      return {};
    }
  }
  return asRecord(value);
}

/** Normalize an Ollama tool_calls list. Exported for tests. */
export function ollamaToolCalls(raw) {
  if (!Array.isArray(raw)) return [];
  const calls = [];
  for (const entry of raw) {
    const fn = asRecord(asRecord(entry).function);
    const name = typeof fn.name === 'string' ? fn.name : '';
    if (!name) continue;
    calls.push({ name, args: parseArguments(fn.arguments) });
  }
  return calls;
}

/** Normalize an OpenAI-compatible tool_calls list. Exported for tests. */
export function openaiToolCalls(raw) {
  return ollamaToolCalls(raw);
}

async function callOllama(
  settings,
  messages,
  tools,
) {
  const body = {
    model: settings.model,
    messages,
    stream: false,
    options: { temperature: 0.3, num_predict: 1200 },
  };
  if (tools.length > 0) body.tools = tools;
  let response = await fetch(endpoint(settings), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  // A model without tool support answers 400/404 to `tools`; retry without
  // them, and the system prompt's JSON fallback takes over.
  if (!response.ok && tools.length > 0 && (response.status === 400 || response.status === 404)) {
    delete body.tools;
    response = await fetch(endpoint(settings), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }
  if (!response.ok) throw await httpError(response);
  const data = asRecord(await response.json());
  const message = asRecord(data.message);
  const content = typeof message.content === 'string' ? message.content : '';
  const toolCalls = ollamaToolCalls(message.tool_calls);
  return {
    content,
    toolCalls,
    assistantMessage: {
      role: 'assistant',
      content,
      ...(message.tool_calls ? { tool_calls: message.tool_calls } : {}),
    },
  };
}

async function callOpenAICompatible(
  settings,
  messages,
  tools,
) {
  const headers = { 'Content-Type': 'application/json' };
  if (settings.apiKey.trim()) headers.Authorization = `Bearer ${settings.apiKey.trim()}`;
  const body = {
    model: settings.model,
    messages: messages.map(({ role, content }) => ({ role, content })),
    // Low temperature: in this mode the reply is a JSON action, not prose.
    temperature: 0.1,
    max_tokens: 1200,
    stream: false,
  };
  if (tools.length > 0) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }
  let response = await fetch(endpoint(settings), {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  // Unsloth Studio and some other local servers reject native tools; retry
  // without them, and the system prompt's JSON fallback takes over.
  if (!response.ok && tools.length > 0 && (response.status === 400 || response.status === 404)) {
    delete body.tools;
    delete body.tool_choice;
    response = await fetch(endpoint(settings), {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
  }
  if (!response.ok) throw await httpError(response);
  const data = asRecord(await response.json());
  const choices = Array.isArray(data.choices) ? data.choices : [];
  const message = asRecord(asRecord(choices[0]).message);
  const content = typeof message.content === 'string'
    ? message.content
    : Array.isArray(message.content)
      ? message.content.map((part) => asRecord(part).text).filter((t) => typeof t === 'string').join('')
      : '';
  return {
    content,
    toolCalls: openaiToolCalls(message.tool_calls),
    assistantMessage: { role: 'assistant', content },
  };
}

/** Send the conversation and return the model's reply, normalized. */
export async function callModel(
  settings,
  messages,
  tools = [],
) {
  if (!normalizeBaseUrl(settings.baseUrl)) throw new Error('Configure the local server URL.');
  if (!settings.model.trim()) throw new Error('Configure the model name.');
  try {
    return settings.provider === 'ollama'
      ? await callOllama(settings, messages, tools)
      : await callOpenAICompatible(settings, messages, tools);
  } catch (err) {
    if (err instanceof Error && /^HTTP /.test(err.message)) throw err;
    throw new Error(describeNetworkError(settings, err));
  }
}

/** Models the configured server offers, for the panel's model picker. */
export async function listModels(settings) {
  const base = normalizeBaseUrl(settings.baseUrl);
  if (!base) return [];
  const url = settings.provider === 'ollama' ? `${base}/api/tags` : `${base}/models`;
  const headers = {};
  if (settings.apiKey.trim()) headers.Authorization = `Bearer ${settings.apiKey.trim()}`;
  const response = await fetch(url, { headers });
  if (!response.ok) throw await httpError(response);
  const data = asRecord(await response.json());
  if (settings.provider === 'ollama') {
    return (Array.isArray(data.models) ? data.models : [])
      .map((m) => asRecord(m).name)
      .filter((name) => typeof name === 'string');
  }
  return (Array.isArray(data.data) ? data.data : [])
    .map((m) => asRecord(m).id)
    .filter((id) => typeof id === 'string');
}

/**
 * Read tool calls out of a JSON answer. Models that cannot call tools are asked
 * for one of:
 *
 *   {"tool":"script.insertDialogue","args":{...}}
 *   {"name":"script_insertDialogue","arguments":{...}}
 *   {"actions":[{"tool":...,"args":...}, ...]}
 *
 * Code fences are tolerated; anything that is not JSON gives no actions, so a
 * normal prose answer is shown as prose. Names are not trusted here: the panel
 * checks every action against the commands a model may run before anything is
 * staged (see modelTools.ts).
 */
export function parseJsonActions(content) {
  const text = content.replace(/```(?:json)?/gi, '').trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return [];
  let parsed;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return [];
  }

  const one = (value) => {
    const record = asRecord(value);
    const name = typeof record.tool === 'string'
      ? record.tool
      : typeof record.name === 'string'
        ? record.name
        : typeof record.command === 'string'
          ? record.command
          : '';
    if (!name) return null;
    const args = parseArguments(record.args ?? record.arguments ?? record.params ?? {});
    return { name, args };
  };

  if (Array.isArray(parsed)) {
    return parsed.map(one).filter((call) => call !== null);
  }
  const record = asRecord(parsed);
  if (Array.isArray(record.actions)) {
    return record.actions.map(one).filter((call) => call !== null);
  }
  const single = one(record);
  return single ? [single] : [];
}

/** The Ollama chat message shape needs tool_name on a tool result. */
export function toolResultMessage(name, result) {
  return { role: 'tool', content: JSON.stringify(result), tool_name: name };
}
