/**
 * Controlador: abas de worksheets. Cada aba é um Sheet (sheet.ts) com modelo, view e kernel
 * próprios; os comandos de menu, barra de ferramentas e teclado vão para a aba ativa.
 */
import { parse } from './formats/cws';
import { decodeText } from './formats/decode';
import { isFormatError, openWorksheet } from './formats/import';
import { onlyMod } from './keys';
import { shortcutOf } from './menu';
import * as platform from './platform';
import { APP_NAME, Sheet, type SheetHost } from './sheet';
import { baseName } from './paths';
import { TabList, tabLabels } from './tabs';
import { dialogOpen } from './ui/dialog';
import { SESSION_KEY, parseSession, sessionOf } from './session';
import { loadDrafts, saveDrafts } from './webdraft';

const STRICT_KEY = 'vieta.strictTerminator';
const FONT_KEY = 'vieta.fontLevel';
/** Escalas da fonte da worksheet (botões A− e A+); o nível 1 (100%) é o padrão. */
export const FONT_LEVELS = [0.85, 1, 1.15, 1.3, 1.5, 1.75, 2];
const DEFAULT_FONT_LEVEL = 1;

export class App implements SheetHost {
  /**
   * Exigir `;`/`:` no fim de cada instrução, como no Maple 6 ("premature end of input").
   * Desligado por padrão: a última instrução sem terminador vale como `;` (Maple moderno).
   */
  strictTerminator = localStorage.getItem(STRICT_KEY) === '1';
  private readonly tabs = new TabList<Sheet>();
  private untitled = 0;
  private fontLevel = clampLevel(Number(localStorage.getItem(FONT_KEY) ?? DEFAULT_FONT_LEVEL));

  constructor(
    private readonly tabBar: HTMLElement,
    private readonly sheets: HTMLElement,
    private readonly statusLeft: HTMLElement,
    private readonly statusRight: HTMLElement,
  ) {
    window.addEventListener('keydown', (e) => this.onKey(e), true);
    this.tabBar.addEventListener('wheel', (e) => {
      // roda vertical do mouse rola as abas na horizontal
      if (e.deltaY !== 0 && e.deltaX === 0) this.tabBar.scrollLeft += e.deltaY;
    }, { passive: true });
    this.applyFont();
    // o primeiro kernel sobe já, para a primeira execução não esperar a compilação do .wasm
    this.addTab(true);
    this.restored = platform.inTauri ? this.restoreSession(parseSession(localStorage.getItem(SESSION_KEY))) : this.restoreDrafts();
  }

  /** A volta das abas da última vez: quem abre arquivos espera por ela. */
  private readonly restored: Promise<void>;

  // ---------- sessão anterior (só no app nativo) ----------

  /** Enquanto a sessão anterior volta, as abas ainda não são as dela: gravar apagaria o que se quer ler. */
  private sessionReady = false;

  private async restoreSession(saved: ReturnType<typeof parseSession>): Promise<void> {
    try {
      for (const p of saved.paths) await this.open(p, true);
      const i = this.tabs.items.findIndex((s) => s.source === saved.active);
      if (i >= 0) this.selectTab(i);
    } finally {
      this.sessionReady = true;
      this.persistSession();
    }
  }

  /** Guarda os arquivos das abas abertas; `leaving` é a aba que está sendo fechada. */
  private persistSession(leaving?: Sheet): void {
    if (!platform.inTauri || !this.sessionReady) return;
    const open = this.tabs.items.filter((s) => s !== leaving);
    const front = this.tabs.active && this.tabs.active !== leaving ? this.tabs.active.source : null;
    localStorage.setItem(SESSION_KEY, JSON.stringify(sessionOf(open.map((s) => s.source), front)));
  }

  // ---------- rascunho (só no navegador) ----------

  /** Só depois de recuperar o rascunho anterior: antes disso, gravar apagaria o que se quer ler. */
  private draftsReady = false;
  private draftTimer: number | undefined;

  /** O rascunho não pôde ser guardado neste navegador (sem IndexedDB): aí fechar a página perde trabalho. */
  private draftFailed = false;

  /** Fechar a página perderia alterações? Não, enquanto o rascunho automático funciona. */
  get hasUnsaved(): boolean {
    return this.draftFailed && this.tabs.items.some((s) => s.dirty);
  }

  /** Chamado a cada edição: agenda a gravação do rascunho (logo depois que o usuário para). */
  edited(): void {
    if (platform.inTauri || !this.draftsReady) return;
    window.clearTimeout(this.draftTimer);
    this.draftTimer = window.setTimeout(() => this.persistDrafts(), 1500);
  }

