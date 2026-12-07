import { describe, expect, it } from 'vitest';

import {
  allowedSeconds,
  deadlineFrom,
  formatClock,
  formatDuration,
  parseTimeLimit,
  remainingSeconds,
  shouldAnnounce,
  splitTimeLimit,
  timeLimitOf,
  urgency,
} from './timeLimit';

describe('temps limité', () => {
  it('lit le temps limité du sujet', () => {
    expect(timeLimitOf({ time_limit_seconds: 90 })).toBe(90);
    expect(timeLimitOf({ time_limit_seconds: null })).toBeNull();
    expect(timeLimitOf({ time_limit_seconds: 0 })).toBeNull();
    expect(timeLimitOf({})).toBeNull();
    expect(timeLimitOf(undefined)).toBeNull();
  });

  it('ajoute la prolongation de l’élève', () => {
    expect(allowedSeconds(120, 2)).toBe(240);
    expect(allowedSeconds(120, 0)).toBe(120);
    expect(allowedSeconds(120, null)).toBe(120);
  });

  it('calcule l’échéance depuis le temps écoulé côté serveur', () => {
    expect(deadlineFrom(120, 30, 1_000)).toBe(91_000);
    // Temps déjà dépassé : l'échéance est maintenant, jamais dans le passé.
    expect(deadlineFrom(120, 500, 1_000)).toBe(1_000);
    expect(remainingSeconds(91_000, 1_000)).toBe(90);
    expect(remainingSeconds(91_000, 90_500)).toBe(1);
    expect(remainingSeconds(91_000, 91_000)).toBe(0);
    expect(remainingSeconds(91_000, 99_000)).toBe(0);
  });

  it('affiche le chrono', () => {
    expect(formatClock(65)).toBe('1:05');
    expect(formatClock(720)).toBe('12:00');
    expect(formatClock(3723)).toBe('1:02:03');
    expect(formatClock(0)).toBe('0:00');
    expect(formatDuration(90, { min: 'min', s: 's' })).toBe('1 min 30 s');
    expect(formatDuration(120, { min: 'min', s: 's' })).toBe('2 min');
    expect(formatDuration(45, { min: 'min', s: 's' })).toBe('45 s');
  });

  it('gradue l’alerte', () => {
    expect(urgency(300, 600)).toBe('normal');
    expect(urgency(150, 600)).toBe('warning');
    expect(urgency(60, 600)).toBe('danger');
    expect(urgency(50, 60)).toBe('normal');
    expect(urgency(30, 60)).toBe('warning');
    expect(urgency(10, 60)).toBe('danger');
    // Un chrono court ne commence pas en alerte.
    expect(urgency(30, 30)).toBe('normal');
    expect(urgency(15, 30)).toBe('warning');
    expect(urgency(7, 30)).toBe('danger');
  });

  it('n’annonce que les seuils', () => {
    expect(shouldAnnounce(300, 600)).toBe(true);
    expect(shouldAnnounce(60, 600)).toBe(true);
    expect(shouldAnnounce(10, 600)).toBe(true);
    expect(shouldAnnounce(59, 600)).toBe(false);
    // Un chrono de 60 s n'annonce pas « 1 minute » dès son départ.
    expect(shouldAnnounce(60, 60)).toBe(false);
  });

  it('lit la saisie de l’enseignant', () => {
    expect(parseTimeLimit('2', '')).toBe(120);
    expect(parseTimeLimit('1', '30')).toBe(90);
    expect(parseTimeLimit('', '45')).toBe(45);
    expect(parseTimeLimit('1,5', '')).toBe(90);
    expect(parseTimeLimit('', '')).toBeNull();
    expect(parseTimeLimit('0', '0')).toBeNull();
    expect(parseTimeLimit('-1', '')).toBeUndefined();
    expect(parseTimeLimit('', '1.5')).toBeUndefined();
    expect(parseTimeLimit('181', '')).toBeUndefined();
    expect(splitTimeLimit(90)).toEqual({ minutes: '1', seconds: '30' });
    expect(splitTimeLimit(120)).toEqual({ minutes: '2', seconds: '' });
    expect(splitTimeLimit(null)).toEqual({ minutes: '', seconds: '' });
  });
});
