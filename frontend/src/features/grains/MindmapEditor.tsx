import { Alert, Button, FormControl, Label, TextArea } from '@open-ent/react';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  blankIds,
  parseMindmap,
  parseOutline,
  toMindmapXml,
  toOutline,
  zonesFromBlanks,
} from '../../mindmap';
import { GrainCustomData } from '../../types';
import { MindmapView } from './MindmapView';

/**
 * Carte mentale à compléter (type 14), côté enseignant.
 *
 * Deux gestes, pas plus : écrire le PLAN de la carte (une ligne par étiquette, deux espaces par
 * niveau) et cliquer les étiquettes à masquer. L'enseignant ne manipule jamais le XML — mais il
 * peut en coller un, car c'est ce que produisent le module mindmap et les packs pédagogiques, et
 * refaire à la main une carte qu'on a déjà serait absurde.
 *
 * Ce qui est enregistré reste le XML Wisemapping (`mindmap_xml`) : le plan en est dérivé à chaque
 * ouverture. Une seule forme en base, donc rien à réconcilier, et la carte reste lisible par
 * l'autre module.
 */
export function MindmapEditor({
  customData,
  onChange,
}: {
  customData: GrainCustomData;
  onChange: (next: GrainCustomData) => void;
}) {
  const { t } = useTranslation(['exercizer', 'common']);
  const outlineId = useId();
  const pasteId = useId();
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState('');
  const [pasteError, setPasteError] = useState(false);

  const root = useMemo(() => parseMindmap(customData.mindmap_xml), [customData.mindmap_xml]);
  const outline = useMemo(() => toOutline(root), [root]);
  const blanks = blankIds(customData);
  const chosen = useMemo(() => new Set(blanks), [customData.zones]);

  /** Le plan a changé : on resérialise la carte et on réaccorde les étiquettes masquées. */
  const editOutline = (text: string) => {
    const next = parseOutline(text, root);
    // Une étiquette masquée dont la ligne a disparu cesse d'être une zone : `zonesFromBlanks`
    // repart de la carte, donc une zone orpheline ne survit pas à la frappe.
    onChange({
      ...customData,
      mindmap_xml: toMindmapXml(next),
      zones: zonesFromBlanks(next, chosen),
    });
  };

  const toggle = (id: number) => {
    const wanted = new Set(chosen);
    if (wanted.has(id)) wanted.delete(id);
    else wanted.add(id);
    onChange({ ...customData, zones: zonesFromBlanks(root, wanted) });
  };

  const applyPaste = () => {
    const next = parseMindmap(pasted);
    if (!next) {
      setPasteError(true);
      return;
    }
    onChange({ ...customData, mindmap_xml: toMindmapXml(next), zones: [] });
    setPasting(false);
    setPasted('');
    setPasteError(false);
  };

  return (
    <div className="d-flex flex-column gap-16">
      <Alert type="info">{t('exercizer.grain.mindmap.info')}</Alert>

      <FormControl id={outlineId}>
        <Label>{t('exercizer.grain.mindmap.outline')}</Label>
        <p className="small text-muted mb-8">{t('exercizer.grain.mindmap.outline.help')}</p>
        <TextArea
          size="md"
          rows={8}
          value={outline}
          placeholder={t('exercizer.grain.mindmap.outline.placeholder')}
          onChange={(event) => editOutline(event.target.value)}
        />
      </FormControl>

      <div>
        <Button
          type="button"
          variant="ghost"
          color="tertiary"
          onClick={() => setPasting((open) => !open)}
        >
          {t('exercizer.grain.mindmap.paste')}
        </Button>
        {pasting && (
          <FormControl id={pasteId} className="mt-8">
            <Label>{t('exercizer.grain.mindmap.paste.label')}</Label>
            <p className="small text-muted mb-8">{t('exercizer.grain.mindmap.paste.help')}</p>
            <TextArea
              size="md"
              rows={4}
              value={pasted}
              onChange={(event) => {
                setPasted(event.target.value);
                setPasteError(false);
              }}
            />
            {pasteError && (
              <Alert type="danger" className="mt-8">
                {t('exercizer.grain.mindmap.paste.error')}
              </Alert>
            )}
            <Button type="button" color="primary" className="mt-8" onClick={applyPaste}>
              {t('exercizer.grain.mindmap.paste.apply')}
            </Button>
          </FormControl>
        )}
      </div>

      {root ? (
        <section>
          {/* Pas un <Label> : il n'étiquette aucun champ, et hors FormControl le socle lève. */}
          <p className="form-label mb-0">{t('exercizer.grain.mindmap.blanks')}</p>
          <p className="small text-muted mb-8">{t('exercizer.grain.mindmap.blanks.help')}</p>
          <MindmapView
            root={root}
            blanks={blanks}
            selected={chosen}
            onToggle={toggle}
            title={t('exercizer.grain.mindmap.preview')}
          />
          {blanks.length === 0 && (
            <Alert type="warning" className="mt-8">
              {t('exercizer.grain.mindmap.blanks.none')}
            </Alert>
          )}
        </section>
      ) : null}
    </div>
  );
}

export default MindmapEditor;
