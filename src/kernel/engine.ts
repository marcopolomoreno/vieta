/**
 * Motor de avaliação: recebe o texto de um grupo de execução e devolve as saídas,
 * no comportamento do Maple 6. Não conhece DOM nem worker: roda igual no Web Worker
 * do app e em Node (testes e relatório headless).
 */
import { splitAssuming } from '../compat/assuming';
import { bracketError } from '../compat/brackets';
import { ECHO_DEFINE, echoBody } from '../compat/echo';
import { postprocess } from '../compat/postprocess';
import { tokenize } from '../compat/tokens';
import { HISTORY_DEFINE, isFactorization, isQuoted, rewriteDitto, selfUnassigned } from '../compat/history';
import { INDEXED_DEFINE, type IndexedWrite, indexedWrite, rewriteIndexed } from '../compat/indexed';
import { assignedNames } from '../compat/loaded';
import { helpLines } from '../help/help';
import { evalAssignedValue, nativeCall, preprocess } from '../compat/preprocess';
import { formatPrintf } from '../compat/printf';
import { REMEMBERED_CONJUGATE, REMEMBER_DEFINE } from '../compat/remember';
import { SHIM_INDEX } from '../compat/shims';
import { describeAssumption } from '../compat/shims/assume';
import { type Emitted, type FileWrite, READ_SCRATCH, emitReader, fileText, parseEmitted, readReply } from '../compat/shims/io';
import { HELPER_PREFIX } from '../compat/shims/types';
import { type Statement, splitStatements } from '../compat/split';
import { showFactors } from '../render/factors';
import { parseGiac } from '../render/giac-parse';
import { type NameRank, giacToLatex } from '../render/maple-latex';
import { PlotError, buildPlot } from '../plot/build';
import type { PlotData } from '../plot/types';

export type Output =
  /** Resultado em 2D; `text` é a forma linear (para copiar e para depuração). */
  | { kind: 'math'; latex: string; text: string }
  /** Resultado que o impressor 2D não entende (procedimentos, tabelas…), em texto. */
  | { kind: 'code'; text: string }
  /** Saída de print (2D). */
  | { kind: 'print'; latex?: string; text: string }
  /** Texto de printf/lprint: monoespaçado, à esquerda. */
  | { kind: 'text'; text: string }
  /**
   * Gráfico já amostrado (desenhado por `render/plot2d` ou `render/plot3d`). `size`: tamanho em
   * pixels escolhido com o mouse (sem ele, o padrão); vai para o .cws.
   */
  | { kind: 'plot'; plot: PlotData; size?: { w: number; h: number } }
  | { kind: 'warning'; text: string }
  | { kind: 'error'; text: string };

export interface GiacBinding {
  caseval(cmd: string): string;
  /** Devolve e limpa o que o Giac imprimiu (stdout/stderr) desde a última chamada. */
  takeLog(): string[];
  /**
   * Mostra cada linha a `watcher` assim que o Giac a imprime, ainda durante o `caseval`; as
   * linhas em que ele devolver `true` não entram no log. `null` desliga.
   */
  watchLog(watcher: ((line: string) => boolean) | null): void;
  /** Grava no disco virtual do Giac (em memória), de onde ele lê o que o `readdata` pediu. */
  writeFile(path: string, text: string): void;
}

/** Mensagens do Giac que o Maple não mostraria. */
const NOISE = [
  /^\/\/ Success/, /^\/\/ End defining/, /declared as global variable/, /recursive definition$/,
  /^No checks were made/, /assignation is :=/, /^=+ restarted =+$/, /^Warning: some commands like subs/, /^Warning time reversal/, /^\s*$/,
];

/** Resultado que é um gráfico montado (`calc_PLOT(n)`, ver `compat/shims/plots.ts`). */
const PLOT_RESULT = new RegExp(`^${HELPER_PREFIX}PLOT\\((\\d+)\\)$`);

