export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** i;
  return `${value.toFixed(value >= 100 || i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatDuration(ns: number | null | undefined): string {
  if (!ns || ns <= 0) return '';
  const ms = ns / 1e6;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

export function tokensPerSecond(
  stats: { evalCount?: number | null; evalDuration?: number | null } | null,
): string {
  if (!stats?.evalCount || !stats.evalDuration) return '';
  const seconds = stats.evalDuration / 1e9;
  if (seconds <= 0) return '';
  return `${(stats.evalCount / seconds).toFixed(1)} tok/s`;
}

export function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Agrupa conversaciones como ChatGPT: Hoy, Ayer, Últimos 7 días, Últimos 30 días, Más antiguas. */
export function groupByDate<T extends { updatedAt: string; pinned: boolean }>(
  conversations: T[],
): Array<{ label: string; items: T[] }> {
  const today = startOfDay(new Date());
  const day = 86_400_000;
  const groups = new Map<string, T[]>();

  for (const conversation of conversations) {
    let label: string;
    if (conversation.pinned) label = 'Fijadas';
    else {
      const diff = Math.floor((today - startOfDay(new Date(conversation.updatedAt))) / day);
      if (diff <= 0) label = 'Hoy';
      else if (diff === 1) label = 'Ayer';
      else if (diff < 7) label = 'Últimos 7 días';
      else if (diff < 30) label = 'Últimos 30 días';
      else label = 'Más antiguas';
    }

    const list = groups.get(label) ?? [];
    list.push(conversation);
    groups.set(label, list);
  }

  const order = ['Fijadas', 'Hoy', 'Ayer', 'Últimos 7 días', 'Últimos 30 días', 'Más antiguas'];
  return order
    .filter((label) => groups.has(label))
    .map((label) => ({ label, items: groups.get(label)! }));
}

export function conversationLabel(conversation: { title: string; preview?: string }): string {
  if (conversation.title.trim()) return conversation.title;
  if (conversation.preview?.trim()) {
    const text = conversation.preview.replace(/\s+/g, ' ').trim();
    return text.length > 48 ? `${text.slice(0, 48)}…` : text;
  }
  return 'Nueva conversación';
}

export function downloadUrl(url: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
}
