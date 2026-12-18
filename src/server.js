const path = require('path');
const http = require('http');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { Server } = require('socket.io');
const { pool, migrate, tx, auditar, verificarAuditoria } = require('./db');
const A = require('./auth');
const { estado, apurar, contar, QUORUM } = require('./estado');
const { garantirAdmin } = require('./seed');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.set('trust proxy', process.env.TRUST_PROXY === 'true');
app.use(helmet({
  contentSecurityPolicy: { directives: { 'img-src': ["'self'", 'data:', 'blob:'], 'script-src': ["'self'"], 'upgrade-insecure-requests': null } },
}));
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());
app.use(A.carregar);

// ---------- utilitários ----------
const ip = req => req.ip;
const erro = (status, msg) => Object.assign(new Error(msg), { status });
const h = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
let pendente = null;
function difundir() {
  // agrupa várias mudanças seguidas em uma única transmissão
  if (pendente) return;
  pendente = setTimeout(async () => {
    pendente = null;
    try { io.emit('estado', await estado()); } catch (e) { console.error('difundir', e); }
  }, 30);
}
const sessaoAberta = async c => (await c.query(`SELECT * FROM sessoes WHERE status='aberta' FOR UPDATE`)).rows[0];
const texto = (v, nome, max = 500) => {
  if (typeof v !== 'string' || !v.trim()) throw erro(400, `Informe ${nome}.`);
  if (v.length > max) throw erro(400, `${nome} muito longo.`);
  return v.trim();
};

// ---------- autenticação ----------
app.post('/api/login', h(async (req, res) => {
  const login = String(req.body.login || '').trim().toLowerCase(), senha = String(req.body.senha || '');
  const chave = ip(req) + '|' + login;
  if (!A.podeTentar(chave)) throw erro(429, 'Muitas tentativas. Aguarde 5 minutos.');
  const { rows } = await pool.query('SELECT * FROM usuarios WHERE login=$1 AND ativo', [login]);
  const u = rows[0];
  if (!u || !(await A.confere(senha, u.senha_hash))) {
    A.falhou(chave);
    await tx(c => auditar(c, { acao: 'login_falhou', detalhes: { login }, ip: ip(req) }));
    throw erro(401, 'Login ou senha incorretos.');
  }
  A.tentativas.delete(chave);
  A.emitir(res, u);
  await tx(c => auditar(c, { usuario_id: u.id, acao: 'login', ip: ip(req) }));
  res.json({ ok: true, papel: u.papel, trocar_senha: u.trocar_senha });
}));

app.post('/api/logout', (req, res) => { res.clearCookie(A.COOKIE); res.json({ ok: true }); });
app.get('/api/me', (req, res) => res.json({ user: req.user }));

app.post('/api/senha', A.exigir(), h(async (req, res) => {
  const nova = String(req.body.nova || '');
  if (nova.length < 8) throw erro(400, 'A nova senha precisa ter pelo menos 8 caracteres.');
  const { rows } = await pool.query('SELECT senha_hash FROM usuarios WHERE id=$1', [req.user.id]);
  if (!(await A.confere(String(req.body.atual || ''), rows[0].senha_hash))) throw erro(400, 'Senha atual incorreta.');
  await tx(async c => {
    await c.query('UPDATE usuarios SET senha_hash=$1, trocar_senha=false WHERE id=$2', [await A.hash(nova), req.user.id]);
    await auditar(c, { usuario_id: req.user.id, acao: 'senha_alterada', ip: ip(req) });
  });
  res.json({ ok: true });
}));

// ---------- estado público (telão) ----------
app.get('/api/estado', h(async (_req, res) => res.json(await estado())));
app.get('/api/vereadores/:id/foto', h(async (req, res) => {
  const { rows } = await pool.query('SELECT foto FROM vereadores WHERE id=$1', [req.params.id]);
  const m = rows[0] && /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(rows[0].foto || '');
  if (!m) return res.status(404).end();
  res.set('Content-Type', m[1]).set('Cache-Control', 'public, max-age=86400').send(Buffer.from(m[2], 'base64'));
}));

// ---------- mesa diretora (presidente / secretaria) ----------
const MESA = A.exigir('mesa', 'admin');