/** Nomes que não entram na ordem de digitação: constantes que o Maple já traz. */
const UNORDERED = new Set(['I', 'Pi', 'E', 'infinity', 'true', 'false', 'FAIL', 'undefined']);

const ASSIGNMENT = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:=/;

export interface EngineOptions {
  /**
   * Aceita a última instrução sem `;`/`:` como se terminasse com `;` (comportamento do Maple
   * moderno). Desligado = Maple 6: "Warning, premature end of input".
   */
  implicitTerminator?: boolean;
}

export class Engine {
  /**
   * O caseval do giacjs 1.9 avalia um nível só (a := b+1; b := 5; a dava b+1); o nosso build
   * (scripts/giac-wasm/build-giac.sh) avalia por completo, como o nível de cima do Maple.
   * Com o 1.9 (`setup-giac.sh --giacjs`), cada instrução vai como eval(...).
   */
  private oneLevel = false;

  constructor(
    private readonly giac: GiacBinding,
    private readonly options: EngineOptions = {},
    /** Lê um arquivo pedido pela worksheet, na hora; sem ele o `readdata` dá erro. */
    private readonly readFile?: (name: string) => string,
  ) {
    this.init();
  }

  /** Nomes ligados por `with` (os do orthopoly), do Maple para o Giac. */
  private readonly loaded = new Map<string, string>();

  /**
   * Ordem de primeira aparição dos nomes nas entradas da sessão. O Maple ordena os fatores de um
   * produto pela posição interna dos nomes, que na prática é essa ordem (`render/maple-latex.ts`).
   */
  private readonly nameOrder = new Map<string, number>();
  private readonly rank: NameRank = (name) => this.nameOrder.get(name);

  private noteNames(code: string): void {
    for (const t of tokenize(code)) {
      if (t.kind === 'name' && !UNORDERED.has(t.text) && !this.nameOrder.has(t.text)) this.nameOrder.set(t.text, this.nameOrder.size);
    }
  }

  /** Configuração inicial; repetida depois de `restart`. */
  private init(): void {
    this.loaded.clear();
    this.giac.caseval('maple_mode(1)');
    this.giac.caseval('Digits:=10');
    for (const d of [INDEXED_DEFINE, ...REMEMBER_DEFINE, ...HISTORY_DEFINE, ...SHIM_INDEX.defines, ECHO_DEFINE]) this.giac.caseval(d);
    const [a, b] = [`${HELPER_PREFIX}lv1`, `${HELPER_PREFIX}lv2`];
    this.giac.caseval(`${a} := ${b}`);
    this.giac.caseval(`${b} := 1`);
    this.oneLevel = this.giac.caseval(a).trim() !== '1';
    this.giac.caseval(`purge(${a}, ${b})`);
    this.giac.takeLog();
  }

  /**
   * Avalia um grupo de execução. `trace`, se passado, recebe o desfecho de cada instrução
   * (usado pelo relatório headless do corpus). `progress` recebe, durante o cálculo, as saídas
   * novas desde a chamada anterior: a cada printf/print e a cada instrução terminada. O que ele
   * recebe é sempre o começo da lista devolvida no final.
   */
  evaluate(
    src: string,
    trace?: (t: StatementTrace) => void,
    options?: EngineOptions,
    progress?: (added: Output[]) => void,
  ): Output[] {
    const outputs: Output[] = [];
    this.printBuffer = '';
    let shown = 0;
    const report = () => {
      if (!progress || outputs.length === shown) return;
      progress(outputs.slice(shown));
      shown = outputs.length;
    };
    this.giac.watchLog(
      emitReader((e) => {
        // o Giac está no meio do cálculo, esperando: nada de caseval aqui
        if (e.kind === 'read') return this.giac.writeFile(READ_SCRATCH, readReply(e.args, this.readFile));
        this.handleEmitted(e, outputs);
        report();
      }),
    );
    try {
      this.evaluateInto(src, outputs, { ...this.options, ...options }, trace, report);
    } finally {
      this.giac.watchLog(null);
      this.flushPrintf(outputs);
    }
    return outputs;
  }

