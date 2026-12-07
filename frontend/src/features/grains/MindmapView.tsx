import { useMemo } from 'react';

import { MindmapNode, layoutMindmap } from '../../mindmap';

/**
 * Le dessin d'une carte mentale — le MÊME aux quatre endroits où elle paraît : l'éditeur de
 * l'enseignant, la passation de l'élève, la relecture d'une copie et le corrigé.
 *
 * Dessiné ici, en SVG, et non confié à `@edifice-wisemapping/editor` comme le fait le module
 * mindmap : cet éditeur-là embarque son propre moteur, s'installe sur un `globalThis.designer`
 * unique et vise le plein écran. Trois cartes dans une page de sujet s'y marcheraient dessus, et
 * rien n'en sortirait pour l'impression. Les positions sont recalculées (`layoutMindmap`), donc le
 * dessin ne dépend pas de l'éditeur d'où la carte vient.
 *
 * Une étiquette masquée garde la place de sa boîte : la carte de l'élève et celle de l'enseignant
 * se superposent, et l'œil retrouve au même endroit ce qu'il a complété.
 */
export function MindmapView({
  root,
  blanks = [],
  labels,
  verdicts,
  onToggle,
  selected,
  title,
  className,
}: {
  root: MindmapNode | null;
  /** Les identifiants masqués, dans l'ordre de lecture : leur rang est le numéro de la case. */
  blanks?: number[];
  /** Ce qu'on écrit dans une case : la réponse de l'élève, ou l'étiquette attendue au corrigé. */
  labels?: Record<number, string | undefined>;
  /** Verdict par RANG de case (0 pour la première), tel que la correction le rend. */
  verdicts?: Record<number, boolean | undefined>;
  /** Édition : cliquer une étiquette la masque ou la démasque. */
  onToggle?: (id: number) => void;
  selected?: ReadonlySet<number>;
  title?: string;
  className?: string;
}) {
  const layout = useMemo(() => layoutMindmap(root, blanks), [root, blanks]);
  if (!layout.boxes.length) return null;

  return (
    <div className={`exercizer-mindmap ${className ?? ''}`.trim()}>
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        width="100%"
        style={{ maxWidth: layout.width, height: 'auto' }}
        // En édition la carte CONTIENT des boutons : role="img" en ferait une feuille de
        // l'arbre d'accessibilité et les étiquettes n'y seraient plus atteignables.
        role={onToggle ? 'group' : 'img'}
        aria-label={title}
      >
        {title ? <title>{title}</title> : null}
        {layout.links.map((link) => (
          <path key={`${link.from}-${link.to}`} d={link.path} className="exercizer-mindmap-link" />
        ))}
        {layout.boxes.map((box) => {
          const verdict = box.blank ? verdicts?.[box.blank - 1] : undefined;
          const written = box.blank ? labels?.[box.id] : undefined;
          const lines = box.blank ? (written ? [written] : []) : box.lines;
          const classes = [
            'exercizer-mindmap-box',
            box.depth === 0 ? 'is-root' : box.depth === 1 ? 'is-branch' : 'is-leaf',
            box.blank ? 'is-blank' : '',
            selected?.has(box.id) ? 'is-selected' : '',
            verdict === true ? 'is-right' : verdict === false ? 'is-wrong' : '',
            onToggle ? 'is-clickable' : '',
          ]
            .filter(Boolean)
            .join(' ');

          const shape = (
            <>
              <rect
                x={box.x}
                y={box.y}
                width={box.width}
                height={box.height}
                rx={8}
                className={classes}
              />
              {box.blank ? (
                <text
                  x={box.x + 9}
                  y={box.y + box.height / 2}
                  className="exercizer-mindmap-rank"
                  dominantBaseline="central"
                >
                  {box.blank}
                </text>
              ) : null}
              {lines.map((line, index) => (
                <text
                  key={index}
                  x={box.x + box.width / 2 + (box.blank ? 6 : 0)}
                  y={box.y + box.height / 2 + (index - (lines.length - 1) / 2) * 17}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className={`exercizer-mindmap-text ${box.depth === 0 ? 'is-root' : ''}`.trim()}
                >
                  {line}
                </text>
              ))}
            </>
          );

          if (!onToggle) return <g key={box.id}>{shape}</g>;
          return (
            // Un <g> cliquable et focusable plutôt qu'un <foreignObject> : le clavier parcourt
            // ainsi les étiquettes dans l'ordre de lecture de la carte.
            <g
              key={box.id}
              role="button"
              tabIndex={0}
              aria-pressed={!!box.blank}
              aria-label={root ? labelOf(root, box.id) : undefined}
              className="exercizer-mindmap-target"
              onClick={() => onToggle(box.id)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onToggle(box.id);
                }
              }}
            >
              {shape}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function labelOf(root: MindmapNode, id: number): string | undefined {
  let found: string | undefined;
  const visit = (node: MindmapNode) => {
    if (node.id === id) found = node.text;
    node.children.forEach(visit);
  };
  visit(root);
  return found;
}

export default MindmapView;
