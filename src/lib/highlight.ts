import { createHighlighterCore, type HighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';

const LANGS = [
  'javascript',
  'typescript',
  'jsx',
  'tsx',
  'python',
  'shellscript',
  'json',
  'sql',
  'html',
  'css',
  'yaml',
  'toml',
  'go',
  'rust',
  'java',
  'c',
  'cpp',
  'csharp',
  'php',
  'ruby',
  'markdown',
  'diff',
  'xml',
  'dockerfile',
  'ini',
];

const ALIASES: Record<string, string> = {
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  py: 'python',
  sh: 'shellscript',
  shell: 'shellscript',
  bash: 'shellscript',
  zsh: 'shellscript',
  console: 'shellscript',
  yml: 'yaml',
  'c++': 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  'c#': 'csharp',
  golang: 'go',
  rs: 'rust',
  md: 'markdown',
  docker: 'dockerfile',
  containerfile: 'dockerfile',
  html5: 'html',
  htm: 'html',
  jsonc: 'json',
  json5: 'json',
  plaintext: 'text',
  txt: 'text',
};

let highlighterPromise: Promise<HighlighterCore> | null = null;

function getHighlighter(): Promise<HighlighterCore> {
  highlighterPromise ??= createHighlighterCore({
    themes: [import('@shikijs/themes/github-light'), import('@shikijs/themes/github-dark')],
    langs: [
      import('@shikijs/langs/javascript'),
      import('@shikijs/langs/typescript'),
      import('@shikijs/langs/jsx'),
      import('@shikijs/langs/tsx'),
      import('@shikijs/langs/python'),
      import('@shikijs/langs/shellscript'),
      import('@shikijs/langs/json'),
      import('@shikijs/langs/sql'),
      import('@shikijs/langs/html'),
      import('@shikijs/langs/css'),
      import('@shikijs/langs/yaml'),
      import('@shikijs/langs/toml'),
      import('@shikijs/langs/go'),
      import('@shikijs/langs/rust'),
      import('@shikijs/langs/java'),
      import('@shikijs/langs/c'),
      import('@shikijs/langs/cpp'),
      import('@shikijs/langs/csharp'),
      import('@shikijs/langs/php'),
      import('@shikijs/langs/ruby'),
      import('@shikijs/langs/markdown'),
      import('@shikijs/langs/diff'),
      import('@shikijs/langs/xml'),
      import('@shikijs/langs/dockerfile'),
      import('@shikijs/langs/ini'),
    ],
    engine: createJavaScriptRegexEngine(),
  });
  return highlighterPromise;
}

export function normalizeLang(raw: string | undefined | null): string {
  if (!raw) return 'text';
  const key = raw.trim().toLowerCase();
  if (key === 'text') return 'text';
  if (ALIASES[key]) return ALIASES[key];
  if (LANGS.includes(key)) return key;
  return 'text';
}

const cache = new Map<string, string>();
const MAX_CACHE = 80;

export async function highlightCode(code: string, lang: string): Promise<string> {
  const language = normalizeLang(lang);
  if (code.length > 200_000) return '';
  const key = `${language}\u0000${code}`;

  const hit = cache.get(key);
  if (hit) return hit;

  try {
    const highlighter = await getHighlighter();
    if (language !== 'text' && !highlighter.getLoadedLanguages().includes(language)) {
      return '';
    }

    const html = highlighter.codeToHtml(code, {
      lang: language,
      themes: { light: 'github-light', dark: 'github-dark' },
      defaultColor: false,
    });

    if (cache.size >= MAX_CACHE) {
      const first = cache.keys().next().value;
      if (first) cache.delete(first);
    }
    cache.set(key, html);
    return html;
  } catch {
    return '';
  }
}
