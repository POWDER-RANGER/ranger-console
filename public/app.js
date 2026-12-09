import { api, runTask } from './engine.js';
import {isTaskSubmitKey} from './workbench-tools.js';

const $ = (id) => document.getElementById(id);
const modes = {
  analyze: { title: 'Analyze', prompt: 'Analyze the attached sources. Identify the main findings, cite source filenames for key claims, and flag gaps or contradictions.' },
  plan: { title: 'Plan', prompt: 'Create a concrete plan for [goal]. Include ordered steps, dependencies, tradeoffs, and a way to verify completion.' },
  draft: { title: 'Draft', prompt: 'Draft [deliverable] for [audience]. Use the attached source material as evidence and preserve any stated constraints.' },
  extract: { title: 'Extract', prompt: 'Extract [fields] from the attached material. Return a JSON object with a records array. Use null for missing values.' },
};
const historyKey = 'qwen-workbench.runs.v1';
const modelKey = 'qwen-workbench.model.v1';
// Model preferences come from the server's config (GET /api/ui-config). These values are
// only the fallback used when that endpoint is unavailable.
let fastModel = 'qwen3:4b-instruct-2507-q4_K_M';
let preferredModels = ['hf.co/hauhaucs/qwen3.5-9b-uncensored-hauhaucs-aggressive:q4_k_m'];
let modelLabels = {
  [fastModel]: 'Qwen 4B (Fast, local)',
  'orca-qwen27b-8k:latest': 'Orca Qwen 27B · 8K',
  'orca-qwen27b:latest': 'Orca Qwen 27B · 16K',
  'orca-qwen27b-128k:latest': 'Orca Qwen 27B · 128K',
};
const uiConfigReady = fetch('/api/ui-config', { signal: AbortSignal.timeout(3000) })
  .then((r) => (r.ok ? r.json() : null))
  .then((c) => {
    const m = c?.models;
    if (!m || typeof m.default !== 'string' || !Array.isArray(m.preferred) || !m.labels || typeof m.labels !== 'object') return;
    fastModel = m.default;
    preferredModels = m.preferred.filter((x) => typeof x === 'string');
    modelLabels = Object.fromEntries(Object.entries(m.labels).filter(([, v]) => typeof v === 'string'));
  })
  .catch(() => {});
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
const labelFor = (name) => Object.entries(modelLabels).find(([key]) => sameName(key, name))?.[1];
const toolLabels = { list_sources: 'Listed sources', read_source: 'Read source', search_sources: 'Searched sources', read_workbench_skill:'Selected skill', get_windows_health:'Read Windows health', get_vm_status:'Read VM status', list_local_models:'Listed local models' };
const textLimit = 2 * 1024 * 1024;
const imageLimit = 4 * 1024 * 1024;
let models = [];
let details = null;
let detailsRequest = 0;
let detailsBusy = false;
let online = false;
let polling = false;
let mode = '';
let tab = 'output';
let sources = [];
let attaching = false;
let nextSource = 1;
let active = null;
let result = null;
let toastTimer;
let scheduledPaint = false;

function readLocal(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function storeLocal(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
let recent = readLocal(historyKey, []);
if (!Array.isArray(recent)) recent = [];

function node(tag, content, className) {
  const element = document.createElement(tag);
  if (content) element.textContent = content;
  if (className) element.className = className;
  return element;
}
function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4600);
}
function setConnection(state, label) {
  $('connection').dataset.state = state;
  $('connection-label').textContent = label;
}
function supports(capability) {
  return details?.capabilities?.includes(capability) || false;
}
function tokenLabel(count) {
  if (!count) return '';
  return count % 1024 === 0 ? count / 1024 + 'K' : count.toLocaleString();
}
function updateRunControls() {
  const running = Boolean(active);
  $('run-button').disabled = running || attaching || detailsBusy || !online || !$('model').value || !$('prompt').value.trim();
  $('model').disabled = running || !online || !models.length;
  $('add-files').disabled = running || attaching;
  $('new-task').disabled = running || attaching;
  $('run-button').hidden = running;
  $('stop-button').hidden = !running;
  $('open-controls').disabled = running;
  $('prompt').readOnly = running;
  document.querySelectorAll('.workflow, .source-chip button, .history-item').forEach((button) => {
    button.disabled = running || attaching;
  });
  $('use-output').disabled = running || attaching;
  $('schema-field').hidden = $('format').value !== 'schema';
  const selectedContext = $('context').value === 'default' ? details?.defaultContext : Number($('context').value);
  const labels = [];
  if (selectedContext) labels.push(tokenLabel(selectedContext) + ' context');
  const formatLabels = { json: 'JSON', schema: 'JSON schema' };
  if (formatLabels[$('format').value]) labels.push(formatLabels[$('format').value]);
  else labels.push('Text / Markdown');
  $('run-options').textContent = labels.join(' · ');
}

