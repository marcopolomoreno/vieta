/**
 * Controlador: liga modelo, view, kernel e arquivos. Todas as ações de menu,
 * barra de ferramentas e teclado passam por aqui.
 */
import { serialize } from './formats/cws';
import { decodeText } from './formats/decode';
import { IMPORTED, isFormatError, openWorksheet } from './formats/import';
import { Kernel, type KernelStatus } from './kernel/client';
import * as platform from './platform';
import {
  type Group, type Worksheet, emptyWorksheet, group, groups, insertAfter, insertBefore, locate, nextGroup,
  outdent, para, remove, removeMany, wrapInSection, type Item,
} from './worksheet/model';
import { WorksheetView } from './worksheet/view';

const APP_NAME = 'Vieta';
const APP_VERSION = '0.1.0';


const STRICT_KEY = 'vieta.strictTerminator';
export class App {
  private ws: Worksheet = emptyWorksheet();
  private path: string | null = null;
  /** Nome do .mws de origem, quando a worksheet foi importada e ainda não salva como .cws. */
  private importedFrom: string | null = null;
  /** Pasta do arquivo aberto (.cws ou importado): base dos caminhos relativos. */
  private folder: string | null = null;
  private dirty = false;
  private untitled = 1;
  /** Muda a cada interrupção/restart para abortar um "executar tudo" em curso. */
  private runToken = 0;
  private readonly kernel = new Kernel();
  /**
   * Exigir `;`/`:` no fim de cada instrução, como no Maple 6 ("premature end of input").
   * Desligado por padrão: a última instrução sem terminador vale como `;` (Maple moderno).
   */
  strictTerminator = localStorage.getItem(STRICT_KEY) === '1';
  private readonly view: WorksheetView;

