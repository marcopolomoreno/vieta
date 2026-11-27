/**
 * Lista de abas (sem DOM): ordem, aba ativa, para onde ir ao fechar e os rótulos.
 * Testada em tests/unit/tabs.test.ts; o desenho fica em app.ts.
 */
export class TabList<T> {
  private list: T[] = [];
  private current = -1;

  get items(): readonly T[] {
    return this.list;
  }

  get size(): number {
    return this.list.length;
  }

  get activeIndex(): number {
    return this.current;
  }

  get active(): T | undefined {
    return this.list[this.current];
  }

  /** Acrescenta logo depois da aba ativa (como no Bloco de Notas) e a ativa. */
  add(item: T): number {
    const at = this.current + 1;
    this.list.splice(at, 0, item);
    this.current = at;
    return at;
  }

  indexOf(item: T): number {
    return this.list.indexOf(item);
  }

  select(i: number): boolean {
    if (i < 0 || i >= this.list.length || i === this.current) return false;
    this.current = i;
    return true;
  }

  /** Próxima (+1) ou anterior (-1), dando a volta. */
  cycle(delta: number): boolean {
    const n = this.list.length;
    if (n < 2) return false;
    return this.select((((this.current + delta) % n) + n) % n);
  }

  /**
   * Tira a aba `i`. Fechando a ativa, ativa a da direita (ou a da esquerda, se era a última);
   * fechando outra, a ativa continua a mesma.
   */
  remove(i: number): T | undefined {
    if (i < 0 || i >= this.list.length) return undefined;
    const [item] = this.list.splice(i, 1);
    if (this.list.length === 0) this.current = -1;
    else if (i < this.current) this.current--;
    else if (i === this.current) this.current = Math.min(i, this.list.length - 1);
    return item;
  }

  /** Move a aba `from` para a posição `to` (arrastar), mantendo a mesma aba ativa. */
  move(from: number, to: number): void {
    if (from === to || from < 0 || to < 0 || from >= this.list.length || to >= this.list.length) return;
    const active = this.active;
    const [item] = this.list.splice(from, 1);
    this.list.splice(to, 0, item);
    this.current = this.list.indexOf(active as T);
  }
}

export interface TabName {
  /** Caminho do arquivo, se houver. */
  path: string | null;
  /** Nome quando não há caminho ("Sem título (2)", "x.mws (importada)"). */
  fallback: string;
}

/**
 * Rótulos das abas: o nome do arquivo, e, quando dois arquivos abertos têm o mesmo nome,
 * a pasta de cada um ("notas.cws — fisica", "notas.cws — calculo").
 */
export function tabLabels(names: readonly TabName[]): string[] {
  const base = names.map((n) => (n.path ? baseName(n.path) : n.fallback));
  return names.map((n, i) => {
    if (!n.path) return base[i];
    const clash = names.some((m, j) => j !== i && m.path && m.path !== n.path && base[j] === base[i]);
    if (!clash) return base[i];
    const dir = n.path.split('/').slice(0, -1).pop();
    return dir ? `${base[i]} — ${dir}` : base[i];
  });
}

export const baseName = (p: string): string => p.split('/').pop() ?? p;