function updateModelCard() {
  $('model-summary').hidden = !details;
  $('controls-model').textContent = labelFor($('model').value) || $('model').value;
  const oldThinking = $('thinking').value;
  const configuredThinking = details?.thinking?.values;
  const choices = [['default', 'Use model default']];
  if (Array.isArray(configuredThinking)) {
    for (const choice of configuredThinking) {
      const value = String(choice);
      const label = value === 'true' ? 'On' : value === 'false' ? 'Off' : value;
      choices.push(['value:' + value, label]);
    }
  } else if (supports('thinking')) {
    choices.push(['value:false', 'Off'], ['value:true', 'On']);
  }
  $('thinking').replaceChildren(...choices.map(([value, label]) => new Option(label, value)));
  const preferredThinking = oldThinking === 'false' || oldThinking === 'true' ? 'value:' + oldThinking : oldThinking;
  $('thinking').value = choices.some(([value]) => value === preferredThinking)
    ? preferredThinking : choices.some(([value]) => value === 'value:false') ? 'value:false' : 'default';
  $('thinking').disabled = choices.length === 1;
  $('thinking-hint').textContent = choices.length === 1 ? 'The selected model exposes no thinking controls.' : 'The result has a separate Thinking view.';

  const contextChoices = [...$('context').options];
  for (const option of contextChoices) {
    option.disabled = option.value !== 'default' && Boolean(details?.maxContext) && Number(option.value) > details.maxContext;
  }
  if ($('context').selectedOptions[0]?.disabled) $('context').value = 'default';
  const isHeavyModel = /^orca-qwen27b(?:-|:)/.test($('model').value);
  const contextNote = isHeavyModel
    ? 'This 27B model can use system RAM. Try a smaller model for quick tasks.'
    : 'Larger windows use more memory.';
  $('context-hint').textContent = details?.defaultContext
    ? 'Model default is ' + tokenLabel(details.defaultContext) + '. ' + contextNote
    : contextNote;
  if (details) {
    $('context-summary').textContent = details.defaultContext ? tokenLabel(details.defaultContext) + ' default context' : 'Installed model';
    const labels = [['thinking', 'Thinking'], ['vision', 'Vision'], ['tools', 'Automatic tools']]
      .filter(([key]) => supports(key)).map(([, label]) => label);
    $('capability-summary').textContent = labels.join(' · ') || 'Text generation';
  }
  updateRunControls();
}

async function loadModel() {
  const ticket = ++detailsRequest;
  const name = $('model').value;
  details = null;
  detailsBusy = Boolean(name);
  updateRunControls();
  if (!name) {
    updateModelCard();
    return;
  }
  try {
    const metadata = await api('/api/show', { model: name });
    if (ticket !== detailsRequest) return;
    const parameters = typeof metadata.parameters === 'string' ? metadata.parameters : '';
    details = {
      ...metadata,
      defaultContext: Number(parameters.match(/(?:^|\n)num_ctx[ \t]+(\d+)/)?.[1]) || null,
      maxContext: Number(metadata.model_info?.[metadata.model_info?.['general.architecture'] + '.context_length']) || null,
    };
  } catch (error) {
    if (ticket === detailsRequest) toast('Model details unavailable. ' + error.message);
  } finally {
    if (ticket === detailsRequest) {
      detailsBusy = false;
      updateModelCard();
    }
  }
}



