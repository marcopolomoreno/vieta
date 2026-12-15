/** A versão está escrita em vários arquivos: todos têm de dizer a mesma (a loja recusa a repetida). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

describe('versão do app', () => {
  const version: string = JSON.parse(read('src-tauri/tauri.conf.json')).version;

  it('é aceita pela Microsoft Store: três números, o primeiro diferente de 0', () => {
    expect(version).toMatch(/^[1-9]\d*\.\d+\.\d+$/);
  });

  it('é a mesma no npm, no Cargo, no snap e nas worksheets salvas', () => {
    expect(JSON.parse(read('package.json')).version).toBe(version);
    expect(read('snap/snapcraft.yaml')).toContain(`\nversion: '${version}'\n`);
    expect(read('src-tauri/Cargo.toml')).toContain(`\nversion = "${version}"\n`);
    expect(read('src/sheet.ts')).toContain(`APP_VERSION = '${version}';`);
  });
});
