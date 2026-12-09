import { describe, expect, it } from 'vitest';

import { automaticCorrection } from './correction';
import {
  BASE_MAPS,
  blankGeolocate,
  bboxOf,
  correctGeolocate,
  DEFAULT_KM_ZERO,
  duplicateNames,
  geolocateIsAnswerable,
  haversineKm,
  isValidBbox,
  lonLatToRelative,
  placeAnswer,
  relativeToLonLat,
  removeAnswer,
} from './geolocate';
import { defaultCustomData, GRAIN } from './grains';
import { initialCopyData } from './schedule';
import { Grain, GrainCustomData } from './types';

const PARIS = { lon: 2.3522, lat: 48.8566 };
const LYON = { lon: 4.8357, lat: 45.764 };
const MARSEILLE = { lon: 5.3698, lat: 43.2965 };

const france: GrainCustomData = {
  map: { base: 'france' },
  km_zero: 200,
  places: [
    { id: 0, name: 'Paris', ...PARIS },
    { id: 1, name: 'Lyon', ...LYON },
  ],
};

describe('distances', () => {
  it('mesure Paris – Lyon à 392 km environ', () => {
    expect(haversineKm(PARIS, LYON)).toBeGreaterThan(388);
    expect(haversineKm(PARIS, LYON)).toBeLessThan(396);
  });

  it('vaut zéro pour un même point', () => {
    expect(haversineKm(LYON, LYON)).toBe(0);
  });
});

describe('projection linéaire', () => {
  it('aller-retour position relative ↔ lon/lat', () => {
    const bbox = BASE_MAPS.france.bbox;
    const { x, y } = lonLatToRelative(LYON.lon, LYON.lat, bbox);
    const back = relativeToLonLat(x, y, bbox);
    expect(back.lon).toBeCloseTo(LYON.lon, 9);
    expect(back.lat).toBeCloseTo(LYON.lat, 9);
  });

  it('le coin haut-gauche est (ouest, nord)', () => {
    expect(relativeToLonLat(0, 0, [-10, 40, 10, 50])).toEqual({ lon: -10, lat: 50 });
    expect(relativeToLonLat(1, 1, [-10, 40, 10, 50])).toEqual({ lon: 10, lat: 40 });
  });

  it('refuse un cadre inversé ou incomplet', () => {
    expect(isValidBbox([10, 40, -10, 50])).toBe(false);
    expect(isValidBbox([0, 0, 1])).toBe(false);
    expect(bboxOf({ base: null, bbox: [-10, 40, 10, 50] })).toEqual([-10, 40, 10, 50]);
    expect(bboxOf({ base: 'monde' })).toEqual(BASE_MAPS.monde.bbox);
  });
});

describe('correction', () => {
  it('note pleine quand tout est posé pile', () => {
    const result = correctGeolocate(4, france, { answers: [{ id: 0, ...PARIS }, { id: 1, ...LYON }] });
    expect(result.calculated_score).toBe(4);
    expect(result.total_km).toBe(0);
    expect(result.answers).toEqual({ 0: true, 1: true });
  });

  it('le total des km fait la note, dégressive jusqu’à km_zero de moyenne', () => {
    // Lyon posé à Marseille (~278 km) : total ≈ 278 sur 2 × 200 = 400 → note ≈ 4 × (1 − 0,695).
    const result = correctGeolocate(4, france, { answers: [{ id: 0, ...PARIS }, { id: 1, ...MARSEILLE }] });
    expect(result.distances[0]).toBe(0);
    expect(result.distances[1]).toBeGreaterThan(270);
    expect(result.distances[1]).toBeLessThan(285);
    expect(result.total_km).toBe(result.distances[1]);
    expect(result.calculated_score).toBeCloseTo(4 * (1 - result.total_km / 400), 9);
    expect(result.answers).toEqual({ 0: true, 1: false });
  });

  it('un lieu non posé compte pour km_zero', () => {
    const result = correctGeolocate(2, france, { answers: [{ id: 0, ...PARIS }] });
    expect(result.distances[1]).toBeNull();
    expect(result.total_km).toBe(200);
    expect(result.calculated_score).toBe(1);
  });

  it('jamais de note négative', () => {
    const far = { lon: 100, lat: 10 };
    const result = correctGeolocate(2, france, { answers: [{ id: 0, ...far }, { id: 1, ...far }] });
    expect(result.calculated_score).toBe(0);
    expect(result.total_km).toBeGreaterThan(10000);
  });

  it('km_zero absent : la valeur par défaut', () => {
    const result = correctGeolocate(1, { ...france, km_zero: undefined }, {});
    expect(result.total_km).toBe(2 * DEFAULT_KM_ZERO);
  });

  it('passe par automaticCorrection', () => {
    const result = automaticCorrection(GRAIN.GEOLOCATE, 4, france, { answers: [{ id: 1, ...LYON }, { id: 0, ...PARIS }] });
    expect(result.calculated_score).toBe(4);
    expect(result.total_km).toBe(0);
  });
});

describe('copie de l’élève', () => {
  it('ne contient AUCUNE coordonnée attendue', () => {
    const copy = blankGeolocate(france);
    expect(copy.places).toEqual([
      { id: 0, name: 'Paris' },
      { id: 1, name: 'Lyon' },
    ]);
    expect(JSON.stringify(copy)).not.toContain('48.85');
    expect(copy.answers).toEqual([]);
  });

  it('est celle que fait la distribution', () => {
    const grain = { id: 1, subject_id: 1, grain_type_id: GRAIN.GEOLOCATE, order_by: 1, grain_data: { custom_data: france } } as Grain;
    const copy = initialCopyData(grain);
    expect(JSON.stringify(copy)).not.toContain('4.8357');
    expect(copy.places?.map((place) => place.name)).toEqual(['Paris', 'Lyon']);
  });

  it('pose, déplace et retire un point', () => {
    let copy = blankGeolocate(france);
    copy = placeAnswer(copy, 1, 4, 45);
    copy = placeAnswer(copy, 1, 4.5, 45.5);
    expect(copy.answers).toEqual([{ id: 1, lon: 4.5, lat: 45.5 }]);
    copy = removeAnswer(copy, 1);
    expect(copy.answers).toEqual([]);
  });
});

describe('question distribuable', () => {
  it('accepte une carte calée avec des lieux dans le cadre', () => {
    expect(geolocateIsAnswerable(france)).toBe(true);
  });

  it('refuse un grain neuf, un lieu hors cadre, un nom en double, une image sans cadre', () => {
    expect(geolocateIsAnswerable(defaultCustomData(GRAIN.GEOLOCATE))).toBe(false);
    expect(geolocateIsAnswerable({ ...france, places: [{ id: 0, name: 'Tokyo', lon: 139.7, lat: 35.7 }] })).toBe(false);
    expect(
      geolocateIsAnswerable({ ...france, places: [{ id: 0, name: 'Lyon', ...LYON }, { id: 1, name: ' lyon', ...LYON }] }),
    ).toBe(false);
    expect(geolocateIsAnswerable({ ...france, map: { base: null }, _guideImage: '/x.png' })).toBe(false);
    expect(duplicateNames([{ id: 0, name: 'Lyon' }, { id: 1, name: 'LYON ' }])).toEqual(['LYON']);
  });
});
