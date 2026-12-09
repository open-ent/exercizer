/**
 * Site public d'entraînement : appels aux routes /exercizer/practice/* (sans session requise).
 * Le score vient TOUJOURS du serveur : le navigateur n'a pas les réponses attendues.
 */
import { GrainCopy, GrainCustomCopyData } from '../types';

export interface PracticeConfig {
  title: string;
  signupUrl: string;
  entUrl: string;
  entName?: string;
}

export interface PracticeBoot {
  page: 'home' | 'level' | 'discipline' | 'search' | 'exercise' | 'results';
  subjectId?: number;
  config: PracticeConfig;
}

export interface PracticeSubject {
  id: number;
  title: string;
  description?: string | null;
  level_ids?: number[];
  discipline_ids?: number[];
  question_count?: number;
  /** Temps limité en secondes (sql/052) : le chrono part au clic sur « Commencer ». */
  time_limit_seconds?: number | null;
  alignments?: Array<{ id: string; code?: string | null; label?: string | null }>;
}

export interface PracticeDetail {
  subject: PracticeSubject;
  /** Copies VIERGES des grains : la forme d'une copie d'élève, sans réponse attendue. */
  grains: Array<Pick<GrainCopy, 'grain_type_id' | 'order_by' | 'grain_copy_data'> & { id: number; section_id?: number | null }>;
  sections: Array<{ id: number; title: string; description?: string | null; order_by: number }>;
}

export interface GrainResult {
  grain_id: number;
  score: number;
  max_score: number;
  answered: boolean;
  answers: Record<string, boolean | null>;
  answer_explanation?: string;
  /** Localiser sur une carte (type 15) : l'écart de chaque lieu en km, et leur total. */
  distances?: Record<string, number | null>;
  total_km?: number;
}

export interface CheckResult {
  score: number;
  max_score: number;
  recorded: boolean;
  grains: GrainResult[];
}

const BASE = '/exercizer/practice';

async function json<T>(response: Response): Promise<T> {
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as T;
}

/** Le jeton XSRF d'une session ouverte : entcore l'exige pour un POST authentifié. */
function xsrf(): Record<string, string> {
  const token = document.cookie.split('; ').find((c) => c.startsWith('XSRF-TOKEN='))?.split('=')[1];
  return token ? { 'X-XSRF-TOKEN': decodeURIComponent(token) } : {};
}

export const readBoot = (): PracticeBoot => {
  const fallback: PracticeBoot = { page: 'home', config: { title: 'Exercices', signupUrl: '/auth/login', entUrl: '' } };
  try {
    return { ...fallback, ...(JSON.parse(document.getElementById('practice-boot')?.textContent ?? '{}') as PracticeBoot) };
  } catch {
    return fallback;
  }
};

export const getPublicSubject = (id: number) => fetch(`${BASE}/subject/${id}`).then((r) => json<PracticeDetail>(r));

/**
 * Le départ d'un essai, signé par le serveur : renvoyé avec les réponses, il lui permet de mesurer
 * LUI-MÊME le temps mis (classements, « Mes résultats »). Sans lui, l'essai est gardé sans temps.
 */
export const startAttempt = (id: number) =>
  fetch(`${BASE}/subject/${id}/start`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...xsrf() },
    body: '{}',
  }).then((r) => json<{ start_token: string }>(r));

/** Corrige les réponses ; `startToken` : le départ signé de l'essai (cf. `startAttempt`). */
export const checkAnswers = (
  id: number,
  answers: Array<{ grain_id: number; custom_copy_data: GrainCustomCopyData }>,
  startToken?: string,
) =>
  fetch(`${BASE}/subject/${id}/check`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...xsrf() },
    body: JSON.stringify(startToken ? { answers, start_token: startToken } : { answers }),
  }).then((r) => json<CheckResult>(r));

