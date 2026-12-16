const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL || 'postgres://camara:camara@localhost:5432/camara' });

async function migrate() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(sql);
}

// Executa fn dentro de uma transação. fn recebe o client.
async function tx(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

// Registra um evento na trilha de auditoria, encadeando o hash do anterior.
async function auditar(c, { usuario_id = null, acao, detalhes = {}, ip = null }) {
  await c.query('SELECT pg_advisory_xact_lock(424242)');
  const { rows } = await c.query('SELECT hash FROM auditoria ORDER BY id DESC LIMIT 1');
  const hash_ant = rows[0] ? rows[0].hash : 'GENESIS';
  const quando = new Date().toISOString();
  const hash = hashAud({ hash_ant, quando, usuario_id, acao, detalhes, ip });
  await c.query(
    'INSERT INTO auditoria (quando, usuario_id, acao, detalhes, ip, hash_ant, hash) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [quando, usuario_id, acao, detalhes, ip, hash_ant, hash]
  );
}

function hashAud({ hash_ant, quando, usuario_id, acao, detalhes, ip }) {
  const q = new Date(quando).toISOString();
  return crypto.createHash('sha256')
    .update(JSON.stringify([hash_ant, q, usuario_id ?? null, acao, ordenar(detalhes), ip ?? null]))
    .digest('hex');
}

// JSONB não preserva a ordem das chaves: ordena para o hash ser estável.
function ordenar(v) {
  if (Array.isArray(v)) return v.map(ordenar);
  if (v && typeof v === 'object') return Object.keys(v).sort().reduce((o, k) => (o[k] = ordenar(v[k]), o), {});
  return v;
}

async function verificarAuditoria() {
  const { rows } = await pool.query('SELECT * FROM auditoria ORDER BY id');
  let ant = 'GENESIS';
  for (const r of rows) {
    if (r.hash_ant !== ant || hashAud(r) !== r.hash) return { ok: false, total: rows.length, quebra_em: Number(r.id) };
    ant = r.hash;
  }
  return { ok: true, total: rows.length };
}

module.exports = { pool, migrate, tx, auditar, verificarAuditoria };
