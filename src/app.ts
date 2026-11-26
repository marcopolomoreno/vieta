/**
 * Controlador: liga modelo, view, kernel e arquivos. Todas as ações de menu,
 * barra de ferramentas e teclado passam por aqui.
 */
import { CwsError, parse, serialize } from './formats/cws';
import { Kernel, type KernelStatus } from './kernel/client';
import * as platform from './platform';
import {
  type Group, type Worksheet, emptyWorksheet, group, groups, insertAfter, insertBefore, locate, nextGroup,
  outdent, para, remove, wrapInSection,
} from './worksheet/model';
import { WorksheetView } from './worksheet/view';

const APP_NAME = 'Calc';
const APP_VERSION = '0.1.0';

export class App {
  private ws: Worksheet = emptyWorksheet();
  private path: string | null = null;
  private dirty = false;
  private untitled = 1;
  /** Muda a cada interrupção/restart para abortar um "executar tudo" em curso. */
  private runToken = 0;
  private readonly kernel = new Kernel();
  private readonly view: WorksheetView;

  constructor(
    sheet: HTMLElement,
    private readonly statusLeft: HTMLElement,
    private readonly statusRight: HTMLElement,
  ) {
    this.view = new WorksheetView(sheet, {
      execute: (id) => void this.executeGroup(id, true),
      changed: () => this.markDirty(),
      deleteEmpty: (id) => this.deleteItem(id),
      toggleSection: (id) => this.toggleSection(id),
    });
    this.kernel.onStatus((s, info) => this.onKernelStatus(s, info));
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
    const res = await this.kernel.evaluate(g.input);
    g.outputs = res.outputs;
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
    if (this.view.currentId) this.deleteItem(this.view.currentId);
  }

  private deleteItem(id: string): void {
    const loc = locate(this.ws, id);
    if (!loc) return;
    const neighbor = remove(this.ws, id);
    this.structureChanged(neighbor?.id ?? this.ws.items[0].id);
  }

  toggleSection(id: string): void {
    const loc = locate(this.ws, id);
    if (loc?.item.kind !== 'section') return;
    loc.item.collapsed = !loc.item.collapsed;
    this.structureChanged(id);
  }

  private structureChanged(focusId: string): void {
    this.view.render(this.ws);
    this.view.focus(focusId);
    this.markDirty();
  }

  // ---------- arquivos ----------

  async newSheet(): Promise<void> {
    if (!(await this.confirmDiscard())) return;
    this.untitled++;
    this.load(emptyWorksheet(), null);
  }

  async open(path?: string): Promise<void> {
    if (!(await this.confirmDiscard())) return;
    const p = path ?? (await platform.pickOpen());
    if (!p) return;
    try {
      this.load(parse(await platform.readText(p)), p);
    } catch (err) {
      await platform.showError(err instanceof CwsError ? err.message : `Não foi possível abrir ${p}.\n${String(err)}`);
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
    const p = await platform.pickSave(this.path ?? `Sem título ${this.untitled}.cws`);
    if (!p) return false;
    this.path = p;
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

  private load(ws: Worksheet, path: string | null): void {
    this.runToken++;
    this.kernel.restart();
    this.ws = ws;
    this.path = path;
    this.dirty = false;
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
    return this.path ? this.path.split('/').pop()! : `Sem título (${this.untitled})`;
  }

  private updateTitle(): void {
    void platform.setTitle(`${APP_NAME} - [${this.displayName()}${this.dirty ? ' *' : ''}]`);
  }
}
