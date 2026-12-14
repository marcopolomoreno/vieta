/**
 * Uma worksheet aberta numa aba: modelo, view, kernel próprio, arquivo e alterações.
 * O App (app.ts) cuida das abas e repassa a esta os comandos de menu, barra e teclado.
 */
import { serialize } from './formats/cws';
import { IMPORTED } from './formats/import';
import { Kernel, type KernelStatus } from './kernel/client';
import type { Output } from './kernel/engine';
import * as platform from './platform';
import {
  type Group, type Item, type Worksheet, emptyWorksheet, group, groups, inheritPlotSizes, insertAfter, insertBefore, isBlank, locate,
  nextGroup, outdent, para, remove, removeMany, wrapInSection,
} from './worksheet/model';
import { WorksheetView } from './worksheet/view';
import { baseName } from './tabs';

/** Extensão antiga das worksheets do Vieta (quando se chamava Calc). */
const LEGACY = /\.cws$/i;

export const APP_NAME = 'Vieta';
export const APP_VERSION = '0.1.0';

export interface SheetHost {
  /** Exigir `;`/`:` no fim de cada instrução (preferência do app, vale para todas as abas). */
  readonly strictTerminator: boolean;
  /** Nome, alterações, estado do kernel ou status mudaram: redesenhar aba, título e rodapé. */
  changed(sheet: Sheet): void;
  /** A worksheet foi editada de novo (mesmo já estando com alterações): para o rascunho do navegador. */
  edited?(sheet: Sheet): void;
  /** Só o texto do rodapé mudou (muda a cada passo de um arrasto: não redesenhar o resto). */
  footerChanged(sheet: Sheet): void;
}

export class Sheet {
  private ws: Worksheet = emptyWorksheet();
  path: string | null = null;
  /** Nome do .mws de origem, quando a worksheet foi importada e ainda não salva como .vws. */
  importedFrom: string | null = null;
  /** `importedFrom` é o nome de um rascunho recuperado do navegador, não de um arquivo importado. */
  private isDraft = false;
  /** Pasta do arquivo aberto (.vws ou importado): base dos caminhos relativos. */
  private folder: string | null = null;
  dirty = false;
  /** Muda a cada interrupção/restart para abortar um "executar tudo" em curso. */
  private runToken = 0;
  readonly kernel: Kernel;
  readonly view: WorksheetView;
  /** Textos do rodapé desta aba. */
  statusLeft = 'Pronto';
  statusRight = '';
  /** Dica no rodapé enquanto há itens selecionados. */
  private selectionHint: string | null = null;
  kernelBusy = false;
  /** Atualiza o "Tempo:" do rodapé enquanto um cálculo roda. */
  private clock: number | undefined;
  /** Rolagem guardada enquanto a aba está escondida. */
  scrollTop = 0;
  /** Estado antes da última exclusão, enquanto nada mais foi editado (⌘Z desfaz). */
  private undoDelete: { items: Item[]; focus: string } | null = null;

  constructor(
    /** Número do "Sem título (n)". */
    readonly untitled: number,
    private readonly host: SheetHost,
    /** Onde a worksheet entra na página (antes de desenhar, para as entradas terem altura). */
    parent: HTMLElement,
    opts: { eager?: boolean } = {},
  ) {
    const root = document.createElement('div');
    root.className = 'sheet';
    parent.append(root);
    root.setAttribute('role', 'tabpanel');
    root.setAttribute('aria-label', 'Worksheet');
    this.view = new WorksheetView(root, {
      execute: (id) => void this.executeGroup(id, true),
      changed: () => {
        this.undoDelete = null;
        this.markDirty();
      },
      deleteEmpty: (id) => this.deleteItem(id),
      deleteItems: (ids) => this.deleteItems(ids),
      selectionChanged: (n) => {
        this.selectionHint = n === 0 ? null : `${n} ${n === 1 ? 'item selecionado' : 'itens selecionados'} — ⌫ apaga, esc cancela`;
        this.host.footerChanged(this);
      },
      toggleSection: (id) => this.toggleSection(id),
    });
    this.kernel = new Kernel(opts);
    if (opts.eager) this.statusLeft = 'Iniciando o kernel…';
    this.kernel.onStatus((s, info) => this.onKernelStatus(s, info));
    this.view.render(this.ws);
  }

  get root(): HTMLElement {
    return this.view.root;
  }

  /** Texto à esquerda no rodapé. */
  get footer(): string {
    return this.selectionHint ?? this.statusLeft;
  }

