import { describe, expect, it } from 'vitest';

import {
  BLANK_LABEL,
  blankIds,
  blankMindmapXml,
  flatten,
  layoutMindmap,
  mindmapIsAnswerable,
  parseMindmap,
  parseOutline,
  toMindmapXml,
  toOutline,
  wrapLabel,
  zonesFromBlanks,
} from './mindmap';

/** Une carte telle que les packs pédagogiques en produisent (packs/commun/histoire.py). */
const PACK_MAP =
  '<map name="Les accords" theme="prism" version="tango">' +
  '<topic central="true" text="Les accords" id="1" connStyle="1">' +
  '<topic position="230,-130" order="0" text="Dans le groupe nominal" id="2" connStyle="0">' +
  '<topic position="470,-162" order="0" text="Le déterminant" id="3"/>' +
  '<topic position="470,-130" order="1" text="L&apos;adjectif" id="4"/>' +
  '</topic>' +
  '<topic position="-230,-130" order="1" text="Avec le verbe" id="5" connStyle="0">' +
  '<topic position="-470,-162" order="0" text="Le sujet" id="6"/>' +
  '</topic>' +
  '</topic></map>';

describe('parseMindmap', () => {
  it('lit la carte d’un pack, avec ses identifiants', () => {
    const root = parseMindmap(PACK_MAP);
    expect(root?.text).toBe('Les accords');
    expect(root?.id).toBe(1);
    expect(root?.children.map((child) => child.text)).toEqual([
      'Dans le groupe nominal',
      'Avec le verbe',
    ]);
    expect(root?.children[0].children.map((child) => child.id)).toEqual([3, 4]);
  });

  it('déséchappe les entités du XML', () => {
    expect(parseMindmap(PACK_MAP)?.children[0].children[1].text).toBe("L'adjectif");
  });

  it('retient un libellé rangé dans un <text> enfant plutôt que dans l’attribut', () => {
    const xml =
      '<map><topic central="true" text="court" id="1"><text><![CDATA[Un titre sur deux lignes]]></text></topic></map>';
    expect(parseMindmap(xml)?.text).toBe('Un titre sur deux lignes');
  });

  it('ignore ce que Wisemapping ajoute autour des nœuds', () => {
    const xml =
      '<map><topic central="true" text="Racine" id="1"><note text="…"/><icon id="x"/>' +
      '<topic text="Branche" id="2"/></topic><relationship srcTopicId="1" destTopicId="2"/></map>';
    const root = parseMindmap(xml);
    expect(root?.children).toHaveLength(1);
    expect(root?.children[0].text).toBe('Branche');
  });

  it('donne un identifiant aux nœuds qui n’en ont pas, sans écraser ceux qui en ont', () => {
    const root = parseMindmap('<map><topic central="true" text="A"><topic text="B" id="7"/><topic text="C"/></topic></map>');
    const ids = flatten(root).map((entry) => entry.node.id);
    expect(new Set(ids).size).toBe(3);
    expect(ids).toContain(7);
  });

  it('rend null sur une carte vide', () => {
    expect(parseMindmap('')).toBeNull();
    expect(parseMindmap('<map name="vide"/>')).toBeNull();
  });
});

describe('plan indenté', () => {
  it('fait l’aller-retour carte → plan → carte', () => {
    const root = parseMindmap(PACK_MAP);
    const outline = toOutline(root);
    expect(outline.split('\n')).toEqual([
      'Les accords',
      '  Dans le groupe nominal',
      '    Le déterminant',
      "    L'adjectif",
      '  Avec le verbe',
      '    Le sujet',
    ]);
    expect(toOutline(parseOutline(outline))).toBe(outline);
  });

  it('garde les identifiants des étiquettes qui n’ont pas bougé', () => {
    const root = parseMindmap(PACK_MAP);
    const edited = parseOutline(`${toOutline(root)}\n    Le complément`, root);
    const byText = new Map(flatten(edited).map((entry) => [entry.node.text, entry.node.id]));
    expect(byText.get('Le sujet')).toBe(6);
    expect(byText.get('Dans le groupe nominal')).toBe(2);
    // Le nouveau nœud prend un identifiant libre, jamais celui d'un autre.
    expect(byText.get('Le complément')).toBe(7);
  });

  it('admet les tabulations et une indentation de quatre espaces', () => {
    const outline = parseOutline('Racine\n\tA\n\t\tA1\nB');
    expect(toOutline(outline)).toBe('Racine\n  A\n    A1\n  B');
    expect(toOutline(parseOutline('Racine\n    A\n        A1'))).toBe('Racine\n  A\n    A1');
  });

  it('tolère une puce de saisie sans la garder dans l’étiquette', () => {
    expect(parseOutline('- Racine\n  - Branche')?.children[0].text).toBe('Branche');
  });

  it('écarte les lignes vides', () => {
    expect(flatten(parseOutline('Racine\n\n  Branche\n   \n'))).toHaveLength(2);
  });

  it('rend null sur un plan vide', () => {
    expect(parseOutline('   \n\n')).toBeNull();
  });
});

describe('toMindmapXml', () => {
  it('produit un XML que parseMindmap relit à l’identique', () => {
    const root = parseMindmap(PACK_MAP);
    const again = parseMindmap(toMindmapXml(root, 'Les accords'));
    expect(toOutline(again)).toBe(toOutline(root));
    expect(flatten(again).map((entry) => entry.node.id)).toEqual(
      flatten(root).map((entry) => entry.node.id),
    );
  });

  it('échappe le texte des étiquettes', () => {
    const xml = toMindmapXml(parseOutline('Les « a » & les <b>'));
    expect(xml).toContain('&amp;');
    expect(xml).toContain('&lt;b&gt;');
    expect(parseMindmap(xml)?.text).toBe('Les « a » & les <b>');
  });

  it('rend une chaîne vide sans carte', () => {
    expect(toMindmapXml(null)).toBe('');
  });
});

