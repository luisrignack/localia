/* Localia — interfaz mínima para Ollama
   Habla directo con la API local (CORS ya permitido para localhost). */

const OLLAMA = 'http://127.0.0.1:11434';
const $ = (id) => document.getElementById(id);

const chatEl   = $('chat');
const emptyEl  = $('empty');
const promptEl = $('prompt');
const sendBtn  = $('send');
const stopBtn  = $('stop');
const modelSel = $('model');
const metaEl   = $('modelMeta');
const statusEl = $('status');
const hintEl   = $('hint');
const newBtn   = $('newChat');

let models   = [];
let history  = [];      // [{role, content}] — sin el pensamiento
let busy     = false;
let abort    = null;
let codeSeq  = 0;
const codeStore = new Map();

/* ------------------------------------------------------------------ */
/* Modelos                                                             */
/* ------------------------------------------------------------------ */

async function loadModels() {
  try {
    const res = await fetch(`${OLLAMA}/api/tags`, { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();

    // Solo los Gemma4 que tienes instalados en local
    const found = (data.models || []).filter((m) => /^gemma4/i.test(m.name));
    const names = found.map((m) => m.name).sort().join('|');
    const changed = names !== models.map((m) => m.name).sort().join('|');

    models = found;
    setStatus(true);

    if (!models.length) {
      modelSel.innerHTML = '<option value="">— no hay modelos Gemma4 —</option>';
      metaEl.textContent = '';
      hintEl.textContent = 'No encontré modelos Gemma4. Instala uno con: ollama pull gemma4';
      return;
    }

    if (!changed && modelSel.options.length === models.length) return; // nada nuevo

    const previous = modelSel.value || localStorage.getItem('localia.model') || '';
    modelSel.innerHTML = '';
    for (const m of models) {
      const opt = document.createElement('option');
      opt.value = m.name;
      opt.textContent = m.name;
      modelSel.appendChild(opt);
    }
    if (models.some((m) => m.name === previous)) modelSel.value = previous;

    updateMeta();
    hintEl.textContent = `${models.length} modelo${models.length > 1 ? 's' : ''} Gemma4 disponible${models.length > 1 ? 's' : ''}.`;
  } catch {
    setStatus(false);
    modelSel.innerHTML = '<option value="">— Ollama no responde —</option>';
    metaEl.textContent = '';
    hintEl.textContent = 'No pude conectar con Ollama. Comprueba que esté corriendo: ollama serve';
  }
}

function updateMeta() {
  const m = models.find((x) => x.name === modelSel.value);
  if (!m) return;
  const d = m.details || {};
  const bits = [d.parameter_size, d.quantization_level].filter(Boolean);
  const ctx = d.context_length ? `ctx ${Math.round(d.context_length / 1024)}k` : '';
  metaEl.textContent = [...bits, ctx].filter(Boolean).join(' · ');
  localStorage.setItem('localia.model', m.name);
}

function setStatus(online) {
  statusEl.className = `dot ${online ? 'online' : 'offline'}`;
  statusEl.title = online ? 'Ollama conectado' : 'Ollama sin conexión';
}

/* ------------------------------------------------------------------ */
/* Envío                                                               */
/* ------------------------------------------------------------------ */

async function send() {
  const text = promptEl.value.trim();
  if (!text || busy) return;
  if (!modelSel.value) {
    hintEl.textContent = 'Selecciona un modelo Gemma4 antes de enviar.';
    return;
  }

  promptEl.value = '';
  autoGrow();
  hideEmpty();

  addUserMessage(text);
  history.push({ role: 'user', content: text });
  await ask();
}

async function ask() {
  busy = true;
  setBusyUi(true);

  const ui = addAssistantMessage();
  let content = '';
  let thinking = '';
  let stats = null;
  let stopped = false;

  abort = new AbortController();

  const handlers = {
    onThinking(v) { thinking += v; ui.renderThinking(thinking); },
    onContent(v) { content += v; ui.renderText(content); },
  };

  try {
    const base = {
      model: modelSel.value,
      messages: history.map(({ role, content }) => ({ role, content })),
      stream: true,
    };

    try {
      stats = await streamChat({ ...base, think: true }, handlers, abort.signal);
    } catch (err) {
      // Algunos modelos no soportan `think`: reintenta sin razonamiento.
      if (err.name === 'AbortError' || !/think/i.test(String(err.message))) throw err;
      content = '';
      thinking = '';
      ui.renderText('');
      ui.renderThinking('');
      stats = await streamChat({ ...base, think: false }, handlers, abort.signal);
    }
  } catch (err) {
    if (err.name === 'AbortError') {
      stopped = true;
    } else {
      ui.showError(
        String(err.message).includes('Failed to fetch')
          ? 'No pude conectar con Ollama. ¿Está corriendo en 127.0.0.1:11434?'
          : err.message
      );
    }
  } finally {
    abort = null;
    busy = false;
    setBusyUi(false);
  }

  ui.finish({ content, thinking, stats, stopped });

  if (content.trim()) history.push({ role: 'assistant', content });
}

async function streamChat(payload, { onThinking, onContent }, signal) {
  const res = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) throw new Error(`Ollama respondió ${res.status}`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let final = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;

      const chunk = JSON.parse(line);
      if (chunk.error) throw new Error(chunk.error);

      if (chunk.message?.thinking) onThinking(chunk.message.thinking);
      if (chunk.message?.content) onContent(chunk.message.content);
      if (chunk.done) final = chunk;
    }
  }

  return final;
}

