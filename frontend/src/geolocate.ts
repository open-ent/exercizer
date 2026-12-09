/**
 * « Localiser sur une carte » (grain de type 15) — règles sans composant.
 *
 * L'élève voit une carte muette et une liste de noms ; il pose chaque nom à la souris (ou au
 * clavier). On mesure, pour chaque lieu, la distance en km entre son point et le vrai lieu ; le
 * résultat de la question est le TOTAL de ces écarts, et la note en découle par un barème :
 *
 *     note = barème × max(0, 1 − total / (km_zero × nombre de lieux))
 *
 * `km_zero` est l'écart MOYEN par lieu qui vaut zéro point : à 0 km partout, la note est pleine ;
 * à `km_zero` de moyenne, elle est nulle. Un lieu non posé compte pour `km_zero`.
 *
 * Projection : la carte doit être LINÉAIRE en longitude et latitude (plate carrée, éventuellement
 * comprimée en x — c'est le cas des fonds livrés et des cartes des packs). Un point de l'image se
 * ramène alors à des coordonnées par une règle de trois sur le cadre `[ouest, sud, est, nord]`. On ne
 * range que des lon/lat, jamais des pixels : la taille d'affichage n'a aucune importance.
 *
 * ⚠ La correction est portée à la lettre dans `practice/AutomaticCorrection.java#geolocate` (site
 * public) : les deux sont vérifiées sur `__fixtures__/correction-cases.json`.
 */

import type { GeoBbox, GeoMap, GeoPlace, GeoPoint, GrainCustomCopyData, GrainCustomData } from './types';

/** Rayon moyen de la Terre (km), celui des packs (`geo.py#RAYON_TERRE`). */
export const EARTH_RADIUS_KM = 6371;

/** Écart moyen par lieu qui vaut zéro point, quand l'enseignant n'en a pas fixé. */
export const DEFAULT_KM_ZERO = 300;

/** Un lieu est compté « juste » (pastille verte) à moins d'un dixième de `km_zero`. */
export const CLOSE_ENOUGH_RATIO = 0.1;

export type BaseMapId = 'france' | 'europe' | 'monde';

/**
 * Les fonds livrés avec le module, générés par `packs/commun-cartes-france/fonds_exercizer.py`.
 * Le cadre est celui de l'attribut `data-bbox` de chaque SVG : les deux doivent rester identiques.
 */
export const BASE_MAPS: Record<BaseMapId, { url: string; bbox: GeoBbox; width: number; height: number }> = {
  france: { url: '/exercizer/public/assets/maps/france.svg', bbox: [-5.4, 41.25, 9.9, 51.25], width: 900, height: 851 },
  europe: { url: '/exercizer/public/assets/maps/europe.svg', bbox: [-25, 34, 45, 72], width: 1000, height: 902 },
  monde: { url: '/exercizer/public/assets/maps/monde.svg', bbox: [-180, -60, 180, 85], width: 1440, height: 580 },
};

export const BASE_MAP_IDS = Object.keys(BASE_MAPS) as BaseMapId[];

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const isBaseMap = (value: unknown): value is BaseMapId =>
  typeof value === 'string' && value in BASE_MAPS;

/** Un cadre utilisable : quatre nombres, ouest < est, sud < nord, dans les bornes du globe. */
export function isValidBbox(bbox: unknown): bbox is GeoBbox {
  if (!Array.isArray(bbox) || bbox.length !== 4 || !bbox.every(isFiniteNumber)) return false;
  const [west, south, east, north] = bbox;
  return west < east && south < north && west >= -180 && east <= 180 && south >= -90 && north <= 90;
}

/** Le cadre de la carte : celui du fond livré, ou celui saisi pour une image. */
export function bboxOf(map: GeoMap | undefined): GeoBbox | null {
  if (!map) return null;
  if (isBaseMap(map.base)) return BASE_MAPS[map.base].bbox;
  return isValidBbox(map.bbox) ? map.bbox : null;
}

