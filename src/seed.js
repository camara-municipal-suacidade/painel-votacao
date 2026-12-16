const crypto = require('crypto');
const { pool, migrate, tx, auditar } = require('./db');
const { hash } = require('./auth');

// Cria o primeiro administrador se ainda não existir nenhum.
async function garantirAdmin() {
  const { rows } = await pool.query(`SELECT 1 FROM usuarios WHERE papel='admin' AND ativo LIMIT 1`);
  if (rows.length) return;
  const login = (process.env.ADMIN_LOGIN || 'admin').toLowerCase();
  const senha = process.env.ADMIN_SENHA || crypto.randomBytes(9).toString('base64url');
  await tx(async c => {
    await c.query(`INSERT INTO usuarios (nome, login, senha_hash, papel) VALUES ('Administrador',$1,$2,'admin')
                   ON CONFLICT (login) DO UPDATE SET papel='admin', ativo=true, senha_hash=$2`, [login, await hash(senha)]);
    await auditar(c, { acao: 'admin_inicial_criado', detalhes: { login } });
  });
  console.log('------------------------------------------------------------');
  console.log(` Administrador inicial criado. Login: ${login}`);
  if (!process.env.ADMIN_SENHA) console.log(` Senha gerada: ${senha}   (troque no primeiro acesso)`);
  console.log('------------------------------------------------------------');
}

const DEMO = [
  ['Helena Duarte', 'PSD', true], ['Rogério Prates', 'MDB'], ['Cláudia Neves', 'PT'], ['Tiago Moura', 'PL'], ['Sílvia Barros', 'PP'],
  ['André Calmon', 'UNIÃO'], ['Patrícia Lins', 'PSB'], ['Márcio Teles', 'REPUBLICANOS'], ['Joana Alencar', 'AVANTE'],
];

// Dados fictícios para demonstração: 9 vereadores (login ver1..ver9), uma sessão aberta e a pauta.
async function demo(senha = process.env.DEMO_SENHA || 'demo12345') {
  const ja = (await pool.query('SELECT count(*)::int n FROM vereadores')).rows[0].n;
  if (ja) { console.log('Já existem vereadores cadastrados; dados de demonstração não foram criados.'); return; }
  const h = await hash(senha);
  await tx(async c => {
    await c.query(`INSERT INTO config VALUES ('camara','Câmara Municipal de Vale Serrano') ON CONFLICT (chave) DO NOTHING`);
    for (const [i, [nome, partido, pres]] of DEMO.entries()) {
      const v = (await c.query('INSERT INTO vereadores (nome, partido, presidente) VALUES ($1,$2,$3) RETURNING id', [nome, partido, !!pres])).rows[0];
      await c.query('INSERT INTO usuarios (nome, login, senha_hash, papel, vereador_id, trocar_senha) VALUES ($1,$2,$3,$4,$5,false)',
        [nome, 'ver' + (i + 1), h, pres ? 'mesa' : 'vereador', v.id]);
    }
    const s = (await c.query(`INSERT INTO sessoes (titulo, data) VALUES ('Sessão Ordinária nº 42/2026', CURRENT_DATE) RETURNING id`)).rows[0];
    const pauta = [
      ['Projeto de Lei nº 012/2026', 'Dispõe sobre melhorias na rede municipal de ensino.'],
      ['Projeto de Lei nº 013/2026', 'Institui o programa de hortas comunitárias nos bairros.'],
      ['Requerimento nº 087/2026', 'Solicita ao Executivo a recuperação da estrada vicinal do Alto da Serra.'],
      ['Projeto de Resolução nº 004/2026', 'Altera o Regimento Interno quanto ao uso da tribuna livre.'],
    ];
    for (const [i, [n, e]] of pauta.entries()) await c.query('INSERT INTO materias (sessao_id, numero, ementa, ordem) VALUES ($1,$2,$3,$4)', [s.id, n, e, i + 1]);
    await auditar(c, { acao: 'dados_demonstracao', detalhes: { vereadores: DEMO.length } });
  });
  console.log(`Dados de demonstração criados. Vereadores: ver1 (presidente) a ver9, senha "${senha}".`);
}

module.exports = { garantirAdmin, demo };

if (require.main === module) {
  (async () => {
    await migrate();
    await garantirAdmin();
    if (process.argv.includes('--demo')) await demo();
    await pool.end();
  })().catch(e => { console.error(e); process.exit(1); });
}
