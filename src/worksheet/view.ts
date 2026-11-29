/**
 * View da worksheet: desenha o modelo no DOM e cuida da edição e do foco.
 * Mudanças de estrutura chamam `render()` de novo (barato para worksheets típicas);
 * saídas e estado de execução são atualizados por grupo.
 */
import { renderOutputs } from '../render/outputs';
import type { Group, Item, Worksheet } from './model';

export interface ViewHandlers {
  /** Enter numa entrada. */
  execute(id: string): void;
  /** Algum texto mudou (marca a worksheet como alterada). */
  changed(): void;
  /** Backspace numa entrada/parágrafo vazio. */
  deleteEmpty(id: string): void;
  /** Delete/Backspace com uma seleção que atravessa vários itens. */
  deleteItems(ids: Set<string>): void;
  toggleSection(id: string): void;
}

type Editable = HTMLTextAreaElement | HTMLElement;

export class WorksheetView {
  private readonly items = new Map<string, HTMLElement>();
  private readonly editors = new Map<string, Editable>();
  currentId: string | null = null;
  private readonly listeners = new AbortController();

  constructor(
    readonly root: HTMLElement,
    private readonly h: ViewHandlers,
  ) {
    // captura: a seleção pode começar numa saída e o foco ficar num editor de antes
    document.addEventListener('keydown', (e) => {
      if ((e.key !== 'Backspace' && e.key !== 'Delete') || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      const ids = this.selectedItems();
      if (!ids) return;
      e.preventDefault();
      e.stopPropagation();
      window.getSelection()?.removeAllRanges();
      this.h.deleteItems(ids);
    }, { capture: true, signal: this.listeners.signal });
    root.addEventListener('click', (e) => this.onClick(e));
  }

  /**
   * Clique fora de um editor (área branca, prompt, saída) sem arrastar: o cursor vai para a
   * entrada daquele item, ou para a mais próxima na vertical. Sem isso o foco ia para o nada e
   * o que se digitava se perdia.
   */
  private onClick(e: MouseEvent): void {
    if (e.button !== 0 || !window.getSelection()?.isCollapsed) return; // arrastou: seleção de texto
    const t = e.target as HTMLElement;
    if (t.closest('[data-editor], button, input, canvas, a')) return;
    const own = t.closest<HTMLElement>('[data-id]');
    const id = own && this.editors.has(own.dataset.id!) && own.offsetParent !== null ? own.dataset.id! : this.nearestEditor(e.clientY);
    if (id) this.focus(id, 'end');
  }

  private nearestEditor(y: number): string | null {
    let best: string | null = null;
    let dist = Infinity;
    for (const id of this.visibleEditors()) {
      const r = this.editors.get(id)!.getBoundingClientRect();
      const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      if (d < dist) [best, dist] = [id, d];
    }
    return best;
  }

  /** Devolve o foco ao último editor usado, sem mexer no cursor dele. */
  refocus(): boolean {
    const ed = this.currentId ? this.editors.get(this.currentId) : undefined;
    if (!ed || ed.offsetParent === null) return false;
    ed.focus();
    return true;
  }

  /** Aba fechada: solta os tratadores globais e o DOM. */
  destroy(): void {
    this.listeners.abort();
    this.root.remove();
  }

  /**
   * Itens cobertos por uma seleção feita com o mouse através da worksheet: todos os que ela
   * toca quando são dois ou mais, ou um só se estiver inteiro dentro dela. Seção só entra
   * inteira; senão contam os filhos. `null` = seleção comum (texto de um editor ou de uma
   * saída), que fica com o comportamento normal.
   */
  selectedItems(): Set<string> | null {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    // texto selecionado dentro de uma entrada: edição comum
    const active = document.activeElement;
    if (active instanceof HTMLTextAreaElement && active.selectionStart !== active.selectionEnd) return null;
    const range = sel.getRangeAt(0);
    const anc = range.commonAncestorContainer;
    const ancEl = anc instanceof Element ? anc : anc.parentElement;
    if (!ancEl || !this.root.contains(ancEl) || ancEl.closest('[data-editor]')) return null;
    const touched: string[] = [];
    let whole = false;
    const visit = (els: Iterable<Element>) => {
      for (const el of els) {
        if (!(el instanceof HTMLElement) || !el.dataset.id || !touches(range, el)) continue;
        const inside = contains(range, el);
        if (el.classList.contains('ws-section') && !inside) {
          visit(el.querySelector(':scope > .ws-section-body')?.children ?? []);
          continue;
        }
        touched.push(el.dataset.id);
        whole ||= inside;
      }
    };
    visit(this.root.children);
    return touched.length >= 2 || (touched.length === 1 && whole) ? new Set(touched) : null;
  }

  render(ws: Worksheet): void {
    this.items.clear();
    this.editors.clear();
    this.root.replaceChildren(...ws.items.map((it) => this.renderItem(it)));
    this.relayout();
  }

  /** Recalcula a altura das entradas (depois de a worksheet aparecer: escondida, não dá para medir). */
  relayout(): void {
    // em lote (escreve tudo, mede tudo, escreve tudo): um layout só, mesmo com centenas de entradas
    const tas = [...this.editors.values()].filter((ed): ed is HTMLTextAreaElement => ed instanceof HTMLTextAreaElement);
    for (const ta of tas) ta.style.height = 'auto';
    const heights = tas.map((ta) => ta.scrollHeight);
    tas.forEach((ta, i) => {
      if (heights[i] > 0) ta.style.height = `${heights[i]}px`;
    });
  }

  setOutputs(g: Group): void {
    const el = this.items.get(g.id)?.querySelector<HTMLElement>(':scope > .ws-outputs');
    if (el) renderOutputs(el, g.outputs, () => this.h.changed());
  }

  setState(id: string, state: 'running' | 'queued' | null): void {
    const el = this.items.get(id);
    if (!el) return;
    el.classList.toggle('running', state === 'running');
    el.classList.toggle('queued', state === 'queued');
  }

  focus(id: string, where: 'start' | 'end' = 'end'): void {
    const ed = this.editors.get(id);
    if (!ed) return;
    ed.focus();
    if (ed instanceof HTMLTextAreaElement) {
      const pos = where === 'start' ? 0 : ed.value.length;
      ed.setSelectionRange(pos, pos);
    } else {
      const range = document.createRange();
      range.selectNodeContents(ed);
      range.collapse(where === 'start');
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
    ed.scrollIntoView({ block: 'nearest' });
    this.currentId = id;
  }

  /** Editores visíveis (fora de seções recolhidas), em ordem de documento. */
  private visibleEditors(): string[] {
    return [...this.root.querySelectorAll<HTMLElement>('[data-editor]')]
      .filter((el) => el.offsetParent !== null)
      .map((el) => el.dataset.editor!);
  }

  private move(id: string, dir: -1 | 1): boolean {
    const ids = this.visibleEditors();
    const target = ids[ids.indexOf(id) + dir];
    if (!target) return false;
    this.focus(target, dir === 1 ? 'start' : 'end');
    return true;
  }

  private renderItem(it: Item): HTMLElement {
    let el: HTMLElement;
    switch (it.kind) {
      case 'group': el = this.renderGroup(it); break;
      case 'text': el = this.renderText(it); break;
      case 'section': el = this.renderSection(it); break;
    }
    el.dataset.id = it.id;
    this.items.set(it.id, el);
    return el;
  }

  private renderGroup(g: Group): HTMLElement {
    const el = div('ws-group');
    const line = div('ws-input');
    const prompt = document.createElement('span');
    prompt.className = 'ws-prompt';
    prompt.textContent = '>';
    const ta = document.createElement('textarea');
    ta.rows = 1;
    ta.spellcheck = false;
    ta.autocapitalize = 'off';
    ta.setAttribute('autocorrect', 'off');
    ta.value = g.input;
    ta.dataset.editor = g.id;
    ta.addEventListener('input', () => {
      g.input = ta.value;
      autosize(ta);
      this.h.changed();
    });
    ta.addEventListener('focus', () => (this.currentId = g.id));
    ta.addEventListener('keydown', (e) => this.onInputKey(e, ta, g.id));
    line.append(prompt, ta);
    const outs = div('ws-outputs');
    renderOutputs(outs, g.outputs, () => this.h.changed());
    el.append(line, outs);
    this.editors.set(g.id, ta);
    return el;
  }

  private onInputKey(e: KeyboardEvent, ta: HTMLTextAreaElement, id: string): void {
    if (e.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      this.h.execute(id);
    } else if (e.key === 'ArrowUp' && !e.shiftKey && ta.value.lastIndexOf('\n', ta.selectionStart - 1) === -1) {
      if (this.move(id, -1)) e.preventDefault();
    } else if (e.key === 'ArrowDown' && !e.shiftKey && ta.value.indexOf('\n', ta.selectionEnd) === -1) {
      if (this.move(id, 1)) e.preventDefault();
    } else if (e.key === 'Backspace' && ta.value === '') {
      e.preventDefault();
      this.h.deleteEmpty(id);
    }
  }

  private renderText(p: { id: string; text: string }): HTMLElement {
    const el = div('ws-text');
    el.contentEditable = 'plaintext-only';
    el.spellcheck = true;
    el.textContent = p.text;
    el.dataset.editor = p.id;
    el.dataset.placeholder = 'Texto';
    el.addEventListener('input', () => {
      p.text = el.innerText.replace(/\n$/, '');
      this.h.changed();
    });
    el.addEventListener('focus', () => (this.currentId = p.id));
    el.addEventListener('keydown', (e) => this.onEditableKey(e, el, p.id, () => p.text === ''));
    this.editors.set(p.id, el);
    return el;
  }

  private onEditableKey(e: KeyboardEvent, el: HTMLElement, id: string, isEmpty: () => boolean): void {
    if (e.isComposing) return;
    const offset = caretOffset(el);
    if (e.key === 'ArrowUp' && offset === 0) {
      if (this.move(id, -1)) e.preventDefault();
    } else if (e.key === 'ArrowDown' && offset === el.innerText.replace(/\n$/, '').length) {
      if (this.move(id, 1)) e.preventDefault();
    } else if (e.key === 'Backspace' && isEmpty()) {
      e.preventDefault();
      this.h.deleteEmpty(id);
    }
  }

  private renderSection(s: Extract<Item, { kind: 'section' }>): HTMLElement {
    const el = div('ws-section');
    el.classList.toggle('collapsed', s.collapsed);
    const head = div('ws-section-head');
    const twisty = document.createElement('button');
    twisty.className = 'ws-twisty';
    twisty.tabIndex = -1;
    twisty.title = s.collapsed ? 'Expandir seção' : 'Recolher seção';
    twisty.addEventListener('mousedown', (e) => e.preventDefault());
    twisty.addEventListener('click', () => this.h.toggleSection(s.id));
    const title = div('ws-section-title');
    title.contentEditable = 'plaintext-only';
    title.textContent = s.title;
    title.dataset.editor = s.id;
    title.dataset.placeholder = 'Seção';
    title.addEventListener('input', () => {
      s.title = title.innerText.replace(/\n/g, ' ').trim();
      this.h.changed();
    });
    title.addEventListener('focus', () => (this.currentId = s.id));
    title.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (s.collapsed) this.h.toggleSection(s.id);
        this.move(s.id, 1);
        return;
      }
      this.onEditableKey(e, title, s.id, () => s.title === '' && s.children.length === 0);
    });
    head.append(twisty, title);
    const body = div('ws-section-body');
    body.append(...s.children.map((c) => this.renderItem(c)));
    el.append(head, body);
    this.editors.set(s.id, title);
    return el;
  }
}