  /** Texto de printf ainda sem `\n` (continua na mesma linha, como no Maple). */
  private printBuffer = '';
  /** Gráficos montados nesta sessão do kernel, pelo número do marcador `calc_PLOT(n)`. */
  private plots = new Map<number, PlotData>();
  /** Arquivos pedidos por ExportMatrix/writedata desde a última `takeFiles()`. */
  private files: FileWrite[] = [];

  /** Devolve e esquece os arquivos a gravar (quem grava é o app, que tem acesso ao disco). */
  takeFiles(): FileWrite[] {
    const f = this.files;
    this.files = [];
    return f;
  }

  private evaluateInto(
    src: string,
    outputs: Output[],
    options: EngineOptions,
    trace: ((t: StatementTrace) => void) | undefined,
    statementDone: () => void,
  ): void {
    for (const stmt of splitStatements(src)) {
      // antes do terminador: um `(` aberto engole o `;` e o resto do grupo
      const unmatched = bracketError(stmt.code);
      if (unmatched) {
        this.push(outputs, { kind: 'error', text: unmatched });
        trace?.({ code: stmt.code, outcome: 'error', message: unmatched });
        break;
      }
      if (stmt.terminator === null && options.implicitTerminator) stmt.terminator = ';';
      if (stmt.terminator === null) {
        this.push(outputs, { kind: 'warning', text: 'Warning, premature end of input' });
        trace?.({ code: stmt.code, outcome: 'incomplete' });
        break;
      }
      if (stmt.code === '') continue;
      if (!stmt.code.startsWith('?')) this.noteNames(stmt.code);
      const t = this.runStatement(stmt, outputs, trace !== undefined);
      trace?.(t);
      statementDone();
      if (t.outcome === 'error') break; // como no Maple: um erro interrompe o resto do grupo
    }
  }

  /**
   * Recolhe o que ficou guardado durante a instrução (`calc_take`): gráficos, arquivos e o que
   * foi impresso depois deles. Devolve a mensagem de erro se um gráfico não pôde ser montado.
   */
  private collectPrinted(outputs: Output[]): string | null {
    const raw = this.giac.caseval(`${HELPER_PREFIX}take()`);
    this.giac.takeLog();
    if (raw === '[]' || !raw.startsWith('[')) return null;
    let error: string | null = null;
    for (const e of parseEmitted(raw)) {
      const failed = this.handleEmitted(e, outputs);
      error ??= failed;
    }
    return error;
  }

