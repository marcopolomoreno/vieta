/**
 * View da worksheet: desenha o modelo no DOM e cuida da edição e do foco.
 * Mudanças de estrutura chamam `render()` de novo (barato para worksheets típicas);
 * saídas e estado de execução são atualizados por grupo.
 */
import { dialogOpen } from '../ui/dialog';
import { isContextClick, onlyMod } from '../keys';
import { appendOutputs, renderOutputs } from '../render/outputs';
import { type Group, type Item, type Worksheet, itemsText, selectRange, stepSelection } from './model';
import { findSuperscript } from './superscript';

export interface ViewHandlers {
  /** Enter numa entrada. */
  execute(id: string): void;
  /** Algum texto mudou (marca a worksheet como alterada). */
  changed(): void;
  /** Backspace numa entrada/parágrafo vazio. */
  deleteEmpty(id: string): void;
  /** Delete/Backspace com itens selecionados. */
  deleteItems(ids: Set<string>): void;
  /** Quantos itens estão selecionados (0: a seleção acabou). */
  selectionChanged(count: number): void;
  toggleSection(id: string): void;
}

type Editable = HTMLTextAreaElement | HTMLElement;

/** Largura da faixa do colchete, à esquerda de cada item: clicar nela seleciona o item. */
const MARGIN = 12;
/** Quanto o arrasto precisa sair da linha onde começou para selecionar itens em vez de texto. */
const DRAG_SLACK = 6;
/** Faixa no alto e no pé da worksheet onde o arrasto faz a página rolar. */
const SCROLL_EDGE = 24;

/**
 * ² vindo do compose do sistema (^ e 2 no ABNT2 do Linux) ou colado volta a ser ^2. Mexe direto no
 * valor: um `execCommand` no meio do commit do compose atrasava a tecla seguinte.
 */
function fixSuperscripts(ta: HTMLTextAreaElement): boolean {
  const hit = findSuperscript(ta.value);
  if (!hit) return false;
  const caret = ta.selectionStart + hit.replacement.length - (hit.end - hit.start);
  ta.setRangeText(hit.replacement, hit.start, hit.end, 'preserve');
  ta.setSelectionRange(caret, caret);
  return true;
}

export class WorksheetView {
  private readonly items = new Map<string, HTMLElement>();
  private readonly editors = new Map<string, Editable>();
  private ws: Worksheet = { items: [] };
  currentId: string | null = null;
  private readonly listeners = new AbortController();
  /**
   * Itens inteiros selecionados, da linha `anchor` até a linha `head`. O foco fica na própria
   * worksheet; voltar a um editor desfaz a seleção.
   */
  private selection: { anchor: string; head: string; ids: string[] } | null = null;
  private endDrag: (() => void) | null = null;

  constructor(
    readonly root: HTMLElement,
    private readonly h: ViewHandlers,
  ) {
    const { signal } = this.listeners;
    root.tabIndex = -1;
    // captura no documento: vale mesmo se o foco saiu da worksheet (um botão da barra, p. ex.)
    document.addEventListener('keydown', (e) => this.onSelectionKey(e), { capture: true, signal });
    root.addEventListener('mousedown', (e) => this.onMouseDown(e));
    root.addEventListener('click', (e) => this.onClick(e));
    root.addEventListener('focusin', (e) => {
      if (!this.selection || !(e.target as Element).closest('[data-editor]')) return;
      // arrastando: o WebKit continua a seleção de texto e dá o foco à entrada sob o ponteiro
      if (this.endDrag) this.root.focus({ preventScroll: true });
      else this.clearSelection();
    });
  }

  /**
   * Clique fora de um editor (área branca, saída) sem arrastar: o cursor vai para a entrada
   * daquele item, ou para a mais próxima na vertical. Sem isso o foco ia para o nada e o que se
   * digitava se perdia.
   */
  private onClick(e: MouseEvent): void {
    // arrastou: seleção de itens ou de texto
    if (e.button !== 0 || this.selection || !window.getSelection()?.isCollapsed) return;
    const t = e.target as HTMLElement;
    if (t.closest('[data-editor], button, input, canvas, a')) return;
    const own = t.closest<HTMLElement>('[data-id]');
    const id = own && this.editors.has(own.dataset.id!) && own.offsetParent !== null ? own.dataset.id! : this.rowAt(e.clientY);
    if (id) this.focus(id, 'end');
  }

