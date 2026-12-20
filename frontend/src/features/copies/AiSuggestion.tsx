import { Badge, Button } from '@open-ent/react';
import { useTranslation } from 'react-i18next';

import type { AiCorrectionSuggestion } from '../../api';
import { formatScore } from '../../correction';

/** L'état de la correction par l'IA d'une réponse rédigée, tenu par l'écran de correction. */
export interface AiSuggestionState {
  suggestion?: AiCorrectionSuggestion;
  loading: boolean;
  /** La réponse est vide : rien à proposer. */
  empty?: boolean;
  /** La réponse n'est pas vide, mais l'IA n'a rien proposé : à redemander. */
  skipped?: boolean;
  onRequest: () => void;
  onApply: (suggestion: AiCorrectionSuggestion, withComment: boolean) => void;
  onDismiss: () => void;
}

const CONFIDENCE_COLORS = { low: 'warning', medium: 'info', high: 'success' } as const;

/**
 * « Suggestion IA » d'une réponse rédigée : la note et le commentaire PROPOSÉS par l'IA de la
 * plateforme, à côté de ceux de l'enseignant. Rien n'est repris — donc rien n'est enregistré —
 * avant qu'il clique « Appliquer » ; il peut ensuite tout ajuster.
 */
export function AiSuggestion({
  state,
  maxScore,
  hasComment,
}: {
  state: AiSuggestionState;
  maxScore: number;
  /** L'enseignant a déjà écrit un commentaire : il choisit s'il le remplace. */
  hasComment: boolean;
}) {
  const { t } = useTranslation(['exercizer', 'common']);
  const { suggestion, loading, empty, skipped } = state;

  if (!suggestion) {
    return (
      <div className="mt-16 d-flex align-items-center gap-12 flex-wrap">
        <Button
          size="sm"
          color="secondary"
          variant="outline"
          isLoading={loading}
          data-testid="ai-suggest"
          onClick={state.onRequest}
        >
          {t('exercizer.ai.correct.suggest')}
        </Button>
        {empty && <small className="text-muted">{t('exercizer.ai.correct.empty')}</small>}
        {skipped && <small className="text-muted">{t('exercizer.ai.correct.skipped')}</small>}
      </div>
    );
  }

  return (
    <section
      className="mt-16 p-12 rounded border border-secondary bg-secondary-200"
      aria-label={t('exercizer.ai.correct.proposal')}
      data-testid="ai-suggestion"
    >
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-8 mb-8">
        <strong>
          {t('exercizer.ai.correct.proposal')} : {formatScore(suggestion.score)} {t('exercizer.on')} {maxScore}{' '}
          {t('exercizer.score')}
        </strong>
        <Badge variant={{ type: 'notification', level: CONFIDENCE_COLORS[suggestion.confidence] }}>
          {t(`exercizer.ai.correct.confidence.${suggestion.confidence}`)}
        </Badge>
      </div>
      {suggestion.comment && <p className="mb-8">{suggestion.comment}</p>}
      <div className="d-flex flex-wrap gap-8">
        <Button size="sm" color="primary" variant="filled" onClick={() => state.onApply(suggestion, true)}>
          {t(hasComment ? 'exercizer.ai.correct.apply.replace' : 'exercizer.ai.correct.apply')}
        </Button>
        {hasComment && suggestion.comment && (
          <Button size="sm" color="primary" variant="outline" onClick={() => state.onApply(suggestion, false)}>
            {t('exercizer.ai.correct.apply.score')}
          </Button>
        )}
        <Button size="sm" color="tertiary" variant="ghost" onClick={state.onDismiss}>
          {t('exercizer.ai.correct.dismiss')}
        </Button>
      </div>
      <p className="small text-muted mt-8 mb-0">{t('exercizer.ai.correct.disclaimer')}</p>
    </section>
  );
}
