import {
  Alert,
  Button,
  Checkbox,
  FormControl,
  Heading,
  Input,
  Label,
  LoadingScreen,
  TextArea,
  useHasWorkflow,
} from '@open-ent/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { AiPrompt, startPromptGeneration } from '../api';
import { Unauthorized } from '../components/Unauthorized';
import { WORKFLOW } from '../rights';

/** Les niveaux proposés : le modèle les lit tels quels (« 5e », « CM2 »…). */
const LEVELS = ['CP', 'CE1', 'CE2', 'CM1', 'CM2', '6e', '5e', '4e', '3e', '2de', '1re', 'Terminale'];

/** Les types que l'écran de relecture sait reprendre (cf. `DRAFT_TYPES`), avec leur libellé i18n. */
const TYPES: Array<{ value: string; label: string }> = [
  { value: 'qcm', label: 'exercizer.grain.type.qcm' },
  { value: 'simple', label: 'exercizer.grain.type.simpleanswer' },
  { value: 'cloze', label: 'exercizer.grain.type.texttofill' },
  { value: 'association', label: 'exercizer.grain.type.association' },
  { value: 'order', label: 'exercizer.grain.type.orderby' },
  { value: 'open', label: 'exercizer.grain.type.openanswer' },
];

/**
 * « Créer avec l'IA » : l'enseignant décrit le sujet voulu (niveau, matière, notion, nombre et
 * types de questions, consigne libre) ; l'IA de la plateforme — le modèle de l'assistant, Claude
 * Sonnet — le rédige EN ARRIÈRE-PLAN (`POST /assisted-generations`, `mode: 'prompt'`).
 *
 * La suite est celle de la création assistée : notification dans le fil d'actualité, brouillon
 * relu dans `subject/generate/:generationId`, rien n'est créé avant validation.
 */
export function PromptSubject() {
  const { t, i18n } = useTranslation(['exercizer', 'common']);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const folderId = params.get('folder') ? Number(params.get('folder')) : null;
  const canGenerate = useHasWorkflow(WORKFLOW.generate) as boolean | undefined;
  const id = useId();

  const [prompt, setPrompt] = useState<AiPrompt>({
    level: '',
    subject: '',
    topic: '',
    count: 8,
    types: ['qcm', 'simple', 'cloze'],
    instructions: '',
  });
  const [error, setError] = useState<string | null>(null);
  const update = (patch: Partial<AiPrompt>) => setPrompt((current) => ({ ...current, ...patch }));

  const launch = useMutation({
    mutationFn: () =>
      startPromptGeneration({
        title: [prompt.topic.trim(), prompt.level].filter(Boolean).join(' — ') || t('exercizer.ai.prompt.title'),
        folderId,
        prompt: { ...prompt, count: Math.min(30, Math.max(1, Math.round(prompt.count) || 8)) },
        locale: i18n.language,
      }),
    onSuccess: (generation) => {
      void queryClient.invalidateQueries({ queryKey: ['exercizer', 'assisted-generations'] });
      navigate(`/subject/generate/${generation.id}`);
    },
    onError: (cause) =>
      setError(t(cause instanceof Error && cause.message === '429' ? 'exercizer.assisted.error.busy' : 'exercizer.assisted.error.start')),
  });

  if (canGenerate === undefined) return <LoadingScreen position={false} />;
  if (!canGenerate) return <Unauthorized text={t('exercizer.unauthorized')} />;

  const levelOptions = [{ value: '', label: t('exercizer.ai.prompt.level.any') }, ...LEVELS.map((level) => ({ value: level, label: level }))];
  const ready = !!(prompt.topic.trim() || prompt.instructions.trim());

  return (
    <div className="mt-16">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-16 mb-24">
        <Heading level="h2" headingStyle="h4" className="m-0">
          {t('exercizer.ai.prompt.title')}
        </Heading>
        <div className="d-flex flex-wrap gap-8">
          <Button color="primary" variant="outline" onClick={() => navigate('/dashboard/teacher')}>
            {t('exercizer.cancel')}
          </Button>
          <Button
            color="primary"
            variant="filled"
            data-testid="ai-prompt-launch"
            isLoading={launch.isPending}
            disabled={!ready}
            onClick={() => {
              setError(null);
              launch.mutate();
            }}
          >
            {t('exercizer.ai.prompt.launch')}
          </Button>
        </div>
      </div>

      {error && (
        <Alert type="danger" isDismissible onClose={() => setError(null)} className="mb-16">
          {error}
        </Alert>
      )}

      <section className="card p-24">
        <p className="mb-24">{t('exercizer.ai.prompt.intro')}</p>
        <div className="grid gap-16">
          <div className="g-col-12 g-col-md-4">
            {/* Liste native : le Select du socle ne porte pas de nom accessible. */}
            <FormControl id={`${id}-level`}>
              <Label>{t('exercizer.ai.prompt.level')}</Label>
              <select
                id={`${id}-level`}
                className="form-select"
                value={prompt.level}
                onChange={(event) => update({ level: event.target.value })}
              >
                {levelOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </FormControl>
          </div>
          <div className="g-col-12 g-col-md-4">
            <FormControl id={`${id}-subject`}>
              <Label>{t('exercizer.ai.prompt.subject')}</Label>
              <Input
                type="text"
                size="md"
                maxLength={80}
                placeholder={t('exercizer.ai.prompt.subject.placeholder')}
                value={prompt.subject}
                onChange={(event) => update({ subject: event.target.value })}
              />
            </FormControl>
          </div>
          <div className="g-col-12 g-col-md-4">
            <FormControl id={`${id}-count`}>
              <Label>{t('exercizer.ai.prompt.count')}</Label>
              <Input
                type="number"
                size="md"
                min={1}
                max={30}
                value={String(prompt.count)}
                onChange={(event) => update({ count: Number(event.target.value) })}
              />
            </FormControl>
          </div>
          <div className="g-col-12">
            <FormControl id={`${id}-topic`} isRequired>
              <Label>{t('exercizer.ai.prompt.topic')}</Label>
              <Input
                type="text"
                size="md"
                maxLength={300}
                data-testid="ai-prompt-topic"
                placeholder={t('exercizer.ai.prompt.topic.placeholder')}
                value={prompt.topic}
                onChange={(event) => update({ topic: event.target.value })}
              />
            </FormControl>
          </div>
          <fieldset className="g-col-12">
            <legend className="form-label">{t('exercizer.ai.prompt.types')}</legend>
            <div className="d-flex flex-wrap gap-16">
              {TYPES.map((type) => (
                <Checkbox
                  key={type.value}
                  label={t(type.label)}
                  checked={prompt.types.includes(type.value)}
                  onChange={(event) =>
                    update({
                      types: event.target.checked
                        ? [...prompt.types, type.value]
                        : prompt.types.filter((value) => value !== type.value),
                    })
                  }
                />
              ))}
            </div>
            <p className="small text-gray-700 mt-8 mb-0">{t('exercizer.ai.prompt.types.help')}</p>
          </fieldset>
          <div className="g-col-12">
            <FormControl id={`${id}-instructions`}>
              <Label>{t('exercizer.ai.prompt.instructions')}</Label>
              <TextArea
                size="md"
                maxLength={3000}
                placeholder={t('exercizer.ai.prompt.instructions.placeholder')}
                value={prompt.instructions}
                onChange={(event) => update({ instructions: event.target.value })}
              />
            </FormControl>
          </div>
        </div>
        <p className="small text-gray-700 mt-24 mb-0">{t('exercizer.ai.prompt.privacy')}</p>
      </section>
    </div>
  );
}

export default PromptSubject;
