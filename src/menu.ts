/**
 * Menus e atalhos. No macOS, o menu nativo (que também precisa existir para Cmd+C/V funcionarem no
 * webview); no Windows e no Linux, uma barra de menus na página, que trata os atalhos; no navegador,
 * só o tratador de teclado.
 */
import { SOURCE_URL, showAbout, showCommands, showShortcuts } from './about';
import type { App } from './app';
import { accelLabel, isBrowserKey, isMac, matchesAccel } from './keys';
import { inTauri } from './platform';
import { dialogOpen } from './ui/dialog';
import { type BarItem, type BarMenu, menuBar } from './ui/menubar';

interface Command {
  id: string;
  text: string;
  accel?: string;
  /**
   * Atalho no navegador, onde o ⌘N, ⌘T, ⌘W, ⌘[ e outros são do próprio navegador e não chegam à
   * página. Letras por `e.code` (com o Option, `e.key` vem trocada): `Alt+Shift+KeyN`.
   */
  web?: string;
  run(app: App): void;
}

const FILE: Command[] = [
  { id: 'new', text: 'Novo', accel: 'CmdOrCtrl+N', web: 'Alt+Shift+KeyN', run: (a) => void a.newSheet() },
  { id: 'open', text: 'Abrir…', accel: 'CmdOrCtrl+O', run: (a) => void a.open() },
  { id: 'save', text: 'Salvar', accel: 'CmdOrCtrl+S', run: (a) => void a.save() },
  { id: 'saveas', text: 'Salvar como…', accel: 'CmdOrCtrl+Shift+S', run: (a) => void a.saveAs() },
  { id: 'close-tab', text: 'Fechar aba', accel: 'CmdOrCtrl+W', web: 'Alt+Shift+KeyW', run: (a) => void a.closeTab() },
  { id: 'close-window', text: 'Fechar janela', accel: 'CmdOrCtrl+Shift+W', run: (a) => void a.quit() },
];
// ⌃Tab e ⌃⇧Tab também são tratados pelo App (keydown): aqui é para aparecer no menu
const TABS: Command[] = [
  { id: 'next-tab', text: 'Próxima aba', accel: 'Ctrl+Tab', web: 'Alt+Shift+ArrowRight', run: (a) => a.cycleTab(1) },
  { id: 'prev-tab', text: 'Aba anterior', accel: 'Ctrl+Shift+Tab', web: 'Alt+Shift+ArrowLeft', run: (a) => a.cycleTab(-1) },
];
const INSERT: Command[] = [
  { id: 'group-after', text: 'Grupo de execução depois', accel: 'CmdOrCtrl+J', run: (a) => a.insertGroup('after') },
  { id: 'group-before', text: 'Grupo de execução antes', accel: 'CmdOrCtrl+K', run: (a) => a.insertGroup('before') },
  { id: 'text', text: 'Texto', accel: 'CmdOrCtrl+T', web: 'Alt+Shift+KeyT', run: (a) => a.insertText() },
];
const FORMAT: Command[] = [
  { id: 'indent', text: 'Recuar (criar seção)', accel: 'CmdOrCtrl+]', web: 'Alt+Shift+BracketRight', run: (a) => a.indent() },
  { id: 'outdent', text: 'Desrecuar', accel: 'CmdOrCtrl+[', web: 'Alt+Shift+BracketLeft', run: (a) => a.outdent() },
  { id: 'delete', text: 'Excluir elemento', accel: 'CmdOrCtrl+Shift+Backspace', run: (a) => a.deleteCurrent() },
  { id: 'font-up', text: 'Aumentar fonte', accel: 'CmdOrCtrl+=', run: (a) => a.changeFont(1) },
  { id: 'font-down', text: 'Diminuir fonte', accel: 'CmdOrCtrl+-', run: (a) => a.changeFont(-1) },
];
const CLEAR: Command = { id: 'clear-all', text: 'Limpar tudo…', run: (a) => void a.clearAll() };
const EVAL: Command[] = [
  { id: 'exec', text: 'Executar grupo', run: (a) => void a.executeCurrent() },
  { id: 'exec-all', text: 'Executar worksheet', accel: 'CmdOrCtrl+Shift+Enter', run: (a) => void a.executeAll() },
  { id: 'interrupt', text: 'Interromper', accel: 'CmdOrCtrl+.', web: 'Alt+Shift+KeyI', run: (a) => a.interrupt() },
  { id: 'restart', text: 'Reiniciar kernel (restart)', accel: 'CmdOrCtrl+Shift+R', web: 'Alt+Shift+KeyR', run: (a) => a.restartKernel() },
];
const ALL = [...FILE, ...INSERT, ...FORMAT, CLEAR, ...EVAL, ...TABS];

/** Texto do painel "Sobre o Vieta" (o `comments` do Tauri não aparece no macOS, só `credits`). */
const ABOUT_CREDITS = [
  'Álgebra simbólica em worksheets, sem internet.',
  'Desenvolvido por Marco Polo Moreno de Souza\ncom o Claude Opus e Sonnet, da Anthropic.',
  'Motor: Giac, de B. Parisse e R. De Graeve.\nUsa GMP, MPFR, KaTeX, three.js e Tauri.',
  `Licença GPL-3.0 ou posterior, sem garantia.\nCódigo-fonte: ${SOURCE_URL}`,
].join('\n\n');

