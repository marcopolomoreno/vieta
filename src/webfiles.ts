/**
 * Arquivos no navegador (sem o app nativo). O resto do programa trabalha com "caminhos" de
 * texto; aqui eles são virtuais: `web:3/notas.vws` aponta para um arquivo que o usuário
 * escolheu (guardado num registro, com a permissão de gravar quando o navegador dá) e
 * `web:dl/notas.vws` para um nome que só pode ser baixado.
 *
 * - Abrir: seletor de arquivos (`showOpenFilePicker` no Chrome e Edge, `<input type=file>` nos
 *   outros) ou arrastar e soltar.
 * - Salvar: no Chrome e no Edge grava no próprio arquivo; nos outros navegadores vira um download
 *   (o navegador escolhe a pasta, e salvar de novo baixa outra cópia).
 */

const PREFIX = 'web:';
const DOWNLOAD = `${PREFIX}dl`;

interface Entry {
  name: string;
  bytes?: Uint8Array;
  handle?: FileHandle;
}

/** O pedaço da File System Access API que usamos (ainda fora do lib.dom). */
interface FileHandle {
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: Blob | string | Uint8Array<ArrayBuffer>): Promise<void>; close(): Promise<void> }>;
}
interface PickerTypes {
  description: string;
  accept: Record<string, string[]>;
}
interface FsaWindow {
  showOpenFilePicker?(o: { multiple: boolean; types: PickerTypes[]; excludeAcceptAllOption?: boolean }): Promise<FileHandle[]>;
  showSaveFilePicker?(o: { suggestedName: string; types: PickerTypes[] }): Promise<FileHandle>;
}

const registry = new Map<string, Entry>();
let counter = 0;

const baseOf = (p: string): string => p.split('/').pop() ?? p;

/** Caminho virtual novo para um arquivo escolhido pelo usuário. */
function register(entry: Entry): string {
  const path = `${PREFIX}${++counter}/${entry.name}`;
  registry.set(path, entry);
  return path;
}

/** Nome do arquivo sem pasta, e sem "web:" caso o caminho seja virtual. */
export const webBaseName = baseOf;

const WORKSHEET_TYPES: PickerTypes[] = [
  { description: 'Worksheets (.vws, .cws, .mws, .mw)', accept: { 'application/octet-stream': ['.vws', '.cws', '.mws', '.mw'] } },
];
const SAVE_TYPES: PickerTypes[] = [{ description: 'Vieta Worksheet', accept: { 'application/json': ['.vws'] } }];

const fsa = () => window as unknown as FsaWindow;

/** O navegador deixa gravar direto num arquivo escolhido? */
export const canWriteInPlace = (): boolean => typeof fsa().showSaveFilePicker === 'function';

const aborted = (err: unknown): boolean => err instanceof DOMException && err.name === 'AbortError';

/** Seletor de arquivos; `null` se o usuário cancelar. */
export async function pickOpenWeb(): Promise<string | null> {
  const w = fsa();
  if (w.showOpenFilePicker) {
    try {
      const [handle] = await w.showOpenFilePicker({ multiple: false, types: WORKSHEET_TYPES });
      return handle ? register({ name: handle.name, handle }) : null;
    } catch (err) {
      if (aborted(err)) return null;
      throw err;
    }
  }
  const files = await chooseFiles();
  return files[0] ? addFile(files[0]) : null;
}

/** `<input type=file>`: precisa ser chamado direto do clique ou da tecla do usuário. */
function chooseFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.vws,.cws,.mws,.mw';
    input.addEventListener('change', () => resolve([...(input.files ?? [])]), { once: true });
    input.addEventListener('cancel', () => resolve([]), { once: true });
    input.click();
  });
}

/** Guarda um arquivo recebido (soltar na página) e devolve o caminho virtual dele. */
export async function addFile(file: File): Promise<string> {
  return register({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
}

/**
 * Sem gravação direta (Safari, Firefox) o navegador só baixa o arquivo e não deixa escolher o
 * nome nem a pasta (a pasta é a de downloads, ou o navegador pergunta se o usuário ligou isso).
 * O nome o programa pergunta aqui; `null` se cancelar.
 */
export function askFileName(suggested: string, ext: string): string | null {
  const typed = window.prompt(`Nome do arquivo (será baixado como .${ext}):`, suggested);
  if (typed === null) return null;
  const clean = typed.trim().replace(/[\\/:*?"<>|]/g, '-');
  if (clean === '' || clean === `.${ext}`) return suggested;
  return new RegExp(`\\.${ext}$`, 'i').test(clean) ? clean : `${clean}.${ext}`;
}

/** Caminho virtual de um arquivo que só pode ser baixado. */
export const downloadPath = (name: string): string => `${DOWNLOAD}/${name}`;

/** Onde salvar. Sem gravação direta, pergunta o nome: o salvamento vira download. */
export async function pickSaveWeb(defaultPath: string): Promise<string | null> {
  const base = baseOf(defaultPath).replace(/\.cws$/i, '.vws');
  const name = /\.vws$/i.test(base) ? base : `${base}.vws`;
  const w = fsa();
  if (!w.showSaveFilePicker) {
    const chosen = askFileName(name, 'vws');
    return chosen === null ? null : downloadPath(chosen);
  }
  try {
    const handle = await w.showSaveFilePicker({ suggestedName: name, types: SAVE_TYPES });
    return register({ name: handle.name, handle });
  } catch (err) {
    if (aborted(err)) return null;
    throw err;
  }
}

export async function readBytesWeb(path: string): Promise<Uint8Array> {
  const e = registry.get(path);
  if (!e) throw new Error('arquivo não disponível: escolha-o de novo em Abrir');
  if (e.handle) return new Uint8Array(await (await e.handle.getFile()).arrayBuffer());
  return e.bytes ?? new Uint8Array();
}

/** Grava no arquivo escolhido, ou baixa quando o caminho não tem arquivo por trás. */
export async function writeWeb(path: string, contents: string | Uint8Array<ArrayBuffer>): Promise<void> {
  const handle = registry.get(path)?.handle;
  if (handle) {
    const out = await handle.createWritable();
    await out.write(contents);
    await out.close();
    return;
  }
  download(baseOf(path), contents);
}

function download(name: string, contents: string | Uint8Array<ArrayBuffer>): void {
  const type = /\.png$/i.test(name) ? 'image/png' : /\.vws$/i.test(name) ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8';
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Arrastar arquivos para a página abre cada um (só no navegador). */
export function onDropFiles(cb: (paths: string[]) => void): void {
  const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    document.body.classList.add('dropping');
  });
  window.addEventListener('dragleave', (e) => {
    if (e.relatedTarget === null) document.body.classList.remove('dropping');
  });
  window.addEventListener('drop', (e) => {
    document.body.classList.remove('dropping');
    if (!hasFiles(e)) return;
    e.preventDefault();
    const files = [...(e.dataTransfer?.files ?? [])].filter((f) => /\.(vws|cws|mws|mw)$/i.test(f.name));
    void Promise.all(files.map(addFile)).then((paths) => paths.length > 0 && cb(paths));
  });
}