app.post('/api/sessoes', MESA, h(async (req, res) => {
  const titulo = texto(req.body.titulo, 'o título da sessão', 200);
  const data = /^\d{4}-\d{2}-\d{2}$/.test(req.body.data || '') ? req.body.data : null;
  if (!data) throw erro(400, 'Informe a data da sessão.');
  const s = await tx(async c => {
    if (await sessaoAberta(c)) throw erro(409, 'Já existe uma sessão aberta. Encerre-a antes de abrir outra.');
    const s = (await c.query('INSERT INTO sessoes (titulo, data) VALUES ($1,$2) RETURNING *', [titulo, data])).rows[0];
    await auditar(c, { usuario_id: req.user.id, acao: 'sessao_aberta', detalhes: { sessao_id: s.id, titulo }, ip: ip(req) });
    return s;
  });
  difundir(); res.json(s);
}));

app.post('/api/sessoes/:id/encerrar', MESA, h(async (req, res) => {
  await tx(async c => {
    const s = await sessaoAberta(c);
    if (!s || s.id !== Number(req.params.id)) throw erro(409, 'Esta sessão não está aberta.');
    const ab = await c.query(`SELECT 1 FROM votacoes WHERE sessao_id=$1 AND status='aberta'`, [s.id]);
    if (ab.rowCount) throw erro(409, 'Encerre a votação em andamento antes de encerrar a sessão.');
    await c.query(`UPDATE sessoes SET status='encerrada', encerrada_em=now() WHERE id=$1`, [s.id]);
    await auditar(c, { usuario_id: req.user.id, acao: 'sessao_encerrada', detalhes: { sessao_id: s.id }, ip: ip(req) });
  });
  difundir(); res.json({ ok: true });
}));

app.post('/api/materias', MESA, h(async (req, res) => {
  const numero = texto(req.body.numero, 'a identificação da matéria', 200);
  const ementa = texto(req.body.ementa, 'a ementa', 2000);
  const m = await tx(async c => {
    const s = await sessaoAberta(c);
    if (!s) throw erro(409, 'Abra uma sessão antes de montar a pauta.');
    const ordem = (await c.query('SELECT COALESCE(max(ordem),0)+1 o FROM materias WHERE sessao_id=$1', [s.id])).rows[0].o;
    const m = (await c.query('INSERT INTO materias (sessao_id, numero, ementa, ordem) VALUES ($1,$2,$3,$4) RETURNING *', [s.id, numero, ementa, ordem])).rows[0];
    await auditar(c, { usuario_id: req.user.id, acao: 'materia_incluida', detalhes: { materia_id: m.id, numero }, ip: ip(req) });
    return m;
  });
  difundir(); res.json(m);
}));

app.post('/api/materias/:id/retirar', MESA, h(async (req, res) => {
  await tx(async c => {
    const r = await c.query(`UPDATE materias SET status='retirado' WHERE id=$1 AND status='pendente' RETURNING numero`, [req.params.id]);
    if (!r.rowCount) throw erro(409, 'Só é possível retirar matérias que ainda não foram votadas.');
    await auditar(c, { usuario_id: req.user.id, acao: 'materia_retirada', detalhes: { materia_id: Number(req.params.id), numero: r.rows[0].numero }, ip: ip(req) });
  });
  difundir(); res.json({ ok: true });
}));

async function marcarPresenca(c, req, vereador_id, presente) {
  const s = await sessaoAberta(c);
  if (!s) throw erro(409, 'Não há sessão aberta.');
  const v = (await c.query('SELECT id FROM vereadores WHERE id=$1 AND ativo', [vereador_id])).rows[0];
  if (!v) throw erro(404, 'Vereador não encontrado.');
  if (!presente) {
    const ab = await c.query(`SELECT 1 FROM votacoes WHERE sessao_id=$1 AND status='aberta'`, [s.id]);
    if (ab.rowCount) throw erro(409, 'Não é possível retirar presença durante uma votação.');
  }
  await c.query(`INSERT INTO presencas (sessao_id, vereador_id, presente) VALUES ($1,$2,$3)
                 ON CONFLICT (sessao_id, vereador_id) DO UPDATE SET presente=$3, atualizado_em=now()`, [s.id, vereador_id, presente]);
  await auditar(c, { usuario_id: req.user.id, acao: presente ? 'presenca_registrada' : 'presenca_retirada', detalhes: { sessao_id: s.id, vereador_id }, ip: ip(req) });
}

