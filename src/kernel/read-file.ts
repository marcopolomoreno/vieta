/**
 * Leitura de arquivo de dados (`readdata`) de dentro do worker. O Giac espera parado, então a
 * leitura é síncrona: um `XMLHttpRequest` ao protocolo de arquivos do Tauri (`asset:`).
 */
import { decodeText } from '../formats/decode';
import { collapseDots, resolvePath, unspaceDots } from '../paths';

/** O que o app diz ao worker a cada execução; `null` na versão web, que não tem disco. */
export interface ReadContext {
  /** Endereço do protocolo de arquivos; o caminho vai no fim, codificado. */
  base: string;
  /** Pasta da worksheet, ou `null` se ela ainda não foi salva (vale então `home`). */
  folder: string | null;
  home: string;
}

export function readDataFile(name: string, context: ReadContext | null): string {
  if (!context) throw new Error('reading files is not available in the web version');
  const path = collapseDots(resolvePath(name, context.folder, context.home));
  const missing = new Error(`file or directory does not exist or cannot be read: ${unspaceDots(name)}`);
  const request = new XMLHttpRequest();
  try {
    request.open('GET', context.base + encodeURIComponent(path), false);
    request.responseType = 'arraybuffer';
    request.send();
  } catch {
    throw missing;
  }
  if (request.status !== 200) throw missing;
  return decodeText(new Uint8Array(request.response as ArrayBuffer));
}