  /** Um item emitido pelo `calc_emit`. Só os gráficos chamam o Giac e podem falhar. */
  private handleEmitted(e: Emitted, outputs: Output[]): string | null {
    if (e.kind === 'plot') {
      // ["plot", n, tipo, args...]
      const [id, kind, ...args] = e.args;
      try {
        this.storePlot(Number(id.text), buildPlot(kind.text, args, this.plotHost));
      } catch (err) {
        if (!(err instanceof PlotError)) throw err;
        return `Error, (in ${postprocess(kind.text)}) ${postprocess(err.message)}`;
      }
      return null;
    }
    if (e.kind === 'printf') {
      // ["printf", fmt, n, a1..an, evalf(a1)..evalf(an)]
      const [fmt, count, ...rest] = e.args;
      if (!fmt) return null;
      const n = Number(count?.text ?? 0);
      const exprs = rest.slice(0, n).map((a, k) => (a.isString ? a : { ...a, text: postprocess(a.text), float: rest[n + k]?.text }));
      this.printBuffer += formatPrintf(fmt.text, exprs);
      const lines = this.printBuffer.split('\n');
      this.printBuffer = lines.pop()!;
      for (const line of lines) outputs.push({ kind: 'text', text: line });
      return null;
    }
    this.flushPrintf(outputs);
    if (e.kind === 'show') {
      // ["show", nome (vazio numa expressão), lista com o valor]
      const [name, value] = e.args;
      const text = postprocess(value.text.replace(/^\[([^]*)\]$/, '$1'));
      const plot = this.plotNamed(text);
      if (plot) outputs.push({ kind: 'plot', plot });
      else if (text !== '' && text !== 'NULL') outputs.push(resultOutput(text, postprocess(name.text) || undefined, this.rank));
      return null;
    }
    if (e.kind === 'about') {
      // ["about", nome como string, resposta do about do Giac]
      const [name, answer] = e.args;
      const known = describeAssumption(answer.text, postprocess);
      const said = known === null ? 'nothing known about this object' : `is assumed to be: ${known}`;
      outputs.push({ kind: 'text', text: `${postprocess(name.text)}:\n  ${said}` });
      return null;
    }
    if (e.kind === 'file') {
      const [path, delim, ...rows] = e.args;
      const text = fileText(rows.map((r) => r.text), delim?.text ?? '\t');
      // writedata(terminal, ...) mostra na tela em vez de gravar
      if (path && !path.isString && path.text === 'terminal') {
        for (const line of text.trimEnd().split('\n')) outputs.push({ kind: 'text', text: line });
      } else if (path) this.files.push({ path: path.text, text });
      return null;
    }
    const linear = (args: Emitted['args']) => args.map((a) => (a.isString ? `"${a.text}"` : postprocess(a.text))).join(', ');
    if (e.kind === 'lprint') {
      outputs.push({ kind: 'text', text: linear(e.args) });
      return null;
    }
    // print: um gráfico é desenhado; os outros argumentos saem juntos, antes ou depois dele
    let others: Emitted['args'] = [];
    for (const a of e.args) {
      const plot = a.isString ? undefined : this.plotNamed(a.text);
      if (!plot) {
        others.push(a);
        continue;
      }
      if (others.length > 0) outputs.push(printOutput(linear(others), this.rank));
      others = [];
      outputs.push({ kind: 'plot', plot });
    }
    // print() sem argumentos continua dando a linha vazia
    if (others.length > 0 || e.args.length === 0) outputs.push(printOutput(linear(others), this.rank));
    return null;
  }

  /** O gráfico guardado, se `text` é o marcador dele (`calc_PLOT(n)`). */
  private plotNamed(text: string): PlotData | undefined {
    const id = PLOT_RESULT.exec(text)?.[1];
    return id === undefined ? undefined : this.plots.get(Number(id));
  }

  private readonly plotHost = {
    giac: (cmd: string) => {
      const r = this.giac.caseval(cmd);
      this.giac.takeLog();
      return r;
    },
    stored: (id: number) => this.plots.get(id),
  };

  /** Guarda o gráfico n; mantém só os mais recentes (cada um pode ter muitos pontos). */
  private storePlot(id: number, plot: PlotData): void {
    this.plots.set(id, plot);
    if (this.plots.size > 200) this.plots.delete(this.plots.keys().next().value!);
  }

  private flushPrintf(outputs: Output[]): void {
    if (this.printBuffer !== '') outputs.push({ kind: 'text', text: this.printBuffer });
    this.printBuffer = '';
  }

  /** Empurra uma saída que não é printf, terminando antes a linha de printf pendente. */
  private push(outputs: Output[], o: Output): void {
    this.flushPrintf(outputs);
    outputs.push(o);
  }

