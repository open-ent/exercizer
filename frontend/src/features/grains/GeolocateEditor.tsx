import { Alert, Button, FormControl, IconButton, Input, Label } from '@open-ent/react';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  BASE_MAP_IDS,
  BaseMapId,
  bboxOf,
  DEFAULT_KM_ZERO,
  duplicateNames,
  imageOf,
  insideBbox,
  kmZeroOf,
  lonLatToRelative,
  nextPlaceId,
  relativeToLonLat,
} from '../../geolocate';

const round4 = (value: number) => Math.round(value * 1e4) / 1e4;
import { GeoBbox, GeoPlace, GrainCustomData } from '../../types';
import { PickImageButton } from '../zones/ZoneParts';
import { GeolocateMap, MapMarker } from './GeolocateMap';

const OWN_IMAGE = 'image';
const BBOX_FIELDS = ['west', 'south', 'east', 'north'] as const;

const parseNumber = (value: string): number | undefined => {
  const parsed = Number.parseFloat(value.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : undefined;
};

/**
 * « Localiser sur une carte » (type 15), côté enseignant.
 *
 * Trois gestes : choisir la carte (un fond livré, ou son image dont on donne le cadre), écrire les
 * noms, et CLIQUER sur la carte pour poser chaque vrai lieu — un clic sans lieu choisi en ajoute un.
 * Les coordonnées restent modifiables à la main, pour qui les connaît plus précisément que son clic.
 */
export function GeolocateEditor({
  customData,
  onChange,
}: {
  customData: GrainCustomData;
  onChange: (next: GrainCustomData) => void;
}) {
  const { t } = useTranslation(['exercizer', 'common']);
  const id = useId();
  const places = customData.places ?? [];
  const [selected, setSelectedState] = useState<number | null>(null);
  // Deux gestes rapprochés (« Ajouter un lieu » puis un clic sur la carte) peuvent arriver avant que
  // l'écran soit redessiné : chacun repart donc du DERNIER contenu émis et du dernier lieu choisi,
  // pas de ceux de l'affichage, sans quoi le second effacerait le premier.
  const latest = useRef(customData);
  latest.current = customData;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const setSelected = (value: number | null) => {
    selectedRef.current = value;
    setSelectedState(value);
  };
  const emit = (next: GrainCustomData) => {
    latest.current = next;
    onChange(next);
  };
  const map = customData.map ?? { base: 'france' };
  const base = map.base ?? null;
  const bbox = bboxOf(map);
  const image = imageOf(map, customData._guideImage);

  const currentPlaces = () => latest.current.places ?? [];
  const setPlaces = (next: GeoPlace[]) => emit({ ...latest.current, places: next });
  const patchPlace = (placeId: number, patch: Partial<GeoPlace>) =>
    setPlaces(currentPlaces().map((place) => (place.id === placeId ? { ...place, ...patch } : place)));

  const chooseMap = (value: string) => {
    if (value === OWN_IMAGE) {
      emit({ ...latest.current, map: { base: null, bbox: map.bbox ?? bbox ?? undefined } });
    } else {
      emit({ ...latest.current, map: { base: value as BaseMapId } });
    }
  };

  const setBbox = (index: number, value: string) => {
    const current: (number | undefined)[] = [...(map.bbox ?? bbox ?? [])];
    current[index] = parseNumber(value);
    emit({ ...latest.current, map: { ...map, base: null, bbox: current as GeoBbox } });
  };

  const onPick = (x: number, y: number) => {
    if (!bbox) return;
    const { lon, lat } = relativeToLonLat(x, y, bbox);
    // Quatre décimales (~10 m) : un clic n'est pas plus précis, et le champ reste lisible.
    const point = { lon: round4(lon), lat: round4(lat) };
    const chosen = selectedRef.current;
    if (chosen !== null && currentPlaces().some((place) => place.id === chosen)) {
      patchPlace(chosen, point);
    } else {
      const placeId = nextPlaceId(currentPlaces());
      setPlaces([...currentPlaces(), { id: placeId, name: '', ...point }]);
      setSelected(placeId);
    }
  };

  const markers: MapMarker[] = bbox
    ? places.flatMap((place, index) => {
        if (place.lon === undefined || place.lat === undefined) return [];
        const { x, y } = lonLatToRelative(place.lon, place.lat, bbox);
        return [
          {
            key: place.id,
            x,
            y,
            label: String(index + 1),
            title: place.name,
            tone: place.id === selected ? ('selected' as const) : ('expected' as const),
          },
        ];
      })
    : [];

  const duplicates = duplicateNames(places);
  const outside = bbox
    ? places.filter(
        (place) =>
          place.lon !== undefined && place.lat !== undefined && !insideBbox(place.lon, place.lat, bbox),
      )
    : [];
  const unplaced = places.filter((place) => place.lon === undefined || place.lat === undefined);

  return (
    <div className="d-flex flex-column gap-16" data-testid="geolocate-editor">
      <FormControl id={`${id}-map`}>
        <Label>{t('exercizer.grain.geolocate.map')}</Label>
        <select
          id={`${id}-map`}
          className="form-select w-auto"
          value={base ?? OWN_IMAGE}
          onChange={(event) => chooseMap(event.target.value)}
        >
          {BASE_MAP_IDS.map((mapId) => (
            <option key={mapId} value={mapId}>
              {t(`exercizer.grain.geolocate.base.${mapId}`)}
            </option>
          ))}
          <option value={OWN_IMAGE}>{t('exercizer.grain.geolocate.base.image')}</option>
        </select>
      </FormControl>

      {base === null && (
        <section className="d-flex flex-column gap-8">
          <div>
            <PickImageButton
              label={t(customData._guideImage ? 'exercizer.grain.geolocate.image.change' : 'exercizer.grain.geolocate.image.pick')}
              onPick={(url) => emit({ ...latest.current, _guideImage: url })}
            />
          </div>
          <p className="small text-muted mb-0">{t('exercizer.grain.geolocate.bbox.help')}</p>
          <div className="d-flex flex-wrap gap-8">
            {BBOX_FIELDS.map((field, index) => (
              <FormControl key={field} id={`${id}-bbox-${field}`} className="exercizer-geolocate-coord">
                <Label>{t(`exercizer.grain.geolocate.bbox.${field}`)}</Label>
                <Input
                  type="number"
                  size="md"
                  step="any"
                  value={map.bbox?.[index] ?? ''}
                  onChange={(event) => setBbox(index, event.target.value)}
                />
              </FormControl>
            ))}
          </div>
          {!bbox && <Alert type="warning">{t('exercizer.grain.geolocate.bbox.invalid')}</Alert>}
        </section>
      )}

      <div>
        <p className="small text-muted mb-8">
          {t(selected !== null ? 'exercizer.grain.geolocate.editor.place' : 'exercizer.grain.geolocate.editor.add')}
        </p>
        <GeolocateMap
          image={image}
          alt={t('exercizer.grain.geolocate.map.alt')}
          markers={markers}
          onPick={bbox ? onPick : undefined}
          pickLabel={t('exercizer.grain.geolocate.editor.add')}
        />
      </div>

      <section>
        <p className="form-label">{t('exercizer.grain.geolocate.places')}</p>
        <ol className="list-unstyled d-flex flex-column gap-8 m-0">
          {places.map((place, index) => (
            <li
              key={place.id}
              className={`exercizer-geolocate-place d-flex flex-wrap align-items-end gap-8 p-8 rounded${place.id === selected ? ' is-selected' : ''}`}
            >
              <span className="exercizer-geolocate-rank" aria-hidden="true">
                {index + 1}
              </span>
              <FormControl id={`${id}-name-${place.id}`} className="flex-fill">
                <Label>{t('exercizer.grain.geolocate.place.name', { rank: index + 1 })}</Label>
                <Input
                  type="text"
                  size="md"
                  value={place.name}
                  onFocus={() => setSelected(place.id)}
                  onChange={(event) => patchPlace(place.id, { name: event.target.value })}
                />
              </FormControl>
              <FormControl id={`${id}-lat-${place.id}`} className="exercizer-geolocate-coord">
                <Label>{t('exercizer.grain.geolocate.place.lat')}</Label>
                <Input
                  type="number"
                  size="md"
                  step="any"
                  value={place.lat ?? ''}
                  onChange={(event) => patchPlace(place.id, { lat: parseNumber(event.target.value) })}
                />
              </FormControl>
              <FormControl id={`${id}-lon-${place.id}`} className="exercizer-geolocate-coord">
                <Label>{t('exercizer.grain.geolocate.place.lon')}</Label>
                <Input
                  type="number"
                  size="md"
                  step="any"
                  value={place.lon ?? ''}
                  onChange={(event) => patchPlace(place.id, { lon: parseNumber(event.target.value) })}
                />
              </FormControl>
              <Button
                type="button"
                color="primary"
                variant={place.id === selected ? 'filled' : 'outline'}
                aria-pressed={place.id === selected}
                onClick={() => setSelected(place.id === selected ? null : place.id)}
              >
                {t('exercizer.grain.geolocate.place.locate')}
              </Button>
              <IconButton
                aria-label={t('exercizer.grain.geolocate.place.remove', { name: place.name || index + 1 })}
                color="danger"
                variant="ghost"
                icon={<span aria-hidden="true">×</span>}
                onClick={() => {
                  setPlaces(currentPlaces().filter((other) => other.id !== place.id));
                  if (selectedRef.current === place.id) setSelected(null);
                }}
              />
            </li>
          ))}
        </ol>
        <Button
          type="button"
          color="tertiary"
          variant="ghost"
          onClick={() => {
            const placeId = nextPlaceId(currentPlaces());
            setPlaces([...currentPlaces(), { id: placeId, name: '' }]);
            setSelected(placeId);
          }}
        >
          + {t('exercizer.grain.geolocate.place.add')}
        </Button>
      </section>

      {duplicates.length > 0 && (
        <Alert type="warning">{t('exercizer.grain.geolocate.duplicates', { names: duplicates.join(', ') })}</Alert>
      )}
      {outside.length > 0 && (
        <Alert type="warning">
          {t('exercizer.grain.geolocate.outside', { names: outside.map((place) => place.name).join(', ') })}
        </Alert>
      )}
      {unplaced.length > 0 && <Alert type="info">{t('exercizer.grain.geolocate.unplaced')}</Alert>}

      <FormControl id={`${id}-kmzero`} className="exercizer-geolocate-coord">
        <Label>{t('exercizer.grain.geolocate.kmzero')}</Label>
        <Input
          type="number"
          size="md"
          min={1}
          step={10}
          value={customData.km_zero ?? DEFAULT_KM_ZERO}
          onChange={(event) =>
            emit({ ...latest.current, km_zero: parseNumber(event.target.value) ?? kmZeroOf(undefined) })
          }
        />
      </FormControl>
      <p className="small text-muted mb-0">
        {t('exercizer.grain.geolocate.kmzero.help', { km: kmZeroOf(customData) })}
      </p>
    </div>
  );
}

export default GeolocateEditor;