export type PracticeAttempt = {
  id: number;
  subject_id: number;
  title: string;
  score: number;
  max_score: number;
  created: string;
  /** Temps mis, en secondes (sql/053) ; `null` pour un essai antérieur à la mesure. */
  duration_seconds?: number | null;
  /** Temps limité du sujet (sql/052), s'il est chronométré. */
  time_limit_seconds?: number | null;
};

/** Les tentatives de l'usager connecté, les plus récentes d'abord. */
export const getAttempts = () =>
  fetch(`${BASE}/attempts`, { credentials: 'same-origin' }).then((r) => json<PracticeAttempt[]>(r));

/** L'usager est-il connecté ? (sans session : 401) */
export const getConnectedUser = () =>
  fetch('/auth/oauth2/userinfo', { credentials: 'same-origin' })
    .then((r) => (r.ok ? (r.json() as Promise<{ username?: string; firstName?: string }>) : null))
    .catch(() => null);

/** Réponses mises de côté avant d'aller s'inscrire ou se connecter, rejouées au retour. */
const PENDING = 'exercizer.practice.pending';

export function savePending(subjectId: number, answers: Record<number, GrainCustomCopyData>) {
  try {
    sessionStorage.setItem(PENDING, JSON.stringify({ subjectId, answers }));
  } catch {
    // stockage indisponible (navigation privée) : on perd seulement la reprise
  }
}

export function takePending(subjectId: number): Record<number, GrainCustomCopyData> | null {
  try {
    const raw = sessionStorage.getItem(PENDING);
    if (!raw) return null;
    const pending = JSON.parse(raw) as { subjectId: number; answers: Record<number, GrainCustomCopyData> };
    if (pending.subjectId !== subjectId) return null;
    sessionStorage.removeItem(PENDING);
    return pending.answers;
  } catch {
    return null;
  }
}

// ── Classements et pseudo (sql/054) ─────────────────────────────────────────

/** Une ligne du classement d'un exercice : jamais le nom, un pseudo ou rien (anonyme). */
export interface LeaderboardRow {
  rank: number;
  pos: number;
  score: number;
  max_score: number;
  duration_seconds: number | null;
  total: number;
  pseudo: string | null;
  /** La ligne de l'usager connecté. */
  me: boolean;
}

export const getLeaderboard = (id: number) =>
  fetch(`${BASE}/subject/${id}/leaderboard`, { credentials: 'same-origin' }).then((r) => json<LeaderboardRow[]>(r));

export const getRanks = () =>
  fetch(`${BASE}/ranks`, { credentials: 'same-origin' }).then((r) =>
    json<Array<{ subject_id: number; rank: number; total: number }>>(r),
  );

export const getProfile = () =>
  fetch(`${BASE}/profile`, { credentials: 'same-origin' }).then((r) =>
    // `removed` : la modération a retiré un pseudo à l'usager depuis sa dernière visite (sql/055).
    json<{ pseudo: string | null; removed?: boolean }>(r),
  );

/** Erreur de pseudo : `code` est la clé i18n renvoyée par le serveur (longueur, forme, mot refusé, pris). */
export class PseudoError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

/** Pose le pseudo (vide : le retire). */
export async function saveProfile(pseudo: string): Promise<{ pseudo: string | null }> {
  const response = await fetch(`${BASE}/profile`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...xsrf() },
    body: JSON.stringify({ pseudo }),
  });
  if (response.status === 400 || response.status === 409) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new PseudoError(body.error ?? 'exercizer.practice.pseudo.shape');
  }
  return json<{ pseudo: string | null }>(response);
}

/** Motif d'un signalement de pseudo (sql/056). */
export type ReportReason = 'rude' | 'identity' | 'impersonation' | 'other';

/** Signale un pseudo vu au classement ; erreur : la clé i18n renvoyée par le serveur. */
export async function reportPseudo(pseudo: string, reason: ReportReason): Promise<{ already: boolean }> {
  const response = await fetch(`${BASE}/report`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...xsrf() },
    body: JSON.stringify({ pseudo, reason }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new PseudoError(body.error ?? 'exercizer.practice.report.error');
  }
  return (await response.json()) as { already: boolean };
}