/* ------------------------------------------------------------------ */
/* Pintado de mensajes                                                 */
/* ------------------------------------------------------------------ */

function hideEmpty() {
  if (emptyEl && emptyEl.isConnected) emptyEl.remove();
}

function atBottom() {
  return chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight < 90;
}

function scrollDown(force = false) {
  if (force || atBottom()) chatEl.scrollTop = chatEl.scrollHeight;
}

function addUserMessage(text) {
  const el = document.createElement('div');
  el.className = 'msg user';
  const body = document.createElement('div');
  body.className = 'body';
  body.textContent = text;
  el.appendChild(body);
  chatEl.appendChild(el);
  scrollDown(true);
}

function addAssistantMessage() {
  const msg = document.createElement('div');
  msg.className = 'msg assistant';

  const think = document.createElement('div');
  think.className = 'think';
  think.hidden = true;

  const head = document.createElement('button');
  head.className = 'think-head';
  head.type = 'button';
  head.setAttribute('aria-expanded', 'false');
  head.innerHTML = '<span class="think-sign">+</span><span>Razonamiento</span>';

  const thinkText = document.createElement('div');
  thinkText.className = 'think-text';

  think.append(head, thinkText);

  const text = document.createElement('div');
  text.className = 'text';

  const cursor = document.createElement('span');
  cursor.className = 'cursor';

  const foot = document.createElement('div');
  foot.className = 'foot';
  foot.hidden = true;

  const statsEl = document.createElement('span');
  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.textContent = 'copiar';
  foot.append(statsEl, copyBtn);

  msg.append(think, text, cursor, foot);
  chatEl.appendChild(msg);
  scrollDown(true);

  head.addEventListener('click', () => {
    think.classList.toggle('open');
    head.setAttribute('aria-expanded', String(think.classList.contains('open')));
    head.querySelector('.think-sign').textContent = think.classList.contains('open') ? '−' : '+';
  });

  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text.dataset.raw || text.textContent);
      copyBtn.textContent = 'copiado';
      setTimeout(() => (copyBtn.textContent = 'copiar'), 1200);
    } catch { /* sin permiso de portapapeles */ }
  });

  return {
    renderThinking(v) {
      think.hidden = false;
      thinkText.textContent = v;
      scrollDown();
    },
    renderText(v) {
      text.textContent = v;
      text.dataset.raw = v;
      scrollDown();
    },
    showError(message) {
      const box = document.createElement('div');
      box.className = 'error';
      box.textContent = message;
      msg.insertBefore(box, foot);
      cursor.remove();
    },
    finish({ content, thinking: th, stats, stopped }) {
      cursor.remove();
      text.innerHTML = content.trim() ? mdToHtml(content) : '';

      if (th && th.trim()) {
        think.hidden = false;
        thinkText.textContent = th;
      } else {
        think.hidden = true;
      }

      const parts = [];
      if (stopped) parts.push('detenido');
      if (stats?.eval_count) {
        const secs = (stats.eval_duration || 0) / 1e9;
        parts.push(`${stats.eval_count} tok`);
        if (secs > 0) parts.push(`${(stats.eval_count / secs).toFixed(1)} tok/s`);
      }
      if (!content.trim() && !stopped && !msg.querySelector('.error')) parts.push('sin respuesta');

      if (parts.length) {
        statsEl.textContent = parts.join(' · ');
        foot.hidden = false;
      }
      scrollDown();
    },
  };
}

/* ------------------------------------------------------------------ */
/* Markdown mínimo (seguro: se escapa antes de transformar)            */
/* ------------------------------------------------------------------ */

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function inlineMd(s) {
  return s
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
}

function codeBlock({ lang, code }) {
  const id = `c${++codeSeq}`;
  codeStore.set(id, code);
  return `<div class="code"><div class="code-top"><span>${escapeHtml(lang || 'text')}</span>` +
    `<button class="copy" type="button" data-code="${id}">copiar</button></div>` +
    `<pre><code>${code}</code></pre></div>`;
}