/** L'image de la carte : le fond livré, ou l'image choisie (`_guideImage`, comme les zones sur image). */
export function imageOf(map: GeoMap | undefined, guideImage: string | undefined): string | null {
  if (map && isBaseMap(map.base)) return BASE_MAPS[map.base].url;
  return guideImage || null;
}

/** Position RELATIVE dans l'image (0 à 1, origine en haut à gauche) → lon/lat. */
export function relativeToLonLat(fx: number, fy: number, bbox: GeoBbox): { lon: number; lat: number } {
  const [west, south, east, north] = bbox;
  return { lon: west + fx * (east - west), lat: north - fy * (north - south) };
}

/** lon/lat → position relative dans l'image (0 à 1 si le point est dans le cadre). */
export function lonLatToRelative(lon: number, lat: number, bbox: GeoBbox): { x: number; y: number } {
  const [west, south, east, north] = bbox;
  return { x: (lon - west) / (east - west), y: (north - lat) / (north - south) };
}

export const insideBbox = (lon: number, lat: number, bbox: GeoBbox): boolean =>
  lon >= bbox[0] && lon <= bbox[2] && lat >= bbox[1] && lat <= bbox[3];

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Distance orthodromique (haversine), en km. */
export function haversineKm(a: { lon: number; lat: number }, b: { lon: number; lat: number }): number {
  const p1 = toRadians(a.lat);
  const p2 = toRadians(b.lat);
  const dp = toRadians(b.lat - a.lat);
  const dl = toRadians(b.lon - a.lon);
  // Carrés par multiplication et fonctions fdlibm des deux côtés : le port Java (StrictMath) rend
  // le même double, au bit près.
  const sp = Math.sin(dp / 2);
  const sl = Math.sin(dl / 2);
  const h = sp * sp + Math.cos(p1) * Math.cos(p2) * sl * sl;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Arrondi au dixième de km : la valeur montrée, et celle qui entre dans la note (parité TS/Java). */
export const roundKm = (km: number): number => Math.round(km * 10) / 10;

/** `km_zero` utilisable : un nombre strictement positif, sinon la valeur par défaut. */
export function kmZeroOf(data: { km_zero?: unknown } | undefined): number {
  const value = typeof data?.km_zero === 'string' ? Number.parseFloat(data.km_zero) : data?.km_zero;
  return isFiniteNumber(value) && value > 0 ? value : DEFAULT_KM_ZERO;
}

const pointOf = (answers: GeoPoint[] | undefined, id: number): GeoPoint | undefined =>
  (answers ?? []).find(
    (answer) => Number(answer?.id) === id && isFiniteNumber(answer.lon) && isFiniteNumber(answer.lat),
  );

export interface GeolocateCorrection {
  calculated_score: number;
  /** Par rang de lieu : posé à moins de `km_zero / 10`. */
  answers: Record<number, boolean | undefined>;
  /** Par rang de lieu : l'écart en km (au dixième), `null` si le lieu n'a pas été posé. */
  distances: Record<number, number | null>;
  /** Le total des écarts, lieux non posés comptés pour `km_zero`. */
  total_km: number;
  /** Par rang de lieu : le vrai lieu, pour le montrer en relecture (jamais renvoyé par le site public). */
  expected: Record<number, { lon: number; lat: number } | null>;
}

/**
 * Corrige un grain de type 15. `reference` porte les vrais lieux, `filled` les points posés
 * (`answers`, appariés par `id` de lieu).
 */
export function correctGeolocate(
  maxScore: number,
  reference: GrainCustomData,
  filled: GrainCustomCopyData,
): GeolocateCorrection {
  const places = reference.places ?? [];
  const kmZero = kmZeroOf(reference);
  const answers: Record<number, boolean | undefined> = {};
  const distances: Record<number, number | null> = {};
  const expectedPoints: Record<number, { lon: number; lat: number } | null> = {};
  let total = 0;
  places.forEach((place, index) => {
    const given = pointOf(filled.answers, Number(place.id));
    const expected = isFiniteNumber(place.lon) && isFiniteNumber(place.lat);
    expectedPoints[index] = expected ? { lon: place.lon as number, lat: place.lat as number } : null;
    if (!given || !expected) {
      distances[index] = null;
      answers[index] = false;
      total += kmZero;
      return;
    }
    const km = roundKm(haversineKm(place as { lon: number; lat: number }, given));
    distances[index] = km;
    answers[index] = km <= kmZero * CLOSE_ENOUGH_RATIO;
    total += km;
  });
  total = roundKm(total);
  if (places.length === 0 || !isFiniteNumber(maxScore)) {
    return { calculated_score: 0, answers, distances, total_km: total, expected: expectedPoints };
  }
  const score = maxScore * Math.max(0, 1 - total / (kmZero * places.length));
  return {
    calculated_score: Number.isNaN(score) ? 0 : score,
    answers,
    distances,
    total_km: total,
    expected: expectedPoints,
  };
}

/**
 * La copie de l'élève : la carte, son cadre et les NOMS — jamais les coordonnées attendues, qui
 * donneraient la réponse dans la source de la page.
 */
export function blankGeolocate(data: GrainCustomData): GrainCustomCopyData {
  const copy: GrainCustomCopyData = {
    map: data.map ? { ...data.map } : undefined,
    places: (data.places ?? []).map((place) => ({ id: Number(place.id), name: place.name ?? '' })),
    km_zero: kmZeroOf(data),
    answers: [],
  };
  if (data._guideImage) copy._guideImage = data._guideImage;
  return copy;
}

/** Les noms de lieux en double (casse et blancs ignorés) : l'élève ne saurait lequel est lequel. */
export function duplicateNames(places: GeoPlace[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const place of places) {
    const key = (place.name ?? '').trim().toLowerCase();
    if (!key) continue;
    if (seen.has(key)) duplicates.add(place.name.trim());
    seen.add(key);
  }
  return [...duplicates];
}

/**
 * Une question distribuable : une carte, un cadre, au moins un lieu, chaque lieu nommé (sans
 * doublon) et posé DANS le cadre.
 */
export function geolocateIsAnswerable(data: GrainCustomData | undefined): boolean {
  if (!data) return false;
  const bbox = bboxOf(data.map);
  if (!bbox || !imageOf(data.map, data._guideImage)) return false;
  const places = data.places ?? [];
  if (places.length === 0 || duplicateNames(places).length > 0) return false;
  return places.every(
    (place) =>
      !!place.name?.trim() &&
      isFiniteNumber(place.lon) &&
      isFiniteNumber(place.lat) &&
      insideBbox(place.lon, place.lat, bbox),
  );
}

/** Pose (ou déplace) le point de l'élève pour un lieu. */
export function placeAnswer(data: GrainCustomCopyData, id: number, lon: number, lat: number): GrainCustomCopyData {
  const others = (data.answers ?? []).filter((answer) => Number(answer.id) !== id);
  return { ...data, answers: [...others, { id, lon: round6(lon), lat: round6(lat) }] };
}

/** Retire le point de l'élève pour un lieu. */
export function removeAnswer(data: GrainCustomCopyData, id: number): GrainCustomCopyData {
  return { ...data, answers: (data.answers ?? []).filter((answer) => Number(answer.id) !== id) };
}

/** Six décimales : ~10 cm, bien assez, et une copie lisible. */
export const round6 = (value: number): number => Math.round(value * 1e6) / 1e6;

/** Le prochain identifiant libre pour un lieu ajouté par l'enseignant. */
export const nextPlaceId = (places: GeoPlace[]): number =>
  places.reduce((max, place) => Math.max(max, Number(place.id) || 0), -1) + 1;

/** Un nombre de km lisible, à la française : « 1 234 km », « 12,5 km ». */
export function formatKm(km: number, locale = 'fr-FR'): string {
  const digits = km < 100 ? 1 : 0;
  return `${km.toLocaleString(locale, { maximumFractionDigits: digits })} km`;
}
