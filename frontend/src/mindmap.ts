/**
 * Cartes mentales — règles du grain de type 14, « Carte mentale à compléter ».
 *
 * Une carte est décrite en **XML Wisemapping** (`<map><topic central="true" …><topic …/></topic></map>`),
 * le format du module mindmap et celui que produisent déjà les packs pédagogiques. C'est la forme
 * CANONIQUE : elle seule est enregistrée, pour qu'une carte puisse aller et venir entre les deux
 * modules et entrer dans un `.oeip` sans conversion.
 *
 * L'enseignant, lui, ne saisit pas du XML : il écrit un **plan indenté** (une ligne par nœud, deux
 * espaces par niveau), et coche les étiquettes à masquer. Le plan est donc DÉRIVÉ de la carte à
 * l'ouverture et re-sérialisé à la frappe — d'où l'aller-retour `parseOutline` ⇄ `toOutline`, qui
 * doit être exact.
 *
 * Les étiquettes masquées sont rangées dans `custom_data.zones`, exactement comme les trous d'un
 * texte à trous : la correction automatique des zones s'applique alors telle quelle, sans une ligne
 * de logique nouvelle (cf. `correction.ts#correctZones`).
 *
 * ⚠ Aucun DOM ici : ces règles tournent aussi dans les tests (`environment: 'node'`), et un
 * `DOMParser` les y rendrait muettes. Le XML est lu par un scanner, pas par le navigateur.
 */

import { GrainCustomData, GrainZone } from './types';

/** Un nœud de la carte. `id` est celui du XML — c'est lui qui relie une zone à son étiquette. */
export interface MindmapNode {
  id: number;
  text: string;
  children: MindmapNode[];
}

/** Ce que le composant dessine : une boîte posée, avec son rang de case à compléter s'il y en a. */
export interface MindmapBox {
  id: number;
  /** Les lignes du texte, déjà coupées — un `<text>` SVG ne se coupe pas tout seul. */
  lines: string[];
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
  /** Rang de la case (1, 2, 3…) quand l'étiquette est à compléter, sinon `undefined`. */
  blank?: number;
}

/** Un lien entre deux boîtes, déjà tracé en courbe de Bézier. */
export interface MindmapLink {
  from: number;
  to: number;
  path: string;
}

export interface MindmapLayout {
  boxes: MindmapBox[];
  links: MindmapLink[];
  width: number;
  height: number;
}

/** Ce qui s'affiche à la place d'une étiquette masquée, dans la carte servie à l'élève. */
export const BLANK_LABEL = '…';

// ── Lecture du XML ────────────────────────────────────────────────────────────

const TAG =
  /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*"[^"]*")*)\s*(\/?)>/g;
const ATTRIBUTE = /([\w:.-]+)\s*=\s*"([^"]*)"/g;
const CDATA_TEXT = /<text>\s*(?:<!\[CDATA\[([\s\S]*?)\]\]>|([\s\S]*?))\s*<\/text>/;

