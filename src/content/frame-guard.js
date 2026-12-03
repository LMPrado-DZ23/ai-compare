/*
 * Roda no mundo da página (MAIN), no document_start, em todos os frames.
 *
 * Vários sites se recusam a funcionar dentro de iframe checando
 * `window.top !== window`, `window.parent` ou `frameElement`. Aqui a janela
 * se apresenta como se fosse a de topo — é o que permite comparar plataformas
 * que, de outro modo, só abririam em aba.
 *
 * Não mexe em nada além dessas três propriedades, e só quando está em iframe.
 */
(() => {
  try {
    if (window.top === window) return;

    const self = window;
    const define = (name, getter) => {
      try {
        Object.defineProperty(self, name, { get: getter, configurable: true });
      } catch {
        /* alguns navegadores não deixam redefinir; seguir sem quebrar a página */
      }
    };

    define('top', () => self);
    define('parent', () => self);
    define('frameElement', () => null);
  } catch {
    /* nunca derrubar a página por causa do disfarce */
  }
})();
