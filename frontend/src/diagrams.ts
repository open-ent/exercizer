/**
 * Les diagrammes Mermaid d'un contenu riche.
 *
 * L'éditeur du socle n'a pas de bloc « diagramme », mais il a le bloc de code de Tiptap : taper
 * ```` ```mermaid ```` puis Entrée ouvre un bloc dont le HTML enregistré est
 * `<pre><code class="language-mermaid">graph TD; A-->B</code></pre>`. C'est aussi ce qu'écrit un
 * pack pédagogique. Exercizer remplace ce bloc par le dessin, partout où il affiche un énoncé.
 *
 * Le rendu se fait en deux temps, parce que Mermaid est asynchrone et lourd (on ne le charge
 * qu'à la première page qui porte un diagramme) alors que le HTML est préparé de façon
 * synchrone puis injecté par React (`dangerouslySetInnerHTML`) :
 *   1. `markDiagrams` enveloppe chaque bloc dans un `div.exercizer-mermaid`, la source restant
 *      lisible dedans — c'est ce que voit l'élève si le dessin échoue ;
 *   2. `watchDiagrams`, branché une fois par page, dessine tout `div.exercizer-mermaid` qui
 *      apparaît dans le document, quel que soit l'écran qui l'y a mis. Quand React réécrit le
 *      HTML, l'enveloppe revient sans son dessin et l'observateur la redessine.
 */

export const DIAGRAM_CLASS = 'exercizer-mermaid';

/** Posé par le rendu : `done`, ou `error` (la source reste affichée). Absent = à dessiner. */
const STATE = 'data-diagram';

const SOURCE_SELECTOR = 'pre > code.language-mermaid';

/** Enveloppe chaque bloc de code Mermaid, pour qu'il soit dessiné une fois dans la page. */
export function markDiagrams(root: HTMLElement): void {
  root.querySelectorAll(SOURCE_SELECTOR).forEach((code) => {
    const pre = code.parentElement!;
    if (pre.parentElement?.classList.contains(DIAGRAM_CLASS)) return;
    const wrapper = root.ownerDocument.createElement('div');
    wrapper.className = DIAGRAM_CLASS;
    pre.replaceWith(wrapper);
    wrapper.append(pre);
  });
}

type Mermaid = typeof import('mermaid').default;
let loading: Promise<Mermaid> | undefined;

function loadMermaid(): Promise<Mermaid> {
  loading ??= import('mermaid').then(({ default: mermaid }) => {
    mermaid.initialize({
      startOnLoad: false,
      // `strict` : pas de clic ni de HTML dans les étiquettes — l'énoncé vient d'un enseignant,
      // mais il est affiché à des élèves et, sur le site public, à n'importe qui.
      securityLevel: 'strict',
      theme: 'default',
      fontFamily: 'inherit',
    });
    return mermaid;
  });
  return loading;
}

let sequence = 0;
let queue: Promise<void> = Promise.resolve();

/**
 * Dessine les diagrammes pas encore dessinés sous `scope`. Mermaid ne supporte pas deux rendus
 * simultanés : les appels sont mis en file. La promesse se résout une fois tout dessiné (ou en
 * échec) — l'impression l'attend avant d'ouvrir la boîte de dialogue.
 */
export function renderDiagrams(scope: ParentNode = document): Promise<void> {
  const pending = Array.from(
    scope.querySelectorAll<HTMLElement>(`.${DIAGRAM_CLASS}:not([${STATE}])`),
  );
  if (pending.length === 0) return queue;
  pending.forEach((wrapper) => wrapper.setAttribute(STATE, 'pending'));
  queue = queue.then(async () => {
    let mermaid: Mermaid;
    try {
      mermaid = await loadMermaid();
    } catch {
      pending.forEach((wrapper) => wrapper.setAttribute(STATE, 'error'));
      return;
    }
    for (const wrapper of pending) {
      if (!wrapper.isConnected) continue;
      const source = wrapper.querySelector('code')?.textContent ?? '';
      try {
        // Une source fausse, passée telle quelle à `render`, laisse au bas de la page le
        // dessin d'erreur de Mermaid : on la refuse avant, la source reste affichée.
        if (!(await mermaid.parse(source, { suppressErrors: true }))) {
          wrapper.setAttribute(STATE, 'error');
          continue;
        }
        const { svg } = await mermaid.render(`exercizer-mermaid-${++sequence}`, source);
        wrapper.innerHTML = svg;
        wrapper.setAttribute(STATE, 'done');
      } catch {
        wrapper.setAttribute(STATE, 'error');
      }
    }
  });
  return queue;
}

/**
 * Surveille la page et dessine chaque diagramme qui y apparaît. À appeler une fois, à l'entrée
 * de l'application ; rien n'est chargé tant qu'aucun diagramme n'apparaît.
 */
export function watchDiagrams(root: HTMLElement = document.body): void {
  let scheduled = false;
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (root.querySelector(`.${DIAGRAM_CLASS}:not([${STATE}])`)) void renderDiagrams(root);
    });
  };
  new MutationObserver(schedule).observe(root, { childList: true, subtree: true });
  schedule();
}
