/**
 * Prévenir ailleurs qu'Exercizer qu'un exercice a été distribué : un devoir dans le CAHIER DE
 * TEXTES (module `diary`) et un mot dans le CARNET DE LIAISON (module `schoolbook`). Deux cases
 * indépendantes de la fenêtre de distribution.
 *
 * Règles isolées ici pour être testées sans réseau :
 *  - le cahier de textes vise des CLASSES ou des groupes d'enseignement, jamais un élève : on
 *    rapproche les groupes choisis dans Exercizer (groupes de partage, « CM1 A - Élèves ») des
 *    classes du cahier de textes (« CM1 A ») ;
 *  - le carnet de liaison écrit aux PARENTS, un mot par élève : c'est son serveur qui résout les
 *    groupes, on lui transmet les mêmes groupes, élèves et exclusions que la distribution.
 */

import { ScheduledAt, Subject } from './types';
import { toDateInputValue } from './utils';

/** Droits de workflow des deux modules, tels que les porte la session. */
export const NOTICE_WORKFLOW = {
  diaryManage: 'fr.openent.diary.controllers.HomeworkController|workflow2',
  diaryPublish: 'fr.openent.diary.controllers.HomeworkController|workflow3',
  schoolbookGroups: 'fr.tech.openent.schoolbook.controllers.MessageController|createGroupMessages',
} as const;

/** Couleur des devoirs créés par le cahier de textes lui-même (`homeworkForm.ts`). */
export const DIARY_HOMEWORK_COLOR = '#ff9700';

/** Adresse de l'espace élève d'Exercizer : là où l'élève retrouve l'exercice. */
export const studentLink = (origin: string) => `${origin}/exercizer#/dashboard/student`;

// ── Cahier de textes ──────────────────────────────────────────────────────────

export interface DiaryClass {
  id: string;
  name: string;
}

/** Minuscules, sans accents ni espaces superflus : « CM1  A » = « cm1 a ». */
export function normaliseName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Les classes du cahier de textes qui correspondent aux groupes choisis.
 *
 * Un groupe de partage porte le nom de sa classe suivi du profil (« CM1 A - Élèves »,
 * « 6EME B-Élèves ») ou le nom de sa classe tout court. On retient une classe si un groupe porte
 * EXACTEMENT son nom, ou le commence suivi d'un séparateur (espace, tiret) : « CM1 » ne doit pas
 * attraper le groupe « CM1 A - Élèves » quand la classe « CM1 A » existe aussi.
 */
export function matchClasses(groupNames: string[], classes: DiaryClass[]): string[] {
  const matched = new Set<string>();
  for (const raw of groupNames) {
    const group = normaliseName(raw);
    let best: DiaryClass | undefined;
    for (const klass of classes) {
      const name = normaliseName(klass.name);
      if (!name) continue;
      const fits =
        group === name ||
        (group.startsWith(name) && /^[\s\-–—_]/.test(group.slice(name.length)));
      // Le nom le plus long gagne : « CM1 A » plutôt que « CM1 ».
      if (fits && (!best || name.length > normaliseName(best.name).length)) best = klass;
    }
    if (best) matched.add(best.id);
  }
  // Ordre des classes, pas des groupes : c'est l'ordre affiché.
  return classes.filter((klass) => matched.has(klass.id)).map((klass) => klass.id);
}

/** Matière du cahier de textes. Un intitulé libre a l'identifiant `exceptional`. */
export interface DiarySubject {
  id: string;
  name: string;
  exceptional?: boolean;
}

export interface DiaryNotice {
  structureId: string;
  subject: DiarySubject;
  typeId: number;
  audienceIds: string[];
  /** Publié tout de suite (visible des élèves), ou laissé en brouillon. */
  published: boolean;
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Consigne du devoir : le titre de l'exercice en lien vers l'espace élève, et la période de
 * passation. XHTML (balises fermées) : le cahier de textes convertit ses propres saisies ainsi.
 */
export function noticeDescription(
  subject: Pick<Subject, 'title'>,
  texts: { intro: string; period?: string },
  origin: string,
): string {
  const link = `<a href="${escapeHtml(studentLink(origin))}">${escapeHtml(subject.title)}</a>`;
  const period = texts.period ? `<p>${escapeHtml(texts.period)}</p>` : '';
  return `<p>${escapeHtml(texts.intro)} ${link}</p>${period}`;
}

/** Un corps de `POST /diary/homework` par classe — le devoir ne vise qu'une audience. */
export function diaryHomeworkBodies(notice: DiaryNotice, dueDate: Date, description: string) {
  return notice.audienceIds.map((audienceId) => ({
    subject_id: notice.subject.exceptional ? 'exceptional' : notice.subject.id,
    ...(notice.subject.exceptional ? { exceptional_label: notice.subject.name } : {}),
    structure_id: notice.structureId,
    audience_id: audienceId,
    type_id: notice.typeId,
    due_date: toDateInputValue(dueDate),
    description,
    color: DIARY_HOMEWORK_COLOR,
    estimatedTime: 0,
    is_published: notice.published,
    session_id: null,
  }));
}

// ── Carnet de liaison ─────────────────────────────────────────────────────────

/**
 * Corps de `POST /schoolbook/api/messages/groupes`, à partir des destinataires de la distribution.
 * Les identifiants qui ne sont pas des élèves (un enseignant choisi nommément) sont écartés par
 * le serveur, qui borne tout au périmètre de l'enseignant.
 */
export function schoolbookBody(
  scheduledAt: ScheduledAt,
  message: { subject: string; body: string },
  structureId?: string,
) {
  return {
    subject: message.subject,
    body: message.body,
    validationType: 'READ',
    isPriority: false,
    ...(structureId ? { structureId } : {}),
    groupIds: scheduledAt.groupList.map((group) => group._id),
    studentIds: scheduledAt.userList.map((user) => user._id),
    excludeIds: (scheduledAt.exclude ?? []).map((user) => user._id),
  };
}

// ── Bilan ─────────────────────────────────────────────────────────────────────

/** Ce qui s'est passé pour chacune des deux cases cochées, pour le message final. */
export interface NoticeReport {
  diary?: { created: number; failed: number };
  schoolbook?: { sent: number; withoutRelatives: string[]; failed: boolean };
}

/** Une case cochée a-t-elle échoué, même en partie ? Le message passe alors en avertissement. */
export function reportHasProblem(report: NoticeReport): boolean {
  return (
    (report.diary !== undefined && report.diary.failed > 0) ||
    (report.schoolbook !== undefined &&
      (report.schoolbook.failed || report.schoolbook.withoutRelatives.length > 0))
  );
}