  /** Aba nova que ninguém tocou: abrir um arquivo pode usá-la em vez de criar outra. */
  get pristine(): boolean {
    return !this.path && !this.importedFrom && !this.dirty;
  }

  /** Foco no último editor usado (cursor onde estava) ou, se não houver, no primeiro grupo. */
  refocus(): void {
    if (!this.view.refocus()) this.focus();
  }

  focus(): void {
    const id = this.view.currentId ?? groups(this.ws)[0]?.id ?? this.ws.items[0].id;
    this.view.focus(id);
  }

  dispose(): void {
    this.runToken++;
    window.clearInterval(this.clock);
    this.kernel.dispose();
    this.view.destroy();
  }

  // ---------- execução ----------

  async executeGroup(id: string, advance: boolean): Promise<void> {
    const loc = locate(this.ws, id);
    if (!loc || loc.item.kind !== 'group') return;
    const g = loc.item;
    if (advance) this.advanceFrom(g);
    await this.run(g);
  }

  async executeCurrent(): Promise<void> {
    const id = this.view.currentId;
    if (id) await this.executeGroup(id, true);
  }

  async executeAll(): Promise<void> {
    const token = this.runToken;
    for (const g of groups(this.ws)) {
      if (token !== this.runToken) return;
      await this.run(g);
    }
  }

  interrupt(): void {
    this.runToken++;
    this.kernel.interrupt();
  }

  restartKernel(): void {
    this.runToken++;
    this.kernel.restart();
  }

  /**
   * Grava um arquivo pedido pela worksheet (ExportMatrix, writedata). Caminho relativo é
   * relativo à pasta da worksheet (ou da pasta pessoal, se ela ainda não foi salva).
   * Devolve a mensagem de erro no formato do Maple, ou null.
   */
  private async writeDataFile(path: string, text: string): Promise<string | null> {
    try {
      await platform.writeText(await this.resolvePath(path), text);
      return null;
    } catch (err) {
      return `Error, (in ExportMatrix) file or directory does not exist or cannot be written: ${path} (${String(err)})`;
    }
  }

  private async resolvePath(p: string): Promise<string> {
    if (p.startsWith('/')) return p;
    const home = await platform.homeDir();
    if (p.startsWith('~/')) return `${home}/${p.slice(2)}`;
    const base = this.folder ?? home;
    return `${base}/${p.replace(/^\.\//, '')}`;
  }

  private async run(g: Group): Promise<void> {
    if (g.input.trim() === '') {
      if (g.outputs.length > 0) {
        g.outputs = [];
        this.view.setOutputs(g);
        this.markDirty();
      }
      return;
    }
    this.view.setState(g.id, 'queued');
    const live = new LiveOutputs(g, this.view, () => this.markDirty());
    const res = await this.kernel.evaluate(g.input, { implicitTerminator: !this.host.strictTerminator }, (added) => live.add(added));
    const shown = live.finish(res.outputs);
    for (const f of res.files) {
      const err = await this.writeDataFile(f.path, f.text);
      if (err) g.outputs.push({ kind: 'error', text: err });
    }
    this.view.setState(g.id, null);
    // o que apareceu durante o cálculo não é desenhado de novo
    if (shown > 0) this.view.appendOutputs(g, g.outputs.slice(shown));
    else this.view.setOutputs(g);
    this.markDirty();
    if (res.heapBytes > 0) this.setStatus(undefined, `Tempo: ${(res.ms / 1000).toFixed(2)}s`);
  }

  /** Depois de Enter: vai para o próximo grupo, criando um se este for o último (como no Maple). */
  private advanceFrom(g: Group): void {
    let next = nextGroup(this.ws, g.id);
    if (!next) {
      next = group();
      insertAfter(this.ws, g.id, next);
      this.view.render(this.ws);
    }
    this.view.focus(next.id, 'end');
  }

  private onKernelStatus(s: KernelStatus, info?: string): void {
    const label = { starting: 'Iniciando o kernel…', ready: 'Pronto', busy: 'Calculando…', failed: 'O motor de cálculo não carregou' }[s];
    this.kernelBusy = s === 'busy';
    // 'busy' vem no começo de cada grupo: o relógio recomeça com ele
    window.clearInterval(this.clock);
    if (this.kernelBusy) this.startClock();
    this.setStatus((info ? `${label} — ${info}` : label));
  }

