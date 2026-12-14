/**
 * Ponte com o Tauri (arquivos, diálogos, janela). Fora do Tauri (Vite no navegador,
 * usado para desenvolver a interface) as funções de arquivo avisam que não estão disponíveis.
 */
import { convertFileSrc, invoke, isTauri } from '@tauri-apps/api/core';
import type { ReadContext } from './kernel/read-file';
import { askFileName, downloadPath, pickOpenWeb, pickSaveWeb, readBytesWeb, writeWeb } from './webfiles';

export const inTauri = isTauri();

const SAVE_FILTERS = [{ name: 'Vieta Worksheet', extensions: ['vws'] }];
const OPEN_FILTERS = [
  { name: 'Worksheets (.vws, .cws, .mws, .mw)', extensions: ['vws', 'cws', 'mws', 'mw'] },
  { name: 'Vieta Worksheet', extensions: ['vws', 'cws'] },
  { name: 'Worksheet clássica (.mws)', extensions: ['mws'] },
  { name: 'Worksheet XML (.mw)', extensions: ['mw'] },
];

export async function readText(path: string): Promise<string> {
  if (!inTauri) return new TextDecoder().decode(await readBytesWeb(path));
  return invoke<string>('read_text_file', { path });
}

export async function readBytes(path: string): Promise<Uint8Array> {
  if (!inTauri) return readBytesWeb(path);
  return new Uint8Array(await invoke<ArrayBuffer>('read_file_bytes', { path }));
}

export async function writeText(path: string, contents: string): Promise<void> {
  if (!inTauri) return writeWeb(path, contents);
  await invoke('write_text_file', { path, contents });
}

export async function writeBytes(path: string, contents: Uint8Array): Promise<void> {
  if (!inTauri) return writeWeb(path, contents as Uint8Array<ArrayBuffer>);
  await invoke('write_file_bytes', { path, contents: Array.from(contents) });
}

/** Onde salvar uma imagem PNG; `null` se cancelado (ou fora do app). */
export async function pickSaveImage(defaultPath: string): Promise<string | null> {
  if (!inTauri) {
    // no navegador a imagem é baixada; só o nome dá para escolher
    const name = askFileName(defaultPath, 'png');
    return name === null ? null : downloadPath(name);
  }
  const { save } = await import('@tauri-apps/plugin-dialog');
  const r = await save({ defaultPath, filters: [{ name: 'Imagem PNG', extensions: ['png'] }] });
  if (!r) return null;
  return r.toLowerCase().endsWith('.png') ? r : `${r}.png`;
}

/** Pasta pessoal do usuário. */
export async function homeDir(): Promise<string> {
  if (!inTauri) return 'web:home'; // arquivos relativos pedidos pela worksheet viram downloads
  const { homeDir } = await import('@tauri-apps/api/path');
  return (await homeDir()).replace(/[\\/]$/, '');
}

let home: Promise<string> | null = null;

/** O que o worker precisa para o `readdata` ler arquivos; `null` fora do app, que não tem disco. */
export async function readContext(folder: string | null): Promise<ReadContext | null> {
  if (!inTauri) return null;
  // a mesma promessa para todos: os grupos entram na fila do kernel na ordem em que foram pedidos
  home ??= homeDir();
  return { base: convertFileSrc(''), folder, home: await home };
}

export async function pickOpen(): Promise<string | null> {
  if (!inTauri) return pickOpenWeb();
  const { open } = await import('@tauri-apps/plugin-dialog');
  const r = await open({ multiple: false, directory: false, filters: OPEN_FILTERS });
  return typeof r === 'string' ? r : null;
}

export async function pickSave(defaultPath: string): Promise<string | null> {
  if (!inTauri) return pickSaveWeb(defaultPath);
  const { save } = await import('@tauri-apps/plugin-dialog');
  const r = await save({ defaultPath, filters: SAVE_FILTERS });
  if (!r) return null;
  // .cws é o nome antigo (Calc): quem escolhe um .cws existente continua nele
  return /\.(vws|cws)$/i.test(r) ? r : `${r}.vws`;
}

/** Alterações não salvas: Salvar (padrão), Não salvar ou Cancelar. */
export async function askUnsaved(message: string): Promise<'save' | 'discard' | 'cancel'> {
  if (!inTauri) return window.confirm(`${message}\n\nOK descarta as alterações.`) ? 'discard' : 'cancel';
  const { message: tauriMessage } = await import('@tauri-apps/plugin-dialog');
  const labels = { yes: 'Salvar', no: 'Não salvar', cancel: 'Cancelar' };
  const r = await tauriMessage(message, { title: 'Vieta', kind: 'warning', buttons: labels });
  if (r === 'Yes' || r === labels.yes) return 'save';
  if (r === 'No' || r === labels.no) return 'discard';
  return 'cancel';
}

/** Pergunta de sim ou não (no navegador, o diálogo é o do próprio navegador). */
export async function askYesNo(message: string): Promise<boolean> {
  if (!inTauri) return window.confirm(message);
  const { ask } = await import('@tauri-apps/plugin-dialog');
  return ask(message, { title: 'Vieta', kind: 'warning', okLabel: 'Sim', cancelLabel: 'Não' });
}

export async function showError(message: string): Promise<void> {
  if (!inTauri) return window.alert(message);
  const { message: tauriMessage } = await import('@tauri-apps/plugin-dialog');
  await tauriMessage(message, { title: 'Vieta', kind: 'error' });
}

export async function setTitle(title: string): Promise<void> {
  document.title = title;
  if (!inTauri) return;
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().setTitle(title);
}

/**
 * `canClose` decide se a janela pode fechar (ex.: perguntar sobre alterações). No navegador só
 * vale o aviso do próprio navegador, e só quando `hasUnsaved` diz que há algo a perder.
 */
export async function onCloseRequested(canClose: () => Promise<boolean>, hasUnsaved: () => boolean = () => true): Promise<void> {
  if (!inTauri) {
    window.addEventListener('beforeunload', (e) => {
      if (hasUnsaved()) e.preventDefault();
    });
    return;
  }
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().onCloseRequested(async (e) => {
    if (!(await canClose())) e.preventDefault();
  });
}

/** Fecha a janela sem passar pelo onCloseRequested; com a última janela fechada, o app encerra. */
export async function closeWindow(): Promise<void> {
  if (!inTauri) return;
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().destroy();
}

/** Arquivos abertos pelo Finder (duplo clique em .vws): os pendentes e os que chegarem depois. */
export async function onOpenFiles(cb: (paths: string[]) => void): Promise<void> {
  if (!inTauri) return;
  const { listen } = await import('@tauri-apps/api/event');
  await listen<string[]>('open-files', (e) => cb(e.payload));
  const pending = await invoke<string[]>('take_opened_files');
  if (pending.length > 0) cb(pending);
}