  /** Uma instrução, com as hipóteses do `assuming` valendo só durante ela. */
  private runStatement(stmt: Statement, outputs: Output[], tracing: boolean): StatementTrace {
    const hypotheses = splitAssuming(stmt.code, (c) => preprocess(c, SHIM_INDEX, this.loaded));
    if (!hypotheses) return this.execute(stmt, outputs, tracing);
    const failed = (error: string): StatementTrace => {
      this.push(outputs, { kind: 'error', text: error });
      return { code: stmt.code, outcome: 'error', message: error };
    };
    if ('error' in hypotheses) return failed(hypotheses.error);
    try {
      for (const command of hypotheses.enter) {
        const raw = this.giac.caseval(command);
        const detected = detectError(raw, this.giac.takeLog(), stmt.terminator!);
        if (detected) return failed(postprocess(detected));
      }
      return { ...this.execute({ ...stmt, code: hypotheses.code }, outputs, tracing), code: stmt.code };
    } finally {
      for (const command of hypotheses.leave) this.giac.caseval(command);
      this.giac.takeLog();
    }
  }

  private execute(stmt: Statement, outputs: Output[], tracing: boolean): StatementTrace {
    const { code, terminator } = stmt;
    const show = terminator === ';';

    if (code.startsWith('?')) {
      // linha vazia sumiria na tela (sem altura): um espaço a mantém
      for (const line of helpLines(code)) this.push(outputs, { kind: 'text', text: line === '' ? ' ' : line });
      return { code, outcome: 'ok' };
    }

    if (/^restart$/.test(code)) {
      this.giac.caseval('restart');
      this.nameOrder.clear();
      this.plots.clear();
      this.init();
      return { code, outcome: 'ok' };
    }

    const native = nativeCall(code);
    if (native) {
      const r = native.shim.native!(native.args);
      if ('error' in r) {
        this.push(outputs, { kind: 'error', text: r.error });
        return { code, outcome: 'error', message: r.error };
      }
      for (const [name, giacName] of r.load ?? []) {
        // como no Maple, o with toma o nome: um valor antigo da letra se perde
        this.giac.caseval(`purge(${name})`);
        this.giac.takeLog();
        this.loaded.set(name, giacName);
      }
      if (show && r.result) this.push(outputs, resultOutput(r.result, undefined, this.rank));
      return { code, outcome: 'ok', result: r.result };
    }

    // o que a instrução redefine deixa de ser do pacote: uma função (`T(x) := …`) já nela, um
    // valor (`P := P(2, x)`) depois do lado direito
    const assigned = this.loaded.size > 0 ? assignedNames(code) : [];
    for (const a of assigned) if (a.call) this.loaded.delete(a.name);
    let translated = rewriteIndexed(preprocess(rewriteDitto(code), SHIM_INDEX, this.loaded));
    for (const a of assigned) this.loaded.delete(a.name);
    // x := 'x' desatribui; o que se avalia (e mostra) são os próprios nomes
    const unassigned = selfUnassigned(translated);
    if (unassigned) {
      this.giac.caseval(`purge(${unassigned.join(',')})`);
      this.giac.takeLog();
      translated = unassigned.map((n) => `'${n}'`).join(', ');
    }
    // laço ou if terminado em `;`: o resultado de cada instrução do corpo é mostrado no caminho.
    // Só com a sintaxe certa: o que se põe em volta tornaria `k +` uma expressão aceita
    const body = show ? echoBody(translated) : null;
    const echoed = body !== null && this.parses(translated) && this.parses(body) ? body : null;
    // Giac 1.9: o caseval avalia um nível só; eval(...) em volta e no lado direito (ver oneLevel)
    const inner = this.oneLevel ? evalAssignedValue(translated) : translated;
    const run = echoed ?? inner;
    let raw = this.giac.caseval(this.oneLevel ? `eval(${run})` : run);
    let log = this.giac.takeLog();

    let detected = detectError(raw, log, terminator!);
    if (this.oneLevel && detected?.startsWith('Syntax error')) {
      // a posição do erro tem de ser a do código do usuário, não a do eval(...) em volta
      raw = this.giac.caseval(inner);
      log = this.giac.takeLog();
      detected = detectError(raw, log, terminator!) ?? detected;
    }
    if (detected) {
      this.collectPrinted(outputs); // o que foi impresso antes do erro aparece antes dele
      const error = postprocess(detected);
      this.push(outputs, { kind: 'error', text: error });
      return { code, outcome: 'error', message: error };
    }

    const warned = warnings(log).map((w) => postprocess(w));
    const base = { code, outcome: 'ok' as const, ...(warned.length > 0 ? { warnings: warned } : {}) };
    // ans() precisa ser lido antes do calc_take(), que também muda o ans(). calc_hpush guarda o
    // resultado para o % e devolve a forma linear (já com a+a → 2*a), entre colchetes
    // (em duas chamadas: calc_hpush([ans()]) derruba o Giac quando o resultado é NULL)
    // Numa atribuição indexada o resultado é o valor atribuído, não a tabela que o Giac devolve
    const write = indexedWrite(translated);
    // com uma entrada guardada para o conjugate, as chamadas passam a consultá-la
    if (write?.name === REMEMBERED_CONJUGATE) this.loaded.set('conjugate', REMEMBERED_CONJUGATE);
    // num laço que mostrou o corpo, o `%` já foi guardado a cada instrução
    const kept = echoed !== null && echoed !== translated;
    const value = kept ? '' : write ? `${HELPER_PREFIX}val` : 'ans()';
    this.giac.caseval(`${HELPER_PREFIX}hnew := [${value}]`);
    const want = show || tracing ? 1 : 0;
    // resultados que não podem ser reavaliados: entre aspas, e o produto do ifactor
    const own = value === 'ans()' && !this.oneLevel;
    const factored = own && isFactorization(translated);
    const quoted = own && !factored && isQuoted(translated);
    const push = factored
      ? `${HELPER_PREFIX}hquote(0, ${want})`
      : quoted
        ? this.quotedPush(want)
        : `${HELPER_PREFIX}hpush(${HELPER_PREFIX}hnew, ${want})`;
    const pushed = unquote(this.giac.caseval(push));
    const text = show || tracing ? tableText(postprocess(pushed.replace(/^\[([^]*)\]$/, '$1')), code) : '';
    this.giac.takeLog();
    const plotError = this.collectPrinted(outputs);
    if (plotError) {
      this.push(outputs, { kind: 'error', text: plotError });
      return { code, outcome: 'error', message: plotError };
    }
    for (const w of warned) this.push(outputs, { kind: 'warning', text: w });
    // de um laço ou if só aparece o que o corpo mostrou, nada ao final
    if (!show || echoed !== null || text === 'NULL' || text === '') return text ? { ...base, result: text } : base;

    if (PLOT_RESULT.test(text)) {
      const plot = this.plotNamed(text);
      if (plot) this.push(outputs, { kind: 'plot', plot });
      return { ...base, result: 'PLOT(...)', graphic: true };
    }
    if (isGraphic(raw, text)) {
      this.push(outputs, { kind: 'code', text: '[gráfico do Giac sem tradução]' });
      return { ...base, result: text, graphic: true };
    }
    const lhs = write
      ? this.writeTarget(write)
      : unassigned
        ? unassigned.map((n) => postprocess(n)).join(', ')
        : ASSIGNMENT.exec(code)?.[1];
    const factors = factored ? showFactors(text, !/^\s*(?:\w+\s*:=\s*)?ifte\b/.test(translated)) : null;
    if (factors) {
      const shown = factors.latex;
      this.push(outputs, {
        kind: 'math',
        latex: lhs ? `${giacToLatex(lhs, this.rank)}\\mathrel{:=}${shown}` : shown,
        text: lhs ? `${lhs} := ${factors.text}` : factors.text,
      });
    } else this.push(outputs, resultOutput(text, lhs, this.rank));
    return { ...base, result: text };
  }

