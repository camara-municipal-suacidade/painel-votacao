const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { pool } = require('./db');

const SECRET = process.env.JWT_SECRET || (() => {
  const s = crypto.randomBytes(32).toString('hex');
  console.warn('[aviso] JWT_SECRET não definido: usando um segredo temporário (logins caem ao reiniciar).');
  return s;
})();
const COOKIE = 'plenario_tok';
const HORAS = Number(process.env.SESSAO_HORAS || 12);

function emitir(res, user) {
  const tok = jwt.sign({ uid: user.id }, SECRET, { expiresIn: HORAS + 'h' });
  res.cookie(COOKIE, tok, {
    httpOnly: true, sameSite: 'lax', secure: process.env.COOKIE_SECURE === 'true', maxAge: HORAS * 3600e3,
  });
}

async function usuarioDoToken(tok) {
  if (!tok) return null;
  try {
    const { uid } = jwt.verify(tok, SECRET);
    const { rows } = await pool.query(
      `SELECT u.id, u.nome, u.login, u.papel, u.vereador_id, u.trocar_senha, v.presidente
         FROM usuarios u LEFT JOIN vereadores v ON v.id = u.vereador_id
        WHERE u.id = $1 AND u.ativo`, [uid]);
    return rows[0] || null;
  } catch { return null; }
}

async function carregar(req, _res, next) {
  req.user = await usuarioDoToken(req.cookies[COOKIE]);
  next();
}

const exigir = (...papeis) => (req, res, next) => {
  if (!req.user) return res.status(401).json({ erro: 'Faça login para continuar.' });
  if (papeis.length && !papeis.includes(req.user.papel)) return res.status(403).json({ erro: 'Seu perfil não tem permissão para esta ação.' });
  next();
};

// Limite simples de tentativas de login por IP + login.
const tentativas = new Map();
function podeTentar(chave) {
  const agora = Date.now(), t = tentativas.get(chave) || { n: 0, ate: 0 };
  if (t.ate > agora) return false;
  return true;
}
function falhou(chave) {
  const t = tentativas.get(chave) || { n: 0, ate: 0 };
  t.n++; if (t.n >= 5) { t.ate = Date.now() + 5 * 60e3; t.n = 0; }
  tentativas.set(chave, t);
}

const hash = s => bcrypt.hash(s, 10);
const confere = (s, h) => bcrypt.compare(s, h);

module.exports = { emitir, carregar, exigir, usuarioDoToken, COOKIE, podeTentar, falhou, tentativas, hash, confere };