function chooseInstalledModel(installed, remembered, sizes) {
  if (installed.includes(remembered)) return remembered;
  const chat = installed.filter(name => !/(?:^|[/:_-])(?:embed(?:ding)?|rerank(?:er)?|whisper|tts|bge|snowflake-arctic-embed)(?:$|[/:_-])/i.test(name));
  const ranked = [...chat].sort((a, b) =>
    (sizes.get(a) ?? Infinity) - (sizes.get(b) ?? Infinity) || a.localeCompare(b));
  for (const wanted of preferredModels) {
    const match = chat.find((name) => sameName(name, wanted));
    if (match) return match;
  }
  return (chat.includes(fastModel) ? fastModel : '') || ranked[0] || '';
}

function displayModelName(name) {
  return labelFor(name) || name;
}

async function refreshModels() {
  if (polling || active) return;
  polling = true;
  try {
    await uiConfigReady;
    const response = await api('/api/tags');
    if (active) return;
    models = (response.models || []).map((model) => model.name).filter(Boolean).sort((a, b) => {
      const preferred = Object.keys(modelLabels);
      return (preferred.includes(a) ? preferred.indexOf(a) : 99) - (preferred.includes(b) ? preferred.indexOf(b) : 99) || a.localeCompare(b);
    });
    const old = $('model').value;
    const remembered = readLocal(modelKey, '');
    const sizes = new Map((response.models || []).filter((m) => Number.isFinite(m.size) && m.size > 0).map((m) => [m.name, m.size]));
    const selected = chooseInstalledModel(models, remembered, sizes);
    if ([...$('model').options].map((option) => option.value).join('\n') !== models.join('\n')) {
      $('model').replaceChildren(...models.map((name) => new Option(displayModelName(name), name)));
    }
    if (!models.length) $('model').replaceChildren(new Option('No installed models', ''));
    else $('model').value = selected;
    online = true;
    setConnection('online', selected ? 'Ollama online' : 'Ollama online · no models');
    if (old !== $('model').value || !details) await loadModel();
  } catch {
    online = false;
    setConnection('offline', 'Ollama offline');
  } finally {
    polling = false;
    if (!online && !models.length) $('model').replaceChildren(new Option('Waiting for Ollama…', ''));
    updateRunControls();
  }
}

function selectMode(next) {
  const previous = modes[mode]?.prompt;
  mode = next;
  document.querySelectorAll('.workflow').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.mode === mode)));
  $('mode-label').textContent = modes[mode]?.title || 'Custom task';
  if (!$('prompt').value.trim() || $('prompt').value === previous) $('prompt').value = modes[mode]?.prompt || '';
  $('format').value = mode === 'extract' ? 'json' : 'text';
  $('prompt').focus();
  updateRunControls();
}

function renderSources() {
  $('file-empty').hidden = sources.length > 0;
  $('file-list').replaceChildren(...sources.map((source) => {
    const item = node('div', '', 'source-chip');
    if (source.url) {
      const thumb = node('img');
      thumb.src = source.url;
      thumb.alt = '';
      item.append(thumb);
    }
    const name = node('span', source.name);
    name.title = source.name;
    const remove = node('button', '×');
    remove.type = 'button';
    remove.setAttribute('aria-label', 'Remove ' + source.name);
    remove.addEventListener('click', () => {
      if (source.url) URL.revokeObjectURL(source.url);
      sources = sources.filter((current) => current.id !== source.id);
      renderSources();
    });
    item.append(name, remove);
    return item;
  }));
  updateRunControls();
}

function imageToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('Could not read the image.'));
    reader.readAsDataURL(file);
  });
}