function unescapeXml(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function attributes(source: string): Record<string, string> {
  const found: Record<string, string> = {};
  let match: RegExpExecArray | null;
  ATTRIBUTE.lastIndex = 0;
  while ((match = ATTRIBUTE.exec(source))) found[match[1]] = unescapeXml(match[2]);
  return found;
}

/**
 * Lit une carte. Renvoie `null` si le XML ne porte aucun `<topic>` — une carte vide n'est pas une
 * erreur de saisie à signaler ici, c'est l'état d'un grain qu'on vient de créer.
 *
 * Les éléments que Wisemapping ajoute autour (`<note>`, `<icon>`, `<link>`, `<relationship>`) sont
 * ignorés ; seul un `<text>` enfant est retenu, car c'est là que l'éditeur range un libellé de
 * plusieurs lignes au lieu de l'attribut `text`.
 */
export function parseMindmap(xml: string | undefined): MindmapNode | null {
  if (!xml) return null;
  let root: MindmapNode | null = null;
  const stack: MindmapNode[] = [];
  const spans: Array<{ node: MindmapNode; start: number }> = [];
  let match: RegExpExecArray | null;
  TAG.lastIndex = 0;

  while ((match = TAG.exec(xml))) {
    const [full, closing, name, rawAttributes, selfClosing] = match;
    if (name !== 'topic') continue;

    if (closing) {
      const closed = spans.pop();
      stack.pop();
      // Un libellé de plusieurs lignes vit dans un <text> enfant, et prime sur l'attribut.
      if (closed) {
        const inner = xml.slice(closed.start, match.index);
        const text = CDATA_TEXT.exec(inner);
        if (text) closed.node.text = (text[1] ?? unescapeXml(text[2] ?? '')).trim();
      }
      continue;
    }

    const attrs = attributes(rawAttributes);
    const node: MindmapNode = {
      id: Number(attrs.id ?? NaN),
      text: attrs.text ?? '',
      children: [],
    };
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(node);
    else if (!root) root = node;

    if (!selfClosing) {
      stack.push(node);
      spans.push({ node, start: match.index + full.length });
    }
  }

  return root ? withIds(root) : null;
}

/** Tout nœud doit avoir un identifiant stable : c'est la clé d'une étiquette masquée. */
function withIds(root: MindmapNode): MindmapNode {
  let next = 1;
  const used = new Set<number>();
  walk(root, (node) => {
    if (Number.isFinite(node.id) && node.id > 0) used.add(node.id);
  });
  walk(root, (node) => {
    if (Number.isFinite(node.id) && node.id > 0) return;
    while (used.has(next)) next += 1;
    node.id = next;
    used.add(next);
  });
  return root;
}

export function walk(node: MindmapNode, visit: (node: MindmapNode, depth: number) => void, depth = 0): void {
  visit(node, depth);
  node.children.forEach((child) => walk(child, visit, depth + 1));
}

/** Les nœuds de la carte, dans l'ordre de lecture du plan. */
export function flatten(root: MindmapNode | null): Array<{ node: MindmapNode; depth: number }> {
  if (!root) return [];
  const all: Array<{ node: MindmapNode; depth: number }> = [];
  walk(root, (node, depth) => all.push({ node, depth }));
  return all;
}

export function findNode(root: MindmapNode | null, id: number): MindmapNode | undefined {
  return flatten(root).find((entry) => entry.node.id === id)?.node;
}

// ── Écriture du XML ───────────────────────────────────────────────────────────

/**
 * Sérialise une carte au format Wisemapping, positions comprises.
 *
 * Les positions sont CALCULÉES (`layoutMindmap`) plutôt que conservées : le plan indenté ne permet
 * pas de les déplacer, et une carte dont on ajoute une branche doit se réorganiser d'elle-même.
 * Elles restent dans le XML pour que le module mindmap, lui, ouvre la carte telle qu'on la voit
 * ici — sans elles il la remettrait à plat.
 */
export function toMindmapXml(root: MindmapNode | null, name?: string): string {
  if (!root) return '';
  const placed = new Map<number, { x: number; y: number }>();
  layoutMindmap(root).boxes.forEach((box) =>
    placed.set(box.id, { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }),
  );
  const centre = placed.get(root.id) ?? { x: 0, y: 0 };

  const topic = (node: MindmapNode, depth: number, order: number): string => {
    const position = placed.get(node.id);
    const common = `text="${escapeXml(node.text)}" id="${node.id}"`;
    const open =
      depth === 0
        ? `<topic central="true" ${common}>`
        : `<topic position="${(position?.x ?? 0) - centre.x},${(position?.y ?? 0) - centre.y}" order="${order}" ${common}${node.children.length ? '>' : '/>'}`;
    if (depth > 0 && !node.children.length) return open;
    const children = node.children.map((child, index) => topic(child, depth + 1, index)).join('');
    return `${open}${children}</topic>`;
  };

  return `<map name="${escapeXml(name ?? root.text)}" theme="prism" version="tango">${topic(root, 0, 0)}</map>`;
}

// ── Plan indenté ⇄ carte ──────────────────────────────────────────────────────

const INDENT = '  ';

/**
 * Le plan indenté d'une carte : une ligne par nœud, deux espaces par niveau.
 *
 * Pas de puces : une puce devant chaque ligne se retrouverait dans l'étiquette à la moindre
 * maladresse de saisie. `parseOutline` en tolère une, `toOutline` n'en met jamais.
 */
export function toOutline(root: MindmapNode | null): string {
  return flatten(root)
    .map(({ node, depth }) => `${INDENT.repeat(depth)}${node.text}`)
    .join('\n');
}

/**
 * Lit un plan indenté. L'indentation vaut par sa LARGEUR, pas par son nombre de caractères : deux
 * espaces, quatre espaces ou une tabulation désignent le même niveau tant qu'ils sont employés
 * uniformément — un enseignant qui mélange les deux ne doit pas obtenir une carte en escalier.
 *
 * Les identifiants déjà donnés (`known`) sont réemployés quand l'étiquette n'a pas changé de place :
 * sans cela, la moindre frappe casserait le lien entre une étiquette et la zone qui la masque.
 */
export function parseOutline(text: string, known?: MindmapNode | null): MindmapNode | null {
  const lines = text
    .split('\n')
    .map((line) => ({ indent: widthOf(line), text: line.trim().replace(/^[-*•]\s+/, '').trim() }))
    .filter((line) => line.text.length > 0);
  if (!lines.length) return null;

  const previous = flatten(known ?? null);
  const taken = new Set<number>();
  const reuse = (path: string, depth: number): number | undefined => {
    const match = previous.find(
      (entry) => entry.depth === depth && entry.node.text === path && !taken.has(entry.node.id),
    );
    if (match) taken.add(match.node.id);
    return match?.node.id;
  };

  const root: MindmapNode = { id: reuse(lines[0].text, 0) ?? 1, text: lines[0].text, children: [] };
  taken.add(root.id);
  const stack: Array<{ node: MindmapNode; indent: number }> = [{ node: root, indent: lines[0].indent }];

  lines.slice(1).forEach((line) => {
    while (stack.length > 1 && line.indent <= stack[stack.length - 1].indent) stack.pop();
    const parent = stack[stack.length - 1];
    const depth = stack.length;
    const node: MindmapNode = { id: reuse(line.text, depth) ?? 0, text: line.text, children: [] };
    parent.node.children.push(node);
    stack.push({ node, indent: Math.max(line.indent, parent.indent + 1) });
  });

  // Les nœuds sans identifiant repris en reçoivent un libre.
  let next = 1;
  walk(root, (node) => {
    if (node.id > 0) return;
    while (taken.has(next)) next += 1;
    node.id = next;
    taken.add(next);
  });
  return root;
}

/** Largeur de l'indentation d'une ligne : une tabulation vaut deux espaces. */
function widthOf(line: string): number {
  const blanks = /^[\t ]*/.exec(line)?.[0] ?? '';
  return blanks.split('').reduce((total, char) => total + (char === '\t' ? 2 : 1), 0);
}

// ── Mise en page ──────────────────────────────────────────────────────────────

const FONT = 13;
const CHAR = 7.1;
const LINE_HEIGHT = 17;
const PADDING_X = 12;
const PADDING_Y = 8;
const MAX_CHARS = 22;
const MAX_LINES = 3;
const GAP_Y = 10;
const GAP_X = 46;
const MARGIN = 12;

export const MINDMAP_FONT_SIZE = FONT;

/**
 * Coupe une étiquette en lignes. Un `<text>` SVG ne se coupe pas tout seul : sans ce découpage, une
 * étiquette longue déborderait de sa boîte au lieu de passer à la ligne.
 */
export function wrapLabel(text: string, maxChars = MAX_CHARS): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return [''];
  const lines: string[] = [];
  let current = '';
  words.forEach((word) => {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars || !current) current = candidate;
    else {
      lines.push(current);
      current = word;
    }
  });
  lines.push(current);
  if (lines.length <= MAX_LINES) return lines;
  const kept = lines.slice(0, MAX_LINES);
  kept[MAX_LINES - 1] = `${kept[MAX_LINES - 1].slice(0, Math.max(1, maxChars - 1))}…`;
  return kept;
}

