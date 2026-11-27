/**
 * Agrega os registros do executor headless e gera o relatório em Markdown.
 * Separado do executor para poder ser testado sem o Giac.
 */

export type Outcome = 'ok' | 'error' | 'unknown' | 'graphic' | 'incomplete' | 'timeout' | 'crash';

export interface StatementRecord {
  file: string;
  group: number;
  code: string;
  outcome: Outcome;
  /** Função a que o desfecho é atribuído (a desconhecida, a que falhou, a do gráfico). */
  command?: string;
  message?: string;
  /** Funções chamadas que o Giac não conhece. */
  unknown?: string[];
}

export interface FileRecord {
  file: string;
  version?: string;
  groups: number;
  statements: number;
  ms: number;
  packages: string[];
  problem?: string;
}

export interface CorpusResult {
  generatedAt: string;
  files: FileRecord[];
  statements: StatementRecord[];
}

interface Tally {
  name: string;
  count: number;
  files: Set<string>;
  messages: Map<string, number>;
  example: StatementRecord;
}

function tally(records: StatementRecord[], key: (r: StatementRecord) => string[]): Tally[] {
  const map = new Map<string, Tally>();
  for (const r of records) {
    for (const name of key(r)) {
      let t = map.get(name);
      if (!t) map.set(name, (t = { name, count: 0, files: new Set(), messages: new Map(), example: r }));
      t.count++;
      t.files.add(r.file);
      if (r.message) t.messages.set(r.message, (t.messages.get(r.message) ?? 0) + 1);
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || b.files.size - a.files.size || a.name.localeCompare(b.name));
}

const cell = (s: string, max = 70) => {
  const one = s.replace(/\s+/g, ' ').trim();
  const cut = one.length > max ? `${one.slice(0, max - 1)}…` : one;
  return cut.replace(/\|/g, '\\|').replace(/`/g, 'ʼ');
};
const code = (s: string, max?: number) => `\`${cell(s, max)}\``;
const topMessage = (t: Tally) => [...t.messages.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';

export function renderReport(r: CorpusResult): string {
  const st = r.statements;
  const count = (o: Outcome) => st.filter((s) => s.outcome === o).length;
  const pct = (n: number) => (st.length ? `${((100 * n) / st.length).toFixed(1)}%` : '—');
  const totalMs = r.files.reduce((a, f) => a + f.ms, 0);
  const lines: string[] = [];
  const out = (s = '') => lines.push(s);

  out('# Relatório do corpus');
  out();
  out(`Gerado em ${r.generatedAt}. ${r.files.length} worksheets, ${r.files.reduce((a, f) => a + f.groups, 0)} grupos, ` +
    `${st.length} instruções, ${(totalMs / 1000).toFixed(1)} s.`);
  out();
  out('| Desfecho | Instruções | % |');
  out('|---|---:|---:|');
  const labels: [Outcome, string][] = [
    ['ok', 'Executou sem erro'], ['unknown', 'Chama função que o Giac não conhece'], ['error', 'Erro'],
    ['graphic', 'Gráfico (exibição na Fase 4)'], ['incomplete', 'Sem terminador'], ['timeout', 'Tempo esgotado'],
    ['crash', 'Falha do kernel'],
  ];
  for (const [o, label] of labels) out(`| ${label} | ${count(o)} | ${pct(count(o))} |`);
  out();
  out('"Executou sem erro" não garante o mesmo resultado do Maple; só que o Giac aceitou a instrução.');

  const unknown = tally(st, (s) => s.unknown ?? []);
  out();
  out('## Funções que não existem no Giac');
  out();
  if (unknown.length === 0) out('Nenhuma.');
  else {
    out('| Função | Ocorrências | Worksheets | Exemplo |');
    out('|---|---:|---:|---|');
    for (const t of unknown) out(`| ${code(t.name, 30)} | ${t.count} | ${t.files.size} | ${code(t.example.code)} (${cell(t.example.file, 30)}) |`);
  }

  const failing = tally(st.filter((s) => s.outcome === 'error'), (s) => [s.command ?? '(sem função)']);
  out();
  out('## Comandos que falham');
  out();
  if (failing.length === 0) out('Nenhum.');
  else {
    out('| Comando | Ocorrências | Worksheets | Mensagem mais comum | Exemplo |');
    out('|---|---:|---:|---|---|');
    for (const t of failing) out(`| ${code(t.name, 30)} | ${t.count} | ${t.files.size} | ${cell(topMessage(t), 60)} | ${code(t.example.code, 50)} |`);
  }

  const graphics = tally(st.filter((s) => s.outcome === 'graphic'), (s) => [s.command ?? '?']);
  if (graphics.length > 0) {
    out();
    out('## Gráficos (Fase 4)');
    out();
    out('| Comando | Ocorrências | Worksheets |');
    out('|---|---:|---:|');
    for (const t of graphics) out(`| ${code(t.name, 30)} | ${t.count} | ${t.files.size} |`);
  }

  const pkgs = new Map<string, Set<string>>();
  for (const f of r.files) for (const p of f.packages) pkgs.set(p, (pkgs.get(p) ?? new Set()).add(f.file));
  if (pkgs.size > 0) {
    out();
    out('## Pacotes carregados com with()');
    out();
    out('| Pacote | Worksheets |');
    out('|---|---:|');
    for (const [p, files] of [...pkgs.entries()].sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]))) {
      out(`| ${code(p, 30)} | ${files.size} |`);
    }
  }

  const hard = st.filter((s) => s.outcome === 'timeout' || s.outcome === 'crash');
  const problems = r.files.filter((f) => f.problem);
  if (hard.length > 0 || problems.length > 0) {
    out();
    out('## Problemas por worksheet');
    out();
    for (const f of problems) out(`- **${cell(f.file, 60)}**: ${cell(f.problem!, 200)}`);
    for (const s of hard) {
      out(`- **${cell(s.file, 60)}**, grupo ${s.group}: ${s.outcome === 'timeout' ? 'tempo esgotado' : 'falha do kernel'} em ${code(s.code, 80)}` +
        (s.message ? ` (${cell(s.message, 100)})` : ''));
    }
  }

  out();
  out('## Por worksheet');
  out();
  out('| Worksheet | Versão | Grupos | Instruções | Erros | Desconhecidas | Tempo |');
  out('|---|---|---:|---:|---:|---:|---:|');
  for (const f of r.files) {
    const mine = st.filter((s) => s.file === f.file);
    out(`| ${cell(f.file, 50)} | ${f.version ?? '—'} | ${f.groups} | ${f.statements} | ${mine.filter((s) => s.outcome === 'error').length} | ` +
      `${mine.filter((s) => s.outcome === 'unknown').length} | ${(f.ms / 1000).toFixed(1)} s |`);
  }
  out();
  return lines.join('\n');
}
