/**
 * Caminhos de arquivo, do macOS (`/Users/x/a.vws`), do Windows (`C:\x\a.vws`, `\\servidor\pasta\a.vws`)
 * e os virtuais do navegador (`web:3/a.vws`). Testado em tests/unit/paths.test.ts.
 */

/** Caminho do Windows (letra de unidade ou de rede): só neles a `\` separa pastas. */
const isWindowsPath = (p: string): boolean => /^([A-Za-z]:|\\\\)/.test(p);

/** Posição do último separador, ou -1. */
function lastSeparator(p: string): number {
  return isWindowsPath(p) ? Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) : p.lastIndexOf('/');
}

/** Nome do arquivo, sem as pastas. */
export const baseName = (p: string): string => p.slice(lastSeparator(p) + 1);

/** Pasta do arquivo, ou `null` se o caminho é só um nome. A raiz mantém a barra (`/`, `C:\`). */
export function dirName(p: string): string | null {
  const i = lastSeparator(p);
  if (i < 0) return null;
  const dir = p.slice(0, i);
  return dir === '' || /^[A-Za-z]:$/.test(dir) ? dir + p[i] : dir;
}

/** `name` dentro de `dir`, com o separador que `dir` usa. */
export function joinPath(dir: string, name: string): string {
  const windows = isWindowsPath(dir);
  const sep = windows ? '\\' : '/';
  const rest = windows ? name.replace(/\//g, '\\') : name;
  const ends = dir.endsWith('/') || (windows && dir.endsWith('\\'));
  return ends ? dir + rest : `${dir}${sep}${rest}`;
}

const isAbsolute = (p: string): boolean => /^([/\\]|[A-Za-z]:[/\\])/.test(p);

/**
 * O Giac põe um espaço antes de todo `..`, até dentro de um texto (`"../a.txt"` vira
 * `" ../a.txt"`). Aqui sai o dos trechos que sobem de pasta.
 */
export const unspaceDots = (p: string): string => p.replace(/(^|[/\\]) \.\.(?=[/\\]|$)/g, '$1..');

/**
 * Onde fica um arquivo que a worksheet pediu (ExportMatrix, writedata): caminho relativo vale a
 * partir da pasta dela, `folder`, ou da pasta pessoal, `home`, se ela ainda não foi salva.
 */
export function resolvePath(name: string, folder: string | null, home: string): string {
  const p = unspaceDots(name);
  if (isAbsolute(p)) return p;
  if (/^~[/\\]/.test(p)) return joinPath(home, p.slice(2));
  return joinPath(folder ?? home, p.replace(/^\.[/\\]/, ''));
}

/** Tira os `.` e `..` do caminho: o protocolo de arquivos do app recusa `..`. */
export function collapseDots(p: string): string {
  const windows = isWindowsPath(p);
  const parts = p.split(windows ? /[/\\]/ : '/');
  // o que o `..` não tira: a raiz, a unidade, ou o `\\\\servidor\\pasta`
  const root = p.startsWith('\\\\') ? 4 : 1;
  const out = parts.slice(0, root);
  for (const part of parts.slice(root)) {
    if (part === '..') {
      if (out.length > root) out.pop();
    } else if (part !== '.' && part !== '') out.push(part);
  }
  const sep = windows ? '\\' : '/';
  return out.length === 1 ? out[0] + sep : out.join(sep);
}