const sizeOf = (lines: string[]) => ({
  width: Math.max(56, Math.round(Math.max(...lines.map((line) => line.length)) * CHAR) + PADDING_X * 2),
  height: lines.length * LINE_HEIGHT + PADDING_Y * 2,
});

interface Measured {
  node: MindmapNode;
  lines: string[];
  width: number;
  height: number;
  depth: number;
  children: Measured[];
  /** Hauteur de tout le sous-arbre, gouttières comprises. */
  span: number;
}

function measure(node: MindmapNode, depth: number, blanks: Set<number>): Measured {
  // Une étiquette masquée occupe la place de sa case, pas celle de son texte : sinon la carte
  // servie à l'élève serait un calque décalé de celle de l'enseignant, et les deux ne se
  // superposeraient plus à la correction.
  const lines = blanks.has(node.id) ? ['M'.repeat(10)] : wrapLabel(node.text);
  const { width, height } = sizeOf(lines);
  const children = node.children.map((child) => measure(child, depth + 1, blanks));
  const childrenSpan = children.reduce((total, child) => total + child.span, 0) + GAP_Y * Math.max(0, children.length - 1);
  return {
    node,
    lines: blanks.has(node.id) ? [] : wrapLabel(node.text),
    width,
    height,
    depth,
    children,
    span: Math.max(height, childrenSpan),
  };
}