  // ---------- seleção de itens ----------

  /**
   * Seleciona itens inteiros: clique na margem (colchete ou `>`), Shift+clique, ou arrastar de
   * uma linha para outra, começando em qualquer lugar (inclusive dentro de uma entrada).
   */
  private onMouseDown(e: MouseEvent): void {
    this.endDrag?.();
    if (e.button !== 0 || isContextClick(e)) return;
    const t = e.target as HTMLElement;
    if (t.closest('button, input, canvas, a, .plot')) {
      this.clearSelection();
      return;
    }
    const margin = this.marginItem(e, t);
    const row = margin ?? this.rowAt(e.clientY);
    if (!row) return;
    let anchor = row;
    if (e.shiftKey) {
      const from = this.selection?.anchor ?? this.currentId;
      // Shift+clique na própria linha, sem seleção: seleção de texto comum
      if (from && this.isVisible(from) && (this.selection || from !== row)) {
        anchor = from;
        e.preventDefault();
        this.select(anchor, row);
      }
    } else if (margin) {
      e.preventDefault();
      this.select(margin, margin);
    } else this.clearSelection();
    this.trackDrag(anchor, e.clientY);
  }

  /** Item cuja margem esquerda (colchete ou prompt) recebeu o clique. */
  private marginItem(e: MouseEvent, t: HTMLElement): string | null {
    if (t.classList.contains('ws-prompt')) return t.closest<HTMLElement>('[data-id]')!.dataset.id!;
    // clique na faixa em branco da própria worksheet: vale o item de nível de cima naquela altura
    for (const el of t === this.root ? this.root.children : [t]) {
      if (!(el instanceof HTMLElement) || !el.dataset.id) continue;
      const r = el.getBoundingClientRect();
      if (e.clientY >= r.top && e.clientY <= r.bottom && e.clientX < r.left + MARGIN) return el.dataset.id;
    }
    return null;
  }

  private trackDrag(anchor: string, startY: number): void {
    let y = startY;
    let frame = 0;
    const update = () => {
      if (!this.selection) {
        // ainda dentro da linha de partida: é seleção de texto, que segue o comportamento normal
        const r = this.rowElement(anchor)?.getBoundingClientRect();
        if (!r || (y >= r.top - DRAG_SLACK && y <= r.bottom + DRAG_SLACK)) return;
      }
      const head = this.rowAt(y);
      if (!head || (!this.selection && head === anchor)) return;
      if (head !== this.selection?.head) this.select(anchor, head);
      else window.getSelection()?.removeAllRanges(); // o arrasto nativo continuaria pintando texto
    };
    const scroll = () => {
      const r = this.root.getBoundingClientRect();
      const over = Math.min(0, y - r.top - SCROLL_EDGE) || Math.max(0, y - r.bottom + SCROLL_EDGE);
      if (over && this.selection) {
        this.root.scrollTop += over / 2;
        update();
      }
      frame = requestAnimationFrame(scroll);
    };
    const drag = new AbortController();
    this.endDrag = () => {
      drag.abort();
      cancelAnimationFrame(frame);
      this.endDrag = null;
      this.root.classList.remove('selecting');
      if (this.selection) {
        this.root.focus({ preventScroll: true });
        window.getSelection()?.removeAllRanges();
      }
    };
    const end = () => this.endDrag?.();
    const { signal } = drag;
    window.addEventListener('mousemove', (e) => {
      if (!(e.buttons & 1)) return end(); // o botão foi solto fora da janela
      y = e.clientY;
      update();
      if (this.selection) {
        this.root.classList.add('selecting');
        e.preventDefault();
      }
    }, { signal });
    window.addEventListener('mouseup', end, { signal });
    window.addEventListener('dragstart', end, { signal }); // arrastar texto já selecionado
    frame = requestAnimationFrame(scroll);
  }

