/**
 * Abas da última sessão (só no app nativo): os caminhos dos arquivos abertos, na ordem das abas, e
 * qual estava na frente. Abas sem arquivo não entram: ao sair o app pergunta o que fazer com elas.
 * O navegador não usa isto; lá o rascunho automático (`webdraft.ts`) faz o papel.
 */

export interface Session {
  paths: string[];
  /** Caminho da aba que estava na frente. */
  active: string | null;
}

export const SESSION_KEY = 'vieta.session';

/** A sessão a guardar: as abas com arquivo, sem repetir. */
export function sessionOf(sources: readonly (string | null)[], active: string | null): Session {
  const paths = [...new Set(sources.filter((s): s is string => !!s && !s.startsWith('web:')))];
  return { paths, active: active !== null && paths.includes(active) ? active : null };
}

/** Lê o que foi guardado; qualquer coisa estranha vira "nenhuma sessão". */
export function parseSession(text: string | null): Session {
  const none: Session = { paths: [], active: null };
  if (!text) return none;
  try {
    const v = JSON.parse(text) as { paths?: unknown; active?: unknown };
    if (!Array.isArray(v.paths)) return none;
    const paths = v.paths.filter((p): p is string => typeof p === 'string' && p !== '');
    return { paths, active: typeof v.active === 'string' && paths.includes(v.active) ? v.active : null };
  } catch {
    return none;
  }
}