async function attachFiles(files) {
  if (active || attaching) return;
  attaching = true;
  updateRunControls();
  const messages = [];
  try {
    for (const file of files) {
      try {
        if (sources.length >= 12) throw new Error('A task can have up to 12 sources.');
        if (file.size === 0) throw new Error('The file is empty.');
        const id = 'source-' + nextSource++;
        const imageType = /^image\/(jpeg|png|webp|gif)$/i.test(file.type);
        if (imageType) {
          if (file.size > imageLimit || sources.filter((source) => source.kind === 'image').length >= 2) {
            throw new Error('Attach at most two images, up to 4 MiB each.');
          }
          const base64 = await imageToBase64(file);
          sources.push({ kind: 'image', id, name: file.name, base64, url: URL.createObjectURL(file), size: file.size });
        } else {
          const bytesUsed = sources.reduce((sum, source) => sum + (source.kind === 'text' ? source.size : 0), 0);
          if (bytesUsed + file.size > textLimit) throw new Error('The combined text source limit is 2 MiB.');
          const bytes = new Uint8Array(await file.arrayBuffer());
          const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le'
            : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
          let content;
          try {
            content = new TextDecoder(encoding, { fatal: true }).decode(bytes);
          } catch {
            throw new Error('Use UTF-8 or UTF-16 text, or a PNG, JPEG, WebP, or GIF image.');
          }
          if (content.includes('\0') || content.startsWith('%PDF-')) {
            throw new Error('Use plain text or export the document to text first.');
          }
          sources.push({ kind: 'text', id, name: file.name, content, size: file.size });
        }
      } catch (error) {
        messages.push(file.name + ' — ' + error.message);
      }
    }
  } finally {
    attaching = false;
    $('source-notice').textContent = messages.join(' ');
    $('source-notice').hidden = !messages.length;
    renderSources();
  }
}

const fence = String.fromCharCode(96).repeat(3);
const inlineCode = new RegExp(String.fromCharCode(96) + '([^' + String.fromCharCode(96) + ']+)' + String.fromCharCode(96), 'g');
function inlineFormatting(container, value) {
  const tokens = new RegExp(inlineCode.source + '|\\*\\*([^*]+)\\*\\*', 'g');
  let offset = 0;
  for (const match of value.matchAll(tokens)) {
    container.append(value.slice(offset, match.index), node(match[1] ? 'code' : 'strong', match[1] || match[2]));
    offset = match.index + match[0].length;
  }
  container.append(value.slice(offset));
}

function renderMarkdown(container, value) {
  const lines = value.split(/\r?\n/);
  let list = null;
  let paragraph = null;
  let code = null;
  for (const line of lines) {
    if (line.trimStart().startsWith(fence)) {
      if (code) {
        container.append(node('pre', code.join('\n')));
        code = null;
      } else code = [];
      list = paragraph = null;
      continue;
    }
    if (code) { code.push(line); continue; }
    const heading = line.match(/^#{1,6}\s+(.+)/);
    const bullet = line.match(/^\s*([-+*]|\d+[.)])\s+(.+)/);
    if (heading) {
      const title = node(line.startsWith('###') ? 'h4' : 'h3');
      inlineFormatting(title, heading[1]);
      container.append(title);
      list = paragraph = null;
    } else if (bullet) {
      const tag = /^\d/.test(bullet[1]) ? 'OL' : 'UL';
      if (list?.tagName !== tag) {
        list = node(tag.toLowerCase());
        if (tag === 'OL') list.start = parseInt(bullet[1], 10);
        container.append(list);
      }
      const item = node('li');
      inlineFormatting(item, bullet[2]);
      list.append(item);
      paragraph = null;
    } else if (!line.trim()) {
      list = paragraph = null;
    } else {
      if (!paragraph) {
        paragraph = node('p');
        container.append(paragraph);
      } else paragraph.append(' ');
      inlineFormatting(paragraph, line);
      list = null;
    }
  }
  if (code) container.append(node('pre', code.join('\n')));
}

function renderHistory() {
  $('history-empty').hidden = recent.length > 0;
  $('clear-history').hidden = recent.length === 0;
  $('history-list').replaceChildren(...recent.map((run) => {
    const button = node('button', '', 'history-item');
    button.type = 'button';
    button.setAttribute('aria-current', String(result?.id === run.id));
    const title = run.prompt.trim().split('\n')[0];
    button.title = title;
    button.append(node('span', title), node('small', (modes[run.mode]?.title || 'Custom task') + ' · ' + new Date(run.time).toLocaleDateString()));
    button.addEventListener('click', () => {
      result = { ...run, historical: true };
      setTab('output');
      renderHistory();
    });
    return button;
  }));
  updateRunControls();
}

