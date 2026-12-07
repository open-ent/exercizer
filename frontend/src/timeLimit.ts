/**
 * Temps limité d'un sujet (sql/052) — règles pures, sans React.
 *
 * L'enseignant fixe sur le sujet un temps en secondes (`time_limit_seconds`), recopié sur la
 * distribution. Le chrono part quand l'élève ouvre sa copie : c'est le serveur qui pose ce départ
 * (`POST /subject-copy/:id/start`) et qui rend le temps déjà écoulé, si bien qu'un onglet rechargé
 * ou une horloge de poste fausse ne rendent pas de temps. La prolongation accordée à un élève par le
 * pilotage (`extra_time_minutes`, le tiers-temps) s'y ajoute.
 *
 * À zéro, la copie est rendue d'elle-même ; au-delà, le serveur refuse toute nouvelle réponse.
 */

/** Un temps limité ne dépasse pas trois heures : au-delà, c'est une échéance, pas un chrono. */
export const TIME_LIMIT_MAX_SECONDS = 3 * 3600;

/** Le temps limité d'un sujet ou d'une distribution, ou `null` s'il n'y en a pas. */
export function timeLimitOf(source: { time_limit_seconds?: number | null } | undefined | null): number | null {
  const value = Number(source?.time_limit_seconds);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
}

/** Le temps accordé à un élève : celui du sujet, plus sa prolongation (en minutes). */
export function allowedSeconds(limit: number, extraMinutes?: number | null): number {
  const extra = Number(extraMinutes);
  return limit + (Number.isFinite(extra) && extra > 0 ? Math.floor(extra) * 60 : 0);
}

/**
 * L'échéance du chrono, en millisecondes de l'horloge du poste, d'après le temps déjà écoulé que
 * rend le serveur. Exemple : 120 s accordées, 30 s écoulées, maintenant = 1 000 → 91 000.
 */
export const deadlineFrom = (allowed: number, elapsedSeconds: number, nowMs: number): number =>
  nowMs + Math.max(0, allowed - Math.max(0, elapsedSeconds)) * 1000;

/** Secondes restantes, arrondies au-dessus (on n'affiche « 0:00 » qu'une fois le temps écoulé). */
export const remainingSeconds = (deadlineMs: number, nowMs: number): number =>
  Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));

/** « 1:05 », « 12:00 », « 1:02:03 ». */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
}

/** « 1 min 30 s », « 2 min », « 45 s » : le temps dit en toutes lettres (récapitulatif, lecteur d'écran). */
export function formatDuration(seconds: number, units: { min: string; s: string }): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m === 0) return `${r} ${units.s}`;
  return r === 0 ? `${m} ${units.min}` : `${m} ${units.min} ${r} ${units.s}`;
}

/**
 * L'alerte du chrono : `warning` dans le dernier quart du temps (au plus tôt la dernière minute
 * d'un long chrono), `danger` dans le dernier dixième (au plus tôt les dix dernières secondes).
 * Un chrono court ne commence donc pas en alerte : 30 s passent à l'orange à 7 s.
 */
export function urgency(remaining: number, total: number): 'normal' | 'warning' | 'danger' {
  if (remaining <= Math.min(Math.max(10, total * 0.1), total * 0.25)) return 'danger';
  if (remaining <= Math.max(Math.min(60, total * 0.5), total * 0.25)) return 'warning';
  return 'normal';
}

/**
 * Les seuils annoncés aux lecteurs d'écran : l'annonce de chaque seconde serait inutilisable. On
 * annonce la moitié du temps, la dernière minute, les trente et les dix dernières secondes.
 */
export function shouldAnnounce(remaining: number, total: number): boolean {
  const half = Math.floor(total / 2);
  return (
    (half >= 60 && remaining === half) ||
    (total > 60 && remaining === 60) ||
    (total > 30 && remaining === 30) ||
    (total > 10 && remaining === 10)
  );
}

/**
 * Lit la saisie de l'enseignant (minutes et secondes) : `null` pour « pas de limite » (champs vides
 * ou nuls), `undefined` pour une saisie invalide (négative, ou au-delà de trois heures).
 */
export function parseTimeLimit(minutes: string, seconds: string): number | null | undefined {
  const read = (text: string) => (text.trim() === '' ? 0 : Number(text.trim().replace(',', '.')));
  const m = read(minutes);
  const s = read(seconds);
  if (!Number.isFinite(m) || !Number.isFinite(s) || m < 0 || s < 0) return undefined;
  if (!Number.isInteger(s)) return undefined;
  const total = Math.round(m * 60) + s;
  if (total === 0) return null;
  return total <= TIME_LIMIT_MAX_SECONDS ? total : undefined;
}

/** L'inverse de `parseTimeLimit`, pour remplir les deux champs. */
export function splitTimeLimit(limit: number | null): { minutes: string; seconds: string } {
  if (!limit) return { minutes: '', seconds: '' };
  return { minutes: String(Math.floor(limit / 60)), seconds: limit % 60 ? String(limit % 60) : '' };
}