  /** Segundos corridos no rodapé; ao terminar, `run` troca pelo tempo medido no kernel. */
  private startClock(): void {
    const start = performance.now();
    const show = () => {
      const text = `Tempo: ${Math.floor((performance.now() - start) / 1000)}s`;
      if (text === this.statusRight) return;
      this.statusRight = text;
      this.host.footerChanged(this);
    };
    show();
    this.clock = window.setInterval(show, 200);
  }

  private setStatus(left?: string, right?: string): void {
    if (left !== undefined) this.statusLeft = left;
    if (right !== undefined) this.statusRight = right;
    this.host.changed(this);
  }

  // ---------- edição ----------

  insertGroup(where: 'after' | 'before'): void {
    const g = group();
    const cur = this.view.currentId;
    if (where === 'before' && cur) insertBefore(this.ws, cur, g);
    else insertAfter(this.ws, cur, g);
    this.structureChanged(g.id);
  }

  insertText(): void {
    const cur = this.view.currentId;
    const curItem = cur ? locate(this.ws, cur)?.item : null;
    // grupo vazio vira parágrafo de texto (como trocar o modo para texto no Maple)
    if (curItem?.kind === 'group' && curItem.input === '' && curItem.outputs.length === 0) {
      const loc = locate(this.ws, curItem.id)!;
      const p = para();
      loc.siblings.splice(loc.index, 1, p);
      this.structureChanged(p.id);
      return;
    }
    const p = para();
    insertAfter(this.ws, cur, p);
    this.structureChanged(p.id);
  }

  indent(): void {
    const cur = this.view.currentId;
    if (!cur) return;
    const sec = wrapInSection(this.ws, cur);
    if (sec) this.structureChanged(sec.id);
  }

  outdent(): void {
    const cur = this.view.currentId;
    if (cur && outdent(this.ws, cur)) this.structureChanged(cur);
  }

  deleteCurrent(): void {
    const selected = this.view.selectedItems();
    if (selected) this.deleteItems(selected);
    else if (this.view.currentId) this.deleteItem(this.view.currentId);
  }

  private deleteItem(id: string): void {
    const loc = locate(this.ws, id);
    if (!loc) return;
    const before = this.snapshot(id);
    const neighbor = remove(this.ws, id);
    this.structureChanged(neighbor?.id ?? this.ws.items[0].id);
    this.undoDelete = before;
  }

  private deleteItems(ids: Set<string>): void {
    const first = [...ids][0];
    const before = this.snapshot(first);
    const neighbor = removeMany(this.ws, ids);
    if (!neighbor) return;
    this.structureChanged(neighbor.id);
    this.undoDelete = before;
    const n = ids.size;
    this.setStatus(`${n} ${n === 1 ? 'item apagado' : 'itens apagados'} — ⌘Z desfaz`);
  }

  /** "Limpar tudo": apaga a worksheet inteira, depois de confirmar. O kernel não é reiniciado. */
  async clearAll(): Promise<void> {
    if (isBlank(this.ws)) return;
    const yes = await platform.askYesNo(`Apagar todas as entradas e saídas de “${this.displayName()}”?`);
    if (!yes) return this.refocus();
    this.runToken++; // um "!!!" em andamento não segue pelos grupos apagados
    const before = this.snapshot(this.view.currentId ?? this.ws.items[0].id);
    this.ws.items = [group()];
    this.structureChanged(this.ws.items[0].id);
    this.undoDelete = before;
    this.setStatus('Worksheet limpa — ⌘Z desfaz');
  }

  private snapshot(focus: string): { items: Item[]; focus: string } {
    return { items: structuredClone(this.ws.items), focus };
  }

  /** ⌘Z logo depois de uma exclusão traz os itens de volta. Falso se não havia o que desfazer. */
  undoDeletion(): boolean {
    const u = this.undoDelete;
    if (!u) return false;
    this.ws.items = u.items;
    this.structureChanged(u.focus);
    this.setStatus('Exclusão desfeita');
    return true;
  }

  toggleSection(id: string): void {
    const loc = locate(this.ws, id);
    if (loc?.item.kind !== 'section') return;
    loc.item.collapsed = !loc.item.collapsed;
    this.structureChanged(id);
  }

  private structureChanged(focusId: string): void {
    this.undoDelete = null;
    this.view.render(this.ws);
    this.view.focus(focusId);
    this.markDirty();
  }

  // ---------- arquivos ----------

  async save(): Promise<boolean> {
    if (!this.path) return this.saveAs();
    try {
      await platform.writeText(this.path, serialize(this.ws, `${APP_NAME} ${APP_VERSION}`));
      this.dirty = false;
      this.host.changed(this);
      return true;
    } catch (err) {
      await platform.showError(`Não foi possível salvar.\n${String(err)}`);
      return false;
    }
  }

