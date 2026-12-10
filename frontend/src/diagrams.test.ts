// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { DIAGRAM_CLASS, markDiagrams } from './diagrams';
import { playableHtml } from './media';

/** Ce qu'écrit l'éditeur du socle après ```mermaid + Entrée. */
const BLOCK = '<p>Observez :</p><pre><code class="language-mermaid">graph TD\n  A--&gt;B</code></pre>';

const parse = (html: string): HTMLElement =>
  new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body;

describe('diagrammes Mermaid', () => {
  it('enveloppe le bloc de code, sa source restant lisible', () => {
    const root = parse(playableHtml(BLOCK));
    const wrapper = root.querySelector(`div.${DIAGRAM_CLASS}`)!;
    expect(wrapper).not.toBeNull();
    expect(wrapper.querySelector('code')!.textContent).toBe('graph TD\n  A-->B');
    expect(root.textContent).toContain('Observez :');
  });

  it('n’enveloppe pas deux fois', () => {
    const root = parse(BLOCK);
    markDiagrams(root);
    markDiagrams(root);
    expect(root.querySelectorAll(`div.${DIAGRAM_CLASS}`)).toHaveLength(1);
  });

  it('laisse les autres blocs de code tels quels', () => {
    const root = parse(playableHtml('<pre><code class="language-python">print(1)</code></pre>'));
    expect(root.querySelector(`div.${DIAGRAM_CLASS}`)).toBeNull();
    expect(root.querySelector('pre > code')).not.toBeNull();
  });

  it('ne met pas en formule les $ d’un diagramme', () => {
    const root = parse(playableHtml('<pre><code class="language-mermaid">graph LR\n  A[$x$]--&gt;B</code></pre>'));
    expect(root.querySelector('.math-formula')).toBeNull();
  });
});
