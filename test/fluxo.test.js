// Teste de ponta a ponta: precisa de um PostgreSQL vazio em TEST_DATABASE_URL.
const test = require('node:test');
const assert = require('node:assert/strict');

const URL_DB = process.env.TEST_DATABASE_URL || 'postgres://camara:camara@localhost:5432/camara_teste';
process.env.DATABASE_URL = URL_DB;
process.env.ADMIN_LOGIN = 'admin';
process.env.ADMIN_SENHA = 'admin-teste-123';
process.env.JWT_SECRET = 'segredo-de-teste';

const { pool } = require('../src/db');
const { iniciar, server } = require('../src/server');
const { demo } = require('../src/seed');
const { io } = require('socket.io-client');

let base;
function cliente() {
  let cookie = '';
  return async (path, body, method) => {
    const r = await fetch(base + path, {
      method: method || (body ? 'POST' : 'GET'),
      headers: { 'Content-Type': 'application/json', cookie },
      body: body ? JSON.stringify(body) : undefined,
    });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const j = await r.json().catch(() => null);
    return { status: r.status, body: j };
  };
}

test.before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await iniciar(0);
  base = 'http://localhost:' + server.address().port;
  await demo('senha-demo-1');
});
test.after(async () => { await new Promise(r => setTimeout(r, 200)); server.close(); await pool.end(); setTimeout(() => process.exit(0), 100).unref(); });

test('fluxo completo de uma votação', async () => {
  const pres = cliente(), v2 = cliente(), v3 = cliente(), v4 = cliente(), adm = cliente();

  assert.equal((await v2('/api/login', { login: 'ver2', senha: 'errada' })).status, 401);
  for (const [c, l] of [[pres, 'ver1'], [v2, 'ver2'], [v3, 'ver3'], [v4, 'ver4']]) assert.equal((await c('/api/login', { login: l, senha: 'senha-demo-1' })).status, 200);
  assert.equal((await adm('/api/login', { login: 'admin', senha: 'admin-teste-123' })).status, 200);

  // vereador comum não conduz votação
  let e = (await pres('/api/estado')).body;
  const m1 = e.materias[0];
  assert.equal((await v2('/api/votacoes', { materia_id: m1.id, quorum: 'simples' })).status, 403);

  // sem quórum não abre
  assert.equal((await pres('/api/votacoes', { materia_id: m1.id, quorum: 'simples' })).status, 409);

  // presença: 5 de 9 (presidente + 4)
  for (const c of [pres, v2, v3, v4]) assert.equal((await c('/api/presenca/minha', {})).status, 200);
  const v5id = e.vereadores.find(v => v.nome === 'Sílvia Barros').id;
  assert.equal((await pres('/api/presencas', { vereador_id: v5id, presente: true })).status, 200);

  // telão recebe atualizações
  const sock = io(base, { transports: ['websocket'] });
  const estados = [];
  sock.on('estado', s => estados.push(s));
  await new Promise(r => sock.on('connect', r));

  const vt = (await pres('/api/votacoes', { materia_id: m1.id, quorum: 'simples' })).body;
  assert.ok(vt.id);
  assert.equal((await pres('/api/votacoes', { materia_id: e.materias[1].id, quorum: 'simples' })).status, 409, 'só uma votação aberta');

  // presidente não vota sem empate
  assert.equal((await pres('/api/votos', { votacao_id: vt.id, voto: 'sim' })).status, 409);

  assert.equal((await v2('/api/votos', { votacao_id: vt.id, voto: 'sim' })).status, 200);
  assert.equal((await v2('/api/votos', { votacao_id: vt.id, voto: 'nao' })).status, 409, 'voto não muda');
  assert.equal((await v3('/api/votos', { votacao_id: vt.id, voto: 'nao' })).status, 200);

  // ausente não vota
  const v9 = cliente(); await v9('/api/login', { login: 'ver9', senha: 'senha-demo-1' });
  assert.equal((await v9('/api/votos', { votacao_id: vt.id, voto: 'sim' })).status, 409);

  // empate 1x1: presidente desempata
  e = (await pres('/api/estado')).body;
  assert.equal(e.votacao.empate, true);
  assert.equal((await pres('/api/votos', { votacao_id: vt.id, voto: 'sim' })).status, 200);
  assert.equal((await v4('/api/votos', { votacao_id: vt.id, voto: 'abs' })).status, 200);

  await new Promise(r => setTimeout(r, 150));
  const ult = estados.at(-1);
  assert.equal(ult.votacao.contagem.sim, 2);
  assert.equal(ult.votacao.contagem.nao, 1);

  const r = (await pres(`/api/votacoes/${vt.id}/encerrar`, {})).body;
  assert.equal(r.resultado, 'aprovado');

  // votação secreta não revela votos nominais
  const vt2 = (await pres('/api/votacoes', { materia_id: e.materias[1].id, quorum: 'absoluta', secreta: true })).body;
  await v2('/api/votos', { votacao_id: vt2.id, voto: 'nao' });
  e = (await adm('/api/estado')).body;
  assert.equal(Object.values(e.votacao.votos)[0], 'votou');
  const r2 = (await pres(`/api/votacoes/${vt2.id}/encerrar`, {})).body;
  assert.equal(r2.resultado, 'rejeitado');

  const rel = (await adm('/api/relatorios/votacoes')).body;
  assert.equal(rel.length, 2);
  assert.ok(rel.find(x => x.id === vt.id).votos.some(v => v.desempate));
  assert.ok(rel.find(x => x.id === vt2.id).votos.every(v => v.voto === null));

  // votos imutáveis no banco
  await assert.rejects(pool.query('UPDATE votos SET voto=$1', ['nao']));

  // auditoria íntegra
  assert.equal((await adm('/api/auditoria/verificar')).body.ok, true);
  assert.equal((await v2('/api/auditoria/verificar')).status, 403);

  sock.close();
});

test('somente administrador muda brasão e cores', async () => {
  const adm = cliente(), pres = cliente();
  await adm('/api/login', { login: 'admin', senha: 'admin-teste-123' });
  await pres('/api/login', { login: 'ver1', senha: 'senha-demo-1' });
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  assert.equal((await pres('/api/identidade', { cor_principal: '#112233' }, 'PUT')).status, 403);
  assert.equal((await adm('/api/identidade', { cor_principal: 'vermelho' }, 'PUT')).status, 400);
  assert.equal((await adm('/api/identidade', { cor_principal: '#F0F0F0', cor_destaque: '#8a1538', brasao: png }, 'PUT')).status, 200);
  const css = await (await fetch(base + '/api/tema.css')).text();
  assert.match(css, /--pet:#f0f0f0/);
  assert.match(css, /--pet-ink:#0b1d21/, 'cor clara usa texto escuro');
  const id = (await adm('/api/identidade')).body;
  assert.ok(id.brasao);
  const img = await fetch(base + id.brasao);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.equal((await adm('/api/identidade', { padrao: true, brasao: null }, 'PUT')).status, 200);
  assert.equal((await adm('/api/identidade')).body.brasao, null);
  assert.match(await (await fetch(base + '/api/tema.css')).text(), /--pet:#0f3a42/);
});
