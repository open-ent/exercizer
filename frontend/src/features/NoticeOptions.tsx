import {
  Alert,
  Checkbox,
  FormControl,
  Input,
  Label,
  TextArea,
  useEdificeClient,
  useHasWorkflow,
} from '@open-ent/react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { getDiaryClasses, getDiaryHomeworkTypes, getDiarySubjects } from '../api';
import { matchClasses, NOTICE_WORKFLOW } from '../notices';

/** Ce que l'enseignant a choisi dans le bloc « Prévenir aussi ». */
export interface NoticeChoices {
  diary: {
    enabled: boolean;
    structureId: string;
    /** Identifiant de la matière dans la liste chargée (`exceptional:<intitulé>` pour un libre). */
    subjectKey: string;
    typeId: string;
    audienceIds: string[];
    /** Tant que l'enseignant n'a pas touché aux classes, on les rapproche des groupes choisis. */
    audiencesTouched: boolean;
    published: boolean;
  };
  schoolbook: { enabled: boolean; subject: string; body: string };
}

export const emptyNoticeChoices = (): NoticeChoices => ({
  diary: {
    enabled: false,
    structureId: '',
    subjectKey: '',
    typeId: '',
    audienceIds: [],
    audiencesTouched: false,
    published: true,
  },
  schoolbook: { enabled: false, subject: '', body: '' },
});

/** Les deux cases ne se proposent qu'à qui a le droit de s'en servir. */
export function useNoticeRights() {
  const diaryManage = useHasWorkflow(NOTICE_WORKFLOW.diaryManage) as boolean | undefined;
  const diaryPublish = useHasWorkflow(NOTICE_WORKFLOW.diaryPublish) as boolean | undefined;
  const schoolbook = useHasWorkflow(NOTICE_WORKFLOW.schoolbookGroups) as boolean | undefined;
  return { diary: !!diaryManage, diaryPublish: !!diaryPublish, schoolbook: !!schoolbook };
}

/** Données du cahier de textes pour l'établissement choisi : matières, types, classes. */
export function useDiaryReferential(structureId: string, enabled: boolean) {
  const on = enabled && !!structureId;
  const subjects = useQuery({
    queryKey: ['exercizer', 'notice', 'diary-subjects', structureId],
    queryFn: () => getDiarySubjects(structureId),
    enabled: on,
  });
  const types = useQuery({
    queryKey: ['exercizer', 'notice', 'diary-types', structureId],
    queryFn: () => getDiaryHomeworkTypes(structureId),
    enabled: on,
  });
  const classes = useQuery({
    queryKey: ['exercizer', 'notice', 'diary-classes', structureId],
    queryFn: () => getDiaryClasses(structureId),
    enabled: on,
  });
  return { subjects, types, classes };
}

/**
 * « Prévenir aussi » : ajouter l'exercice au cahier de textes et/ou écrire aux parents dans le
 * carnet de liaison. Deux cases indépendantes, décochées par défaut — écrire à des familles ne
 * doit jamais partir sans que l'enseignant l'ait demandé.
 *
 * Le cahier de textes vise des classes : un élève choisi seul n'y a pas sa place, et une
 * distribution d'entraînement, sans échéance, n'y fait pas un devoir.
 */
