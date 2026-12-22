import { describe, expect, it } from 'vitest';

import { placeLabel } from './association';

const rows = (...rights: (string | undefined)[]) =>
  rights.map((text_right, i) => ({ text_left: `q${i}`, text_right }));

describe('placeLabel', () => {
  it('pose une étiquette libre sans toucher aux autres lignes', () => {
    expect(placeLabel(rows('a', undefined), 1, 'text_right', 'b', ['text_right'])).toEqual(rows('a', 'b'));
  });

  it("échange avec la ligne où l'étiquette était posée", () => {
    expect(placeLabel(rows('a', 'b', 'c'), 2, 'text_right', 'a', ['text_right'])).toEqual(rows('c', 'b', 'a'));
  });

  it("libère l'autre ligne quand la ligne courante était vide", () => {
    expect(placeLabel(rows('a', undefined), 1, 'text_right', 'a', ['text_right'])).toEqual(rows(undefined, 'a'));
  });

  it('vider une case ne touche pas aux autres', () => {
    expect(placeLabel(rows('a', 'b'), 0, 'text_right', '', ['text_right'])).toEqual(rows(undefined, 'b'));
  });

  it('sans colonne de gauche, les deux côtés partagent le même tas', () => {
    const answers = [{ text_left: 'x', text_right: 'y' }, { text_left: undefined, text_right: undefined }];
    expect(placeLabel(answers, 1, 'text_left', 'y', ['text_left', 'text_right'])).toEqual([
      { text_left: 'x', text_right: undefined },
      { text_left: 'y', text_right: undefined },
    ]);
  });

  it('ne modifie pas le tableau reçu', () => {
    const answers = rows('a', 'b');
    placeLabel(answers, 1, 'text_right', 'a', ['text_right']);
    expect(answers).toEqual(rows('a', 'b'));
  });
});
