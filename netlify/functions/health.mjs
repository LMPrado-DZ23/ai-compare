/**
 * Netlify Function (v2) em `/api/health`.
 */
import { healthResponse } from '../../server/edge.js';

export default async function handler() {
  return healthResponse(process.env);
}
