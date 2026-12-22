import { GrainAnswer } from './types';

export type AssociationSide = 'text_left' | 'text_right';

/**
 * Pose l'étiquette `value` dans la case (`index`, `side`) d'une association.
 *
 * Chaque liste propose toutes les étiquettes, et une étiquette reste unique : si `value` était
 * déjà posée dans une autre case (parmi `sides`, les côtés qui puisent dans le même tas), elle y
 * laisse l'étiquette qu'elle remplace ici — les deux cases échangent leur contenu. Retirer le
 * déjà-posé des listes, comme le faisait l'ancienne IHM, réduisait la dernière liste à un seul
 * choix : la réponse.
 */
export function placeLabel(
  answers: GrainAnswer[],
  index: number,
  side: AssociationSide,
  value: string,
  sides: AssociationSide[],
): GrainAnswer[] {
  const previous = answers[index]?.[side];
  const next = answers.map((item) => ({ ...item }));
  if (value) {
    next.forEach((item, i) =>
      sides.forEach((s) => {
        if ((i !== index || s !== side) && item[s] === value) item[s] = previous || undefined;
      }),
    );
  }
  next[index][side] = value || undefined;
  return next;
}