/**
 * Pose la carte : la racine au centre, ses branches alternativement à droite et à gauche — la
 * disposition que produisent déjà les packs, et celle qu'un lecteur attend d'une carte mentale.
 *
 * Les positions du XML ne sont pas reprises : elles viennent d'éditeurs différents, avec des
 * échelles et des tailles de boîte qui ne sont pas les nôtres, et une carte à moitié posée est
 * illisible. On recalcule tout, ce qui a l'avantage d'être le même dessin partout.
 */
export function layoutMindmap(root: MindmapNode | null, blanks: number[] = []): MindmapLayout {
  if (!root) return { boxes: [], links: [], width: 0, height: 0 };
  const blanked = new Set(blanks);
  const tree = measure(root, 0, blanked);

  const boxes: MindmapBox[] = [];
  const links: MindmapLink[] = [];
  const rank = new Map<number, number>();
  blanks.forEach((id, index) => rank.set(id, index + 1));

  const place = (item: Measured, side: 1 | -1, left: number, centreY: number): void => {
    const x = side === 1 ? left : left - item.width;
    const y = centreY - item.height / 2;
    boxes.push({
      id: item.node.id,
      lines: item.lines,
      x,
      y,
      width: item.width,
      height: item.height,
      depth: item.depth,
      blank: rank.get(item.node.id),
    });

    if (!item.children.length) return;
    const childLeft = side === 1 ? x + item.width + GAP_X : x - GAP_X;
    const total =
      item.children.reduce((sum, child) => sum + child.span, 0) + GAP_Y * (item.children.length - 1);
    let cursor = centreY - total / 2;
    item.children.forEach((child) => {
      const childCentre = cursor + child.span / 2;
      place(child, side, childLeft, childCentre);
      links.push({
        from: item.node.id,
        to: child.node.id,
        path: curve(side === 1 ? x + item.width : x, centreY, childLeft, childCentre, side),
      });
      cursor += child.span + GAP_Y;
    });
  };

  // Les branches de premier niveau alternent : rangs pairs à droite, impairs à gauche.
  const right = tree.children.filter((_, index) => index % 2 === 0);
  const left = tree.children.filter((_, index) => index % 2 === 1);
  const spanOf = (items: Measured[]) =>
    items.reduce((sum, item) => sum + item.span, 0) + GAP_Y * Math.max(0, items.length - 1);
  const height = Math.max(tree.height, spanOf(right), spanOf(left));
  const centreY = height / 2 + MARGIN;

  const rootX = depthWidth(left) + GAP_X * depthCount(left) + MARGIN;
  boxes.push({
    id: tree.node.id,
    lines: tree.lines,
    x: rootX,
    y: centreY - tree.height / 2,
    width: tree.width,
    height: tree.height,
    depth: 0,
    blank: rank.get(tree.node.id),
  });

  const side = (items: Measured[], direction: 1 | -1) => {
    const total = spanOf(items);
    let cursor = centreY - total / 2;
    items.forEach((item) => {
      const itemCentre = cursor + item.span / 2;
      const start = direction === 1 ? rootX + tree.width : rootX;
      const childLeft = direction === 1 ? start + GAP_X : start - GAP_X;
      place(item, direction, childLeft, itemCentre);
      links.push({ from: tree.node.id, to: item.node.id, path: curve(start, centreY, childLeft, itemCentre, direction) });
      cursor += item.span + GAP_Y;
    });
  };
  side(right, 1);
  side(left, -1);

  const minX = Math.min(...boxes.map((box) => box.x));
  const maxX = Math.max(...boxes.map((box) => box.x + box.width));
  const minY = Math.min(...boxes.map((box) => box.y));
  const maxY = Math.max(...boxes.map((box) => box.y + box.height));
  const shiftX = MARGIN - minX;
  const shiftY = MARGIN - minY;
  boxes.forEach((box) => {
    box.x = Math.round(box.x + shiftX);
    box.y = Math.round(box.y + shiftY);
  });
  links.forEach((link) => {
    link.path = shiftPath(link.path, shiftX, shiftY);
  });

  return {
    boxes,
    links,
    width: Math.round(maxX - minX + MARGIN * 2),
    height: Math.round(maxY - minY + MARGIN * 2),
  };
}