/** Rótulos dos itens que o sistema executa; o texto padrão do Tauri é em inglês. */
const SYSTEM_ITEMS = {
  Hide: 'Ocultar Vieta', HideOthers: 'Ocultar outros', ShowAll: 'Mostrar tudo',
  Undo: 'Desfazer', Redo: 'Refazer', Cut: 'Recortar', Copy: 'Copiar', Paste: 'Colar', SelectAll: 'Selecionar tudo',
  Minimize: 'Minimizar', Fullscreen: 'Tela cheia',
} as const;

export async function installMenus(app: App): Promise<void> {
  retitleToolbar();
  if (!inTauri) installKeyboardFallback(app);
  else if (isMac) await installNativeMenu(app);
  else installPageMenu(app);
}

/** A barra de menus do Windows, no padrão de lá: Sair no Arquivo e Sobre na Ajuda. */
function installPageMenu(app: App): void {
  const item = (id: string, shortcut?: string): BarItem => {
    const c = commandById(id)!;
    return { label: c.text, shortcut: shortcut ?? (c.accel && accelLabel(c.accel)), action: () => c.run(app) };
  };
  const own = (label: string, shortcut: string | undefined, action: () => void): BarItem => ({ label, shortcut, action });
  const menus: BarMenu[] = [
    {
      title: 'Arquivo',
      entries: [item('new'), item('open'), null, item('save'), item('saveas'), null, item('close-tab'), null, own('Sair', 'Alt+F4', () => void app.quit())],
    },
    {
      // recortar, copiar e colar ficam no teclado e no botão direito: a página não pode colar sozinha
      title: 'Editar',
      entries: [
        own('Desfazer', 'Ctrl+Z', () => void (app.undoDeletion() || document.execCommand('undo'))),
        own('Refazer', 'Ctrl+Y', () => void document.execCommand('redo')),
        null,
        own('Selecionar tudo', 'Ctrl+A', () => app.selectAll()),
        null,
        item('delete'),
        { label: CLEAR.text, action: () => CLEAR.run(app) },
      ],
    },
    { title: 'Inserir', entries: [item('group-after'), item('group-before'), item('text')] },
    { title: 'Formatar', entries: [item('indent'), item('outdent'), null, item('font-up'), item('font-down')] },
    {
      title: 'Avaliar',
      entries: [
        item('exec', 'Enter'), item('exec-all'), null, item('interrupt'), item('restart'), null,
        {
          label: 'Exigir ; ou : no fim (como nas worksheets clássicas)',
          checked: () => app.strictTerminator,
          action: () => app.setStrictTerminator(!app.strictTerminator),
        },
      ],
    },
    { title: 'Janela', entries: [item('next-tab'), item('prev-tab')] },
  ];
  const shortcuts: [string, string][] = menus.flatMap((m) =>
    m.entries.flatMap((e): [string, string][] => (e?.shortcut ? [[e.label, e.shortcut]] : [])),
  );
  shortcuts.push(['Nova linha na mesma entrada', 'Shift+Enter'], ['Abrir a barra de menus', 'F10']);
  menus.push({
    title: 'Ajuda',
    entries: [
      own('Comandos do Vieta', undefined, () => void showCommands()),
      own('Atalhos de teclado', undefined, () => void showShortcuts(shortcuts)),
      null,
      own('Sobre o Vieta', undefined, () => void showAbout()),
    ],
  });
  document.body.prepend(menuBar(menus));
  installPageKeys(app);
}

/** Atalhos do Windows e bloqueio das teclas do navegador (F5 e Ctrl+R recarregariam a página). */
function installPageKeys(app: App): void {
  // as abas (Ctrl+Tab) o App já trata; Ctrl+Shift+W não está no menu, mas continua valendo
  const commands = [...FILE, ...INSERT, ...FORMAT, ...EVAL];
  window.addEventListener('keydown', (e) => {
    const cmd = commands.find((c) => c.accel && matchesAccel(e, c.accel));
    if (!cmd) {
      if (isBrowserKey(e)) e.preventDefault();
      return;
    }
    e.preventDefault();
    e.stopPropagation(); // a entrada não trata de novo (o Enter de Ctrl+Shift+Enter)
    if (!dialogOpen()) cmd.run(app);
  }, true);
  // o menu de contexto do navegador tem "Atualizar": só onde há texto para copiar ou colar
  window.addEventListener('contextmenu', (e) => {
    const editing = e.target instanceof Element && e.target.closest('textarea, input, [contenteditable="true"]');
    if (!editing && (window.getSelection()?.isCollapsed ?? true)) e.preventDefault();
  });
}

