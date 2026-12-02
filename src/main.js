import { boot } from './app.js';
import { IS_EXTENSION } from './lib/platform.js';

boot().catch((error) => {
  console.error('[dz23] falha ao iniciar', error);
  const root = document.getElementById('app');
  if (!root) return;
  root.innerHTML = `
    <div class="fatal">
      <h1>Não foi possível iniciar</h1>
      <p>O armazenamento do navegador está bloqueado ou ocorreu um erro inesperado.</p>
      <p class="fatal-detail">${String(error?.message ?? error).replace(/[<>&]/g, '')}</p>
      <button type="button" onclick="location.reload()">Tentar novamente</button>
    </div>`;
});

if (!IS_EXTENSION && 'serviceWorker' in navigator && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(new URL('sw.js', document.baseURI)).catch(() => {
      /* offline opcional: falhar aqui não afeta o app */
    });
  });
}
