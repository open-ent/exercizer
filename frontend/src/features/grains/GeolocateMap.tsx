import { KeyboardEvent, MouseEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Une carte du grain « Localiser sur une carte » (type 15) et ce qu'on pose dessus.
 *
 * L'image occupe toute la largeur, SANS marge ni recadrage : une position relative (0 à 1) dans le
 * cadre est donc la même dans l'image, ce que suppose la règle de trois de `geolocate.ts`. Les
 * repères sont en HTML (pourcentages), les traits en SVG étiré avec un trait d'épaisseur fixe.
 *
 * Au clavier, la carte prend le focus quand on peut y poser un point : les flèches déplacent un
 * viseur (Maj : par grands pas), Entrée ou Espace pose le point. Sans cela, l'exercice serait
 * réservé à la souris.
 */
export interface MapMarker {
  key: string | number;
  x: number;
  y: number;
  /** Ce qui s'inscrit dans la pastille (un rang), et le nom complet en infobulle. */
  label: string;
  title?: string;
  tone: 'given' | 'selected' | 'expected' | 'right' | 'wrong';
}

export interface MapLink {
  key: string | number;
  from: { x: number; y: number };
  to: { x: number; y: number };
  label?: string;
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));

export function GeolocateMap({
  image,
  alt,
  markers = [],
  links = [],
  onPick,
  pickLabel,
}: {
  image: string | null;
  alt: string;
  markers?: MapMarker[];
  links?: MapLink[];
  /** Pose d'un point, en position relative. Absent : la carte est en lecture seule. */
  onPick?: (x: number, y: number) => void;
  /** Ce que la carte annonce au lecteur d'écran quand elle attend un point. */
  pickLabel?: string;
}) {
  const { t } = useTranslation(['exercizer', 'common']);
  const img = useRef<HTMLImageElement>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);

  if (!image) {
    return (
      <div className="exercizer-geolocate-map is-empty border rounded p-24 text-center text-muted">
        {t('exercizer.grain.geolocate.map.missing')}
      </div>
    );
  }

  const pick = (event: MouseEvent<HTMLDivElement>) => {
    if (!onPick || !img.current) return;
    const rect = img.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    onPick(clamp((event.clientX - rect.left) / rect.width), clamp((event.clientY - rect.top) / rect.height));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!onPick) return;
    const step = event.shiftKey ? 0.05 : 0.01;
    const current = cursor ?? { x: 0.5, y: 0.5 };
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (event.key in moves) {
      event.preventDefault();
      const [dx, dy] = moves[event.key];
      setCursor({ x: clamp(current.x + dx), y: clamp(current.y + dy) });
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onPick(current.x, current.y);
    }
  };

  const interactive = !!onPick;
  return (
    <div
      className={`exercizer-geolocate-map position-relative border rounded overflow-hidden${interactive ? ' is-interactive' : ''}`}
      onClick={interactive ? pick : undefined}
      onKeyDown={interactive ? onKeyDown : undefined}
      onFocus={interactive ? () => setCursor((c) => c ?? { x: 0.5, y: 0.5 }) : undefined}
      onBlur={interactive ? () => setCursor(null) : undefined}
      tabIndex={interactive ? 0 : undefined}
      role={interactive ? 'application' : undefined}
      aria-label={interactive ? pickLabel : undefined}
      data-testid="geolocate-map"
    >
      <img ref={img} src={image} alt={alt} draggable={false} className="d-block w-100 h-auto" />
      {links.length > 0 && (
        <svg
          className="exercizer-geolocate-links position-absolute top-0 start-0 w-100 h-100"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {links.map((link) => (
            <line
              key={link.key}
              x1={link.from.x * 100}
              y1={link.from.y * 100}
              x2={link.to.x * 100}
              y2={link.to.y * 100}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
      )}
      {links
        .filter((link) => link.label)
        .map((link) => (
          <span
            key={`label-${link.key}`}
            className="exercizer-geolocate-distance"
            style={{
              left: `${((link.from.x + link.to.x) / 2) * 100}%`,
              top: `${((link.from.y + link.to.y) / 2) * 100}%`,
            }}
            aria-hidden="true"
          >
            {link.label}
          </span>
        ))}
      {markers.map((marker) => (
        <span
          key={marker.key}
          className={`exercizer-geolocate-marker is-${marker.tone}`}
          style={{ left: `${marker.x * 100}%`, top: `${marker.y * 100}%` }}
          title={marker.title}
          data-testid="geolocate-marker"
        >
          {marker.label}
        </span>
      ))}
      {cursor && (
        <span
          className="exercizer-geolocate-cursor"
          style={{ left: `${cursor.x * 100}%`, top: `${cursor.y * 100}%` }}
          aria-hidden="true"
        />
      )}
    </div>
  );
}

export default GeolocateMap;
