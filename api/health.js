/** Health check da Arena na Vercel. */

export default function handler(req, res) {
  const storage = process.env.ARENA_KV_URL || process.env.KV_REST_API_URL ? 'kv' : 'memory';
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(
    JSON.stringify({
      ok: true,
      service: 'arena',
      version: '0.1.0',
      storage,
      time: new Date().toISOString()
    })
  );
}