function setTab(next) {
  tab = next;
  document.querySelectorAll('.tabs button').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.tab === tab)));
  $('result-viewport').scrollTop = 0;
  renderResult();
}

function renderResult() {
  const status = $('result-status');
  const body = $('result-content');
  const viewport = $('result-viewport');
  const shouldScroll = active && viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 28;
  status.dataset.state = result?.state || '';
  status.textContent = result?.label || 'Ready';
  $('result-actions').hidden = !result?.answer || Boolean(active);
  const totals = result?.totals;
  const rate = totals?.duration ? (totals.tokens / (totals.duration / 1e9)).toFixed(1) + ' tok/s' : '';
  $('result-metrics').textContent = totals ? [totals.tokens + ' generated tokens', rate].filter(Boolean).join(' · ') : '';
  const value = tab === 'output' ? result?.answer : tab === 'reasoning' ? result?.thinking : result?.activity?.join('\n\n');
  const notice = tab === 'output' ? result?.error : '';
  let heading = '';
  let description = '';
  if (!value && !notice) {
    if (tab === 'output') {
      heading = active ? 'Waiting for output' : result ? 'No output' : 'Your result appears here';
      description = active ? 'The first run can take time while Ollama loads the model.' : result ? 'Check Activity for the run details.' : 'Run a task to see the model’s response.';
    } else if (tab === 'reasoning') {
      heading = 'No thinking output';
      description = result?.historical ? 'Saved runs keep the output and activity.' : 'Enable thinking in Model controls to request a separate trace.';
    } else {
      heading = 'No activity yet';
      description = 'Model requests, source tool calls, and run details appear here.';
    }
  }
  $('result-empty').hidden = !heading;
  body.hidden = Boolean(heading);
  if (heading) {
    $('result-empty').querySelector('strong').textContent = heading;
    $('result-empty').querySelector('p').textContent = description;
    body.replaceChildren();
    return;
  }
  body.replaceChildren();
  body.classList.toggle('raw', Boolean(active) || tab !== 'output');
  if (active || tab !== 'output') body.textContent = value || '';
  else if (result?.json) body.append(node('pre', value));
  else if (value) renderMarkdown(body, value);
  if (notice) body.append(node('p', notice, 'notice'));
  if (shouldScroll) viewport.scrollTop = viewport.scrollHeight;
}

function queueResult() {
  if (scheduledPaint) return;
  scheduledPaint = true;
  requestAnimationFrame(() => {
    scheduledPaint = false;
    renderResult();
  });
}

function readConfig() {
  const maxTokens = Number($('max-tokens').value);
  const temperature = Number($('temperature').value);
  if (!$('max-tokens').value || !Number.isInteger(maxTokens) || maxTokens < 64 || maxTokens > 8192) {
    throw new Error('Set max generated tokens to a whole number between 64 and 8192.');
  }
  if (!$('temperature').value || !Number.isFinite(temperature) || temperature < 0 || temperature > 2) {
    throw new Error('Set temperature between 0 and 2.');
  }
  const choice = $('format').value;
  let format = choice === 'json' ? 'json' : null;
  if (choice === 'schema') {
    try {
      format = JSON.parse($('schema').value);
      if (!format || typeof format !== 'object' || Array.isArray(format)) throw new Error();
    } catch {
      throw new Error('Enter a valid JSON schema object in Model controls.');
    }
  }
  if (sources.some((source) => source.kind === 'image') && !supports('vision')) {
    throw new Error('Select a vision-capable model to run with images, or remove the image attachments.');
  }
  const contextOverride = $('context').value === 'default' ? undefined : Number($('context').value);
  const thinkingChoice = $('thinking').value;
  const thinkingValue = thinkingChoice.startsWith('value:') ? thinkingChoice.slice(6) : undefined;
  const thinking = thinkingValue === 'true' ? true : thinkingValue === 'false' ? false : thinkingValue;
  return {
    model: $('model').value, prompt: $('prompt').value.trim(), instructions: $('system').value.trim(),
    format, context: contextOverride || details?.defaultContext, contextOverride,
    maxTokens, temperature, thinking, keepAlive: $('keep-alive').value,
    sources: [...sources], useTools: $('source-access').value === 'auto' && supports('tools'), autoTools: supports('tools'),
  };
}

