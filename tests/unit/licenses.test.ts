/**
 * Os avisos de terceiros acompanham o que vai dentro do app: uma dependência nova ou uma versão
 * trocada tem de aparecer neles (node scripts/third-party.mjs).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const notices = read('THIRD-PARTY-NOTICES.md');
const dependencies = read('licenses/dependencies.txt');

describe('licenças', () => {
  it('a GPL-3 está na raiz', () => {
    expect(read('LICENSE')).toContain('GNU GENERAL PUBLIC LICENSE');
  });

  it('cada pacote npm do app está na lista, na versão instalada', () => {
    const names = Object.keys(JSON.parse(read('package.json')).dependencies);
    for (const name of names) {
      const { version } = JSON.parse(read(`node_modules/${name}/package.json`));
      expect(dependencies).toContain(`npm ${name} ${version}:`);
    }
  });

  it('cada crate pedida no Cargo.toml está na lista', () => {
    const tables = read('src-tauri/Cargo.toml')
      .split(/^\[/m)
      .filter((t) => /^(target\..*\.)?dependencies\]/.test(t));
    const names = tables.flatMap((t) => [...t.matchAll(/^([\w-]+)\s*=/gm)].map((m) => m[1]));
    expect(names).toContain('tauri');
    for (const name of names) expect(dependencies).toContain(`crate ${name} `);
  });

  it('as versões do motor e o SHA do Giac são os do build', () => {
    const setup = read('scripts/setup-giac.sh');
    for (const [, name, version] of setup.matchAll(/fetch (gmp|mpfr)-([\d.]+)\.tar\.xz/g)) {
      expect(notices).toContain(`| ${name.toUpperCase()} | ${version} |`);
    }
    expect(notices).toContain(read('scripts/giac-wasm/build-giac.sh').match(/^GIAC_SHA=(\w+)/m)![1]);
  });
});