  persistDrafts(): void {
    if (platform.inTauri || !this.draftsReady) return;
    window.clearTimeout(this.draftTimer);
    const drafts = this.tabs.items.filter((s) => s.dirty).map((s) => ({ name: s.importedFrom ?? s.displayName(), text: s.toText() }));
    saveDrafts(drafts).catch(() => {
      this.draftFailed = true;
      this.statusLeft.textContent = 'Não foi possível guardar o rascunho neste navegador.';
    });
  }

  private async restoreDrafts(): Promise<void> {
    try {
      const drafts = await loadDrafts();
      let restored = 0;
      for (const d of drafts) {
        try {
          const ws = parse(d.text);
          const target = this.sheet.pristine ? this.sheet : this.addTab(false);
          // "importada": sem arquivo por trás e ainda com alterações, como um rascunho de fato é
          target.load(ws, d.name, true, 'Rascunho da visita anterior recuperado: as saídas estão como ficaram; use !!! para executar de novo.', true);
          restored++;
        } catch {
          /* rascunho ilegível: segue com os outros */
        }
      }
      if (restored > 0) this.selectTab(0);
    } catch {
      this.draftFailed = true; // IndexedDB indisponível (navegação privada em alguns navegadores)
    } finally {
      this.draftsReady = true;
    }
  }

  private get sheet(): Sheet {
    return this.tabs.active!;
  }

  private onKey(e: KeyboardEvent): void {
    if (dialogOpen()) return; // as teclas são da janela aberta
    // tecla digitada sem nenhum editor com foco (depois de clicar na barra, numa aba, fora da
    // janela…): vai para o último editor da aba, como se o cursor nunca tivesse saído de lá
    // Ctrl com Alt é o AltGr, que digita
    const typing = e.key.length === 1 && !e.metaKey && (!e.ctrlKey || e.altKey);
    if (typing && !isEditing() && (window.getSelection()?.isCollapsed ?? true)) {
      this.sheet.refocus();
    }
    const cmd = onlyMod(e); // ⌘ no Mac, Ctrl nos outros sistemas
    // ⌘Z logo depois de uma exclusão traz os itens de volta (o editor não tem o que desfazer)
    if (cmd && !e.shiftKey && e.key.toLowerCase() === 'z' && this.sheet.undoDeletion()) {
      stop(e);
    } else if (cmd && !e.shiftKey && e.key.toLowerCase() === 'a') {
      // também dentro de uma entrada: ⌘A é a worksheet inteira, como no Maple clássico. O
      // preventDefault impede o "Select All" do menu nativo, que fica para os diálogos
      stop(e);
      this.selectAll();
    } else if (e.ctrlKey && !e.metaKey && !e.altKey && e.key === 'Tab') {
      stop(e);
      this.cycleTab(e.shiftKey ? -1 : 1);
    } else if (cmd && !e.shiftKey && /^Digit[1-9]$/.test(e.code)) {
      // ⌘1…⌘8 vão para a aba n; ⌘9, para a última (como nos navegadores)
      stop(e);
      const n = Number(e.code.slice(5));
      this.selectTab(n === 9 ? this.tabs.size - 1 : n - 1);
    }
  }

  // ---------- comandos da aba ativa ----------

  executeCurrent = () => this.sheet.executeCurrent();
  executeAll = () => this.sheet.executeAll();
  interrupt = () => this.sheet.interrupt();
  restartKernel = () => this.sheet.restartKernel();
  insertGroup = (where: 'after' | 'before') => this.sheet.insertGroup(where);
  insertText = () => this.sheet.insertText();
  indent = () => this.sheet.indent();
  outdent = () => this.sheet.outdent();
  deleteCurrent = () => this.sheet.deleteCurrent();
  selectAll = () => this.sheet.view.selectAll();
  /** Traz de volta os últimos itens apagados; `false` se não há o que desfazer. */
  undoDeletion = () => this.sheet.undoDeletion();
  clearAll = () => this.sheet.clearAll();
  save = () => this.sheet.save();
  saveAs = () => this.sheet.saveAs();

  /** A+ / A−: muda a fonte de todas as abas, um nível por vez (vale também nas próximas sessões). */
  changeFont(delta: number): void {
    const level = clampLevel(this.fontLevel + delta);
    if (level === this.fontLevel) return;
    this.fontLevel = level;
    localStorage.setItem(FONT_KEY, String(level));
    this.applyFont();
    this.tabs.active?.view.relayout(); // as outras abas medem de novo quando forem ativadas
    this.statusRight.textContent = `Fonte: ${Math.round(FONT_LEVELS[level] * 100)}%`;
  }