async function startRun() {
  if ($('run-button').disabled || active) return;
  let config;
  try { config = readConfig(); } catch (error) { toast(error.message); return; }
  const controller = new AbortController();
  active = controller;
  result = {
    id: crypto.randomUUID(), time: Date.now(), model: config.model, prompt: config.prompt, mode,
    state: 'running', label: 'Starting', answer: '', thinking: '', activity: ['Model · ' + config.model], error: '',
    json: Boolean(config.format),
  };
  setTab('output');
  renderHistory();
  const mobile = matchMedia('(max-width: 870px)').matches;
  if (mobile) $('results').scrollIntoView({ block: 'start' });
  try {
    const { answer, totals } = await runTask(config, (event) => {
      if (event.kind === 'round') {
        result.label = event.turn ? 'Continuing' : 'Waiting for model';
        if (event.turn > 0) {
          result.answer = '';
          result.thinking += result.thinking ? '\n\n' : '';
        }
      } else if (event.kind === 'delta') {
        result.label = event.part.content ? 'Generating' : 'Thinking';
        result.answer += event.part.content || '';
        result.thinking += event.part.thinking || '';
      } else if (event.kind === 'tool') {
        const source = config.sources.find((item) => item.id === event.args.source);
        const detail = [source?.name, event.args.query, event.args.skill].filter(Boolean).map((value) => String(value).slice(0, 160)).join(' · ');
        result.activity.push((toolLabels[event.name] || 'Tool call') + (detail ? ' · ' + detail : '') + (event.error ? '\n' + event.error : ''));
        result.label = 'Using a tool';
      }
      queueResult();
    }, controller.signal);
    result.answer = answer;
    result.totals = totals;
    result.activity.push('Ollama · ' + totals.rounds + (totals.rounds === 1 ? ' request' : ' requests') + ' · ' + totals.promptTokens + ' input tokens in the largest request');
    result.state = 'done';
    result.label = totals.reason === 'length' ? 'Token limit reached' : 'Complete';
    if (result.json && result.answer) {
      try { result.answer = JSON.stringify(JSON.parse(result.answer), null, 2); } catch {
        result.json = false;
        result.label = 'Incomplete JSON';
        result.error = 'Ollama did not return valid JSON. Raise the token limit or revise the task and rerun.';
      }
    }
    if (!answer.trim()) {
      result.error = 'The model produced no final answer. Try increasing the token limit or turning off thinking.';
      result.label = 'No final answer';
    } else {
      const saved = { ...result, thinking: '', activity: result.activity.slice(0, 12) };
      recent = [saved, ...recent].slice(0, 20);
      if (!storeLocal(historyKey, recent)) toast('This browser could not save the run to local history.');
    }
  } catch (error) {
    const interrupted = controller.signal.aborted;
    result.state = interrupted ? 'stopped' : 'error';
    result.label = interrupted ? 'Stopped' : 'Run failed';
    result.error = interrupted ? '' : error.message;
    result.activity.push(interrupted ? 'Run stopped by user.' : 'Error · ' + error.message);
  } finally {
    active = null;
    renderHistory();
    renderResult();
  }
}

function resetTask() {
  $('prompt').value = '';
  $('source-notice').hidden = true;
  for (const source of sources) if (source.url) URL.revokeObjectURL(source.url);
  sources = [];
  nextSource = 1;
  result = null;
  selectMode('');
  renderSources();
  renderHistory();
  setTab('output');
}

