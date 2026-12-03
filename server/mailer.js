/**
 * Envio de e-mail transacional (Resend) sem SDK.
 *
 * Sem `RESEND_API_KEY`, as rotas que dependem de e-mail respondem 503 e o
 * agendamento continua salvando a execução localmente.
 */

const RESEND_API = 'https://api.resend.com/emails';

/**
 * @param {{to: string, subject: string, text: string, apiKey?: string, from?: string, fetchImpl?: typeof fetch}} input
 */
export async function sendEmail(input) {
  const apiKey = input.apiKey || process.env.RESEND_API_KEY;
  if (!apiKey) {
    const error = new Error('e-mail não configurado (RESEND_API_KEY ausente)');
    error.code = 'mail_not_configured';
    error.status = 503;
    throw error;
  }
  const from = input.from || process.env.ARENA_MAIL_FROM || 'Arena <no-reply@arena.dz23.com.br>';
  const fetchImpl = input.fetchImpl || fetch;

  const response = await fetchImpl(RESEND_API, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ from, to: [input.to], subject: String(input.subject).slice(0, 180), text: input.text })
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(payload?.message || `Resend HTTP ${response.status}`);
    error.code = 'mail_failed';
    error.status = 502;
    throw error;
  }
  return { id: payload?.id || '', to: input.to };
}
