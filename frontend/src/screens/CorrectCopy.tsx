import {
  Alert,
  Button,
  EmptyScreen,
  FormControl,
  Heading,
  Label,
  LoadingScreen,
  TextArea,
  useHasWorkflow,
} from '@open-ent/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';

import illuExercizer from '@images/emptyscreen/illu-exercizer.svg';
import {
  AiCorrectionError,
  AiCorrectionSuggestion,
  correctCopy,
  correctGrainCopy,
  getCopiesAsTeacher,
  getCopySections,
  getGrainCopies,
  getGrainsScheduled,
  getSubjectsScheduledAsTeacher,
  suggestCopyCorrection,
} from '../api';
import { canCorrectAsTeacher, copyState } from '../copies';
import {
  automaticCorrection,
  AutomaticCorrection,
  copyScores,
  formatScore,
} from '../correction';
import { GrainCopyReview } from '../features/copies/GrainCopyReview';
import { SectionedReview } from '../features/copies/SectionedReview';
import { SaveStatus } from '../features/SaveStatus';
import { GRAIN, isQuestion, sanitizeScore } from '../grains';
import { useDebouncedSave } from '../hooks/useDebouncedSave';
import { WORKFLOW } from '../rights';
import { GrainCopy, SubjectCopy } from '../types';

/**
 * Correction d'une copie par l'enseignant — portage de `ViewSubjectCopyController` côté
 * enseignant et de `subject-view-copy-teacher-actions`.
 *
 * Même présentation que la relecture de l'élève (le composant est partagé), mais la note et le
 * commentaire de chaque question sont modifiables, ainsi que le commentaire général. « Corriger »
 * clôt la correction et ramène à la liste des copies.
 *
 * ⚠ Sur une copie rendue, la SEULE route d'écriture acceptée est `PUT /grain-copy/correct` :
 * celle de l'élève (`PUT /grain-copy`) est refusée dès le rendu. C'est donc par elle que passe
 * aussi l'enregistrement du score automatique que le client vient de calculer.
 *
 * ⚠ La note finale d'une question non saisie VAUT son score automatique
 * (`correction.ts#copyScores`) : une copie s'ouvre déjà notée, et corriger consiste à amender.
 */
/** Les deux scores d'une copie, dans la forme que le serveur attend. */
const scoresOf = (grainCopies: GrainCopy[]) => {
  const { calculated, final } = copyScores(grainCopies);
  return { calculated_score: calculated, final_score: final };
};

