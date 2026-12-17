import { db } from '../db.ts';

export interface UsageRow {
  userId?: string;
  username?: string;
  model?: string;
  messages: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  totalDurationMs: number;
}

export interface UsageSummary {
  totals: UsageRow;
  byUser: Array<UsageRow & { userId: string; username: string }>;
  byModel: Array<UsageRow & { model: string }>;
}

const numeric = (value: unknown): number => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export function getUsageSummary(): UsageSummary {
  const totalsRow = db
    .prepare(
      `SELECT
         COUNT(*) AS messages,
         COALESCE(SUM(COALESCE(json_extract(m.stats, '$.promptEvalCount'), 0)), 0) AS prompt_tokens,
         COALESCE(SUM(COALESCE(json_extract(m.stats, '$.evalCount'), 0)), 0) AS completion_tokens,
         COALESCE(SUM(COALESCE(json_extract(m.stats, '$.totalDuration'), 0)), 0) AS total_duration
       FROM messages m
       WHERE m.role = 'assistant' AND m.stats IS NOT NULL`,
    )
    .get() as Record<string, unknown>;

  const byUserRows = db
    .prepare(
      `SELECT c.user_id AS user_id, u.username AS username,
              COUNT(*) AS messages,
              COALESCE(SUM(COALESCE(json_extract(m.stats, '$.promptEvalCount'), 0)), 0) AS prompt_tokens,
              COALESCE(SUM(COALESCE(json_extract(m.stats, '$.evalCount'), 0)), 0) AS completion_tokens,
              COALESCE(SUM(COALESCE(json_extract(m.stats, '$.totalDuration'), 0)), 0) AS total_duration
         FROM messages m
         JOIN conversations c ON c.id = m.conversation_id
         JOIN users u ON u.id = c.user_id
        WHERE m.role = 'assistant' AND m.stats IS NOT NULL
        GROUP BY c.user_id, u.username
        ORDER BY completion_tokens DESC, messages DESC`,
    )
    .all() as Array<Record<string, unknown>>;

  const byModelRows = db
    .prepare(
      `SELECT COALESCE(m.model, c.model, 'desconocido') AS model,
              COUNT(*) AS messages,
              COALESCE(SUM(COALESCE(json_extract(m.stats, '$.promptEvalCount'), 0)), 0) AS prompt_tokens,
              COALESCE(SUM(COALESCE(json_extract(m.stats, '$.evalCount'), 0)), 0) AS completion_tokens,
              COALESCE(SUM(COALESCE(json_extract(m.stats, '$.totalDuration'), 0)), 0) AS total_duration
         FROM messages m
         JOIN conversations c ON c.id = m.conversation_id
        WHERE m.role = 'assistant' AND m.stats IS NOT NULL
        GROUP BY COALESCE(m.model, c.model, 'desconocido')
        ORDER BY completion_tokens DESC, messages DESC`,
    )
    .all() as Array<Record<string, unknown>>;

  const mapRow = (row: Record<string, unknown>): UsageRow => {
    const promptTokens = numeric(row.prompt_tokens);
    const completionTokens = numeric(row.completion_tokens);
    return {
      messages: numeric(row.messages),
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
      totalDurationMs: Math.round(numeric(row.total_duration) / 1_000_000),
    };
  };

  return {
    totals: mapRow(totalsRow),
    byUser: byUserRows.map((row) => ({
      ...mapRow(row),
      userId: String(row.user_id),
      username: String(row.username),
    })),
    byModel: byModelRows.map((row) => ({
      ...mapRow(row),
      model: String(row.model),
    })),
  };
}
