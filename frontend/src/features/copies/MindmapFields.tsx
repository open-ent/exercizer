import { Alert, FormControl, Input, Label } from '@open-ent/react';
import { useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { parseMindmap } from '../../mindmap';
import { GrainCustomCopyData } from '../../types';
import { answerZone } from '../../zones';
import { MindmapView } from '../grains/MindmapView';

/**
 * Carte mentale à compléter (type 14), côté élève.
 *
 * La carte arrive déjà masquée dans la copie (`schedule.ts`) : ce composant ne cache rien
 * lui-même, il n'aurait pas les réponses pour le faire. Les cases y sont numérotées, et la saisie
 * se fait dans une liste numérotée sous la carte plutôt que dans le dessin : un champ posé sur un
 * SVG ne se redimensionne pas avec son texte, ne se lit pas au lecteur d'écran dans l'ordre voulu
 * et disparaît à l'impression. Ce que l'élève tape s'inscrit dans la carte au fil de la frappe,
 * de sorte que les deux se lisent ensemble.
 *
 * Les réponses vivent dans `zones`, comme pour un texte à trous : l'enregistrement, la correction
 * et la relecture sont ceux des zones, inchangés.
 */
export function MindmapAnswerFields({
  data,
  onChange,
  readOnly,
  verdicts,
}: {
  data: GrainCustomCopyData;
  onChange: (next: GrainCustomCopyData) => void;
  readOnly?: boolean;
  /** Relecture : le verdict de chaque case, par rang. */
  verdicts?: Record<number, boolean | undefined>;
}) {
  const { t } = useTranslation(['exercizer', 'common']);
  const id = useId();
  const root = useMemo(() => parseMindmap(data.mindmap_xml), [data.mindmap_xml]);
  const zones = data.zones ?? [];

  if (!root) {
    return <Alert type="warning">{t('exercizer.grain.mindmap.missing')}</Alert>;
  }

  const blanks = zones.map((zone) => Number(zone.id));
  const labels: Record<number, string | undefined> = {};
  zones.forEach((zone) => {
    labels[Number(zone.id)] = zone.answer;
  });

  return (
    <div className="d-flex flex-column gap-16">
      <MindmapView
        root={root}
        blanks={blanks}
        labels={labels}
        verdicts={verdicts}
        title={t('exercizer.grain.mindmap.view')}
      />
      <ol className="exercizer-mindmap-answers list-unstyled d-flex flex-column gap-8 m-0">
        {zones.map((zone, index) => (
          <li key={zone.id ?? index} className="d-flex align-items-center gap-8">
            <FormControl id={`${id}-${index}`} className="flex-fill">
              <Label>{t('exercizer.grain.mindmap.answer', { rank: index + 1 })}</Label>
              <Input
                type="text"
                size="md"
                value={zone.answer ?? ''}
                disabled={readOnly}
                onChange={(event) => onChange(answerZone(data, index, event.target.value))}
              />
            </FormControl>
          </li>
        ))}
      </ol>
    </div>
  );
}

export default MindmapAnswerFields;

/**
 * La même carte, en relecture : chaque case porte le verdict de la correction. L'élève retrouve
 * donc ses réponses À LEUR PLACE dans la carte, ce qu'une liste de « juste / faux » ne dit pas.
 */
export function MindmapReview({
  data,
  correction,
}: {
  data: GrainCustomCopyData;
  correction: { answers: Record<number, boolean | undefined> };
}) {
  return (
    <MindmapAnswerFields data={data} onChange={() => {}} readOnly verdicts={correction.answers} />
  );
}