/** Le texte d'une réponse rédigée, sans balises : vide, l'IA n'a rien à proposer. */
const answerText = (grainCopy?: GrainCopy) =>
  (grainCopy?.grain_copy_data?.custom_copy_data?.filled_answer ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .trim();

export function CorrectCopy() {
  const { subjectCopyId: param } = useParams();
  const subjectCopyId = Number(param);
  const { t, i18n } = useTranslation(['exercizer', 'common']);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  /** Correction par l'IA : réservée à qui a le droit de la création assistée. */
  const canUseAi = useHasWorkflow(WORKFLOW.generate) as boolean | undefined;
  /** Propositions de l'IA, par grain de la copie — tant que l'enseignant ne les a ni appliquées ni écartées. */
  const [suggestions, setSuggestions] = useState<Record<number, AiCorrectionSuggestion>>({});
  /** Grains en attente d'une proposition ; `all` : toute la copie. */
  const [asking, setAsking] = useState<Set<number | 'all'>>(new Set());
  /** Réponses vides : l'IA n'a rien à proposer. */
  const [unanswered, setUnanswered] = useState<Set<number>>(new Set());
  /** Réponses non vides pour lesquelles l'IA n'a rien rendu : à redemander. */
  const [skipped, setSkipped] = useState<Set<number>>(new Set());

  const copiesQuery = useQuery({
    queryKey: ['exercizer', 'copies', 'teacher'],
    queryFn: getCopiesAsTeacher,
  });
  const scheduledQuery = useQuery({
    queryKey: ['exercizer', 'scheduled', 'teacher'],
    queryFn: getSubjectsScheduledAsTeacher,
  });

  const copy = (copiesQuery.data ?? []).find((item) => item.id === subjectCopyId);
  const scheduled = (scheduledQuery.data ?? []).find(
    (item) => item.id === copy?.subject_scheduled_id,
  );

  const grainsQuery = useQuery({
    queryKey: ['exercizer', 'grain-copies', subjectCopyId],
    queryFn: () => getGrainCopies(copy!),
    enabled: !!copy,
  });
  const sectionsQuery = useQuery({
    queryKey: ['exercizer', 'copy-sections', subjectCopyId],
    queryFn: () => getCopySections(copy!),
    enabled: !!copy,
  });
  const referenceQuery = useQuery({
    queryKey: ['exercizer', 'grains-scheduled', copy?.subject_scheduled_id],
    queryFn: () => getGrainsScheduled(copy!.subject_scheduled_id),
    enabled: !!copy,
    staleTime: Infinity,
  });

  const grainCopies = useMemo(() => grainsQuery.data ?? [], [grainsQuery.data]);
  const reference = useMemo(() => referenceQuery.data ?? [], [referenceQuery.data]);

  const corrections = useMemo(() => {
    const byGrainCopyId = new Map<number, AutomaticCorrection>();
    for (const grainCopy of grainCopies) {
      const model = reference.find((item) => item.id === grainCopy.grain_scheduled_id);
      byGrainCopyId.set(
        grainCopy.id,
        automaticCorrection(
          grainCopy.grain_type_id,
          grainCopy.grain_copy_data.max_score ?? 0,
          model?.grain_data.custom_data,
          grainCopy.grain_copy_data.custom_copy_data,
        ),
      );
    }
    return byGrainCopyId;
  }, [grainCopies, reference]);

  const setGrainCopies = useCallback(
    (next: GrainCopy[]) =>
      queryClient.setQueryData(['exercizer', 'grain-copies', subjectCopyId], next),
    [queryClient, subjectCopyId],
  );

  /** Enregistrement d'une question : note assainie juste avant l'envoi. */
  const saveGrain = useCallback(
    (grainCopy: GrainCopy) =>
      correctGrainCopy({
        ...grainCopy,
        final_score: sanitizeScore(grainCopy.final_score),
      }),
    [],
  );

  const { schedule, flush, pending, failed, retry } = useDebouncedSave(saveGrain);

  /**
   * À l'ouverture, les questions qui n'ont encore ni score automatique ni note finale reçoivent
   * les deux — c'est ce que l'ancienne IHM faisait au fil de l'affichage de chaque question.
   * Une seule fois par copie : sans ce garde-fou, chaque rendu relancerait les écritures.
   */
  const initialised = useRef(false);
  useEffect(() => {
    if (initialised.current) return;
    if (grainCopies.length === 0 || reference.length === 0) return;
    initialised.current = true;

    const updated: GrainCopy[] = [];
    for (const grainCopy of grainCopies) {
      if (!isQuestion(grainCopy.grain_type_id)) continue;
      const automatic = corrections.get(grainCopy.id)?.calculated_score ?? 0;
      const needsScore =
        grainCopy.calculated_score === null || grainCopy.calculated_score === undefined;
      const needsFinal = grainCopy.final_score === null || grainCopy.final_score === undefined;
      if (!needsScore && !needsFinal) continue;
      updated.push({
        ...grainCopy,
        calculated_score: needsScore ? automatic : grainCopy.calculated_score,
        final_score: needsFinal ? automatic : grainCopy.final_score,
      });
    }
    if (updated.length === 0) return;

    const byId = new Map(updated.map((grainCopy) => [grainCopy.id, grainCopy]));
    const next = grainCopies.map((grainCopy) => byId.get(grainCopy.id) ?? grainCopy);
    setGrainCopies(next);
    Promise.all(updated.map((grainCopy) => saveGrain(grainCopy)))
      // La copie suit : elle s'ouvre déjà notée, et la liste de correction doit le montrer.
      .then(() => (copy ? correctCopy({ ...copy, ...scoresOf(next) }) : undefined))
      .catch(() => setError(t('exercizer.error')));
    // `saveGrain` et `setGrainCopies` sont stables ; le drapeau garantit l'unicité.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grainCopies, reference, corrections]);

  const scores = useMemo(() => copyScores(grainCopies), [grainCopies]);

  const copySave = useDebouncedSave(useCallback((next: SubjectCopy) => correctCopy(next), []));

  /**
   * Reporte sur la COPIE les scores de ses questions.
   *
   * L'ancienne IHM réenregistrait la copie après chaque note de question
   * (`E_UPDATE_SUBJECT_COPY_NO_DEBOUNCE`) : sans cela, la liste de correction continuerait
   * d'afficher l'ancienne note, et l'élève ne verrait jamais la sienne changer.
   *
   * Les scores sont calculés à partir de la liste PASSÉE EN ARGUMENT, et non de celle du rendu :
   * deux notes saisies coup sur coup partiraient sinon avec le même total.
   */
  const syncCopyScores = useCallback(
    (grains: GrainCopy[], base: SubjectCopy) => {
      const next = copyScores(grains);
      copySave.schedule(base.id, {
        ...base,
        calculated_score: next.calculated,
        final_score: next.final,
      });
    },
    [copySave],
  );

  const onGrainChange = (grainCopy: GrainCopy) => {
    const next = grainCopies.map((item) => (item.id === grainCopy.id ? grainCopy : item));
    setGrainCopies(next);
    schedule(grainCopy.id, grainCopy);
    syncCopyScores(next, copy as SubjectCopy);
  };

  /**
   * Demande à l'IA une note et un commentaire pour les réponses rédigées (toutes, ou une seule).
   * Les propositions sont AFFICHÉES, pas appliquées : rien n'est enregistré à ce stade.
   */
  const askAi = async (ids?: number[]) => {
    const key: number | 'all' = ids?.length === 1 ? ids[0] : 'all';
    setAsking((current) => new Set(current).add(key));
    setError(null);
    try {
      const result = await suggestCopyCorrection(subjectCopyId, ids, i18n.language);
      const received = new Map(result.suggestions.map((suggestion) => [suggestion.id, suggestion]));
      setSuggestions((current) => ({ ...current, ...Object.fromEntries(received) }));
      const requested = ids ?? openAnswers.map((grainCopy) => grainCopy.id);
      // Sans proposition : la réponse est vide, ou l'IA l'a passée (à redemander, pas « vide »).
      const missing = requested.filter((id) => !received.has(id));
      const blank = (id: number) => !answerText(grainCopies.find((grainCopy) => grainCopy.id === id));
      setUnanswered((current) => {
        const next = new Set(current);
        for (const id of requested) next.delete(id);
        for (const id of missing) next.add(id);
        return next;
      });
      setSkipped((current) => {
        const next = new Set(current);
        for (const id of requested) next.delete(id);
        for (const id of missing) if (!blank(id)) next.add(id);
        return next;
      });
    } catch (cause) {
      const status = cause instanceof AiCorrectionError ? cause.status : 0;
      setError(
        status === 429 && cause instanceof AiCorrectionError && cause.detail
          ? cause.detail
          : t(status === 400 ? 'exercizer.ai.correct.error.config' : 'exercizer.ai.correct.error'),
      );
    } finally {
      setAsking((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
    }
  };

  const dismiss = (grainCopyId: number) =>
    setSuggestions((current) => {
      const next = { ...current };
      delete next[grainCopyId];
      return next;
    });

  /**
   * Reprend des propositions : la note, et le commentaire si l'enseignant le veut. Enregistré
   * comme une saisie — en UNE mise à jour, pour que « tout appliquer » garde chaque note.
   */
  const apply = (entries: Array<{ grainCopy: GrainCopy; suggestion: AiCorrectionSuggestion; withComment: boolean }>) => {
    const changed = new Map(
      entries.map(({ grainCopy, suggestion, withComment }) => [
        grainCopy.id,
        {
          ...grainCopy,
          final_score: suggestion.score,
          comment: withComment && suggestion.comment ? suggestion.comment : grainCopy.comment,
        },
      ]),
    );
    const next = grainCopies.map((item) => changed.get(item.id) ?? item);
    setGrainCopies(next);
    changed.forEach((grainCopy) => schedule(grainCopy.id, grainCopy));
    syncCopyScores(next, copy as SubjectCopy);
    setSuggestions((current) => {
      const rest = { ...current };
      changed.forEach((_, id) => delete rest[id]);
      return rest;
    });
  };

  const openAnswers = grainCopies.filter((grainCopy) => grainCopy.grain_type_id === GRAIN.OPEN_ANSWER);
  const pendingSuggestions = openAnswers.filter((grainCopy) => suggestions[grainCopy.id]);

  /** « Corriger » : on chasse ce qui est en attente, puis on clôt la correction. */
  const finish = useMutation({
    mutationFn: async () => {
      await flush();
      await copySave.flush();
      return correctCopy({
        ...(copy as SubjectCopy),
        ...scoresOf(grainCopies),
        is_correction_on_going: true,
        is_corrected: true,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['exercizer', 'copies', 'teacher'] });
      navigate(`/dashboard/teacher/correction/${scheduled?.id ?? ''}`);
    },
    onError: () => setError(t('exercizer.error')),
  });

  /**
   * Les copies corrigeables de cette distribution, dans l'ordre des noms — celui de la liste de
   * correction. Elles donnent les boutons « copie précédente / suivante » et le décompte de ce
   * qui reste.
   */
  const siblings = useMemo(() => {
    if (!scheduled) return [];
    return (copiesQuery.data ?? [])
      .filter(
        (item) =>
          item.subject_scheduled_id === scheduled.id &&
          !item.is_training_copy &&
          canCorrectAsTeacher(scheduled, item),
      )
      .sort((a, b) => (a.owner_username ?? '').localeCompare(b.owner_username ?? '', 'fr'));
  }, [copiesQuery.data, scheduled]);

  const position = siblings.findIndex((item) => item.id === subjectCopyId);
  const remaining = siblings.filter((item) => copyState(item) !== 'is_corrected').length;

  const goTo = async (other: SubjectCopy) => {
    // On n'abandonne pas une note en cours de frappe en changeant de copie.
    await flush();
    await copySave.flush();
    navigate(`/subject/copy/view/${scheduled?.subject_id}/${other.id}/`);
  };

  if (copiesQuery.isLoading || scheduledQuery.isLoading) {
    return <LoadingScreen position={false} />;
  }

  // Une copie non rendue n'est pas corrigeable : l'ancienne IHM ne la proposait pas non plus.
  if (!copy || !scheduled || !canCorrectAsTeacher(scheduled, copy)) {
    return (
      <div className="d-flex flex-column align-items-center gap-16 mt-24">
        <EmptyScreen imageSrc={illuExercizer} text={t('exercizer.empty.corrections')} size={200} />
        <Button
          color="primary"
          variant="filled"
          onClick={() => navigate('/dashboard/teacher/correction')}
        >
          {t('exercizer.dashboard.instructer.tab2')}
        </Button>
      </div>
    );
  }

  if (grainsQuery.isLoading || referenceQuery.isLoading) {
    return <LoadingScreen position={false} />;
  }

  const saving = pending || copySave.pending;
  const saveFailed = failed || copySave.failed;
  const retryAll = async () => {
    await Promise.all([retry(), copySave.retry()]);
  };

  return (
    <div className="mt-16">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-16 mb-16">
        <div>
          <Heading level="h2" headingStyle="h4" className="m-0">
            {t('exercizer.copy.from')} {copy.owner_username}
          </Heading>
          <small className="text-muted">
            {scheduled.title} — {t('exercizer.copies.yet.to.correct.plain', { count: remaining })}
          </small>
        </div>
        <div className="d-flex align-items-center gap-8 flex-wrap">
          <SaveStatus pending={saving} failed={saveFailed} onRetry={retryAll} />
          <Button
            color="tertiary"
            variant="ghost"
            disabled={position <= 0}
            onClick={() => goTo(siblings[position - 1])}
          >
            {t('exercizer.previous.copy')}
          </Button>
          <Button
            color="tertiary"
            variant="ghost"
            disabled={position < 0 || position >= siblings.length - 1}
            onClick={() => goTo(siblings[position + 1])}
          >
            {t('exercizer.next.copy')}
          </Button>
          <Button
            color="tertiary"
            variant="ghost"
            onClick={async () => {
              await flush();
              await copySave.flush();
              navigate(`/dashboard/teacher/correction/${scheduled.id}`);
            }}
          >
            {t(copy.is_corrected ? 'exercizer.back.corrected' : 'exercizer.back')}
          </Button>
          {!copy.is_corrected && (
            <Button
              color="primary"
              variant="filled"
              isLoading={finish.isPending}
              onClick={() => finish.mutate()}
            >
              {t('exercizer.copy.make.corrected')}
            </Button>
          )}
        </div>
      </div>

      {copy.is_corrected && (
        <Alert type="success" className="mb-16">
          {t('exercizer.copy.corrected.done')}
        </Alert>
      )}
      {/* Les notes ne sont visibles de l'élève qu'après la date de rendu : le dire évite de
          croire que la correction est publiée dès qu'elle est saisie. */}
      <Alert type="info" className="mb-16">
        {t('exercizer.correction.warning')}
      </Alert>
      {error && (
        <Alert type="danger" isDismissible onClose={() => setError(null)} className="mb-16">
          {error}
        </Alert>
      )}

      {canUseAi && openAnswers.length > 0 && (
        <section className="card p-16 mb-16" data-testid="ai-correct-copy">
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-12">
            <div>
              <Heading level="h3" headingStyle="h5" className="mb-4">
                {t('exercizer.ai.correct.title')}
              </Heading>
              <p className="small text-muted mb-0">
                {t('exercizer.ai.correct.info', { count: openAnswers.length })}
              </p>
            </div>
            <div className="d-flex flex-wrap gap-8">
              {pendingSuggestions.length > 1 && (
                <Button
                  color="primary"
                  variant="outline"
                  onClick={() =>
                    apply(
                      pendingSuggestions.map((grainCopy) => ({
                        grainCopy,
                        suggestion: suggestions[grainCopy.id],
                        // Le commentaire de l'enseignant n'est jamais écrasé par un « tout appliquer ».
                        withComment: !grainCopy.comment?.trim(),
                      })),
                    )
                  }
                >
                  {t('exercizer.ai.correct.apply.all', { count: pendingSuggestions.length })}
                </Button>
              )}
              <Button
                color="secondary"
                variant="filled"
                data-testid="ai-correct-all"
                isLoading={asking.has('all')}
                onClick={() => void askAi()}
              >
                {t('exercizer.ai.correct.all')}
              </Button>
            </div>
          </div>
        </section>
      )}

      <section className="card p-16">
        <Heading level="h3" headingStyle="h4" className="mb-8">
          {t('exercizer.summary')}
        </Heading>
        <p className="mb-4">
          {t('exercizer.auto.score')} : <strong>{formatScore(scores.calculated)}</strong>{' '}
          {t('exercizer.on')} {scheduled.max_score ?? 0} {t('exercizer.score')}
        </p>
        <p className="mb-8">
          {t('exercizer.final.score')} : <strong>{formatScore(scores.final)}</strong>{' '}
          {t('exercizer.on')} {scheduled.max_score ?? 0} {t('exercizer.score')}
        </p>
        <FormControl id="correct-copy-comment">
          <Label>{t('exercizer.summary.comment')}</Label>
          <TextArea
            size="md"
            value={copy.comment ?? ''}
            placeholder={t('exercizer.summary.comment.info')}
            onChange={(event) => {
              const next = { ...copy, comment: event.target.value, ...scoresOf(grainCopies) };
              queryClient.setQueryData(
                ['exercizer', 'copies', 'teacher'],
                (previous: SubjectCopy[] = []) =>
                  previous.map((item) => (item.id === next.id ? next : item)),
              );
              copySave.schedule(next.id, next);
            }}
          />
        </FormControl>
      </section>

      <SectionedReview
        grainCopies={grainCopies}
        sections={sectionsQuery.data ?? []}
        renderGrain={(grainCopy) => (
          <GrainCopyReview
            key={grainCopy.id}
            grainCopy={grainCopy}
            grainCopies={grainCopies}
            reference={reference.find((item) => item.id === grainCopy.grain_scheduled_id)}
            correction={corrections.get(grainCopy.id)}
            mode="teacher"
            onChange={onGrainChange}
            ai={
              canUseAi && grainCopy.grain_type_id === GRAIN.OPEN_ANSWER
                ? {
                    suggestion: suggestions[grainCopy.id],
                    loading: asking.has(grainCopy.id) || asking.has('all'),
                    empty: unanswered.has(grainCopy.id) && !skipped.has(grainCopy.id),
                    skipped: skipped.has(grainCopy.id),
                    onRequest: () => void askAi([grainCopy.id]),
                    onApply: (suggestion, withComment) => apply([{ grainCopy, suggestion, withComment }]),
                    onDismiss: () => dismiss(grainCopy.id),
                  }
                : undefined
            }
          />
        )}
      />
    </div>
  );
}

export default CorrectCopy;