  /** Como guardar no histórico um resultado com aspas (ver `calc_hquote`). */
  private quotedPush(want: number): string {
    const raw = this.giac.caseval(`string(eval(${HELPER_PREFIX}hnew, 1))`);
    const regroup = /[A-Za-z_`]\(/.test(raw) ? 0 : 1;
    return `${HELPER_PREFIX}hquote(${regroup}, ${want})`;
  }

  /** O Giac lê o código sem erro de sintaxe? Dentro de um `if` falso nada é executado. */
  private parses(code: string): boolean {
    this.giac.caseval(`if 1=0 then ${code} fi`);
    return !this.giac.takeLog().some((l) => /syntax error/.test(l));
  }

  /**
   * Lado esquerdo de uma atribuição indexada ou a uma chamada, com o índice ou os argumentos já
   * calculados (`a[i]` → `a[2]`, `f(n)` → `f(2)`).
   */
  private writeTarget(write: IndexedWrite): string {
    if (!write.byKey) return postprocess(write.target);
    const key = unquote(this.giac.caseval(write.call ? `${HELPER_PREFIX}key` : `string(${HELPER_PREFIX}key)`));
    this.giac.takeLog();
    return postprocess(write.name + key);
  }
}

export interface StatementTrace {
  code: string;
  outcome: 'ok' | 'error' | 'incomplete';
  message?: string;
  /** Forma linear do resultado (quando calculada). */
  result?: string;
  graphic?: boolean;
  /** Avisos do Giac (ex.: "using implicit multiplication for (f)": f não existe). */
  warnings?: string[];
}

/** Resultado gráfico do Giac: SVG no caseval, ou objetos pnt(...)/gl3d na forma linear. */
function isGraphic(raw: string, text: string): boolean {
  return raw.startsWith('"<svg') || /^(pnt\(|gl3d|group\[pnt)/.test(text) || raw.startsWith('gl3d_');
}

/** Monta a saída de um resultado, com `nome :=` à esquerda nas atribuições. */
function resultOutput(text: string, lhs?: string, rank?: NameRank): Output {
  const proc = /^\s*proc\s*\(/.test(text);
  if (proc) return { kind: 'code', text: (lhs ? `${lhs} := ` : '') + formatProc(text) };
  try {
    const value = giacToLatex(text, rank);
    const latex = lhs ? `${giacToLatex(lhs, rank)}\\mathrel{:=}${value}` : value;
    return { kind: 'math', latex, text: lhs ? `${lhs} := ${text}` : text };
  } catch {
    return { kind: 'code', text: (lhs ? `${lhs} := ` : '') + text.replace(/\s+/g, ' ').trim() };
  }
}

/** `proc(x) \n local y; \n y:=x^2;  \n y+1;  \n \nend;` → `proc(x) local y; y:=x^2; y+1 end proc` */
function formatProc(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/;\s*end;?\s*$/, ' end proc')
    .replace(/\s*end;?\s*$/, ' end proc')
    .replace(/\s+;/g, ';')
    .trim();
}

function printOutput(raw: string, rank?: NameRank): Output {
  const line = tableText(raw, '');
  try {
    return { kind: 'print', latex: giacToLatex(line, rank), text: line };
  } catch {
    return { kind: 'print', text: line };
  }
}

/** Strings do Giac vêm entre aspas, com "" como aspas escapadas. */
export function unquote(s: string): string {
  return s.length >= 2 && s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1).replace(/""/g, '"') : s;
}


function warnings(log: string[]): string[] {
  const seen = new Set<string>();
  for (const raw of log) {
    const l = raw.replace(/^\/\/\s*/, '');
    if (!/^Warning/.test(l) || NOISE.some((re) => re.test(l))) continue;
    seen.add(l.startsWith('Warning,') ? l : l.replace(/^Warning:?\s*/, 'Warning, '));
  }
  return [...seen];
}

/** Traduz os erros do Giac para o formato do Maple; `null` se não houve erro. */
export function detectError(raw: string, log: string[], terminator: string): string | null {
  const syntax = log.find((l) => /syntax error/.test(l));
  // "Too many )" do lexer: o Giac avalia mesmo assim; o Maple não ("Too many recursions" é outro erro)
  const unbalanced = log.map((l) => /^Too many ([)\]])\s*$/.exec(l)?.[1]).find(Boolean);
  if ((raw === 'undef' && syntax) || unbalanced) {
    const at = syntax ? /syntax error.*? at (.+?)(?: in .*)?$/.exec(syntax)?.[1]?.trim() : undefined;
    const token = !at || at === 'end of input' ? (unbalanced ?? terminator) : at;
    return `Syntax error, \`${token}\` unexpected`;
  }

  const quoted = /^"Error: (.*)"$/s.exec(raw);
  if (quoted) return `Error, ${lowerFirst(quoted[1].trim())}`;

  if (!raw.startsWith('GIAC_ERROR:')) return null;
  // condição com incógnita, num `if` ou num `` `if`(…) ``
  if (/Ifte: Unable to check test/.test(raw)) return 'Error, cannot determine if this expression is true or false';
  const body = raw.slice('GIAC_ERROR:'.length).trim();
  const cut = body.lastIndexOf('Error:');
  const echo = (cut >= 0 ? body.slice(0, cut) : body).replace(/\s+/g, ' ').trim();
  const detail = cut >= 0 ? body.slice(cut + 'Error:'.length).trim() : '';

  // error "mensagem %1", args  →  Error, mensagem <arg>
  if (echo.startsWith('"')) {
    try {
      const n = parseGiac(echo);
      const parts = n.t === 'seq' ? n.items : [n];
      if (parts[0].t === 'str') {
        const args = parts.slice(1).map((p) => (p.t === 'str' ? p.v : stringify(p)));
        const msg = parts[0].v.replace(/%(\d+)/g, (_, k) => args[Number(k) - 1] ?? `%${k}`);
        return `Error, ${msg}`;
      }
    } catch {
      /* cai no formato genérico */
    }
  }

  // com o Giac 1.9 a instrução vai como eval(...): o comando que falhou é o de dentro
  const call = /^([A-Za-z_][A-Za-z0-9_]*)\(/.exec(echo.replace(/^eval\((?=[A-Za-z_][A-Za-z0-9_]*\()/, ''));
  if (call) return `Error, (in ${call[1]}) ${lowerFirst(detail || 'invalid input')}`;
  const clean = echo.replace(/,?\s*syntax compatibility mode \w+/, '').trim();
  return `Error, ${lowerFirst(clean || detail || 'unknown error')}`;
}

const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

function stringify(n: ReturnType<typeof parseGiac>): string {
  if (n.t === 'num' || n.t === 'name') return n.v;
  return '…';
}

/**
 * O glue do giacjs consulta `window.navigator` e `window.innerWidth` ao gerar gráficos (plot,
 * vector…); num worker ou no Node isso derrubava o módulo. Chamar no onRuntimeInitialized
 * (antes, `window` mudaria a detecção de ambiente do Emscripten).
 */
export function installWindowStub(g: object): void {
  const gl = g as Record<string, unknown> & { Module?: Record<string, unknown> };
  if (!('window' in gl)) gl.window = { navigator: { userAgent: '' }, innerWidth: 800, innerHeight: 600 };
  if (gl.Module) gl.Module.worker = true;
}

/**
 * Tabela como o Maple a mostra. O Giac escreve `table(\n1 = 7\n)`; o Maple, `table([1 = 7])`. E um
 * nome que guarda uma tabela (`a;`) responde só com o nome (avaliação por último nome): quem quer
 * o conteúdo usa `print(a)`.
 */
export function tableText(text: string, code: string): string {
  const m = /^table\(\n([^]*?)\n?\)$/.exec(text);
  if (!m) return text;
  const bare = /^\s*([A-Za-z_]\w*)\s*;?\s*$/.exec(code);
  if (bare) return bare[1];
  const entries = m[1].split('\n').map((l) => l.trim().replace(/,$/, '')).filter((l) => l !== '');
  return `table([${entries.join(', ')}])`;
}