  constructor(
    sheet: HTMLElement,
    private readonly statusLeft: HTMLElement,
    private readonly statusRight: HTMLElement,
  ) {
    this.view = new WorksheetView(sheet, {
      execute: (id) => void this.executeGroup(id, true),
      changed: () => {
        this.undoDelete = null;
        this.markDirty();
      },
      deleteEmpty: (id) => this.deleteItem(id),
      deleteItems: (ids) => this.deleteItems(ids),
      toggleSection: (id) => this.toggleSection(id),
    });
    this.kernel.onStatus((s, info) => this.onKernelStatus(s, info));
    window.addEventListener('keydown', (e) => {
      // ⌘Z logo depois de uma exclusão traz os itens de volta (o editor não tem o que desfazer)
      if (this.undoDelete && (e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.stopPropagation();
        this.restoreDeleted();
      }
    }, true);
    this.view.render(this.ws);
    this.view.focus(this.ws.items[0].id);
    this.updateTitle();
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

  setStrictTerminator(on: boolean): void {
    this.strictTerminator = on;
    localStorage.setItem(STRICT_KEY, on ? '1' : '0');
  }

  interrupt(): void {
    this.runToken++;
    this.kernel.interrupt();
  }

  restartKernel(): void {
    this.runToken++;
    this.kernel.restart();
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
    const res = await this.kernel.evaluate(g.input, { implicitTerminator: !this.strictTerminator });
    g.outputs = res.outputs;
    for (const f of res.files) {
      const err = await this.writeDataFile(f.path, f.text);
      if (err) g.outputs.push({ kind: 'error', text: err });
    }
    this.view.setState(g.id, null);
    this.view.setOutputs(g);
    this.markDirty();
    if (res.heapBytes > 0) this.statusRight.textContent = `Tempo: ${(res.ms / 1000).toFixed(2)}s`;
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
    const label = { starting: 'Iniciando o kernel…', ready: 'Pronto', busy: 'Avaliando…' }[s];
    this.statusLeft.textContent = info ? `${label} — ${info}` : label;
    document.body.classList.toggle('kernel-busy', s === 'busy');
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

  /** Estado antes da última exclusão, enquanto nada mais foi editado (⌘Z desfaz). */
  private undoDelete: { items: Item[]; focus: string } | null = null;

  private deleteItem(id: string): void {
    const loc = locate(this.ws, id);
    if (!loc) return;
    const before = this.snapshot(id);
    const neighbor = remove(this.ws, id);
    this.structureChanged(neighbor?.id ?? this.ws.items[0].id);
    this.undoDelete = before;
  }

  deleteItems(ids: Set<string>): void {
    const first = [...ids][0];
    const before = this.snapshot(first);
    const neighbor = removeMany(this.ws, ids);
    if (!neighbor) return;
    this.structureChanged(neighbor.id);
    this.undoDelete = before;
    const n = ids.size;
    this.statusLeft.textContent = `${n} ${n === 1 ? 'item apagado' : 'itens apagados'} — ⌘Z desfaz`;
  }

  private snapshot(focus: string): { items: Item[]; focus: string } {
    return { items: structuredClone(this.ws.items), focus };
  }

  private restoreDeleted(): void {
    const u = this.undoDelete!;
    this.ws.items = u.items;
    this.structureChanged(u.focus);
    this.statusLeft.textContent = 'Exclusão desfeita';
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

  async newSheet(): Promise<void> {
    if (!(await this.confirmDiscard())) return;
    this.untitled++;
    this.folder = null;
    this.load(emptyWorksheet(), null);
  }

  async open(path?: string): Promise<void> {
    if (!(await this.confirmDiscard())) return;
    const p = path ?? (await platform.pickOpen());
    if (!p) return;
    try {
      const r = openWorksheet(p, decodeText(await platform.readBytes(p)));
      this.folder = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : null;
      if (r.format === 'cws') this.load(r.worksheet, p);
      else this.load(r.worksheet, null, baseName(p), `Worksheet importada: ${r.summary}. As saídas não vêm junto: use !!! para executar.`);
    } catch (err) {
      await platform.showError(isFormatError(err) ? `Não foi possível abrir ${baseName(p)}: ${err.message}` : `Não foi possível abrir ${p}.\n${String(err)}`);
    }
  }

  async save(): Promise<boolean> {
    if (!this.path) return this.saveAs();
    try {
      await platform.writeText(this.path, serialize(this.ws, `${APP_NAME} ${APP_VERSION}`));
      this.dirty = false;
      this.updateTitle();
      return true;
    } catch (err) {
      await platform.showError(`Não foi possível salvar.\n${String(err)}`);
      return false;
    }
  }

  async saveAs(): Promise<boolean> {
    const suggested = this.path ?? (this.importedFrom ? this.importedFrom.replace(IMPORTED, '.cws') : `Sem título ${this.untitled}.cws`);
    const p = await platform.pickSave(suggested);
    if (!p) return false;
    this.path = p;
    this.folder = p.slice(0, p.lastIndexOf('/'));
    this.importedFrom = null;
    return this.save();
  }

  /** Encerra o app (⌘Q), perguntando antes se houver alterações. */
  async quit(): Promise<void> {
    if (await this.confirmDiscard()) await platform.closeWindow();
  }

  /** Pode fechar/substituir a worksheet atual? */
  async confirmDiscard(): Promise<boolean> {
    if (!this.dirty) return true;
    const choice = await platform.askUnsaved(`Salvar as alterações em “${this.displayName()}”?`);
    if (choice === 'save') return this.save();
    return choice === 'discard';
  }

  private load(ws: Worksheet, path: string | null, importedFrom: string | null = null, notice?: string): void {
    this.runToken++;
    this.kernel.restart(notice ?? 'Kernel reiniciado.');
    this.ws = ws;
    this.undoDelete = null;
    this.path = path;
    this.importedFrom = importedFrom;
    this.dirty = importedFrom !== null; // importada: ainda não existe como .cws
    this.view.render(ws);
    const first = groups(ws)[0] ?? ws.items[0];
    this.view.focus(first.id);
    this.updateTitle();
  }

  private markDirty(): void {
    if (this.dirty) return;
    this.dirty = true;
    this.updateTitle();
  }

  private displayName(): string {
    if (this.path) return baseName(this.path);
    if (this.importedFrom) return `${this.importedFrom} (importada)`;
    return `Sem título (${this.untitled})`;
  }

  private updateTitle(): void {
    void platform.setTitle(`${APP_NAME} - [${this.displayName()}${this.dirty ? ' *' : ''}]`);
  }
}

const baseName = (p: string): string => p.split('/').pop() ?? p;