  async saveAs(): Promise<boolean> {
    const suggested = this.path?.replace(LEGACY, '.vws') ?? (this.importedFrom ? this.importedFrom.replace(IMPORTED, '.vws') : `Sem título ${this.untitled}.vws`);
    const p = await platform.pickSave(suggested);
    if (!p) return false;
    this.path = p;
    this.folder = p.slice(0, p.lastIndexOf('/'));
    this.importedFrom = null;
    return this.save();
  }

  /** Pode fechar/substituir esta worksheet? Pergunta se houver alterações. */
  async confirmDiscard(): Promise<boolean> {
    if (!this.dirty) return true;
    const choice = await platform.askUnsaved(`Salvar as alterações em “${this.displayName()}”?`);
    if (choice === 'save') return this.save();
    return choice === 'discard';
  }

  /** Põe uma worksheet aberta do disco nesta aba (o kernel, se já subiu, recomeça do zero). */
  load(ws: Worksheet, file: string, imported: boolean, notice?: string, draft = false): void {
    this.runToken++;
    if (this.kernel.started) this.kernel.restart(notice ?? 'Kernel reiniciado.');
    else if (notice) this.statusLeft = notice;
    this.ws = ws;
    this.undoDelete = null;
    this.folder = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : null;
    this.path = imported ? null : file;
    this.importedFrom = imported ? baseName(file) : null;
    this.isDraft = draft;
    this.dirty = imported; // importada: ainda não existe como .vws
    this.view.render(ws);
    const first = groups(ws)[0] ?? ws.items[0];
    this.view.focus(first.id);
    this.host.changed(this);
  }

  /** Caminho do arquivo de origem (o .vws, ou o .mws/.mw importado), para não abrir duas vezes. */
  get source(): string | null {
    if (this.path) return this.path;
    return this.importedFrom && this.folder ? `${this.folder}/${this.importedFrom}` : null;
  }

  /** A worksheet inteira como texto .vws, para o rascunho do navegador. */
  toText(): string {
    return serialize(this.ws, `${APP_NAME} ${APP_VERSION}`);
  }

  private markDirty(): void {
    this.host.edited?.(this);
    if (this.dirty) return;
    this.dirty = true;
    this.host.changed(this);
  }

  /** Nome sem o caminho (para quando não há arquivo, ou para diálogos). */
  fallbackName(): string {
    if (this.importedFrom) return `${this.importedFrom} (${this.isDraft ? 'rascunho' : 'importada'})`;
    return `Sem título (${this.untitled})`;
  }

  displayName(): string {
    return this.path ? baseName(this.path) : this.fallbackName();
  }
}

/** De quanto em quanto tempo as saídas de um cálculo em andamento vão para a tela, em ms. */
const LIVE_INTERVAL = 100;

/**
 * Saídas de um grupo que chegam com o cálculo em andamento: entram no modelo e na tela em
 * lotes. As antigas só saem quando chega a primeira nova.
 */
class LiveOutputs {
  private waiting: Output[] = [];
  private timer: number | undefined;
  /** A lista nova do grupo, depois do primeiro lote. */
  private list: Output[] | null = null;
  private before: Output[] = [];

  constructor(
    private readonly g: Group,
    private readonly view: WorksheetView,
    private readonly changed: () => void,
  ) {}

  add(added: Output[]): void {
    for (const o of added) this.waiting.push(o);
    this.timer ??= window.setTimeout(() => this.flush(), LIVE_INTERVAL);
  }

  private flush(): void {
    this.timer = undefined;
    if (!this.list) {
      this.before = this.g.outputs;
      this.list = this.g.outputs = [];
      this.view.setOutputs(this.g);
    }
    const added = this.waiting.splice(0);
    for (const o of added) this.list.push(o);
    inheritPlotSizes(this.before, this.list);
    this.view.appendOutputs(this.g, added);
    this.changed();
  }

  /**
   * Fim do cálculo: deixa no grupo todas as saídas de `all`. Devolve quantas, do começo, já
   * estão na tela.
   */
  finish(all: Output[]): number {
    window.clearTimeout(this.timer);
    const shown = this.list?.length ?? 0;
    if (this.list) {
      for (let i = shown; i < all.length; i++) this.list.push(all[i]);
      inheritPlotSizes(this.before, this.list);
      this.g.outputs = this.list;
    } else {
      inheritPlotSizes(this.g.outputs, all);
      this.g.outputs = all;
    }
    return shown;
  }
}
