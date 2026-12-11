import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { highlightCode, normalizeLang } from '../lib/highlight.ts';
import { copyText } from '../lib/utils.ts';
import { useToast } from '../lib/toast.tsx';

const LABELS: Record<string, string> = {
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  jsx: 'JSX',
  tsx: 'TSX',
  python: 'Python',
  bash: 'Bash',
  json: 'JSON',
  sql: 'SQL',
  html: 'HTML',
  css: 'CSS',
  yaml: 'YAML',
  toml: 'TOML',
  go: 'Go',
  rust: 'Rust',
  java: 'Java',
  c: 'C',
  cpp: 'C++',
  csharp: 'C#',
  php: 'PHP',
  ruby: 'Ruby',
  markdown: 'Markdown',
  diff: 'Diff',
  xml: 'XML',
  dockerfile: 'Dockerfile',
  ini: 'INI',
  text: 'Texto',
};

export default function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const language = normalizeLang(lang);
  const [html, setHtml] = useState('');
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  const { push } = useToast();

  useEffect(() => {
    let cancelled = false;

    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      void highlightCode(code, language).then((output) => {
        if (!cancelled) setHtml(output);
      });
    }, 80);

    return () => {
      cancelled = true;
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [code, language]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const onCopy = async () => {
    const ok = await copyText(code);
    if (ok) setCopied(true);
    else push('No se pudo copiar el código', 'error');
  };

  return (
    <div className="code-block">
      <div className="code-head">
        <span className="code-lang">{LABELS[language] ?? language}</span>
        <button type="button" className="code-copy" onClick={onCopy} aria-label="Copiar código">
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? 'Copiado' : 'Copiar'}
        </button>
      </div>
      <div className="code-body">
        {html ? (
          <div dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <pre>
            <code>{code}</code>
          </pre>
        )}
      </div>
    </div>
  );
}
