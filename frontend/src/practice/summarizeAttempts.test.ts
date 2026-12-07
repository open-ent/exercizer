import { describe, expect, it } from 'vitest';

import { resultsTotals, summarizeAttempts } from './results';

const attempt = (id: number, subject_id: number, score: number, created: string, duration_seconds?: number | null) => ({
  id,
  subject_id,
  title: `Sujet ${subject_id}`,
  score,
  max_score: 10,
  created,
  duration_seconds,
  time_limit_seconds: subject_id === 1 ? 240 : null,
});

describe('summarizeAttempts', () => {
  const rows = summarizeAttempts([
    attempt(5, 1, 10, '2026-12-07T10:05', 45),
    attempt(4, 2, 7, '2026-12-07T10:04', 120),
    attempt(3, 1, 10, '2026-12-07T10:03', 30),
    attempt(2, 1, 9, '2026-12-07T10:02', 12),
    attempt(1, 1, 6, '2026-12-07T10:01', null),
  ]);

  it('un exercice par ligne, le plus récent en tête, avec tous ses essais', () => {
    expect(rows.map((r) => [r.subject_id, r.tries, r.last])).toEqual([
      [1, 4, '2026-12-07T10:05'],
      [2, 1, '2026-12-07T10:04'],
    ]);
    expect(rows[0].attempts.map((a) => a.id)).toEqual([5, 3, 2, 1]);
    expect(rows[0].timeLimit).toBe(240);
    expect(rows[1].timeLimit).toBeNull();
  });

  it('le record de temps se prend parmi les essais au meilleur score', () => {
    // 12 s pour 9/10 ne bat pas 30 s pour 10/10.
    expect(rows[0].best.id).toBe(3);
    expect(rows[0].bestTime).toBe(30);
  });

  it('sans temps mesuré, pas de record', () => {
    const [row] = summarizeAttempts([attempt(1, 3, 5, '2026-12-07T09:00', null)]);
    expect(row.bestTime).toBeNull();
    expect(row.best.id).toBe(1);
  });

  it('les totaux', () => {
    expect(resultsTotals(rows)).toEqual({ exercises: 2, attempts: 5, perfect: 1 });
  });
});

describe('formatRank', () => {
  it('écrit le rang en français', async () => {
    const { formatRank } = await import('./results');
    expect(formatRank(1)).toBe('1er');
    expect(formatRank(2)).toBe('2e');
    expect(formatRank(11)).toBe('11e');
  });
});
