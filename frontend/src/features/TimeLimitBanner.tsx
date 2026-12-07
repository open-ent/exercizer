import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { formatClock, formatDuration, remainingSeconds, shouldAnnounce, urgency } from '../timeLimit';

/**
 * Le compte à rebours d'une échéance (temps limité, sql/052). Rend les secondes restantes et
 * appelle `onExpire` une seule fois, quand il tombe à zéro. `deadline` nul : pas de chrono.
 */
export function useCountdown(deadline: number | null, onExpire: () => void): number | null {
  const [now, setNow] = useState(() => Date.now());
  const expired = useRef(false);
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  useEffect(() => {
    expired.current = false;
    if (deadline === null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [deadline]);

  const remaining = deadline === null ? null : remainingSeconds(deadline, now);
  useEffect(() => {
    if (remaining === 0 && !expired.current) {
      expired.current = true;
      onExpireRef.current();
    }
  }, [remaining]);
  return remaining;
}

const COLORS = {
  normal: { background: 'var(--edifice-blue-200, #e5f5ff)', color: 'var(--edifice-blue-800, #1c3e57)' },
  warning: { background: 'var(--edifice-orange-200, #fff3e0)', color: 'var(--edifice-orange-800, #7a4100)' },
  danger: { background: 'var(--edifice-red-200, #fde8e8)', color: 'var(--edifice-red-800, #8a1c1c)' },
} as const;

/**
 * Le chrono affiché à l'élève, collé en haut de l'écran pendant qu'il défile. Une barre montre la
 * part de temps restante ; les lecteurs d'écran n'entendent que les seuils (moitié du temps,
 * dernière minute, trente et dix dernières secondes), pas chaque seconde.
 */
export function TimeLimitBanner({
  remaining,
  total,
  large = false,
}: {
  remaining: number;
  total: number;
  large?: boolean;
}) {
  const { t } = useTranslation('exercizer');
  const level = urgency(remaining, total);
  const units = { min: t('exercizer.minute.short', { defaultValue: 'min' }), s: t('exercizer.second.short', { defaultValue: 's' }) };
  const [announce, setAnnounce] = useState('');
  useEffect(() => {
    if (shouldAnnounce(remaining, total)) {
      setAnnounce(
        t('exercizer.time.limit.remaining', {
          defaultValue: 'Il reste [[time]]',
          time: formatDuration(remaining, units),
        }),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remaining, total]);
  const share = total > 0 ? Math.max(0, Math.min(1, remaining / total)) : 0;

  return (
    <div
      data-time-limit={level}
      data-remaining={remaining}
      className="rounded mb-16 px-16 py-8 d-flex align-items-center gap-16"
      style={{ position: 'sticky', top: 0, zIndex: 5, ...COLORS[level], boxShadow: '0 1px 3px rgba(0,0,0,0.12)' }}
    >
      <span aria-hidden="true" style={{ fontSize: large ? '1.6rem' : '1.2rem' }}>
        ⏱
      </span>
      <div className="flex-fill">
        <div className="d-flex justify-content-between align-items-baseline">
          <span className="fw-bold">{t('exercizer.time.limit', { defaultValue: 'Temps limité' })}</span>
          <span
            role="timer"
            aria-label={t('exercizer.time.limit.remaining', {
              defaultValue: 'Il reste [[time]]',
              time: formatDuration(remaining, units),
            })}
            className="fw-bold"
            style={{ fontVariantNumeric: 'tabular-nums', fontSize: large ? '2rem' : '1.4rem' }}
          >
            {formatClock(remaining)}
          </span>
        </div>
        <div aria-hidden="true" className="rounded mt-4" style={{ height: 6, background: 'rgba(0,0,0,0.1)' }}>
          <div
            className="rounded"
            style={{ height: 6, width: `${share * 100}%`, background: 'currentColor', transition: 'width 0.25s linear' }}
          />
        </div>
      </div>
      <span className="visually-hidden" aria-live="polite">
        {announce}
      </span>
    </div>
  );
}