  private applyFont(): void {
    this.sheets.style.setProperty('--fs', String(FONT_LEVELS[this.fontLevel]));
    const set = (cmd: string, on: boolean) => {
      const b = document.querySelector<HTMLButtonElement>(`#toolbar [data-cmd="${cmd}"]`);
      if (b) b.disabled = !on;
    };
    set('font-down', this.fontLevel > 0);
    set('font-up', this.fontLevel < FONT_LEVELS.length - 1);
  }

  setStrictTerminator(on: boolean): void {
    this.strictTerminator = on;
    localStorage.setItem(STRICT_KEY, on ? '1' : '0');
  }

  // ---------- abas ----------

  /** ⌘N: aba nova com uma worksheet vazia. */
  async newSheet(): Promise<void> {
    this.addTab(false);
  }

  private addTab(eager: boolean): Sheet {
    const s = new Sheet(++this.untitled, this, this.sheets, { eager });
    this.saveScroll();
    this.tabs.add(s);
    this.activate();
    return s;
  }

  selectTab(i: number): void {
    this.saveScroll();
    if (this.tabs.select(i)) this.activate();
  }

  cycleTab(delta: number): void {
    this.saveScroll();
    if (this.tabs.cycle(delta)) this.activate();
  }

  /** ⌘W: fecha a aba (a ativa, se não disser qual), perguntando se houver alterações. */
  async closeTab(i = this.tabs.activeIndex): Promise<void> {
    const s = this.tabs.items[i];
    if (!s) return;
    if (s.dirty && i !== this.tabs.activeIndex) this.selectTab(i); // mostrar de qual se trata
    if (!(await s.confirmDiscard())) return;
    if (this.tabs.size === 1) {
      // última aba: fecha a janela, como no Bloco de Notas (no navegador, recomeça vazia)
      if (platform.inTauri) {
        this.persistSession(s); // quem fecha a última aba não quer que ela volte
        return platform.closeWindow();
      }
      this.addTab(false);
    }
    const wasActive = this.tabs.indexOf(s) === this.tabs.activeIndex;
    this.saveScroll();
    this.tabs.remove(this.tabs.indexOf(s));
    s.dispose();
    this.edited();
    if (wasActive) this.activate();
    else this.renderTabs();
  }

  /** Aba ativa mudou: mostra a worksheet dela e põe o foco no último lugar editado. */
  private activate(): void {
    const s = this.sheet;
    for (const t of this.tabs.items) t.root.hidden = t !== s;
    s.view.relayout();
    s.root.scrollTop = s.scrollTop;
    this.renderTabs();
    this.renderChrome();
    s.focus();
  }

  /** Guarda a rolagem antes de esconder a aba (com display: none ela pode se perder). */
  private saveScroll(): void {
    const s = this.tabs.active;
    if (s) s.scrollTop = s.root.scrollTop;
  }

  changed(sheet: Sheet): void {
    this.edited(); // salvar (dirty → false) também tira a worksheet do rascunho
    this.renderTabs();
    if (sheet === this.tabs.active) this.renderChrome();
  }

  footerChanged(sheet: Sheet): void {
    if (sheet !== this.tabs.active) return;
    this.statusLeft.textContent = sheet.footer;
    this.statusRight.textContent = sheet.statusRight;
  }

  /** Título da janela, rodapé e botão de interromper, conforme a aba ativa. */
  private renderChrome(): void {
    const s = this.sheet;
    this.statusLeft.textContent = s.footer;
    this.statusRight.textContent = s.statusRight;
    document.body.classList.toggle('kernel-busy', s.kernelBusy);
    void platform.setTitle(`${APP_NAME} - [${s.displayName()}${s.dirty ? ' *' : ''}]`);
  }

