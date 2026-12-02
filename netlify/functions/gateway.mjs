/**
 * Netlify Function (v2) em `/api/gateway`.
 * O mapeamento de URL fica em `netlify.toml` (redirects explícitos).
 */
import { gatewayResponse } from '../../server/edge.js';

export default async function handler(request) {
  return gatewayResponse(request, process.env);
}