function div(cls: string): HTMLDivElement {
  const d = document.createElement('div');
  d.className = cls;
  return d;
}

function autosize(ta: HTMLTextAreaElement): void {
  ta.style.height = 'auto';
  // fora da página ou escondida, scrollHeight é 0: a entrada ficava com altura zero (sem cursor
  // visível) até a primeira tecla. Fica com a altura natural (rows = 1) até poder medir.
  if (ta.scrollHeight > 0) ta.style.height = `${ta.scrollHeight}px`;
}

/** Posição do cursor (em caracteres) dentro de um contenteditable. */
function caretOffset(el: HTMLElement): number {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return -1;
  const r = sel.getRangeAt(0).cloneRange();
  r.selectNodeContents(el);
  r.setEnd(sel.getRangeAt(0).endContainer, sel.getRangeAt(0).endOffset);
  return r.toString().length;
}

/** A seleção cobre algum conteúdo de `el` (não basta encostar na borda). */
function touches(range: Range, el: Element): boolean {
  if (!range.intersectsNode(el)) return false;
  const r = range.cloneRange();
  const node = document.createRange();
  node.selectNodeContents(el);
  if (r.compareBoundaryPoints(Range.START_TO_START, node) < 0) r.setStart(node.startContainer, node.startOffset);
  if (r.compareBoundaryPoints(Range.END_TO_END, node) > 0) r.setEnd(node.endContainer, node.endOffset);
  return !r.collapsed && r.toString().trim() !== '';
}

/** `el` está inteiro dentro da seleção. */
function contains(range: Range, el: Element): boolean {
  const node = document.createRange();
  node.selectNodeContents(el);
  return range.compareBoundaryPoints(Range.START_TO_START, node) <= 0 && range.compareBoundaryPoints(Range.END_TO_END, node) >= 0;
}