async function installNativeMenu(app: App): Promise<void> {
  const { CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu } = await import('@tauri-apps/api/menu');
  const items = (cmds: Command[]) =>
    Promise.all(cmds.map((c) => MenuItem.new({ id: c.id, text: c.text, accelerator: c.accel, action: () => c.run(app) })));
  const sep = () => PredefinedMenuItem.new({ item: 'Separator' });
  const pre = (item: keyof typeof SYSTEM_ITEMS) => PredefinedMenuItem.new({ item, text: SYSTEM_ITEMS[item] });

  const [fileItems, insertItems, formatItems, evalItems, tabItems, [clearItem]] = await Promise.all([items(FILE), items(INSERT), items(FORMAT), items(EVAL), items(TABS), items([CLEAR])]);
  const strict: Awaited<ReturnType<typeof CheckMenuItem.new>> = await CheckMenuItem.new({
    id: 'strict-terminator',
    text: 'Exigir ; ou : no fim (como nas worksheets clássicas)',
    checked: app.strictTerminator,
    action: () => void strict.isChecked().then((on) => app.setStrictTerminator(on)),
  });
  const { getVersion } = await import('@tauri-apps/api/app');
  const about = await PredefinedMenuItem.new({
    text: 'Sobre o Vieta',
    // shortVersion vazio: sem ele o painel repete a versão entre parênteses
    item: { About: { name: 'Vieta', version: await getVersion(), shortVersion: '', credits: ABOUT_CREDITS } },
  });
  const menu = await Menu.new({
    items: [
      await Submenu.new({
        text: 'Vieta',
        items: [
          about, await sep(), await pre('Hide'), await pre('HideOthers'), await pre('ShowAll'), await sep(),
          // item próprio (não o predefinido) para perguntar sobre alterações não salvas
          await MenuItem.new({ id: 'quit', text: 'Encerrar Vieta', accelerator: 'CmdOrCtrl+Q', action: () => void app.quit() }),
        ],
      }),
      await Submenu.new({ text: 'Arquivo', items: [fileItems[0], fileItems[1], await sep(), fileItems[4], fileItems[5], await sep(), fileItems[2], fileItems[3]] }),
      await Submenu.new({
        text: 'Editar',
        items: [await pre('Undo'), await pre('Redo'), await sep(), await pre('Cut'), await pre('Copy'), await pre('Paste'), await pre('SelectAll'), await sep(), formatItems[2], clearItem],
      }),
      await Submenu.new({ text: 'Inserir', items: insertItems }),
      await Submenu.new({ text: 'Formatar', items: [formatItems[0], formatItems[1], await sep(), formatItems[3], formatItems[4]] }),
      await Submenu.new({ text: 'Avaliar', items: [evalItems[0], evalItems[1], await sep(), evalItems[2], evalItems[3], await sep(), strict] }),
      await Submenu.new({ text: 'Janela', items: [await pre('Minimize'), await pre('Fullscreen'), await sep(), ...tabItems] }),
    ],
  });
  await menu.setAsAppMenu();
}

/** Converte "CmdOrCtrl+Shift+S" num teste de KeyboardEvent. */
function matches(e: KeyboardEvent, accel: string): boolean {
  const parts = accel.split('+');
  const key = parts.pop()!;
  if (parts.includes('Ctrl')) return false; // ⌃Tab: tratado pelo App
  const want = { meta: parts.includes('CmdOrCtrl'), shift: parts.includes('Shift') };
  if ((e.metaKey || e.ctrlKey) !== want.meta || e.shiftKey !== want.shift) return false;
  const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  return k === key.toUpperCase() || k === key;
}

/** `Alt+Shift+KeyN` contra um KeyboardEvent (pelo `code`, não pela letra que o Option produz). */
function matchesWeb(e: KeyboardEvent, web: string): boolean {
  const parts = web.split('+');
  const code = parts.pop()!;
  return e.code === code && e.altKey && e.shiftKey === parts.includes('Shift') && !e.metaKey && !e.ctrlKey;
}

/**
 * O atalho de um comando como aparece nas dicas dos botões: o do app, ou, no navegador (onde o
 * ⌘N etc. são dele), o alternativo.
 */
export function shortcutOf(id: string): string | null {
  const c = commandById(id);
  const accel = (!inTauri && c?.web) || c?.accel;
  return accel ? accelLabel(accel) : null;
}

/** As dicas do index.html terminam com o atalho do Mac entre parênteses: troca pelo daqui. */
function retitleToolbar(): void {
  for (const btn of document.querySelectorAll<HTMLButtonElement>('#toolbar [data-cmd]')) {
    const shown = shortcutOf(btn.dataset.cmd!);
    if (shown) btn.title = btn.title.replace(/\([^)]*\)\s*$/, `(${shown})`);
  }
}

function installKeyboardFallback(app: App): void {
  window.addEventListener('keydown', (e) => {
    const cmd = ALL.find((c) => (c.accel && matches(e, c.accel)) || (c.web && matchesWeb(e, c.web)));
    if (!cmd) return;
    e.preventDefault();
    cmd.run(app);
  });
}

export function commandById(id: string): Command | undefined {
  return ALL.find((c) => c.id === id);
}
