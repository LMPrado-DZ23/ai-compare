/**
 * Cloudflare Pages Function em `/api/gateway`.
 * Diretório `functions/` na raiz é a convenção do Pages.
 */
import { gatewayResponse } from '../../server/edge.js';

export function onRequest(context) {
  return gatewayResponse(context.request, context.env);
}
