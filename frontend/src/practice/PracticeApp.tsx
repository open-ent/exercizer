import { Alert, Badge, Heading, LoadingScreen } from '@open-ent/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { formatScore } from '../correction';
import { AnswerFields } from '../features/copies/AnswerFields';
import { GeolocateDistances } from '../features/copies/GeolocateFields';
import { TimeLimitBanner, useCountdown } from '../features/TimeLimitBanner';
import { GrainCopyDocuments, GrainCopyHeader } from '../features/copies/GrainCopyHeader';
import { GRAIN, isQuestion } from '../grains';
import { mediaLabels, playableHtml } from '../media';
import { formatClock, formatDuration, timeLimitOf } from '../timeLimit';
import { GrainCopy, GrainCustomCopyData } from '../types';
import { sanitizeHtml } from '../zones';
import {
  checkAnswers,
  CheckResult,
  getAttempts,
  getConnectedUser,
  getLeaderboard,
  getProfile,
  getRanks,
  PseudoError,
  ReportReason,
  reportPseudo,
  saveProfile,
  startAttempt,
  getPublicSubject,
  PracticeBoot,
  PracticeDetail,
  savePending,
  takePending,
} from './api';
import { ExerciseResults, formatRank, resultsTotals, summarizeAttempts } from './results';

/**
 * Îlots React du site public d'entraînement : les pages elles-mêmes sont rendues par le serveur
 * (PracticePages). Ici : l'encart du compte dans l'en-tête, « Mes résultats » sur l'accueil, et le lecteur
 * d'exercice (passation, correction PAR LE SERVEUR, invitation à créer un compte).
 *
 * Rien ici ne suppose une session : pas de fournisseur edifice, pas de droits. Un usager connecté est
 * seulement reconnu (pour lui dire que son résultat est enregistré).
 */
const PAGE = '/exercizer/practice';
const RESULTS = `${PAGE}/mes-resultats`;

const useConnectedUser = () =>
  useQuery({ queryKey: ['practice', 'me'], queryFn: getConnectedUser, staleTime: Infinity });

const loginUrl = () => `/auth/login?callback=${encodeURIComponent(window.location.href)}`;

// ── En-tête ─────────────────────────────────────────────────────────────────

export function Account({ boot }: { boot: PracticeBoot }) {
  const user = useConnectedUser();
  if (user.data) {
    return (
      <>
        <span className="ps-account__name" data-testid="practice-connected">
          Bonjour {user.data.firstName ?? user.data.username ?? ''}
        </span>
        <a className="ps-btn ps-btn--soft" href="/">
          Mon espace
        </a>
      </>
    );
  }
  return (
    <>
      <a className="ps-btn ps-btn--ghost" href={loginUrl()}>
        Se connecter
      </a>
      <a className="ps-btn ps-btn--primary" href={boot.config.signupUrl}>
        Créer un compte
      </a>
    </>
  );
}

// ── Accueil ─────────────────────────────────────────────────────────────────

