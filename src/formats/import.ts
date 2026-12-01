/**
 * Abre qualquer worksheet suportada a partir do nome e do conteúdo: .vws (formato próprio; .cws é o nome antigo),
 * .mws (Maple clássico) e .mw (Maple moderno, XML). Usado pelo app e pelos scripts.
 */
import type { Worksheet } from '../worksheet/model';
import { CwsError, parse } from './cws';
import { importMw } from './mw/convert';
import { XmlError } from './mw/xml';
import { importMws } from './mws/convert';
import { MwsSyntaxError } from './mws/tree';

export interface Opened {
  worksheet: Worksheet;
  format: 'cws' | 'mws' | 'mw';
  /** Versão do Maple declarada no arquivo importado. */
  version?: string;
  /** Resumo para o usuário (só nos importados). */
  summary?: string;
}

export const IMPORTED = /\.(mws|mw)$/i;
export const WORKSHEET_FILE = /\.(vws|cws|mws|mw)$/i;

export function openWorksheet(name: string, text: string): Opened {
  if (/\.mws$/i.test(name)) {
    const r = importMws(text);
    return { worksheet: r.worksheet, format: 'mws', version: r.version, summary: `${r.stats.groups} grupos, ${r.stats.sections} seções` };
  }
  if (/\.mw$/i.test(name)) {
    const r = importMw(text);
    const skipped = r.stats.skipped2d > 0 ? `; ${r.stats.skipped2d} entradas 2D não importadas` : '';
    return { worksheet: r.worksheet, format: 'mw', version: r.version, summary: `${r.stats.groups} grupos, ${r.stats.sections} seções${skipped}` };
  }
  return { worksheet: parse(text), format: 'cws' };
}

/** Erro esperado de arquivo inválido (mensagem própria), não um defeito do programa. */
export const isFormatError = (err: unknown): err is Error =>
  err instanceof CwsError || err instanceof MwsSyntaxError || err instanceof XmlError || (err instanceof Error && /Worksheet/.test(err.message));