  /** Teclas enquanto há itens selecionados. */
  private onSelectionKey(e: KeyboardEvent): void {
    const s = this.selection;
    if (!s || this.root.hidden || e.isComposing || dialogOpen()) return;
    const plain = !e.metaKey && !e.ctrlKey && !e.altKey;
    const cmd = onlyMod(e) && !e.shiftKey ? e.key.toLowerCase() : '';
    const dir = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (plain && (e.key === 'Backspace' || e.key === 'Delete')) this.h.deleteItems(new Set(s.ids));
    else if (plain && (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey))) this.focus(s.head);
    else if (plain && dir && e.shiftKey) this.extend(s.anchor, s.head, dir);
    else if (plain && dir) this.focus(s.head, dir === 1 ? 'end' : 'start');
    else if (cmd === 'c') void navigator.clipboard.writeText(itemsText(this.ws, s.ids));
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  /** ⌘A: seleciona a worksheet inteira. */
  selectAll(): void {
    const rows = this.visibleEditors();
    if (rows.length > 0) this.select(rows[0], rows[rows.length - 1]);
  }

  /** Move a ponta da seleção uma linha. Falso se não há para onde ir. */
  private extend(anchor: string, head: string, dir: -1 | 1): boolean {
    const next = stepSelection(this.ws, anchor, head, dir);
    if (!next) return false;
    this.select(anchor, next);
    this.rowElement(next)?.scrollIntoView({ block: 'nearest' });
    return true;
  }

  private select(anchor: string, head: string): void {
    const ids = selectRange(this.ws, anchor, head);
    if (ids.length === 0) return;
    const before = this.selection?.ids.length;
    this.mark(this.selection?.ids ?? [], false);
    this.mark(ids, true);
    this.selection = { anchor, head, ids };
    this.currentId = head;
    this.root.focus({ preventScroll: true });
    window.getSelection()?.removeAllRanges();
    if (ids.length !== before) this.h.selectionChanged(ids.length);
  }

  clearSelection(): void {
    if (!this.selection) return;
    this.mark(this.selection.ids, false);
    this.selection = null;
    this.h.selectionChanged(0);
  }

  private mark(ids: string[], on: boolean): void {
    for (const id of ids) this.items.get(id)?.classList.toggle('selected', on);
  }

  /** Itens selecionados, ou null se não há seleção de itens. */
  selectedItems(): Set<string> | null {
    return this.selection ? new Set(this.selection.ids) : null;
  }

  /** A linha de um item na tela: o próprio item ou, numa seção, só o título. */
  private rowElement(id: string): HTMLElement | null {
    const el = this.items.get(id);
    return el?.querySelector<HTMLElement>(':scope > .ws-section-head') ?? el ?? null;
  }

  private isVisible(id: string): boolean {
    const ed = this.editors.get(id);
    return !!ed && ed.offsetParent !== null;
  }

  /** Linha (entrada, parágrafo ou título de seção) na altura `y`, ou a mais próxima. */
  private rowAt(y: number): string | null {
    let best: string | null = null;
    let dist = Infinity;
    for (const id of this.visibleEditors()) {
      const r = this.rowElement(id)!.getBoundingClientRect();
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
    this.endDrag?.();
    this.listeners.abort();
    this.root.remove();
  }

  render(ws: Worksheet): void {
    this.endDrag?.();
    this.clearSelection();
    this.ws = ws;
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
    const el = this.outputsOf(g);
    if (el) renderOutputs(el, g.outputs, () => this.h.changed());
  }

  /** Acrescenta saídas às já desenhadas (cálculo em andamento). */
  appendOutputs(g: Group, added: Group['outputs']): void {
    const el = this.outputsOf(g);
    if (el) appendOutputs(el, added, () => this.h.changed());
  }

  private outputsOf(g: Group): HTMLElement | null | undefined {
    return this.items.get(g.id)?.querySelector<HTMLElement>(':scope > .ws-outputs');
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
    const edited = () => {
      g.input = ta.value;
      autosize(ta);
      this.h.changed();
    };
    ta.addEventListener('input', (e) => {
      // durante a composição o texto não se mexe: o ² do ^ e 2 chega assim e é tratado no compositionend
      if (!(e as InputEvent).isComposing) fixSuperscripts(ta);
      edited();
    });
    ta.addEventListener('compositionend', () => {
      if (fixSuperscripts(ta)) edited();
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
    } else if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey
      && ((e.key === 'ArrowUp' && ta.selectionStart === 0) || (e.key === 'ArrowDown' && ta.selectionEnd === ta.value.length))) {
      // Shift+↑/↓ quando o texto já está selecionado até a ponta: passa a selecionar linhas
      if (this.extend(id, id, e.key === 'ArrowUp' ? -1 : 1)) e.preventDefault();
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