app.post('/api/presencas', MESA, h(async (req, res) => {
  await tx(c => marcarPresenca(c, req, Number(req.body.vereador_id), req.body.presente === true));
  difundir(); res.json({ ok: true });
}));

app.post('/api/votacoes', MESA, h(async (req, res) => {
  const quorum = req.body.quorum;
  if (!QUORUM[quorum]) throw erro(400, 'Quórum inválido.');
  const v = await tx(async c => {
    const s = await sessaoAberta(c);
    if (!s) throw erro(409, 'Não há sessão aberta.');
    const m = (await c.query(`SELECT * FROM materias WHERE id=$1 AND sessao_id=$2 FOR UPDATE`, [req.body.materia_id, s.id])).rows[0];
    if (!m) throw erro(404, 'Matéria não encontrada nesta sessão.');
    if (m.status !== 'pendente') throw erro(409, 'Esta matéria já foi votada ou retirada.');
    const { total, presentes } = (await c.query(
      `SELECT count(*)::int total, count(*) FILTER (WHERE p.presente)::int presentes FROM vereadores v
         LEFT JOIN presencas p ON p.vereador_id=v.id AND p.sessao_id=$1 WHERE v.ativo`, [s.id])).rows[0];
    const minimo = Math.floor(total / 2) + 1;
    if (presentes < minimo) throw erro(409, `Sem quórum para votar: ${presentes} presentes, mínimo ${minimo}.`);
    let v;
    try {
      v = (await c.query('INSERT INTO votacoes (sessao_id, materia_id, quorum, secreta) VALUES ($1,$2,$3,$4) RETURNING *',
        [s.id, m.id, quorum, req.body.secreta === true])).rows[0];
    } catch (e) { if (e.code === '23505') throw erro(409, 'Já existe uma votação aberta.'); throw e; }
    await c.query(`UPDATE materias SET status='votacao' WHERE id=$1`, [m.id]);
    await auditar(c, { usuario_id: req.user.id, acao: 'votacao_aberta', detalhes: { votacao_id: v.id, materia_id: m.id, numero: m.numero, quorum, secreta: v.secreta }, ip: ip(req) });
    return v;
  });
  difundir(); res.json(v);
}));

async function votacaoAberta(c, id) {
  const v = (await c.query(`SELECT * FROM votacoes WHERE id=$1 FOR UPDATE`, [id])).rows[0];
  if (!v) throw erro(404, 'Votação não encontrada.');
  if (v.status !== 'aberta') throw erro(409, 'Esta votação não está aberta.');
  return v;
}

app.post('/api/votacoes/:id/encerrar', MESA, h(async (req, res) => {
  const r = await tx(async c => {
    const v = await votacaoAberta(c, req.params.id);
    const { total, presentes } = (await c.query(
      `SELECT count(*)::int total, count(*) FILTER (WHERE p.presente)::int presentes FROM vereadores v
         LEFT JOIN presencas p ON p.vereador_id=v.id AND p.sessao_id=$1 WHERE v.ativo`, [v.sessao_id])).rows[0];
    const cont = await contar(c, v.id);
    const { resultado, motivo } = apurar({ quorum: v.quorum, total, presentes, ...cont });
    await c.query(`UPDATE votacoes SET status='encerrada', encerrada_em=now(), total_membros=$2, presentes=$3, sim=$4, nao=$5,
                   abstencao=$6, resultado=$7, motivo=$8 WHERE id=$1`, [v.id, total, presentes, cont.sim, cont.nao, cont.abstencao, resultado, motivo]);
    await c.query('UPDATE materias SET status=$2 WHERE id=$1', [v.materia_id, resultado]);
    await auditar(c, { usuario_id: req.user.id, acao: 'votacao_encerrada', detalhes: { votacao_id: v.id, resultado, sim: cont.sim, nao: cont.nao, abstencao: cont.abstencao, presentes }, ip: ip(req) });
    return { resultado, motivo, ...cont };
  });
  difundir(); res.json(r);
}));

app.post('/api/votacoes/:id/anular', MESA, h(async (req, res) => {
  const motivo = texto(req.body.motivo, 'o motivo da anulação', 500);
  await tx(async c => {
    const v = await votacaoAberta(c, req.params.id);
    await c.query(`UPDATE votacoes SET status='anulada', encerrada_em=now(), motivo=$2 WHERE id=$1`, [v.id, motivo]);
    await c.query(`UPDATE materias SET status='pendente' WHERE id=$1`, [v.materia_id]);
    await auditar(c, { usuario_id: req.user.id, acao: 'votacao_anulada', detalhes: { votacao_id: v.id, motivo }, ip: ip(req) });
  });
  difundir(); res.json({ ok: true });
}));