describe('layoutMindmap', () => {
  const root = parseMindmap(PACK_MAP);

  it('pose toutes les boîtes dans le cadre', () => {
    const layout = layoutMindmap(root);
    expect(layout.boxes).toHaveLength(6);
    layout.boxes.forEach((box) => {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(layout.width);
      expect(box.y + box.height).toBeLessThanOrEqual(layout.height);
    });
  });

  it('relie chaque nœud à son parent, une fois', () => {
    const layout = layoutMindmap(root);
    expect(layout.links).toHaveLength(5);
    expect(new Set(layout.links.map((link) => link.to)).size).toBe(5);
  });

  it('alterne les branches de part et d’autre de la racine', () => {
    const layout = layoutMindmap(root);
    const centre = layout.boxes.find((box) => box.id === 1)!;
    const droite = layout.boxes.find((box) => box.id === 2)!;
    const gauche = layout.boxes.find((box) => box.id === 5)!;
    expect(droite.x).toBeGreaterThan(centre.x);
    expect(gauche.x).toBeLessThan(centre.x);
  });

  it('numérote les cases dans l’ordre de lecture, pas dans celui des clics', () => {
    const layout = layoutMindmap(root, [6, 3]);
    const zones = zonesFromBlanks(root, [6, 3]);
    expect(zones.map((zone) => zone.answer)).toEqual(['Le déterminant', 'Le sujet']);
    expect(layout.boxes.find((box) => box.id === 6)?.blank).toBe(1);
    void layout;
    const ordered = layoutMindmap(root, zones.map((zone) => Number(zone.id)));
    expect(ordered.boxes.find((box) => box.id === 3)?.blank).toBe(1);
    expect(ordered.boxes.find((box) => box.id === 6)?.blank).toBe(2);
  });

  it('cache le texte des étiquettes masquées mais leur garde leur place', () => {
    const plein = layoutMindmap(root);
    const troue = layoutMindmap(root, [3]);
    const avant = plein.boxes.find((box) => box.id === 3)!;
    const apres = troue.boxes.find((box) => box.id === 3)!;
    expect(apres.lines).toEqual([]);
    expect(apres.width).toBeGreaterThan(0);
    expect(avant.height).toBe(apres.height);
  });

  it('ne tombe pas sur une carte vide', () => {
    expect(layoutMindmap(null)).toEqual({ boxes: [], links: [], width: 0, height: 0 });
  });
});

describe('wrapLabel', () => {
  it('coupe aux espaces', () => {
    expect(wrapLabel('le groupe nominal et son noyau', 14)).toEqual([
      'le groupe',
      'nominal et son',
      'noyau',
    ]);
  });

  it('ne dépasse jamais trois lignes', () => {
    const lines = wrapLabel('un libellé beaucoup trop long pour tenir dans une seule boîte de carte', 10);
    expect(lines).toHaveLength(3);
    expect(lines[2].endsWith('…')).toBe(true);
  });

  it('garde un mot plus long que la ligne plutôt que de le couper', () => {
    expect(wrapLabel('anticonstitutionnellement', 10)).toEqual(['anticonstitutionnellement']);
  });
});

describe('blankMindmapXml', () => {
  it('remplace le texte des seules étiquettes masquées', () => {
    const blanked = blankMindmapXml(PACK_MAP, [
      { id: 3, answer: 'Le déterminant' },
      { id: 6, answer: 'Le sujet' },
    ]);
    expect(blanked).not.toContain('Le déterminant');
    expect(blanked).not.toContain('Le sujet');
    expect(blanked).toContain('Dans le groupe nominal');
    const root = parseMindmap(blanked);
    expect(root?.children[0].children[0].text).toBe(BLANK_LABEL);
    expect(root?.children[1].children[0].text).toBe(BLANK_LABEL);
    // La structure et les identifiants sont intacts : c'est par eux que la correction recolle.
    expect(flatten(root).map((entry) => entry.node.id)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('rend la carte telle quelle quand rien n’est masqué', () => {
    expect(blankMindmapXml(PACK_MAP, [])).toBe(PACK_MAP);
    expect(blankMindmapXml(undefined, [])).toBe('');
  });

  it('ne touche pas à un nœud dont l’identifiant ressemble à celui d’une zone', () => {
    const blanked = blankMindmapXml(PACK_MAP, [{ id: 3, answer: 'Le déterminant' }]);
    expect(blanked).toContain('text="Les accords"');
    expect(blanked).toContain("text=\"L&apos;adjectif\"");
  });
});

describe('le grain', () => {
  it('relit les identifiants masqués depuis les zones', () => {
    expect(blankIds({ zones: [{ id: 4, answer: 'a' }, { id: 9, answer: 'b' }] })).toEqual([4, 9]);
    expect(blankIds(undefined)).toEqual([]);
  });

  it('n’est distribuable qu’avec une carte ET une étiquette masquée', () => {
    expect(mindmapIsAnswerable(undefined)).toBe(false);
    expect(mindmapIsAnswerable({ mindmap_xml: PACK_MAP, zones: [] })).toBe(false);
    expect(mindmapIsAnswerable({ mindmap_xml: '', zones: [{ id: 3, answer: 'x' }] })).toBe(false);
    expect(mindmapIsAnswerable({ mindmap_xml: PACK_MAP, zones: [{ id: 3, answer: 'x' }] })).toBe(true);
  });
});
