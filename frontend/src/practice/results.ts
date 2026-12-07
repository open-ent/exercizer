import type { PracticeAttempt } from './api';

/** Le meilleur résultat par exercice, dans l'ordre de la dernière tentative. */
export function bestBySubject(attempts: PracticeAttempt[]) {
  const best = new Map<number, PracticeAttempt & { tries: number }>();
  for (const attempt of attempts) {
    const seen = best.get(attempt.subject_id);
    if (!seen) {
      best.set(attempt.subject_id, { ...attempt, tries: 1 });
      continue;
    }
    seen.tries++;
    const ratio = (a: PracticeAttempt) => (a.max_score > 0 ? a.score / a.max_score : 0);
    if (ratio(attempt) > ratio(seen)) {
      best.set(attempt.subject_id, { ...attempt, created: seen.created, tries: seen.tries });
    }
  }
  return [...best.values()];
}

const ratio = (a: PracticeAttempt) => (a.max_score > 0 ? a.score / a.max_score : 0);
const timed = (a: PracticeAttempt) => typeof a.duration_seconds === 'number' && a.duration_seconds >= 0;

/** Un exercice dans « Mes résultats » : son meilleur essai, son meilleur temps et tous ses essais. */
export interface ExerciseResults {
  subject_id: number;
  title: string;
  tries: number;
  /** Le meilleur score (en cas d'égalité, le plus rapide, puis le plus ancien). */
  best: PracticeAttempt;
  /**
   * Le record de temps : le plus court parmi les essais au MEILLEUR score — finir vite avec moins de
   * points ne bat pas un record. `null` si aucun de ces essais n'a de temps mesuré.
   */
  bestTime: number | null;
  /** Date du dernier essai. */
  last: string;
  /** Temps limité du sujet, s'il est chronométré. */
  timeLimit: number | null;
  /** Tous les essais, du plus récent au plus ancien. */
  attempts: PracticeAttempt[];
}

/**
 * Regroupe les essais (les plus récents d'abord, comme les rend `/practice/attempts`) par exercice,
 * l'exercice fait le plus récemment en tête.
 */
export function summarizeAttempts(attempts: PracticeAttempt[]): ExerciseResults[] {
  const bySubject = new Map<number, PracticeAttempt[]>();
  for (const attempt of attempts) {
    const list = bySubject.get(attempt.subject_id) ?? [];
    list.push(attempt);
    bySubject.set(attempt.subject_id, list);
  }
  return [...bySubject.values()].map((list) => {
    const top = Math.max(...list.map(ratio));
    const atTop = list.filter((a) => ratio(a) === top);
    const times = atTop.filter(timed).map((a) => a.duration_seconds as number);
    const best = [...atTop].sort(
      (a, b) =>
        (timed(a) ? (a.duration_seconds as number) : Infinity) - (timed(b) ? (b.duration_seconds as number) : Infinity) ||
        a.created.localeCompare(b.created),
    )[0];
    const limit = list.find((a) => typeof a.time_limit_seconds === 'number' && a.time_limit_seconds > 0);
    return {
      subject_id: list[0].subject_id,
      title: list[0].title,
      tries: list.length,
      best,
      bestTime: times.length ? Math.min(...times) : null,
      last: list[0].created,
      timeLimit: limit ? (limit.time_limit_seconds as number) : null,
      attempts: list,
    };
  });
}

/** Les chiffres d'en-tête : exercices faits, essais, exercices réussis à 100 %. */
export function resultsTotals(results: ExerciseResults[]) {
  return {
    exercises: results.length,
    attempts: results.reduce((n, r) => n + r.tries, 0),
    perfect: results.filter((r) => ratio(r.best) === 1).length,
  };
}

/** « 1er », « 2e », « 3e »… : le rang en français. */
export const formatRank = (rank: number) => (rank === 1 ? '1er' : `${rank}e`);