/** Largeur occupée par un côté de la carte, pour savoir où poser la racine. */
function depthWidth(items: Measured[]): number {
  let widest = 0;
  const visit = (item: Measured, offset: number) => {
    widest = Math.max(widest, offset + item.width);
    item.children.forEach((child) => visit(child, offset + item.width + GAP_X));
  };
  items.forEach((item) => visit(item, 0));
  return widest;
}

const depthCount = (items: Measured[]) => (items.length ? 1 : 0);

function curve(x1: number, y1: number, x2: number, y2: number, side: 1 | -1): string {
  const middle = x1 + ((x2 - x1) / 2) * 1;
  void side;
  return `M ${round(x1)} ${round(y1)} C ${round(middle)} ${round(y1)}, ${round(middle)} ${round(y2)}, ${round(x2)} ${round(y2)}`;
}

const round = (value: number) => Math.round(value * 10) / 10;

function shiftPath(path: string, dx: number, dy: number): string {
  let index = 0;
  return path.replace(/-?\d+(\.\d+)?/g, (value) => {
    const shifted = Number(value) + (index % 2 === 0 ? dx : dy);
    index += 1;
    return String(round(shifted));
  });
}

// ── Le grain ──────────────────────────────────────────────────────────────────

/** Les étiquettes masquées d'un grain, dans l'ordre où l'élève les rencontre. */
export function blankIds(data: GrainCustomData | undefined): number[] {
  return (data?.zones ?? []).map((zone) => Number(zone.id)).filter((id) => Number.isFinite(id));
}

/**
 * Les zones d'un grain d'après la carte et les étiquettes choisies.
 *
 * L'ordre suit celui de LECTURE de la carte (le plan), et non celui des clics : c'est l'ordre des
 * numéros que l'élève voit, et il ne doit pas dépendre de la façon dont l'enseignant a coché.
 */
export function zonesFromBlanks(root: MindmapNode | null, chosen: Iterable<number>): GrainZone[] {
  const wanted = new Set(chosen);
  return flatten(root)
    .filter(({ node }) => wanted.has(node.id))
    .map(({ node }) => ({ id: node.id, answer: node.text }));
}

/**
 * La carte telle que l'élève la reçoit : les étiquettes masquées y sont remplacées, de sorte que la
 * réponse ne parte JAMAIS au navigateur de l'élève. C'est la jumelle de `blankFillZones` du texte à
 * trous, côté serveur.
 */
export function blankMindmapXml(xml: string | undefined, zones: GrainZone[] | undefined): string {
  if (!xml) return '';
  const hidden = new Set((zones ?? []).map((zone) => String(zone.id)));
  if (!hidden.size) return xml;
  return xml.replace(TAG, (full, closing, name, rawAttributes, selfClosing) => {
    if (name !== 'topic' || closing) return full;
    const attrs = attributes(rawAttributes);
    if (!hidden.has(String(attrs.id))) return full;
    const blanked = rawAttributes.replace(/\stext\s*=\s*"[^"]*"/, ` text="${escapeXml(BLANK_LABEL)}"`);
    return `<${name}${blanked}${selfClosing ? '/' : ''}>`;
  });
}

/**
 * Le grain est-il distribuable ? Une carte sans étiquette masquée n'est pas une question : l'élève
 * n'aurait rien à y faire, et la note tomberait à zéro sur une division par zéro évitée de justesse.
 */
export function mindmapIsAnswerable(data: GrainCustomData | undefined): boolean {
  return !!data?.mindmap_xml && (data.zones ?? []).some((zone) => !!zone.answer);
}