  private renderTabs(): void {
    const items = this.tabs.items;
    const labels = tabLabels(items.map((s) => ({ path: s.path, fallback: s.fallbackName() })));
    const nodes = items.map((s, i) => {
      const tab = document.createElement('div');
      tab.className = 'tab';
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(i === this.tabs.activeIndex));
      tab.classList.toggle('active', i === this.tabs.activeIndex);
      tab.classList.toggle('dirty', s.dirty);
      tab.classList.toggle('busy', s.kernelBusy);
      tab.title = s.source && !s.source.startsWith('web:') ? s.source : labels[i];
      const name = document.createElement('span');
      name.className = 'tab-name';
      name.textContent = labels[i];
      const close = document.createElement('button');
      close.className = 'tab-close';
      close.title = s.dirty ? 'Fechar (há alterações não salvas)' : `Fechar aba (${shortcutOf('close-tab')})`;
      close.setAttribute('aria-label', 'Fechar aba');
      close.addEventListener('click', (e) => {
        e.stopPropagation();
        void this.closeTab(this.tabs.indexOf(s));
      });
      tab.append(name, close);
      this.wireTab(tab, s);
      return tab;
    });
    const add = document.createElement('button');
    add.className = 'tab-new';
    add.title = `Nova aba (${shortcutOf('new')})`;
    add.setAttribute('aria-label', 'Nova aba');
    add.textContent = '+';
    add.addEventListener('mousedown', (e) => e.preventDefault());
    add.addEventListener('click', () => this.addTab(false));
    this.tabBar.replaceChildren(...nodes, add);
    nodes[this.tabs.activeIndex]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.persistSession();
  }

  /** Clique ativa, clique do meio fecha, arrastar muda a ordem. */
  private wireTab(tab: HTMLElement, s: Sheet): void {
    tab.addEventListener('mousedown', (e) => {
      if (e.button === 1) {
        e.preventDefault();
        void this.closeTab(this.tabs.indexOf(s));
        return;
      }
      if (e.button !== 0 || (e.target as Element).closest('.tab-close')) return;
      e.preventDefault(); // não tira o foco do editor
      this.selectTab(this.tabs.indexOf(s));
      this.dragTab(e, s);
    });
  }

  private dragTab(down: MouseEvent, s: Sheet): void {
    let dragging = false;
    const move = (e: MouseEvent) => {
      if (!dragging && Math.abs(e.clientX - down.clientX) < 6) return;
      dragging = true;
      const tabs = [...this.tabBar.querySelectorAll<HTMLElement>('.tab')];
      const to = tabs.findIndex((t) => {
        const r = t.getBoundingClientRect();
        return e.clientX < r.left + r.width / 2;
      });
      const from = this.tabs.indexOf(s);
      let target = to === -1 ? tabs.length - 1 : to;
      if (target > from) target--; // a própria aba sai da conta
      if (target !== from) {
        this.tabs.move(from, target);
        this.renderTabs();
      }
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  // ---------- arquivos ----------

  /**
   * Abre numa aba nova (ou na atual, se ela é uma aba vazia que ninguém tocou). Se o arquivo já
   * estiver aberto, só vai para a aba dele. `quiet`: arquivo ilegível é ignorado, sem diálogo.
   */
  async open(path?: string, quiet = false): Promise<void> {
    const p = path ?? (await platform.pickOpen());
    if (!p) return;
    const already = this.tabs.items.findIndex((s) => s.source === p);
    if (already >= 0) return this.selectTab(already);
    let r: ReturnType<typeof openWorksheet>;
    try {
      r = openWorksheet(p, decodeText(await platform.readBytes(p)));
    } catch (err) {
      if (quiet) return; // sessão anterior: o arquivo mudou de lugar ou sumiu, e ninguém pediu para abri-lo agora
      await platform.showError(isFormatError(err) ? `Não foi possível abrir ${baseName(p)}: ${err.message}` : `Não foi possível abrir ${p}.\n${String(err)}`);
      return;
    }
    const target = this.sheet.pristine ? this.sheet : this.addTab(false);
    if (r.format === 'cws') target.load(r.worksheet, p, false);
    else target.load(r.worksheet, p, true, `Worksheet importada: ${r.summary}. As saídas não vêm junto: use !!! para executar.`);
  }

  /**
   * Arquivos abertos de fora (duplo clique, arrastar): uma aba para cada. Esperam a sessão
   * anterior voltar, senão o mesmo arquivo abriria duas vezes e a aba pedida perderia a frente.
   */
  async openMany(paths: string[]): Promise<void> {
    await this.restored;
    for (const p of paths) await this.open(p);
  }

  /** Encerra o app (⌘Q), perguntando antes se houver alterações. */
  async quit(): Promise<void> {
    if (await this.confirmDiscard()) await platform.closeWindow();
  }

  /** Pode fechar a janela? Pergunta, aba por aba, sobre as que têm alterações. */
  async confirmDiscard(): Promise<boolean> {
    for (const s of [...this.tabs.items]) {
      if (!s.dirty) continue;
      this.selectTab(this.tabs.indexOf(s));
      if (!(await s.confirmDiscard())) return false;
    }
    return true;
  }
}

function clampLevel(n: number): number {
  return Number.isInteger(n) ? Math.min(FONT_LEVELS.length - 1, Math.max(0, n)) : DEFAULT_FONT_LEVEL;
}

/** O foco está num lugar que recebe texto? */
function isEditing(): boolean {
  const a = document.activeElement;
  return a instanceof HTMLTextAreaElement || a instanceof HTMLInputElement || (a instanceof HTMLElement && a.isContentEditable);
}

function stop(e: Event): void {
  e.preventDefault();
  e.stopPropagation();
}
