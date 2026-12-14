/**
 * `npm run setup:giac`: roda o setup-giac.sh. No macOS e no Linux, direto; no Windows, pelo bash
 * do MSYS2 (procurado em %MSYS2_ROOT%, C:\msys64 e D:\msys64), que o PowerShell não tem.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./setup-giac.sh', import.meta.url));
let bash = 'bash';
let args = [script, ...process.argv.slice(2)];
const env = { ...process.env };

if (process.platform === 'win32') {
  const msys = [process.env.MSYS2_ROOT, 'C:\\msys64', 'D:\\msys64'].find((d) => d && existsSync(join(d, 'usr', 'bin', 'bash.exe')));
  if (!msys) {
    console.error('Falta o MSYS2 (https://www.msys2.org). Depois de instalar, no terminal UCRT64 dele:\n  pacman -S --needed make m4 diffutils mingw-w64-ucrt-x86_64-gcc\nSe ele não estiver em C:\\msys64, aponte a pasta em MSYS2_ROOT.');
    process.exit(1);
  }
  bash = join(msys, 'usr', 'bin', 'bash.exe');
  args = ['-l', script.replace(/\\/g, '/'), ...process.argv.slice(2)];
  // shell de login no ambiente UCRT64, com o git e o python do Windows no PATH
  Object.assign(env, { MSYSTEM: 'UCRT64', MSYS2_PATH_TYPE: 'inherit', CHERE_INVOKING: '1' });
}

const r = spawnSync(bash, args, { stdio: 'inherit', env });
if (r.error) console.error(r.error.message);
process.exit(r.status ?? 1);
