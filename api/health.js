import { catalog } from '../server/gateway.mjs';

/**
 * Health check público e sem detalhes sensíveis.
 * Serve para monitoramento e para o front saber se há gateway configurado.
 */
export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Método não permitido.' });
  }
  const enabled = catalog(process.env).length;
  return res.status(200).json({
    ok: true,
    gateway: enabled > 0 ? 'configured' : 'unconfigured',
    providers: enabled,
    ts: new Date().toISOString(),
  });
}
