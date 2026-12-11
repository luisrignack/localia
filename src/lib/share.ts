const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function buildShareMailto({ title, url }: { title: string; url: string }): string {
  const subject = `Conversación compartida: ${title}`;

  // Texto plano: lo usan los clientes que no entienden `html-body`.
  const body = [
    'Hola,',
    '',
    `Te comparto esta conversación de IA Local de ETECSA: «${title}».`,
    '',
    url,
    '',
    'El enlace es público y de solo lectura.',
  ].join('\r\n');

  // Thunderbird reconoce `html-body` y lo inserta como HTML en el compositor,
  // de modo que el enlace es un hipervínculo real y se abre en el navegador.
  const html = [
    '<p>Hola,</p>',
    `<p>Te comparto esta conversación de IA Local de ETECSA: <strong>«${escapeHtml(title)}»</strong>.</p>`,
    `<p><a href="${escapeHtml(url)}">Abrir la conversación en el navegador</a></p>`,
    `<p>Enlace directo:<br><a href="${escapeHtml(url)}">${escapeHtml(url)}</a></p>`,
    '<p>El enlace es público y de solo lectura.</p>',
  ].join('');

  return (
    'mailto:?subject=' +
    encodeURIComponent(subject) +
    '&body=' +
    encodeURIComponent(body) +
    '&html-body=' +
    encodeURIComponent(html)
  );
}
