/**
 * Cloudflare Pages Function em `/api/health`.
 */
import { healthResponse } from '../../server/edge.js';

export function onRequest(context) {
  return healthResponse(context.env);
}
