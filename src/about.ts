/** Janelas do menu Ajuda: sobre o programa, atalhos de teclado e comandos com ajuda. */
import { showDialog } from './ui/dialog';

export const SOURCE_URL = 'https://github.com/marcopolomoreno/vieta';

const PARAGRAPHS = [
  'Álgebra simbólica e gráficos em worksheets, sem internet.',
  'Desenvolvido por Marco Polo Moreno de Souza\ncom o Claude Opus e Sonnet, da Anthropic.',
  '© 2026 Marco Polo Moreno de Souza.\nSoftware livre, sem garantia,\nsob a licença GPL 3 ou posterior.',
  'Motor de cálculo Giac, de B. Parisse e R. De Graeve.\nUsa GMP, MPFR, KaTeX, three.js e Tauri.',
  `Código-fonte e licença:\n${SOURCE_URL}`,
];

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

export async function showAbout(): Promise<void> {
  const { getVersion } = await import('@tauri-apps/api/app');
  const body = element('div', 'about');
  const head = element('div', 'about-head');
  const icon = element('img', 'about-icon');
  icon.src = `${import.meta.env.BASE_URL}favicon.svg`;
  icon.alt = '';
  const name = element('div', 'about-name');
  name.append(element('strong', '', 'Vieta'), element('span', '', `Versão ${await getVersion()}`));
  head.append(icon, name);
  body.append(head, ...PARAGRAPHS.map((p) => element('p', '', p)));
  await showDialog('Sobre o Vieta', body);
}

export function showShortcuts(entries: [label: string, keys: string][]): Promise<void> {
  const table = element('table', 'shortcuts');
  for (const [label, keys] of entries) {
    const row = table.insertRow();
    row.insertCell().textContent = label;
    row.insertCell().textContent = keys;
  }
  return showDialog('Atalhos de teclado', table);
}

export async function showCommands(): Promise<void> {
  const { helpNames } = await import('./help/help');
  const body = element('div', 'commands');
  body.append(
    element('p', '', 'Numa entrada, digite ?comando (por exemplo ?diff ou ?plot) e tecle Enter para ver como se usa.'),
    element('p', 'command-list', helpNames().filter((n) => /^[a-z]/i.test(n)).join(', ')),
  );
  await showDialog('Comandos do Vieta', body);
}