function exportOutput() {
  if (!result?.answer) return;
  const extension = result.json ? 'json' : 'md';
  const url = URL.createObjectURL(new Blob([result.answer], {
    type: result.json ? 'application/json' : 'text/markdown;charset=utf-8',
  }));
  const link = node('a');
  link.href = url;
  link.download = 'ranger-' + (result.mode || 'result') + '.' + extension;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('new-task').addEventListener('click', resetTask);
$('clear-history').addEventListener('click', () => {
  if (!confirm('Clear the runs saved in this browser?')) return;
  try { localStorage.removeItem(historyKey); } catch { toast('This browser could not clear the saved history.'); return; }
  recent = [];
  renderHistory();
});
$('open-controls').addEventListener('click', () => $('controls').showModal());
$('low-memory-preset').addEventListener('click', () => {
  const fourK = [...$('context').options].find(option => option.value === '4096');
  if (fourK && !fourK.disabled) $('context').value = '4096';
  $('max-tokens').value = '1024';
  $('keep-alive').value = '0';
  updateRunControls();
});
for (const id of ['close-controls', 'done-controls']) {
  $(id).addEventListener('click', () => $('controls').close());
}
$('model').addEventListener('change', () => {
  storeLocal(modelKey, $('model').value);
  $('context').value = 'default';
  loadModel();
});
$('workflows').addEventListener('click', (event) => {
  const button = event.target.closest('[data-mode]');
  if (button && !active) selectMode(button.dataset.mode === mode ? '' : button.dataset.mode);
});
$('add-files').addEventListener('click', () => $('file-input').click());
$('file-input').addEventListener('change', async (event) => {
  const picked = [...event.target.files];
  event.target.value = '';
  await attachFiles(picked);
});
const dropArea = $('drop-area');
for (const name of ['dragenter', 'dragover']) {
  dropArea.addEventListener(name, (event) => {
    event.preventDefault();
    if (!active) dropArea.classList.add('is-dragging');
  });
}
dropArea.addEventListener('dragleave', (event) => {
  if (!dropArea.contains(event.relatedTarget)) dropArea.classList.remove('is-dragging');
});
dropArea.addEventListener('drop', (event) => {
  event.preventDefault();
  dropArea.classList.remove('is-dragging');
  attachFiles([...event.dataTransfer.files]);
});
for (const id of ['context', 'format', 'thinking']) $(id).addEventListener('change', updateRunControls);
const quickIntents=Object.freeze({
  diagnose:'Help me diagnose this problem. Separate observations from assumptions and suggest the next reversible check. Problem: ',
  evidence:'Review the evidence I’ve provided. Identify key findings, cite sources, and flag gaps. Focus: ',
  plan:'Plan my next steps. Prioritize the highest-impact actions and give a way to verify each one. Goal: ',
  draft:'Draft a concise report from the facts I provide. Use clear findings and next steps. Audience and purpose: '
});
$('quick-intents').addEventListener('click',event=>{
  const button=event.target.closest('[data-intent]');
  if(!event.isTrusted||!button||active||!Object.hasOwn(quickIntents,button.dataset.intent))return;
  const box=$('prompt');
  if(box.value.trim())toast('Your current draft was kept. Edit it here or start a new task.');
  else { box.value=quickIntents[button.dataset.intent];box.dispatchEvent(new Event('input',{bubbles:true})); }
  box.focus();box.setSelectionRange(box.value.length,box.value.length);
});
$('prompt').addEventListener('keydown',event=>{
  if(!isTaskSubmitKey(event))return;
  event.preventDefault();
  if(!$('run-button').disabled&&!$('controls').open&&!active)$('task-form').requestSubmit();
});
$('prompt').addEventListener('input', updateRunControls);
$('task-form').addEventListener('submit', (event) => { event.preventDefault(); startRun(); });
document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !$('controls').open) {
    event.preventDefault();
    startRun();
  }
});
$('stop-button').addEventListener('click', () => active?.abort());
document.querySelectorAll('.tabs button').forEach((button) => button.addEventListener('click', () => setTab(button.dataset.tab)));
$('use-output').addEventListener('click', () => {
  if (!result?.answer) return;
  const name = 'ranger-result-' + result.id.slice(0, 6) + (result.json ? '.json' : '.md');
  attachFiles([new File([result.answer], name, { type: 'text/plain' })]);
  $('prompt').focus();
});
$('copy-output').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(result.answer);
    toast('Output copied.');
  } catch {
    toast('Clipboard access is unavailable. Use Export to save the output.');
  }
});
$('export-output').addEventListener('click', exportOutput);
renderHistory();
updateRunControls();
refreshModels();
setInterval(refreshModels, 12000);