export function NoticeOptions({
  value,
  onChange,
  groupNames,
  groupStructureNames,
  hasIndividualUsers,
  isTraining,
}: {
  value: NoticeChoices;
  onChange: (next: NoticeChoices) => void;
  /** Noms des groupes choisis à l'étape des destinataires, pour pré-cocher les classes. */
  groupNames: string[];
  /** Établissements de ces groupes : le premier reconnu devient celui du cahier de textes. */
  groupStructureNames: string[];
  hasIndividualUsers: boolean;
  isTraining: boolean;
}) {
  const { t } = useTranslation(['exercizer', 'common']);
  const id = useId();
  const { user } = useEdificeClient();
  const rights = useNoticeRights();
  const structures = (user?.structures ?? []).map((sid, index) => ({
    id: sid,
    name: user?.structureNames?.[index] ?? sid,
  }));
  const structureId =
    value.diary.structureId ||
    structures.find((structure) => groupStructureNames.includes(structure.name))?.id ||
    structures[0]?.id ||
    '';
  const { subjects, types, classes } = useDiaryReferential(
    structureId,
    value.diary.enabled && !isTraining,
  );

  const patchDiary = (next: Partial<NoticeChoices['diary']>) =>
    onChange({ ...value, diary: { ...value.diary, ...next } });
  const patchSchoolbook = (next: Partial<NoticeChoices['schoolbook']>) =>
    onChange({ ...value, schoolbook: { ...value.schoolbook, ...next } });

  // Valeurs par défaut, une fois les listes chargées : premier type, matière unique, classes
  // rapprochées des groupes choisis. Une seule fois par chargement, sans écraser un choix.
  const valueRef = useRef(value);
  valueRef.current = value;
  useEffect(() => {
    const current = valueRef.current;
    if (!current.diary.enabled) return;
    const next: Partial<NoticeChoices['diary']> = {};
    if (!current.diary.structureId && structureId) next.structureId = structureId;
    const typeList = types.data ?? [];
    if (!current.diary.typeId && typeList.length > 0) next.typeId = String(typeList[0].id);
    const subjectList = subjects.data ?? [];
    if (!current.diary.subjectKey && subjectList.length === 1) next.subjectKey = subjectList[0].id;
    if (!current.diary.audiencesTouched && classes.data) {
      const matched = matchClasses(groupNames, classes.data);
      if (matched.join() !== current.diary.audienceIds.join()) next.audienceIds = matched;
    }
    if (Object.keys(next).length > 0) {
      onChange({ ...current, diary: { ...current.diary, ...next } });
    }
  }, [value.diary.enabled, structureId, types.data, subjects.data, classes.data, groupNames, onChange]);

  if (!rights.diary && !rights.schoolbook) return null;

  const diaryUnavailable = isTraining
    ? t('exercizer.notice.diary.training')
    : groupNames.length === 0
      ? t('exercizer.notice.diary.nogroup')
      : null;

  return (
    <fieldset className="d-flex flex-column gap-12 border-top pt-16" data-testid="notice-options">
      <legend className="form-label">{t('exercizer.notice.title')}</legend>

      {rights.diary && (
        <div className="d-flex flex-column gap-8">
          <Checkbox
            label={t('exercizer.notice.diary')}
            checked={value.diary.enabled && !diaryUnavailable}
            disabled={!!diaryUnavailable}
            onChange={(event) => patchDiary({ enabled: event.target.checked })}
          />
          {diaryUnavailable && <p className="small text-muted mb-0 ms-24">{diaryUnavailable}</p>}

          {value.diary.enabled && !diaryUnavailable && (
            <div className="d-flex flex-column gap-12 ms-24" data-testid="notice-diary">
              {hasIndividualUsers && (
                <Alert type="info">{t('exercizer.notice.diary.individuals')}</Alert>
              )}
              {structures.length > 1 && (
                <FormControl id={`${id}-structure`}>
                  <Label>{t('exercizer.notice.diary.structure')}</Label>
                  <select
                    id={`${id}-structure`}
                    className="form-select w-auto"
                    value={structureId}
                    onChange={(event) =>
                      patchDiary({
                        structureId: event.target.value,
                        subjectKey: '',
                        typeId: '',
                        audienceIds: [],
                        audiencesTouched: false,
                      })
                    }
                  >
                    {structures.map((structure) => (
                      <option key={structure.id} value={structure.id}>
                        {structure.name}
                      </option>
                    ))}
                  </select>
                </FormControl>
              )}

              <div className="d-flex flex-wrap gap-16">
                <FormControl id={`${id}-subject`}>
                  <Label>{t('exercizer.notice.diary.subject')}</Label>
                  <select
                    id={`${id}-subject`}
                    className="form-select w-auto"
                    value={value.diary.subjectKey}
                    onChange={(event) => patchDiary({ subjectKey: event.target.value })}
                  >
                    <option value="">{t('exercizer.notice.diary.subject.choose')}</option>
                    {(subjects.data ?? []).map((subject) => (
                      <option key={subject.id} value={subject.id}>
                        {subject.name}
                      </option>
                    ))}
                  </select>
                </FormControl>
                <FormControl id={`${id}-type`}>
                  <Label>{t('exercizer.notice.diary.type')}</Label>
                  <select
                    id={`${id}-type`}
                    className="form-select w-auto"
                    value={value.diary.typeId}
                    onChange={(event) => patchDiary({ typeId: event.target.value })}
                  >
                    {(types.data ?? []).map((type) => (
                      <option key={type.id} value={String(type.id)}>
                        {type.label}
                      </option>
                    ))}
                  </select>
                </FormControl>
              </div>
              {subjects.isSuccess && (subjects.data ?? []).length === 0 && (
                <Alert type="warning">{t('exercizer.notice.diary.nosubject')}</Alert>
              )}
              {types.isSuccess && (types.data ?? []).length === 0 && (
                <Alert type="warning">{t('exercizer.notice.diary.notype')}</Alert>
              )}

              <fieldset className="d-flex flex-column gap-4">
                <legend className="form-label">{t('exercizer.notice.diary.classes')}</legend>
                {classes.isLoading && <span className="text-muted">…</span>}
                {classes.isError && (
                  <Alert type="warning">{t('exercizer.notice.diary.unavailable')}</Alert>
                )}
                <div className="d-flex flex-wrap gap-12">
                  {(classes.data ?? []).map((klass) => (
                    <Checkbox
                      key={klass.id}
                      label={klass.name}
                      checked={value.diary.audienceIds.includes(klass.id)}
                      onChange={(event) =>
                        patchDiary({
                          audiencesTouched: true,
                          audienceIds: event.target.checked
                            ? [...value.diary.audienceIds, klass.id]
                            : value.diary.audienceIds.filter((aid) => aid !== klass.id),
                        })
                      }
                    />
                  ))}
                </div>
              </fieldset>

              {rights.diaryPublish ? (
                <Checkbox
                  label={t('exercizer.notice.diary.publish')}
                  checked={value.diary.published}
                  onChange={(event) => patchDiary({ published: event.target.checked })}
                />
              ) : (
                <p className="small text-muted mb-0">{t('exercizer.notice.diary.draft')}</p>
              )}
            </div>
          )}
        </div>
      )}

      {rights.schoolbook && (
        <div className="d-flex flex-column gap-8">
          <Checkbox
            label={t('exercizer.notice.schoolbook')}
            checked={value.schoolbook.enabled}
            onChange={(event) => patchSchoolbook({ enabled: event.target.checked })}
          />
          {value.schoolbook.enabled && (
            <div className="d-flex flex-column gap-12 ms-24" data-testid="notice-schoolbook">
              <p className="small text-muted mb-0">{t('exercizer.notice.schoolbook.help')}</p>
              <FormControl id={`${id}-sb-subject`}>
                <Label>{t('exercizer.notice.schoolbook.subject')}</Label>
                <Input
                  type="text"
                  size="md"
                  value={value.schoolbook.subject}
                  onChange={(event) => patchSchoolbook({ subject: event.target.value })}
                />
              </FormControl>
              <FormControl id={`${id}-sb-body`}>
                <Label>{t('exercizer.notice.schoolbook.body')}</Label>
                <TextArea
                  size="md"
                  value={value.schoolbook.body}
                  onChange={(event) => patchSchoolbook({ body: event.target.value })}
                />
              </FormControl>
            </div>
          )}
        </div>
      )}
    </fieldset>
  );
}

/** Ce qui manque pour que les cases cochées puissent partir. `null` = rien. */
export function noticeBlocker(
  value: NoticeChoices,
  context: { isTraining: boolean; hasGroups: boolean },
): string | null {
  const diaryOn = value.diary.enabled && !context.isTraining && context.hasGroups;
  if (diaryOn && !value.diary.subjectKey) return 'exercizer.notice.diary.subject.required';
  if (diaryOn && !value.diary.typeId) return 'exercizer.notice.diary.notype';
  if (diaryOn && value.diary.audienceIds.length === 0) return 'exercizer.notice.diary.classes.required';
  if (value.schoolbook.enabled && (!value.schoolbook.subject.trim() || !value.schoolbook.body.trim())) {
    return 'exercizer.notice.schoolbook.required';
  }
  return null;
}
