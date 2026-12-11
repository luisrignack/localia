import { memo, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import CodeBlock from './CodeBlock.tsx';

function extractText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (node && typeof node === 'object' && 'props' in node) {
    const props = (node as { props?: { children?: ReactNode } }).props;
    return extractText(props?.children);
  }
  return '';
}

const components: Components = {
  pre: ({ children }) => <>{children}</>,

  code: ({ className, children }) => {
    const language = /language-([\w+#.-]+)/.exec(className ?? '')?.[1];
    const text = extractText(children).replace(/\n$/, '');
    const isBlock = Boolean(language) || text.includes('\n');

    if (!isBlock) return <code className="inline">{text}</code>;
    return <CodeBlock code={text} lang={language} />;
  },

  a: ({ href, children }) => {
    const safe = href && /^(https?:|mailto:)/i.test(href) ? href : null;
    if (!safe) return <span>{children}</span>;
    return (
      <a href={safe} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  },

  // Evita cargar imágenes remotas (tracking) desde las respuestas del modelo.
  img: ({ alt }) => <span className="text-muted">[imagen: {alt ?? 'sin descripción'}]</span>,
};

function MarkdownImpl({ content }: { content: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {content}
      </ReactMarkdown>
    </div>
  );
}

export default memo(MarkdownImpl);
