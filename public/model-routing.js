// Local model routing for the Workbench model picker. Pure functions, no DOM, so the rules
// run unchanged in the browser and under `node --test`.
//
// Selection order (chooseInstalledModel):
//   1. the model the operator last selected, if it is still installed (exact name)
//   2. the first installed entry of models.preferred (case-insensitive)
//   3. models.default (case-insensitive)
//   4. the smallest installed chat model, then by name
// Embedding, reranker, speech and similar non-chat models are never picked automatically.

// Context window sent when the operator leaves Context on "Use model default" and the model's
// Modelfile sets no num_ctx. Without it Ollama sizes the KV cache for the model's native context
// (262,144 tokens for qwen3:4b-instruct-2507), which failed to load on the MSI (32 GiB request).
export const defaultFallbackContext = 8192;

// Used only when GET /api/ui-config is unavailable. Kept equal to the "models" section of
// config/default.json; test/model-routing.test.mjs fails if they drift.
export const fallbackModelSettings = Object.freeze({
  default: 'qwen3:4b-instruct-2507-q4_K_M',
  preferred: Object.freeze(['hf.co/hauhaucs/qwen3.5-9b-uncensored-hauhaucs-aggressive:q4_k_m']),
  labels: Object.freeze({
    'qwen3:4b-instruct-2507-q4_K_M': 'Qwen 4B (Fast, local)',
    'orca-qwen27b-8k:latest': 'Orca Qwen 27B · 8K',
    'orca-qwen27b:latest': 'Orca Qwen 27B · 16K',
    'orca-qwen27b-128k:latest': 'Orca Qwen 27B · 128K',
    'hf.co/hauhaucs/qwen3.5-9b-uncensored-hauhaucs-aggressive:q4_k_m': 'Qwen 9B Uncensored (local)',
  }),
  fallbackContext: defaultFallbackContext,
});

export const sameModel = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();

const nonChat = /(?:^|[/:_-])(?:embed(?:ding)?|rerank(?:er)?|whisper|tts|bge|snowflake-arctic-embed)(?:$|[/:_-])/i;
export const isChatModel = (name) => typeof name === 'string' && name.length > 0 && !nonChat.test(name);

// Accepts the `models` object from /api/ui-config. Returns null when it is malformed, so the
// caller keeps its current settings instead of adopting partial values.
export function normalizeModelSettings(models) {
  if (!models || typeof models.default !== 'string' || !Array.isArray(models.preferred) ||
      !models.labels || typeof models.labels !== 'object' || Array.isArray(models.labels)) return null;
  const fallbackContext = Number.isSafeInteger(models.fallbackContext) && models.fallbackContext > 0
    ? models.fallbackContext : defaultFallbackContext;
  return {
    default: models.default,
    preferred: models.preferred.filter((x) => typeof x === 'string'),
    labels: Object.fromEntries(Object.entries(models.labels).filter(([, v]) => typeof v === 'string')),
    fallbackContext,
  };
}

// Decides the context window for a run.
//   choice          value of the Context select: 'default' or a token count as a string/number
//   defaultContext  num_ctx from the model's /api/show parameters; null when the model sets none;
//                   undefined when /api/show has not answered (nothing is sent then, as before)
//   maxContext      the model's trained context length from /api/show model_info, or null
//   fallbackContext models.fallbackContext
// Returns { numCtx, budget, source }:
//   numCtx  value to send as options.num_ctx, or undefined to send nothing
//   budget  token budget the engine checks sources against, or undefined when unknown
//   source  'operator' (explicit choice), 'model' (Modelfile num_ctx, nothing sent),
//           'fallback' (model sets no num_ctx, fallbackContext sent), 'unknown' (no model
//           details yet, nothing sent) or 'none'
export function resolveContext({ choice, defaultContext, maxContext, fallbackContext = defaultFallbackContext } = {}) {
  const positive = (x) => Number.isSafeInteger(x) && x > 0;
  if (choice !== 'default' && choice !== undefined && choice !== null && choice !== '') {
    const n = Number(choice);
    if (positive(n)) return { numCtx: n, budget: n, source: 'operator' };
  }
  if (positive(defaultContext)) return { numCtx: undefined, budget: defaultContext, source: 'model' };
  if (defaultContext === undefined) return { numCtx: undefined, budget: undefined, source: 'unknown' };
  if (positive(fallbackContext)) {
    const n = positive(maxContext) ? Math.min(fallbackContext, maxContext) : fallbackContext;
    return { numCtx: n, budget: n, source: 'fallback' };
  }
  return { numCtx: undefined, budget: undefined, source: 'none' };
}

export function labelFor(settings, name) {
  return Object.entries(settings.labels).find(([key]) => sameModel(key, name))?.[1];
}

// Labelled models first, in label order; everything else alphabetically after them.
export function orderModels(names, settings) {
  const keys = Object.keys(settings.labels);
  const rank = (name) => { const i = keys.findIndex((key) => sameModel(key, name)); return i < 0 ? keys.length : i; };
  return [...names].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

export function chooseInstalledModel(installed, remembered, sizes, settings) {
  if (remembered && installed.includes(remembered)) return remembered;
  const chat = installed.filter(isChatModel);
  for (const wanted of settings.preferred) {
    const match = chat.find((name) => sameModel(name, wanted));
    if (match) return match;
  }
  const fallback = chat.find((name) => sameModel(name, settings.default));
  if (fallback) return fallback;
  const ranked = [...chat].sort((a, b) => (sizes.get(a) ?? Infinity) - (sizes.get(b) ?? Infinity) || a.localeCompare(b));
  return ranked[0] || '';
}
