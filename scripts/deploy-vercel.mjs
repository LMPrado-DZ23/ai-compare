/**
 * Deploy na Vercel com diagnóstico de permissão.
 *
 *   VERCEL_TOKEN=... npm run deploy
 *   VERCEL_TOKEN=... VERCEL_TEAM_ID=team_xxx VERCEL_PROJECT=ai-compare npm run deploy
 *
 * O token vem do ambiente e nunca é escrito no repositório.
 */
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const token = process.env.VERCEL_TOKEN;
const projectName = process.env.VERCEL_PROJECT ?? 'ai-compare';
const teamId = process.env.VERCEL_TEAM_ID ?? '';

if (!token) {
  console.error('Defina VERCEL_TOKEN (vercel.com/account/tokens).');
  process.exit(1);
}

const query = teamId ? `?teamId=${encodeURIComponent(teamId)}` : '';

async function api(path, init = {}) {
  const response = await fetch(`https://api.vercel.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body };
}

function explain(reason) {
  console.error(`
${reason}

Como resolver (qualquer uma das opções):

  1. Painel (mais rápido): vercel.com/new → importe LMPrado-DZ23/ai-compare
     com o nome "${projectName}" e dê Deploy. Depois eu só valido.

  2. Token novo: vercel.com/account/tokens → Create Token com escopo da conta
     ou da equipe que pode criar projetos. Tokens "project-scoped" não criam projeto.

  3. Já existe o projeto em outra conta/equipe: me passe VERCEL_TEAM_ID e use
     um token dessa equipe.
`);
  process.exit(2);
}

const user = await api('/v2/user');
if (user.status !== 200) {
  console.error(`Token inválido ou expirado (HTTP ${user.status}).`);
  process.exit(1);
}
const who = user.body?.user?.username ?? user.body?.user?.email ?? 'desconhecido';
console.log(`Autenticado como: ${who}`);

let project = await api(`/v9/projects/${encodeURIComponent(projectName)}${query}`);
if (project.status === 404) {
  const created = await api(`/v11/projects${query}`, {
    method: 'POST',
    body: {
      name: projectName,
      framework: null,
      buildCommand: 'npm run build',
      outputDirectory: 'dist',
      installCommand: 'npm install --omit=dev --no-audit --no-fund',
    },
  });
  if (created.status === 403) explain('Sem permissão para criar o projeto (HTTP 403).');
  if (created.status === 409) {
    project = await api(`/v9/projects/${encodeURIComponent(projectName)}${query}`);
  } else if (created.status >= 400) {
    console.error(`Falha ao criar projeto (HTTP ${created.status}): ${JSON.stringify(created.body)}`);
    process.exit(2);
  } else {
    console.log(`Projeto "${projectName}" criado.`);
    project = created;
  }
} else if (project.status === 403) {
  explain(`O token não enxerga o projeto "${projectName}" (HTTP 403).`);
}

const projectId = project.body?.id;
const orgId = project.body?.accountId;
if (!projectId || !orgId) {
  console.error('Não foi possível obter id/equipe do projeto. Resposta:', JSON.stringify(project.body).slice(0, 300));
  process.exit(2);
}

await mkdir(join(process.cwd(), '.vercel'), { recursive: true });
await writeFile(
  join(process.cwd(), '.vercel', 'project.json'),
  JSON.stringify({ projectId, orgId }, null, 2),
  'utf8',
);
console.log(`Projeto vinculado: ${projectName} (${projectId}).`);

console.log('Iniciando deploy de produção…');
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const result = spawnSync(npx, ['--yes', 'vercel@latest', 'deploy', '--prod', '--yes', '--token', token], {
  stdio: 'inherit',
  env: { ...process.env, VERCEL_TOKEN: token },
});

if (result.status !== 0) {
  console.error('Deploy falhou. Veja a mensagem acima.');
  process.exit(result.status ?? 1);
}