export function MyResults() {
  const { t } = useTranslation(['exercizer', 'common']);
  const user = useConnectedUser();
  const attempts = useQuery({
    queryKey: ['practice', 'attempts'],
    queryFn: getAttempts,
    retry: false,
    enabled: !!user.data,
  });
  const rows = useMemo(() => summarizeAttempts(attempts.data ?? []).slice(0, 6), [attempts.data]);
  if (!rows.length) return null;
  return (
    <section className="ps-mine" data-testid="practice-my-results">
      <div className="ps-mine__head">
        <h2>{t('exercizer.practice.my.results')}</h2>
        <a href={RESULTS} data-testid="practice-all-results">
          {t('exercizer.practice.results.all', { defaultValue: 'Voir tous mes résultats →' })}
        </a>
      </div>
      <ul>
        {rows.map((row) => (
          <li key={row.subject_id}>
            <a href={`${PAGE}/exercice/${row.subject_id}`}>
              <span>{row.title}</span>
              <small>
                {t('exercizer.practice.my.best', {
                  score: formatScore(row.best.score),
                  max: formatScore(row.best.max_score),
                  tries: row.tries,
                })}
                {row.bestTime !== null &&
                  ` · ${t('exercizer.practice.results.record', { defaultValue: 'record [[time]]', time: formatClock(row.bestTime) })}`}
              </small>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ── Classement d'un exercice ────────────────────────────────────────────────

const useProfile = (enabled: boolean) =>
  useQuery({ queryKey: ['practice', 'profile'], queryFn: getProfile, retry: false, enabled });

/**
 * Le classement d'un exercice : meilleur score, puis meilleur temps, une ligne par joueur. Le site est
 * ouvert à tous et fréquenté par des mineurs : on n'y montre qu'un pseudo choisi par le joueur, ou
 * « Anonyme ». La ligne de l'usager connecté est marquée « Vous », même hors des dix premiers.
 */
export function Leaderboard({ subjectId }: { subjectId: number }) {
  const { t } = useTranslation(['exercizer', 'common']);
  const user = useConnectedUser();
  const board = useQuery({ queryKey: ['practice', 'leaderboard', subjectId], queryFn: () => getLeaderboard(subjectId) });
  const profile = useProfile(!!user.data);
  const [reporting, setReporting] = useState<string | null>(null);
  const [reported, setReported] = useState<Record<string, true>>({});
  if (!board.data) return null;
  const rows = board.data;
  const anonymous = t('exercizer.practice.leaderboard.anonymous', { defaultValue: 'Anonyme' });
  const mine = rows.find((row) => row.me);
  return (
    <section className="ps-board" data-testid="practice-leaderboard" aria-labelledby="ps-board-title">
      <h2 id="ps-board-title">{t('exercizer.practice.leaderboard', { defaultValue: 'Classement' })}</h2>
      {rows.length === 0 ? (
        <p className="ps-board__empty">
          {t('exercizer.practice.leaderboard.empty', {
            defaultValue: "Personne n'a encore de score enregistré sur cet exercice : connectez-vous et soyez le premier !",
          })}
        </p>
      ) : (
        <>
          <p className="ps-board__rule">
            {t('exercizer.practice.leaderboard.rule', {
              defaultValue: 'Le meilleur score, puis le meilleur temps ; [[count]] joueur(s).',
              count: rows[0].total,
            })}
          </p>
          <table className="ps-board__table">
            <thead>
              <tr>
                <th scope="col">{t('exercizer.practice.leaderboard.rank', { defaultValue: 'Rang' })}</th>
                <th scope="col">{t('exercizer.practice.leaderboard.player', { defaultValue: 'Joueur' })}</th>
                <th scope="col">{t('exercizer.practice.results.score', { defaultValue: 'Score' })}</th>
                <th scope="col">{t('exercizer.practice.results.time', { defaultValue: 'Temps' })}</th>
                {user.data && (
                  <th scope="col">
                    <span className="ps-visually-hidden">
                      {t('exercizer.practice.report', { defaultValue: 'Signaler' })}
                    </span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr
                  key={row.pos}
                  className={`${row.me ? 'is-me' : ''}${index > 0 && row.pos > rows[index - 1].pos + 1 ? ' is-gap' : ''}`}
                  data-testid="practice-leaderboard-row"
                >
                  <td>{formatRank(row.rank)}</td>
                  <td>
                    {row.me && <strong>{t('exercizer.practice.leaderboard.you', { defaultValue: 'Vous' })} · </strong>}
                    {row.pseudo ?? <span className="ps-board__anonymous">{anonymous}</span>}
                  </td>
                  <td>
                    {formatScore(row.score)} / {formatScore(row.max_score)}
                  </td>
                  <td>{row.duration_seconds !== null ? formatClock(row.duration_seconds) : '—'}</td>
                  {user.data && (
                    <td className="ps-board__report">
                      {row.pseudo && !row.me &&
                        (reported[row.pseudo] ? (
                          <span className="ps-board__reported">
                            {t('exercizer.practice.report.done.short', { defaultValue: 'Signalé' })}
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="ps-board__report-btn"
                            aria-label={t('exercizer.practice.report.one', {
                              defaultValue: 'Signaler le pseudo « [[pseudo]] »',
                              pseudo: row.pseudo,
                            })}
                            aria-expanded={reporting === row.pseudo}
                            onClick={() => setReporting(row.pseudo)}
                          >
                            {t('exercizer.practice.report', { defaultValue: 'Signaler' })}
                          </button>
                        ))}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {reporting && (
        <ReportForm
          pseudo={reporting}
          onCancel={() => setReporting(null)}
          onDone={() => {
            setReported({ ...reported, [reporting]: true });
            setReporting(null);
          }}
        />
      )}
      {user.data && profile.data && !profile.data.pseudo && (
        <p className="ps-board__hint" data-testid="practice-leaderboard-pseudo-hint">
          {mine
            ? t('exercizer.practice.leaderboard.hint.anonymous', {
                defaultValue: 'Vous y paraissez « Anonyme ».',
              })
            : null}{' '}
          <a href={`${RESULTS}#pseudo`}>
            {t('exercizer.practice.leaderboard.hint', { defaultValue: 'Choisir un pseudo pour le classement →' })}
          </a>
        </p>
      )}
    </section>
  );
}

/** Signaler un pseudo : le motif, puis un remerciement. Le signalé n'en sait rien ; la modération tranche. */
function ReportForm({ pseudo, onCancel, onDone }: { pseudo: string; onCancel: () => void; onDone: () => void }) {
  const { t } = useTranslation(['exercizer', 'common']);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [thanks, setThanks] = useState(false);
  const reasons: Array<[ReportReason, string]> = [
    ['rude', t('exercizer.practice.report.rude', { defaultValue: 'Grossier, insultant ou choquant' })],
    ['identity', t('exercizer.practice.report.identity', { defaultValue: "C'est un vrai nom ou une information personnelle" })],
    ['impersonation', t('exercizer.practice.report.impersonation', { defaultValue: "Se fait passer pour quelqu'un" })],
    ['other', t('exercizer.practice.report.other', { defaultValue: 'Autre raison' })],
  ];
  if (thanks) {
    return (
      <div className="ps-report" role="status" data-testid="practice-report-thanks">
        <p>
          {t('exercizer.practice.report.thanks', {
            defaultValue: 'Merci : « [[pseudo]] » sera examiné par la modération.',
            pseudo,
          })}
        </p>
        <button type="button" className="ps-btn ps-btn--soft" onClick={onDone}>
          {t('exercizer.close', { defaultValue: 'Fermer' })}
        </button>
      </div>
    );
  }
  return (
    <form
      className="ps-report"
      data-testid="practice-report"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!reason) return;
        setSending(true);
        setError(null);
        try {
          await reportPseudo(pseudo, reason);
          setThanks(true);
        } catch (err) {
          setError(
            t(err instanceof PseudoError ? err.code : 'exercizer.practice.report.error', {
              defaultValue: "Le signalement n'a pas pu être envoyé.",
            }),
          );
        } finally {
          setSending(false);
        }
      }}
    >
      <fieldset>
        <legend>
          {t('exercizer.practice.report.title', { defaultValue: 'Signaler le pseudo « [[pseudo]] »', pseudo })}
        </legend>
        {reasons.map(([value, label]) => (
          <label key={value} className="ps-report__reason">
            <input type="radio" name="ps-report-reason" value={value} checked={reason === value} onChange={() => setReason(value)} />
            {label}
          </label>
        ))}
      </fieldset>
      <p className="ps-report__help">
        {t('exercizer.practice.report.help', {
          defaultValue: "La modération examinera ce pseudo et pourra le retirer. La personne qui l'a choisi ne saura pas qui l'a signalé.",
        })}
      </p>
      {error && (
        <p role="alert" className="ps-pseudo__error">
          {error}
        </p>
      )}
      <div className="ps-pseudo__row">
        <button type="submit" className="ps-btn ps-btn--primary" disabled={!reason || sending}>
          {t('exercizer.practice.report.send', { defaultValue: 'Envoyer le signalement' })}
        </button>
        <button type="button" className="ps-btn ps-btn--soft" onClick={onCancel}>
          {t('exercizer.cancel', { defaultValue: 'Annuler' })}
        </button>
      </div>
    </form>
  );
}

// ── Pseudo ──────────────────────────────────────────────────────────────────

/** Le pseudo des classements, sur la page « Mes résultats ». */
function PseudoForm() {
  const { t } = useTranslation(['exercizer', 'common']);
  const queryClient = useQueryClient();
  const profile = useProfile(true);
  const [value, setValue] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const current = profile.data?.pseudo ?? '';
  const shown = value ?? current;
  const save = async (pseudo: string) => {
    setSaving(true);
    setMessage(null);
    try {
      const saved = await saveProfile(pseudo);
      queryClient.setQueryData(['practice', 'profile'], saved);
      void queryClient.invalidateQueries({ queryKey: ['practice', 'leaderboard'] });
      setValue(null);
      setMessage({
        ok: true,
        text: saved.pseudo
          ? t('exercizer.practice.pseudo.saved', { defaultValue: 'Pseudo enregistré.' })
          : t('exercizer.practice.pseudo.removed', { defaultValue: 'Pseudo retiré : vous paraissez « Anonyme ».' }),
      });
    } catch (err) {
      setMessage({
        ok: false,
        text: t(err instanceof PseudoError ? err.code : 'exercizer.practice.check.error', {
          defaultValue: "Ce pseudo n'a pas pu être enregistré.",
        }),
      });
    } finally {
      setSaving(false);
    }
  };
  return (
    <form
      id="pseudo"
      className="ps-pseudo"
      data-testid="practice-pseudo"
      onSubmit={(event) => {
        event.preventDefault();
        void save(shown);
      }}
    >
      {profile.data?.removed && !message && (
        <p role="status" className="ps-pseudo__error" data-testid="practice-pseudo-removed">
          {t('exercizer.practice.pseudo.moderated', {
            defaultValue:
              "Votre pseudo a été retiré par la modération : vous paraissez « Anonyme » dans les classements. Vous pouvez en choisir un autre, qui respecte les règles ci-dessous.",
          })}
        </p>
      )}
      <label htmlFor="ps-pseudo-input">
        {t('exercizer.practice.pseudo.label', { defaultValue: 'Mon pseudo dans les classements' })}
      </label>
      <div className="ps-pseudo__row">
        <input
          id="ps-pseudo-input"
          type="text"
          maxLength={20}
          autoComplete="off"
          value={shown}
          placeholder={t('exercizer.practice.leaderboard.anonymous', { defaultValue: 'Anonyme' })}
          aria-describedby="ps-pseudo-help"
          onChange={(event) => setValue(event.target.value)}
        />
        <button type="submit" className="ps-btn ps-btn--primary" disabled={saving}>
          {t('exercizer.practice.pseudo.save', { defaultValue: 'Enregistrer' })}
        </button>
        {current && (
          <button type="button" className="ps-btn ps-btn--soft" disabled={saving} onClick={() => void save('')}>
            {t('exercizer.practice.pseudo.remove', { defaultValue: 'Rester anonyme' })}
          </button>
        )}
      </div>
      <p id="ps-pseudo-help" className="ps-pseudo__help">
        {t('exercizer.practice.pseudo.help', {
          defaultValue:
            "Visible de tous dans le classement des exercices. N'y mettez ni votre nom ni rien qui permette de vous reconnaître. 3 à 20 caractères : lettres, chiffres, espace, tiret. Sans pseudo, vous paraissez « Anonyme ».",
        })}
      </p>
      {message && (
        <p role="status" className={message.ok ? 'ps-pseudo__ok' : 'ps-pseudo__error'} data-testid="practice-pseudo-message">
          {message.text}
        </p>
      )}
    </form>
  );
}

// ── Mes résultats ───────────────────────────────────────────────────────────

const dateTime = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

function ExerciseRow({ row, rank }: { row: ExerciseResults; rank?: { rank: number; total: number } }) {
  const { t } = useTranslation(['exercizer', 'common']);
  const [open, setOpen] = useState(false);
  const ratio = row.best.max_score > 0 ? row.best.score / row.best.max_score : 0;
  return (
    <li className="ps-results__item" data-testid="practice-results-row">
      <div className="ps-results__line">
        <a className="ps-results__title" href={`${PAGE}/exercice/${row.subject_id}`}>
          {row.title}
        </a>
        <span className="ps-results__rank" data-testid="practice-results-rank">
          {rank ? `${formatRank(rank.rank)} / ${rank.total}` : ''}
        </span>
        <span className={`ps-results__score${ratio === 1 ? ' is-perfect' : ''}`} data-testid="practice-results-best">
          {formatScore(row.best.score)} / {formatScore(row.best.max_score)}
        </span>
        <span className="ps-results__time" data-testid="practice-results-record">
          {row.bestTime !== null ? (
            <>
              <span aria-hidden="true">⏱ </span>
              {formatClock(row.bestTime)}
              {row.timeLimit !== null && <small> / {formatClock(row.timeLimit)}</small>}
            </>
          ) : (
            <small>{t('exercizer.practice.results.no.time', { defaultValue: 'temps non mesuré' })}</small>
          )}
        </span>
        <button
          type="button"
          className="ps-btn ps-btn--soft ps-results__toggle"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {t('exercizer.practice.results.tries', { defaultValue: '[[count]] essai(s)', count: row.tries })}
        </button>
      </div>
      {open && (
        <table className="ps-results__tries">
          <caption className="ps-visually-hidden">{row.title}</caption>
          <thead>
            <tr>
              <th scope="col">{t('exercizer.practice.results.date', { defaultValue: 'Date' })}</th>
              <th scope="col">{t('exercizer.practice.results.score', { defaultValue: 'Score' })}</th>
              <th scope="col">{t('exercizer.practice.results.time', { defaultValue: 'Temps' })}</th>
            </tr>
          </thead>
          <tbody>
            {row.attempts.map((attempt) => (
              <tr key={attempt.id} className={attempt.id === row.best.id ? 'is-best' : undefined}>
                <td>{dateTime(attempt.created)}</td>
                <td>
                  {formatScore(attempt.score)} / {formatScore(attempt.max_score)}
                </td>
                <td>{typeof attempt.duration_seconds === 'number' ? formatClock(attempt.duration_seconds) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </li>
  );
}

/** La page « Mes résultats » : tous les exercices faits, meilleur score, record de temps, chaque essai. */
export function Results() {
  const { t } = useTranslation(['exercizer', 'common']);
  const user = useConnectedUser();
  const attempts = useQuery({
    queryKey: ['practice', 'attempts'],
    queryFn: getAttempts,
    retry: false,
    enabled: !!user.data,
  });
  const rows = useMemo(() => summarizeAttempts(attempts.data ?? []), [attempts.data]);
  const ranks = useQuery({ queryKey: ['practice', 'ranks'], queryFn: getRanks, retry: false, enabled: !!user.data });
  const rankOf = useMemo(
    () => new Map((ranks.data ?? []).map((r) => [r.subject_id, { rank: Number(r.rank), total: Number(r.total) }])),
    [ranks.data],
  );
  if (user.isLoading || (user.data && attempts.isLoading)) return <LoadingScreen position={false} />;
  if (!user.data) {
    return (
      <div className="ps-results__empty" data-testid="practice-results-login">
        <p>
          {t('exercizer.practice.results.login', {
            defaultValue: 'Connectez-vous pour retrouver vos résultats : chaque exercice fait en étant connecté est enregistré.',
          })}
        </p>
        <a className="ps-btn ps-btn--primary" href={loginUrl()}>
          Se connecter
        </a>
      </div>
    );
  }
  if (attempts.isError) return <Alert type="danger">{t('exercizer.practice.check.error')}</Alert>;
  if (!rows.length) {
    return (
      <>
      <PseudoForm />
      <div className="ps-results__empty" data-testid="practice-results-empty">
        <p>
          {t('exercizer.practice.results.none', {
            defaultValue: "Vous n'avez encore fait aucun exercice en étant connecté. Choisissez un niveau pour commencer.",
          })}
        </p>
      </div>
      </>
    );
  }
  const totals = resultsTotals(rows);
  return (
    <div className="ps-results" data-testid="practice-results">
      <PseudoForm />
      <ul className="ps-results__totals">
        <li>
          <strong>{totals.exercises}</strong> {t('exercizer.practice.results.exercises', { defaultValue: 'exercice(s)' })}
        </li>
        <li>
          <strong>{totals.attempts}</strong> {t('exercizer.practice.results.attempts', { defaultValue: 'essai(s)' })}
        </li>
        <li>
          <strong>{totals.perfect}</strong> {t('exercizer.practice.results.perfect', { defaultValue: 'réussi(s) sans faute' })}
        </li>
      </ul>
      <p className="ps-results__note">
        {t('exercizer.practice.results.note', {
          defaultValue: 'Le record de temps est le plus court parmi vos essais au meilleur score.',
        })}
      </p>
      <ul className="ps-results__list">
        {rows.map((row) => (
          <ExerciseRow key={row.subject_id} row={row} rank={rankOf.get(row.subject_id)} />
        ))}
      </ul>
    </div>
  );
}

// ── Exercice ────────────────────────────────────────────────────────────────

type PublicGrain = PracticeDetail['grains'][number];

/** Le grain public, sous la forme d'une copie d'élève : c'est ce qu'attendent les composants de passation. */
const asGrainCopy = (grain: PublicGrain, data: GrainCustomCopyData | undefined): GrainCopy => ({
  id: grain.id,
  subject_copy_id: 0,
  grain_type_id: grain.grain_type_id,
  grain_scheduled_id: grain.id,
  order_by: grain.order_by,
  grain_copy_data: { ...grain.grain_copy_data, custom_copy_data: data ?? grain.grain_copy_data.custom_copy_data },
});

export function Player({ subjectId, boot }: { subjectId: number; boot: PracticeBoot }) {
  const { t } = useTranslation(['exercizer', 'common']);
  const user = useConnectedUser();
  const connected = !!user.data;
  const detail = useQuery({ queryKey: ['practice', 'subject', subjectId], queryFn: () => getPublicSubject(subjectId) });
  const [answers, setAnswers] = useState<Record<number, GrainCustomCopyData>>({});
  const [result, setResult] = useState<CheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState(false);
  const replayed = useRef(false);
  const queryClient = useQueryClient();
  // Temps limité (sql/052) : les questions restent cachées jusqu'à « Commencer », puis le chrono
  // tourne ; à zéro, les réponses données sont corrigées telles quelles. Rien n'est gardé côté
  // serveur : recharger la page recommence l'exercice.
  const limit = timeLimitOf(detail.data?.subject);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [usedSeconds, setUsedSeconds] = useState<number | null>(null);
  // Sans chrono, le temps se compte depuis l'ouverture de la page : c'est lui que garde « Mes résultats ».
  const openedAt = useRef(Date.now());
  // Le départ signé par le serveur, qui mesure lui-même le temps gardé avec l'essai (classements).
  const startToken = useRef<string | undefined>(undefined);
  const askStart = () =>
    void startAttempt(subjectId)
      .then((started) => {
        startToken.current = started.start_token;
      })
      .catch(() => undefined);
  useEffect(() => {
    // Exercice sans chrono : l'essai part à l'ouverture de la page. Chronométré : au clic sur « Commencer ».
    if (detail.data && timeLimitOf(detail.data.subject) === null && !startToken.current) askStart();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail.data]);
  const answersRef = useRef(answers);
  answersRef.current = answers;

  const grains = useMemo(
    () => [...(detail.data?.grains ?? [])].sort((a, b) => a.order_by - b.order_by || a.id - b.id),
    [detail.data],
  );
  const grainCopies = useMemo(() => grains.map((grain) => asGrainCopy(grain, answers[grain.id])), [grains, answers]);

  /** `measured` : faux pour des réponses rejouées après une connexion, dont le temps est perdu. */
  const submit = async (given: Record<number, GrainCustomCopyData>, measured = true) => {
    setChecking(true);
    setError(false);
    const used = measured
      ? Math.min(limit ?? Infinity, Math.round((Date.now() - (startedAt ?? openedAt.current)) / 1000))
      : null;
    setUsedSeconds(used);
    if (startedAt !== null) setDeadline(null);
    try {
      const body = grains
        .filter((grain) => isQuestion(grain.grain_type_id))
        .map((grain) => ({ grain_id: grain.id, custom_copy_data: given[grain.id] ?? grain.grain_copy_data.custom_copy_data ?? {} }));
      const checked = await checkAnswers(subjectId, body, measured ? startToken.current : undefined);
      setResult(checked);
      if (checked.recorded) void queryClient.invalidateQueries({ queryKey: ['practice', 'leaderboard', subjectId] });
      document.getElementById('ps-player')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch {
      setError(true);
    } finally {
      setChecking(false);
    }
  };

  // Retour d'inscription ou de connexion : les réponses mises de côté sont rejouées, et enregistrées
  // cette fois si l'usager est connecté.
  useEffect(() => {
    if (!detail.data || user.isLoading || replayed.current) return;
    replayed.current = true;
    const pending = takePending(subjectId);
    if (pending) {
      setAnswers(pending);
      if (connected) void submit(pending, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail.data, user.isLoading, connected]);

  const remaining = useCountdown(deadline, () => {
    if (!result && !checking) void submit(answersRef.current);
  });
  const start = () => {
    const now = Date.now();
    askStart();
    setStartedAt(now);
    setDeadline(now + (limit ?? 0) * 1000);
  };

  const leaveFor = (url: string) => {
    savePending(subjectId, answers);
    window.location.href = url;
  };

  if (detail.isError) return <Alert type="danger">{t('exercizer.practice.notfound')}</Alert>;
  if (!detail.data) return <LoadingScreen position={false} />;

  const resultOf = (grainId: number) => result?.grains.find((item) => item.grain_id === grainId);
  const sectionOf = (grain: PublicGrain) => detail.data.sections.find((section) => section.id === grain.section_id);
  const ratio = result && result.max_score > 0 ? result.score / result.max_score : 0;
  const units = { min: t('exercizer.minute.short', { defaultValue: 'min' }), s: t('exercizer.second.short', { defaultValue: 's' }) };

  // Exercice chronométré, pas encore commencé : la règle du jeu, et rien d'autre à l'écran.
  if (limit !== null && startedAt === null && !result) {
    return (
      <article>
        <section className="card p-24 mb-16 text-center" data-testid="practice-time-limit-intro">
          <p className="fs-4 mb-8" aria-hidden="true">
            ⏱
          </p>
          <p className="mb-16">
            {t('exercizer.practice.time.limit.intro', {
              defaultValue: 'Exercice chronométré : vous avez [[time]]. À la fin du temps, vos réponses sont corrigées telles quelles.',
              time: formatDuration(limit, units),
            })}
          </p>
          <button type="button" className="ps-btn ps-btn--primary ps-btn--lg" onClick={start} data-testid="practice-start">
            {t('exercizer.summary.start', { defaultValue: 'Commencer' })}
          </button>
        </section>
        <Leaderboard subjectId={subjectId} />
      </article>
    );
  }

  return (
    <article>
      {remaining !== null && limit !== null && !result && <TimeLimitBanner remaining={remaining} total={limit} />}
      {result && (
        <section className="ps-result" aria-live="polite" data-testid="practice-result">
          <p className="ps-result__score">
            {formatScore(result.score)} / {formatScore(result.max_score)}
            {usedSeconds !== null && limit === null && (
              <small data-testid="practice-used-time">
                {t('exercizer.practice.time.untimed', { defaultValue: 'En [[time]]', time: formatClock(usedSeconds) })}
              </small>
            )}
            {usedSeconds !== null && limit !== null && (
              <small data-testid="practice-used-time">
                {usedSeconds >= limit
                  ? t('exercizer.practice.time.over', { defaultValue: 'Temps écoulé ([[time]])', time: formatClock(limit) })
                  : t('exercizer.practice.time.used', { defaultValue: 'En [[time]] sur [[limit]]', time: formatClock(usedSeconds), limit: formatClock(limit) })}
              </small>
            )}
            <small>{ratio >= 0.8 ? 'Excellent !' : ratio >= 0.5 ? 'Bien joué, encore un effort.' : 'Relisez les corrections, puis recommencez.'}</small>
          </p>
          <p className="ps-visually-hidden">
            {t('exercizer.practice.score', { score: formatScore(result.score), max: formatScore(result.max_score) })}
          </p>
          {result.recorded ? (
            <p>{t('exercizer.practice.recorded')}</p>
          ) : connected ? (
            <p>{t('exercizer.practice.not.recorded')}</p>
          ) : (
            <div data-testid="practice-signup">
              <p>{t('exercizer.practice.signup.pitch')}</p>
              <div className="ps-result__actions">
                <button type="button" className="ps-btn ps-btn--primary" onClick={() => leaveFor(boot.config.signupUrl)}>
                  {t('exercizer.practice.signup')}
                </button>
                <button type="button" className="ps-btn ps-btn--soft" onClick={() => leaveFor(loginUrl())}>
                  {t('exercizer.practice.login.keep')}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {grains.map((grain, index) => {
        const grainCopy = grainCopies[index];
        const section = sectionOf(grain);
        const newSection = section && (index === 0 || grains[index - 1].section_id !== grain.section_id);
        const graded = resultOf(grain.id);
        const html =
          grain.grain_type_id === GRAIN.STATEMENT
            ? grain.grain_copy_data.custom_copy_data?.statement
            : grain.grain_copy_data.statement;
        return (
          <div key={grain.id}>
            {newSection && (
              <Heading level="h2" headingStyle="h4" className="mt-24 mb-12">
                {section.title}
              </Heading>
            )}
            <section className="card p-16 mb-16" data-testid="practice-grain">
              <GrainCopyHeader grainCopy={grainCopy} grainCopies={grainCopies} showHint={!result} />
              {html && (
                <div
                  className="mb-16"
                  dangerouslySetInnerHTML={{ __html: playableHtml(sanitizeHtml(html), mediaLabels(t)) }}
                />
              )}
              <GrainCopyDocuments grainCopy={grainCopy} />
              {grain.grain_type_id === GRAIN.OPEN_ANSWER ? (
                <Alert type="info">{t('exercizer.practice.open.answer')}</Alert>
              ) : (
                isQuestion(grain.grain_type_id) && (
                  <AnswerFields
                    grainTypeId={grain.grain_type_id}
                    data={grainCopy.grain_copy_data.custom_copy_data ?? {}}
                    onChange={(next) => setAnswers((current) => ({ ...current, [grain.id]: next }))}
                    readOnly={!!result}
                  />
                )
              )}
              {graded && (
                <div className={`mt-12 p-12 rounded ${graded.score >= graded.max_score ? 'bg-success-200' : 'bg-warning-200'}`}>
                  <Badge variant={{ type: 'content', level: graded.score >= graded.max_score ? 'success' : 'warning', background: true }}>
                    {formatScore(graded.score)} / {formatScore(graded.max_score)}
                  </Badge>
                  {!graded.answered && <span className="ms-8 small">{t('exercizer.practice.unanswered')}</span>}
                  {graded.total_km !== undefined && (
                    <div className="mt-8">
                      <GeolocateDistances
                        places={grainCopy.grain_copy_data.custom_copy_data?.places ?? []}
                        distances={graded.distances as Record<number, number | null> | undefined}
                        totalKm={graded.total_km}
                      />
                    </div>
                  )}
                  {graded.answer_explanation && <p className="mt-8 mb-0">{graded.answer_explanation}</p>}
                </div>
              )}
            </section>
          </div>
        );
      })}

      {error && <Alert type="danger" className="mb-16">{t('exercizer.practice.check.error')}</Alert>}
      <div className="ps-player__actions">
        {result ? (
          <button type="button" className="ps-btn ps-btn--soft" onClick={() => window.location.reload()}>
            {t('exercizer.practice.retry')}
          </button>
        ) : (
          <button
            type="button"
            className="ps-btn ps-btn--primary ps-btn--lg"
            disabled={checking}
            aria-busy={checking}
            onClick={() => submit(answers)}
            data-testid="practice-check"
          >
            {t('exercizer.practice.check')}
          </button>
        )}
      </div>
      <Leaderboard subjectId={subjectId} />
    </article>
  );
}