// ---------- voto ----------
const VOTOS = ['sim', 'nao', 'abs'];
app.post('/api/votos', A.exigir('vereador', 'mesa'), h(async (req, res) => {
  const voto = req.body.voto;
  if (!VOTOS.includes(voto)) throw erro(400, 'Voto inválido.');
  const vid = req.user.vereador_id;
  if (!vid) throw erro(403, 'Seu usuário não está vinculado a um vereador.');
  await tx(async c => {
    const v = await votacaoAberta(c, req.body.votacao_id);
    const ver = (await c.query(
      `SELECT v.presidente, COALESCE(p.presente,false) presente FROM vereadores v
         LEFT JOIN presencas p ON p.vereador_id=v.id AND p.sessao_id=$2 WHERE v.id=$1 AND v.ativo`, [vid, v.sessao_id])).rows[0];
    if (!ver) throw erro(403, 'Vereador inativo.');
    if (!ver.presente) throw erro(409, 'Registre presença antes de votar.');
    let desempate = false;
    if (ver.presidente) {
      const { total, presentes } = (await c.query(
        `SELECT count(*)::int total, count(*) FILTER (WHERE p.presente)::int presentes FROM vereadores v
           LEFT JOIN presencas p ON p.vereador_id=v.id AND p.sessao_id=$1 WHERE v.ativo`, [v.sessao_id])).rows[0];
      const cont = await contar(c, v.id);
      if (!apurar({ quorum: v.quorum, total, presentes, ...cont }).empate) throw erro(409, 'O presidente vota apenas para desempatar.');
      if (voto === 'abs') throw erro(400, 'O voto de desempate deve ser SIM ou NÃO.');
      desempate = true;
    }
    try {
      await c.query('INSERT INTO votos (votacao_id, vereador_id, voto, desempate, usuario_id, ip) VALUES ($1,$2,$3,$4,$5,$6)',
        [v.id, vid, voto, desempate, req.user.id, ip(req)]);
    } catch (e) { if (e.code === '23505') throw erro(409, 'Seu voto já foi registrado.'); throw e; }
    await auditar(c, { usuario_id: req.user.id, acao: desempate ? 'voto_desempate' : 'voto', detalhes: { votacao_id: v.id, vereador_id: vid, ...(v.secreta ? {} : { voto }) }, ip: ip(req) });
  });
  difundir(); res.json({ ok: true });
}));

app.post('/api/presenca/minha', A.exigir('vereador', 'mesa'), h(async (req, res) => {
  if (!req.user.vereador_id) throw erro(403, 'Seu usuário não está vinculado a um vereador.');
  await tx(c => marcarPresenca(c, req, req.user.vereador_id, true));
  difundir(); res.json({ ok: true });
}));

// ---------- administração ----------
const ADMIN = A.exigir('admin');
const fotoValida = f => {
  if (f == null || f === '') return null;
  if (typeof f !== 'string' || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(f) || f.length > 1_400_000) throw erro(400, 'Foto inválida (use JPG, PNG ou WebP de até 1 MB).');
  return f;
};

app.get('/api/vereadores', ADMIN, h(async (_req, res) => {
  res.json((await pool.query(`SELECT v.id, v.nome, v.partido, v.presidente, v.ativo, (v.foto IS NOT NULL) tem_foto,
    u.login FROM vereadores v LEFT JOIN usuarios u ON u.vereador_id=v.id AND u.ativo ORDER BY v.ativo DESC, v.nome`)).rows);
}));

