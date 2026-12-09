import { Alert, Button } from '@open-ent/react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AutomaticCorrection } from '../../correction';
import {
  bboxOf,
  formatKm,
  imageOf,
  lonLatToRelative,
  placeAnswer,
  relativeToLonLat,
  removeAnswer,
} from '../../geolocate';
import { GeoBbox, GeoPlace, GeoPoint, GrainCustomCopyData } from '../../types';
import { GeolocateMap, MapLink, MapMarker } from '../grains/GeolocateMap';

const pointOf = (data: GrainCustomCopyData, id: number): GeoPoint | undefined =>
  (data.answers ?? []).find((answer) => Number(answer.id) === Number(id));

/**
 * « Localiser sur une carte » (type 15), côté élève.
 *
 * La copie ne porte que les NOMS (`geolocate.ts#blankGeolocate`) : ce composant n'a aucune réponse à
 * cacher. L'élève choisit un nom, puis clique sur la carte ; le nom suivant non posé est alors choisi
 * d'office, de sorte qu'une suite de clics suffit. Un point se déplace en recliquant.
 */
export function GeolocateAnswerFields({
  data,
  onChange,
  readOnly,
}: {
  data: GrainCustomCopyData;
  onChange: (next: GrainCustomCopyData) => void;
  readOnly?: boolean;
}) {
  const { t } = useTranslation(['exercizer', 'common']);
  const places = data.places ?? [];
  const bbox = bboxOf(data.map);
  const image = imageOf(data.map, data._guideImage);
  const firstFree = places.find((place) => !pointOf(data, place.id))?.id ?? places[0]?.id ?? null;
  const [chosen, setChosenState] = useState<number | null>(null);
  const selected = chosen !== null && places.some((place) => place.id === chosen) ? chosen : firstFree;
  // Deux clics rapprochés peuvent précéder le rafraîchissement de l'écran : le second repart de la
  // dernière copie émise et du nom suivant déjà choisi, pas de l'affichage (sinon il reposerait le
  // même nom et effacerait le premier point).
  const latest = useRef(data);
  latest.current = data;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const setChosen = (value: number) => {
    selectedRef.current = value;
    setChosenState(value);
  };

  if (!bbox) return <Alert type="warning">{t('exercizer.grain.geolocate.map.missing')}</Alert>;

  const onPick = (x: number, y: number) => {
    const current = selectedRef.current;
    if (current === null) return;
    const { lon, lat } = relativeToLonLat(x, y, bbox);
    const next = placeAnswer(latest.current, current, lon, lat);
    latest.current = next;
    onChange(next);
    // Le prochain nom à poser, dans l'ordre de la liste ; aucun : on reste sur celui-ci.
    const following = places.find((place) => place.id !== current && !pointOf(next, place.id));
    setChosen(following ? following.id : current);
  };

  const selectedPlace = places.find((place) => place.id === selected);
  return (
    <div className="d-flex flex-column gap-12" data-testid="geolocate-fields">
      {!readOnly && selectedPlace && (
        <p className="mb-0" aria-live="polite">
          {t('exercizer.grain.geolocate.answer.where', { name: selectedPlace.name })}
        </p>
      )}
      <GeolocateMap
        image={image}
        alt={t('exercizer.grain.geolocate.map.alt')}
        markers={givenMarkers(places, data, bbox, readOnly ? null : selected)}
        onPick={readOnly ? undefined : onPick}
        pickLabel={selectedPlace ? t('exercizer.grain.geolocate.answer.where', { name: selectedPlace.name }) : undefined}
      />
      <ol className="list-unstyled d-flex flex-wrap gap-8 m-0" aria-label={t('exercizer.grain.geolocate.places')}>
        {places.map((place, index) => {
          const placed = !!pointOf(data, place.id);
          return (
            <li key={place.id} className="d-flex align-items-center gap-4">
              <Button
                type="button"
                color="primary"
                variant={place.id === selected && !readOnly ? 'filled' : 'outline'}
                aria-pressed={!readOnly && place.id === selected}
                disabled={readOnly}
                onClick={() => setChosen(place.id)}
                data-testid="geolocate-name"
              >
                <span className="exercizer-geolocate-rank me-8" aria-hidden="true">
                  {index + 1}
                </span>
                {place.name}
                {placed && <span className="visually-hidden"> — {t('exercizer.grain.geolocate.answer.placed')}</span>}
                {placed && <span aria-hidden="true"> ✓</span>}
              </Button>
              {placed && !readOnly && (
                <Button
                  type="button"
                  color="tertiary"
                  variant="ghost"
                  size="sm"
                  onClick={() => onChange(removeAnswer(data, place.id))}
                  aria-label={t('exercizer.grain.geolocate.answer.remove', { name: place.name })}
                >
                  ×
                </Button>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export default GeolocateAnswerFields;

function givenMarkers(
  places: GeoPlace[],
  data: GrainCustomCopyData,
  bbox: GeoBbox,
  selected: number | null,
  verdicts?: Record<number, boolean | undefined>,
): MapMarker[] {
  return places.flatMap((place, index) => {
    const point = pointOf(data, place.id);
    if (!point) return [];
    const { x, y } = lonLatToRelative(point.lon, point.lat, bbox);
    const verdict = verdicts?.[index];
    const tone: MapMarker['tone'] =
      verdict === true ? 'right' : verdict === false ? 'wrong' : place.id === selected ? 'selected' : 'given';
    return [{ key: `given-${place.id}`, x, y, label: String(index + 1), title: place.name, tone }];
  });
}

/**
 * Les écarts, lieu par lieu, et leur TOTAL — le résultat de la question. Sert à la relecture dans
 * l'ENT comme au site public (où le serveur rend les mêmes nombres).
 */
export function GeolocateDistances({
  places,
  distances,
  totalKm,
}: {
  places: Array<Pick<GeoPlace, 'id' | 'name'>>;
  distances: Record<number, number | null> | undefined;
  totalKm: number | undefined;
}) {
  const { t, i18n } = useTranslation(['exercizer', 'common']);
  if (totalKm === undefined || totalKm === null) return null;
  return (
    <div className="exercizer-geolocate-distances" data-testid="geolocate-distances">
      <p className="fw-bold mb-4" data-testid="geolocate-total">
        {t('exercizer.grain.geolocate.total', { km: formatKm(totalKm, i18n.language) })}
      </p>
      <ul className="list-unstyled small mb-0">
        {places.map((place, index) => {
          const km = distances?.[index];
          return (
            <li key={place.id}>
              {index + 1}. {place.name} :{' '}
              {km === null || km === undefined ? t('exercizer.grain.geolocate.answer.missing') : formatKm(km, i18n.language)}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Relecture d'une copie corrigée : les points de l'élève, reliés aux vrais lieux quand la correction
 * les connaît (`correction.expected`, présent dans l'ENT seulement), et le tableau des écarts.
 */
export function GeolocateReview({
  data,
  correction,
}: {
  data: GrainCustomCopyData;
  correction: AutomaticCorrection;
}) {
  const { t, i18n } = useTranslation(['exercizer', 'common']);
  const places = data.places ?? [];
  const bbox = bboxOf(data.map);
  if (!bbox) return <Alert type="warning">{t('exercizer.grain.geolocate.map.missing')}</Alert>;

  const given = givenMarkers(places, data, bbox, null, correction.answers);
  const markers: MapMarker[] = [];
  const links: MapLink[] = [];
  places.forEach((place, index) => {
    const expected = correction.expected?.[index];
    if (!expected) return;
    const to = lonLatToRelative(expected.lon, expected.lat, bbox);
    markers.push({ key: `expected-${place.id}`, ...to, label: String(index + 1), title: place.name, tone: 'expected' });
    const point = pointOf(data, place.id);
    const km = correction.distances?.[index];
    if (point && km !== null && km !== undefined) {
      const from = lonLatToRelative(point.lon, point.lat, bbox);
      // Un point presque juste : pas de trait ni d'étiquette, qui recouvriraient les deux repères.
      if (Math.hypot(from.x - to.x, from.y - to.y) > 0.04) {
        links.push({ key: place.id, from, to, label: formatKm(km, i18n.language) });
      }
    }
  });
  // Les points de l'élève PAR-DESSUS les vrais lieux : un point juste reste visible.
  markers.push(...given);

  return (
    <div className="d-flex flex-column gap-12">
      <GeolocateMap
        image={imageOf(data.map, data._guideImage)}
        alt={t('exercizer.grain.geolocate.map.alt')}
        markers={markers}
        links={links}
      />
      <GeolocateDistances places={places} distances={correction.distances} totalKm={correction.total_km} />
    </div>
  );
}

/**
 * Le corrigé : la carte avec les vrais lieux numérotés, et la liste des noms. Sert au corrigé d'une
 * copie et à l'impression ; `withPoints` à faux donne la feuille de l'élève (carte et noms seuls).
 */
export function GeolocateSolution({
  data,
  withPoints = true,
}: {
  data: { map?: GrainCustomCopyData['map']; _guideImage?: string; places?: GeoPlace[] };
  withPoints?: boolean;
}) {
  const { t } = useTranslation(['exercizer', 'common']);
  const places = data.places ?? [];
  const bbox = bboxOf(data.map);
  const markers: MapMarker[] =
    bbox && withPoints
      ? places.flatMap((place, index) =>
          place.lon === undefined || place.lat === undefined
            ? []
            : [
                {
                  key: place.id,
                  ...lonLatToRelative(place.lon, place.lat, bbox),
                  label: String(index + 1),
                  title: place.name,
                  tone: 'expected' as const,
                },
              ],
        )
      : [];
  return (
    <div className="d-flex flex-column gap-8">
      <GeolocateMap image={imageOf(data.map, data._guideImage)} alt={t('exercizer.grain.geolocate.map.alt')} markers={markers} />
      <ol className="mb-0">
        {places.map((place) => (
          <li key={place.id}>{place.name}</li>
        ))}
      </ol>
    </div>
  );
}
