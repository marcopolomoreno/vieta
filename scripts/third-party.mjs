/**
 * Gera licenses/dependencies.txt: o texto das licenças dos pacotes npm e das crates que vão dentro
 * do app (Windows, macOS e Linux). Rodar de novo quando uma dependência mudar:
 *   node scripts/third-party.mjs
 * Usa só o que já está baixado (node_modules e o registro do cargo).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const TARGETS = ['x86_64-pc-windows-msvc', 'aarch64-apple-darwin', 'x86_64-unknown-linux-gnu'];
const LICENSE_FILE = /^(licen[cs]e|copying|notice|unlicense)/i;

const cargo = (...args) =>
  execFileSync('cargo', [...args, '--offline', '--manifest-path', join(root, 'src-tauri', 'Cargo.toml')], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });

const texts = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isFile() && LICENSE_FILE.test(f.name) && !f.name.endsWith('.spdx'))
    .map((f) => readFileSync(join(dir, f.name), 'utf8').replace(/\r\n/g, '\n').trim());

/** Onde há a escolha MIT, vale o texto da MIT; senão, todos os arquivos de licença do pacote. */
function chosen(license, files) {
  const mit = files.filter((t) => /Permission is hereby granted, free of charge/.test(t));
  return /\bMIT\b/.test(license) && !/\bAND\b/.test(license) && mit.length > 0 ? mit : files;
}

function crates() {
  const used = new Set();
  const dirs = new Map();
  for (const target of TARGETS) {
    const tree = cargo('tree', '-e', 'normal,no-proc-macro', '--target', target, '--prefix', 'none', '-f', '{p}');
    for (const line of tree.split('\n')) {
      const [name, version] = line.split(' ');
      if (name && name !== 'vieta') used.add(`${name} ${version.replace(/^v/, '')}`);
    }
    for (const p of JSON.parse(cargo('metadata', '--format-version', '1', '--filter-platform', target)).packages) {
      dirs.set(`${p.name} ${p.version}`, { license: p.license ?? '', dir: dirname(p.manifest_path), authors: p.authors });
    }
  }
  return [...used].sort().map((key) => ({ name: `crate ${key}`, ...dirs.get(key) }));
}

function npmPackages() {
  const { dependencies } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  return Object.keys(dependencies).sort().map((name) => {
    const dir = join(root, 'node_modules', name);
    if (!existsSync(dir)) throw new Error(`falta node_modules/${name}: rode npm install`);
    const p = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    return { name: `npm ${name} ${p.version}`, license: p.license, dir, authors: [] };
  });
}

/** Para os pacotes que não publicam o arquivo: o texto padrão da licença que declaram. */
const MIT = `MIT License

Copyright (c) dos autores de cada pacote acima

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute,
sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or
substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT
OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

const BSD3 = `BSD 3-Clause License

Copyright (c) dos autores de cada pacote acima

Redistribution and use in source and binary forms, with or without modification, are permitted
provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions
   and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice, this list of
   conditions and the following disclaimer in the documentation and/or other materials provided
   with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors may be used to
   endorse or promote products derived from this software without specific prior written
   permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR
IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR
CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER
IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT
OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`;

function standard(p) {
  if (/\bMIT\b/.test(p.license)) return [MIT];
  if (p.license === 'BSD-3-Clause') return [BSD3];
  throw new Error(`${p.name} (${p.license}) não traz o texto da licença: juntar aqui`);
}

const all = [...npmPackages(), ...crates()];
/** Texto de licença → pacotes que o usam (textos iguais aparecem uma vez só). */
const groups = new Map();
for (const p of all) {
  const files = texts(p.dir);
  for (const text of files.length > 0 ? chosen(p.license, files) : standard(p)) {
    groups.set(text, [...(groups.get(text) ?? []), p.name]);
  }
}

const rule = '='.repeat(78);
const list = all.map((p) => {
  const own = texts(p.dir).length > 0;
  const authors = own || p.authors.length === 0 ? '' : ` — ${p.authors.join(', ')}`;
  return `${p.name}: ${p.license}${authors}${own ? '' : ' (o pacote não traz o arquivo de licença)'}`;
});
const out = [
  'Dependências que vão dentro do Vieta. Gerado por scripts/third-party.mjs; não editar à mão.',
  'O código de cada crate está em https://crates.io e o de cada pacote npm em https://www.npmjs.com.',
  '',
  ...list,
  ...[...groups].flatMap(([text, names]) => ['', rule, names.join('\n'), rule, '', text]),
  '',
];
writeFileSync(join(root, 'licenses', 'dependencies.txt'), out.join('\n'));
console.log(`licenses/dependencies.txt: ${all.length} pacotes, ${groups.size} textos`);