function mdToHtml(src) {
  src = escapeHtml(src);

  const blocks = [];
  src = src.replace(/```([^\n`]*)\n([\s\S]*?)```/g, (_, lang, code) => {
    blocks.push({ lang: lang.trim(), code: code.replace(/\n+$/, '') });
    return `\u0000${blocks.length - 1}\u0000`;
  });
  src = src.replace(/`([^`\n]+)`/g, '<code class="inline">$1</code>');

  const out = [];
  let list = null;
  let para = [];

  const flushPara = () => {
    if (para.length) {
      out.push(`<p>${inlineMd(para.join('\n'))}</p>`);
      para = [];
    }
  };
  const closeList = () => {
    if (list) {
      out.push(`</${list}>`);
      list = null;
    }
  };

  for (const raw of src.split('\n')) {
    const line = raw.replace(/\s+$/, '');

    if (/^\u0000\d+\u0000$/.test(line)) {
      flushPara(); closeList(); out.push(line); continue;
    }
    if (!line.trim()) {
      flushPara(); closeList(); continue;
    }

    let m;
    if ((m = line.match(/^(#{1,3})\s+(.*)$/))) {
      flushPara(); closeList();
      const h = m[1].length;
      out.push(`<h${h}>${inlineMd(m[2])}</h${h}>`);
      continue;
    }
    if ((m = line.match(/^&gt;\s?(.*)$/))) {
      flushPara(); closeList();
      out.push(`<blockquote>${inlineMd(m[1])}</blockquote>`);
      continue;
    }
    if ((m = line.match(/^[-*]\s+(.*)$/))) {
      flushPara();
      if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul'; }
      out.push(`<li>${inlineMd(m[1])}</li>`);
      continue;
    }
    if ((m = line.match(/^\d+[.)]\s+(.*)$/))) {
      flushPara();
      if (list !== 'ol') { closeList(); out.push('<ol>'); list = 'ol'; }
      out.push(`<li>${inlineMd(m[1])}</li>`);
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(line)) {
      flushPara(); closeList(); out.push('<hr>'); continue;
    }

    para.push(line);
  }

  flushPara();
  closeList();

  return out.join('\n').replace(/\u0000(\d+)\u0000/g, (_, i) => codeBlock(blocks[+i]));
}

/* Copiar bloques de código (delegación) */
chatEl.addEventListener('click', async (e) => {
  const btn = e.target.closest('.copy[data-code]');
  if (!btn) return;
  try {
    await navigator.clipboard.writeText(codeStore.get(btn.dataset.code) || '');
    btn.textContent = 'copiado';
    setTimeout(() => (btn.textContent = 'copiar'), 1200);
  } catch { /* ignorar */ }
});

/* ------------------------------------------------------------------ */
/* Controles                                                           */
/* ------------------------------------------------------------------ */

function setBusyUi(on) {
  busy = on;
  sendBtn.hidden = on;
  stopBtn.hidden = !on;
  sendBtn.disabled = on || !promptEl.value.trim();
  modelSel.disabled = on;
  newBtn.disabled = on;
  promptEl.placeholder = on ? 'Respondiendo…' : 'Escribe tu pregunta…  (Enter envía · Shift+Enter salto de línea)';
}

function autoGrow() {
  promptEl.style.height = 'auto';
  promptEl.style.height = `${Math.min(promptEl.scrollHeight, 190)}px`;
  sendBtn.disabled = busy || !promptEl.value.trim();
}

function stop() {
  if (abort) abort.abort();
}

promptEl.addEventListener('input', autoGrow);
promptEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    send();
  }
  if (e.key === 'Escape' && busy) stop();
});

sendBtn.addEventListener('click', send);
stopBtn.addEventListener('click', stop);
modelSel.addEventListener('change', updateMeta);

newBtn.addEventListener('click', () => {
  if (busy) return;
  history = [];
  chatEl.innerHTML = '';
  const empty = document.createElement('div');
  empty.className = 'empty';
  empty.id = 'empty';
  empty.innerHTML = '<h1>Pregunta lo que quieras</h1><p>Elige un modelo Gemma4 y escribe abajo.</p>';
  chatEl.appendChild(empty);
  promptEl.focus();
});

window.addEventListener('beforeunload', (e) => {
  if (busy) { e.preventDefault(); e.returnValue = ''; }
});

/* ------------------------------------------------------------------ */
/* Arranque                                                            */
/* ------------------------------------------------------------------ */

autoGrow();
loadModels();
setInterval(() => {
  if (!busy) loadModels();
}, 30000);
promptEl.focus();