app.post('/api/vereadores', ADMIN, h(async (req, res) => {
  const nome = texto(req.body.nome, 'o nome', 120), partido = texto(req.body.partido, 'o partido', 30).toUpperCase();
  const foto = fotoValida(req.body.foto);
  const login = texto(req.body.login, 'o login', 60).toLowerCase(), senha = String(req.body.senha || '');
  if (senha.length < 8) throw erro(400, 'A senha inicial precisa ter pelo menos 8 caracteres.');
  const r = await tx(async c => {
    const v = (await c.query('INSERT INTO vereadores (nome, partido, foto) VALUES ($1,$2,$3) RETURNING id', [nome, partido, foto])).rows[0];
    try {
      await c.query(`INSERT INTO usuarios (nome, login, senha_hash, papel, vereador_id) VALUES ($1,$2,$3,'vereador',$4)`, [nome, login, await A.hash(senha), v.id]);
    } catch (e) { if (e.code === '23505') throw erro(409, 'Este login já está em uso.'); throw e; }
    await auditar(c, { usuario_id: req.user.id, acao: 'vereador_cadastrado', detalhes: { vereador_id: v.id, nome, partido, login }, ip: ip(req) });
    return v;
  });
  difundir(); res.json(r);
}));

app.put('/api/vereadores/:id', ADMIN, h(async (req, res) => {
  const id = Number(req.params.id);
  await tx(async c => {
    const atual = (await c.query('SELECT * FROM vereadores WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!atual) throw erro(404, 'Vereador não encontrado.');
    const nome = req.body.nome != null ? texto(req.body.nome, 'o nome', 120) : atual.nome;
    const partido = req.body.partido != null ? texto(req.body.partido, 'o partido', 30).toUpperCase() : atual.partido;
    const foto = req.body.foto !== undefined ? fotoValida(req.body.foto) : atual.foto;
    const ativo = req.body.ativo != null ? req.body.ativo === true : atual.ativo;
    if (req.body.presidente === true) await c.query('UPDATE vereadores SET presidente=false WHERE presidente');
    const presidente = req.body.presidente != null ? req.body.presidente === true : atual.presidente;
    await c.query('UPDATE vereadores SET nome=$2, partido=$3, foto=$4, ativo=$5, presidente=$6 WHERE id=$1', [id, nome, partido, foto, ativo, presidente && ativo]);
    // o presidente conduz a sessão: seu usuário ganha o perfil "mesa"
    await c.query(`UPDATE usuarios SET papel = CASE WHEN vereador_id=$1 AND $2 THEN 'mesa' ELSE 'vereador' END
                    WHERE vereador_id IS NOT NULL AND papel IN ('mesa','vereador') AND (vereador_id=$1 OR $2)`, [id, presidente && ativo]);
    if (!ativo) await c.query('UPDATE usuarios SET ativo=false WHERE vereador_id=$1', [id]);
    await auditar(c, { usuario_id: req.user.id, acao: 'vereador_alterado', detalhes: { vereador_id: id, nome, partido, ativo, presidente, foto_alterada: req.body.foto !== undefined }, ip: ip(req) });
  });
  difundir(); res.json({ ok: true });
}));

app.get('/api/usuarios', ADMIN, h(async (_req, res) => {
  res.json((await pool.query('SELECT id, nome, login, papel, vereador_id, ativo FROM usuarios ORDER BY ativo DESC, nome')).rows);
}));

app.post('/api/usuarios', ADMIN, h(async (req, res) => {
  const nome = texto(req.body.nome, 'o nome', 120), login = texto(req.body.login, 'o login', 60).toLowerCase();
  const papel = ['admin', 'mesa'].includes(req.body.papel) ? req.body.papel : null;
  if (!papel) throw erro(400, 'Perfil inválido. Vereadores são criados no cadastro de vereadores.');
  const senha = String(req.body.senha || '');
  if (senha.length < 8) throw erro(400, 'A senha inicial precisa ter pelo menos 8 caracteres.');
  const u = await tx(async c => {
    let u;
    try { u = (await c.query('INSERT INTO usuarios (nome, login, senha_hash, papel) VALUES ($1,$2,$3,$4) RETURNING id', [nome, login, await A.hash(senha), papel])).rows[0]; }
    catch (e) { if (e.code === '23505') throw erro(409, 'Este login já está em uso.'); throw e; }
    await auditar(c, { usuario_id: req.user.id, acao: 'usuario_criado', detalhes: { id: u.id, login, papel }, ip: ip(req) });
    return u;
  });
  res.json(u);
}));

app.post('/api/usuarios/:id/senha', ADMIN, h(async (req, res) => {
  const senha = String(req.body.senha || '');
  if (senha.length < 8) throw erro(400, 'A senha precisa ter pelo menos 8 caracteres.');
  await tx(async c => {
    const r = await c.query('UPDATE usuarios SET senha_hash=$2, trocar_senha=true WHERE id=$1', [req.params.id, await A.hash(senha)]);
    if (!r.rowCount) throw erro(404, 'Usuário não encontrado.');
    await auditar(c, { usuario_id: req.user.id, acao: 'senha_redefinida', detalhes: { id: Number(req.params.id) }, ip: ip(req) });
  });
  res.json({ ok: true });
}));

app.post('/api/usuarios/:id/ativo', ADMIN, h(async (req, res) => {
  if (Number(req.params.id) === req.user.id) throw erro(400, 'Você não pode desativar o próprio usuário.');
  await tx(async c => {
    await c.query('UPDATE usuarios SET ativo=$2 WHERE id=$1', [req.params.id, req.body.ativo === true]);
    await auditar(c, { usuario_id: req.user.id, acao: 'usuario_ativo', detalhes: { id: Number(req.params.id), ativo: req.body.ativo === true }, ip: ip(req) });
  });
  res.json({ ok: true });
}));

// ---------- identidade visual (brasão e cores) ----------
const COR_PADRAO = { cor_principal: '#0f3a42', cor_destaque: '#ff6b4a' };
const corValida = (v, nome) => {
  if (typeof v !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(v)) throw erro(400, `Cor inválida em ${nome}.`);
  return v.toLowerCase();
};
async function lerConfig(chaves) {
  const { rows } = await pool.query('SELECT chave, valor FROM config WHERE chave = ANY($1)', [chaves]);
  return Object.fromEntries(rows.map(r => [r.chave, r.valor]));
}
// Texto escuro ou claro conforme a cor de fundo.
const tinta = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.35 ? '#0b1d21' : '#ffffff';
};

app.get('/api/tema.css', h(async (_req, res) => {
  const c = { ...COR_PADRAO, ...(await lerConfig(['cor_principal', 'cor_destaque'])) };
  res.set('Content-Type', 'text/css; charset=utf-8').set('Cache-Control', 'no-cache')
    .send(`:root{--pet:${c.cor_principal};--acc:${c.cor_destaque};--pet-ink:${tinta(c.cor_principal)};--acc-ink:${tinta(c.cor_destaque)}}\n`);
}));

app.get('/api/brasao', h(async (_req, res) => {
  const { brasao } = await lerConfig(['brasao']);
  const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(brasao || '');
  if (!m) return res.status(404).end();
  res.set('Content-Type', m[1]).set('Cache-Control', 'public, max-age=86400').send(Buffer.from(m[2], 'base64'));
}));

app.get('/api/identidade', h(async (_req, res) => {
  const c = await lerConfig(['camara', 'cor_principal', 'cor_destaque', 'brasao']);
  res.json({
    camara: c.camara || 'Câmara Municipal',
    cor_principal: c.cor_principal || COR_PADRAO.cor_principal,
    cor_destaque: c.cor_destaque || COR_PADRAO.cor_destaque,
    brasao: c.brasao ? '/api/brasao?v=' + require('crypto').createHash('md5').update(c.brasao).digest('hex').slice(0, 8) : null,
  });
}));

app.put('/api/identidade', ADMIN, h(async (req, res) => {
  const b = req.body, mud = {};
  if (b.padrao === true) Object.assign(mud, COR_PADRAO);
  if (b.cor_principal != null) mud.cor_principal = corValida(b.cor_principal, 'cor principal');
  if (b.cor_destaque != null) mud.cor_destaque = corValida(b.cor_destaque, 'cor de destaque');
  if (b.brasao !== undefined) mud.brasao = b.brasao === null ? null : fotoValida(b.brasao);
  if (!Object.keys(mud).length) throw erro(400, 'Nada para alterar.');
  await tx(async c => {
    for (const [k, v] of Object.entries(mud)) {
      if (v === null) await c.query('DELETE FROM config WHERE chave=$1', [k]);
      else await c.query('INSERT INTO config VALUES ($1,$2) ON CONFLICT (chave) DO UPDATE SET valor=$2', [k, v]);
    }
    const det = { ...mud }; if ('brasao' in det) det.brasao = det.brasao ? 'novo brasão enviado' : 'brasão removido';
    await auditar(c, { usuario_id: req.user.id, acao: 'identidade_alterada', detalhes: det, ip: ip(req) });
  });
  difundir(); res.json({ ok: true });
}));

app.put('/api/config', ADMIN, h(async (req, res) => {
  const camara = texto(req.body.camara, 'o nome da câmara', 200);
  await tx(async c => {
    await c.query(`INSERT INTO config VALUES ('camara',$1) ON CONFLICT (chave) DO UPDATE SET valor=$1`, [camara]);
    await auditar(c, { usuario_id: req.user.id, acao: 'config_alterada', detalhes: { camara }, ip: ip(req) });
  });
  difundir(); res.json({ ok: true });
}));

// ---------- relatórios e auditoria ----------
const sqlRelatorio = `
  SELECT vt.id, s.titulo sessao, to_char(s.data,'DD/MM/YYYY') data, m.numero, m.ementa, vt.quorum, vt.secreta, vt.status,
         vt.aberta_em, vt.encerrada_em, vt.presentes, vt.total_membros, vt.sim, vt.nao, vt.abstencao, vt.resultado, vt.motivo,
         COALESCE((SELECT json_agg(json_build_object('nome', ve.nome, 'partido', ve.partido,
                    'voto', CASE WHEN vt.secreta THEN NULL ELSE vo.voto END, 'desempate', vo.desempate, 'em', vo.registrado_em) ORDER BY ve.nome)
                   FROM votos vo JOIN vereadores ve ON ve.id=vo.vereador_id WHERE vo.votacao_id=vt.id), '[]') votos
    FROM votacoes vt JOIN sessoes s ON s.id=vt.sessao_id JOIN materias m ON m.id=vt.materia_id
   WHERE vt.status <> 'aberta' AND ($1::int IS NULL OR vt.sessao_id=$1)
   ORDER BY vt.id DESC LIMIT 500`;

app.get('/api/sessoes', A.exigir(), h(async (_req, res) => {
  res.json((await pool.query(`SELECT id, titulo, to_char(data,'DD/MM/YYYY') data, status FROM sessoes ORDER BY id DESC LIMIT 200`)).rows);
}));
app.get('/api/relatorios/votacoes', A.exigir(), h(async (req, res) => {
  res.json((await pool.query(sqlRelatorio, [req.query.sessao_id ? Number(req.query.sessao_id) : null])).rows);
}));
app.get('/api/relatorios/votacoes.csv', A.exigir(), h(async (req, res) => {
  const rows = (await pool.query(sqlRelatorio, [req.query.sessao_id ? Number(req.query.sessao_id) : null])).rows;
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const N = { sim: 'SIM', nao: 'NÃO', abs: 'ABSTENÇÃO' };
  const linhas = [['Sessão', 'Data', 'Matéria', 'Ementa', 'Quórum', 'Situação', 'Presentes', 'Sim', 'Não', 'Abstenção', 'Resultado', 'Votos nominais']];
  for (const r of rows) linhas.push([r.sessao, r.data, r.numero, r.ementa, QUORUM[r.quorum], r.status, r.presentes, r.sim, r.nao, r.abstencao, r.resultado || '', r.secreta ? 'Votação secreta' : r.votos.map(v => `${v.nome}: ${N[v.voto]}${v.desempate ? ' (desempate)' : ''}`).join('; ')]);
  res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', 'attachment; filename="votacoes.csv"')
    .send('﻿' + linhas.map(l => l.map(q).join(';')).join('\r\n'));
}));
app.get('/api/auditoria', ADMIN, h(async (_req, res) => {
  res.json((await pool.query(`SELECT a.id, a.quando, a.acao, a.detalhes, a.ip, u.login FROM auditoria a LEFT JOIN usuarios u ON u.id=a.usuario_id ORDER BY a.id DESC LIMIT 300`)).rows);
}));
app.get('/api/auditoria/verificar', ADMIN, h(async (_req, res) => res.json(await verificarAuditoria())));

// ---------- páginas ----------
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));
app.get('/health', (_req, res) => res.json({ ok: true }));

app.use((err, _req, res, _next) => {
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ erro: err.status ? err.message : 'Erro interno no servidor.' });
});

io.on('connection', async s => { try { s.emit('estado', await estado()); } catch (e) { console.error(e); } });

async function iniciar(porta = Number(process.env.PORT || 3000)) {
  await migrate();
  await garantirAdmin();
  await new Promise(r => server.listen(porta, r));
  console.log(`Plenário digital rodando em http://localhost:${server.address().port}`);
  return server;
}

if (require.main === module) iniciar().catch(e => { console.error(e); process.exit(1); });
module.exports = { app, server, iniciar, io };
