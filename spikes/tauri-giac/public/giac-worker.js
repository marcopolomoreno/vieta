// Worker clássico: carrega o Giac (WASM) fora da thread de UI.
// O giac.js declara muitas globais (out, err, Module…); por isso o nosso código fica numa IIFE.
(() => {
  const t0 = performance.now();
  let captured = [];
  self.onerror = (e) => self.postMessage({ type: 'error', msg: String(e.message || e) });
  self.Module = {
    locateFile: (p) => 'giac/' + p,
    print: (s) => captured.push(s),
    printErr: (s) => captured.push(s),
    onAbort: (r) => self.postMessage({ type: 'error', msg: 'abort: ' + r }),
    onRuntimeInitialized() {
      const caseval = self.Module.cwrap('caseval', 'string', ['string']);
      caseval('maple_mode(1)');
      self.postMessage({ type: 'ready', ms: performance.now() - t0 });
      self.onmessage = ({ data }) => {
        const a = performance.now();
        captured = [];
        const text = caseval(data.cmd);
        const log = captured.slice();
        const syntaxError = text === 'undef' && log.some((l) => /syntax error/.test(l));
        const latex = syntaxError ? null : caseval('latex(ans())');
        self.postMessage({ type: 'result', id: data.id, text, latex, log, ms: performance.now() - a });
      };
    },
  };
})();
importScripts('giac/giac.js');
