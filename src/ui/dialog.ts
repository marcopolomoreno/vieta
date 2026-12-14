/** Janela de aviso da própria página: título, conteúdo e OK. Esc fecha. */
export const dialogOpen = (): boolean => document.querySelector('dialog[open]') !== null;

export function showDialog(title: string, body: HTMLElement): Promise<void> {
  const dialog = document.createElement('dialog');
  dialog.className = 'dlg';
  dialog.setAttribute('aria-label', title);
  const heading = document.createElement('h2');
  heading.textContent = title;
  const content = document.createElement('div');
  content.className = 'dlg-body';
  content.append(body);
  const form = document.createElement('form');
  form.method = 'dialog';
  const ok = document.createElement('button');
  ok.textContent = 'OK';
  ok.autofocus = true;
  form.append(ok);
  dialog.append(heading, content, form);
  document.body.append(dialog);
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve();
    });
    dialog.showModal();
  });
}
