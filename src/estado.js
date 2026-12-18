const { pool } = require('./db');

const QUORUM = { simples: 'Maioria simples', absoluta: 'Maioria absoluta', dois_tercos: 'Dois terços' };

function apurar({ quorum, total, presentes, sim, nao, abstencao }) {
  const minimo = Math.floor(total / 2) + 1;
  if (presentes < minimo) return { resultado: 'rejeitado', motivo: `Sem quórum: ${presentes} presentes, mínimo ${minimo}` };
  if (quorum === 'simples') {
    if (sim === nao) return { resultado: 'rejeitado', motivo: sim ? 'Empate' : 'Nenhum voto SIM ou NÃO', empate: sim > 0 };
    return { resultado: sim > nao ? 'aprovado' : 'rejeitado', motivo: '' };
  }
  const nec = quorum === 'absoluta' ? minimo : Math.ceil(total * 2 / 3);
  return { resultado: sim >= nec ? 'aprovado' : 'rejeitado', motivo: `Necessários ${nec} votos SIM` };
}

async function contar(c, votacao_id) {
  const { rows } = await c.query(
    `SELECT count(*) FILTER (WHERE voto='sim')::int sim, count(*) FILTER (WHERE voto='nao')::int nao,
            count(*) FILTER (WHERE voto='abs')::int abstencao, count(*)::int total FROM votos WHERE votacao_id=$1`, [votacao_id]);
  return rows[0];
}

// Estado público mostrado no telão e nos tablets.
async function estado(c = pool) {
  const cfg = Object.fromEntries((await c.query('SELECT chave, valor FROM config')).rows.map(r => [r.chave, r.valor]));
  const sessao = (await c.query(`SELECT id, titulo, to_char(data,'YYYY-MM-DD') data, status, aberta_em FROM sessoes
                                  ORDER BY (status='aberta') DESC, id DESC LIMIT 1`)).rows[0] || null;
  const vereadores = (await c.query(
    `SELECT v.id, v.nome, v.partido, CASE WHEN v.foto IS NOT NULL THEN '/api/vereadores/' || v.id || '/foto?v=' || left(md5(v.foto), 8) END foto, v.presidente, COALESCE(p.presente,false) presente
       FROM vereadores v LEFT JOIN presencas p ON p.vereador_id=v.id AND p.sessao_id=$1
      WHERE v.ativo ORDER BY v.presidente DESC, v.nome`, [sessao ? sessao.id : null])).rows;
  const total = vereadores.length;
  const presentes = vereadores.filter(v => v.presente).length;
  let materias = [], votacao = null;
  if (sessao) {
    materias = (await c.query('SELECT id, numero, ementa, ordem, status FROM materias WHERE sessao_id=$1 ORDER BY ordem, id', [sessao.id])).rows;
    const v = (await c.query(
      `SELECT vt.*, m.numero, m.ementa FROM votacoes vt JOIN materias m ON m.id=vt.materia_id
        WHERE vt.sessao_id=$1 AND vt.status<>'anulada' ORDER BY (vt.status='aberta') DESC, vt.id DESC LIMIT 1`, [sessao.id])).rows[0];
    if (v) {
      const votos = (await c.query('SELECT vereador_id, voto FROM votos WHERE votacao_id=$1', [v.id])).rows;
      const cont = await contar(c, v.id);
      const aberta = v.status === 'aberta';
      const mapa = {};
      for (const x of votos) mapa[x.vereador_id] = v.secreta ? 'votou' : x.voto;
      votacao = {
        id: v.id, materia_id: v.materia_id, numero: v.numero, ementa: v.ementa, quorum: v.quorum, quorum_nome: QUORUM[v.quorum],
        secreta: v.secreta, status: v.status, aberta_em: v.aberta_em, encerrada_em: v.encerrada_em,
        contagem: { sim: cont.sim, nao: cont.nao, abstencao: cont.abstencao, votaram: cont.total },
        resultado: aberta ? null : v.resultado, motivo: aberta ? null : v.motivo,
        empate: aberta ? apurar({ quorum: v.quorum, total, presentes, ...cont }).empate === true : false,
        votos: mapa,
      };
    }
  }
  return {
    camara: cfg.camara || 'Câmara Municipal',
    tema_v: require('crypto').createHash('md5').update([cfg.cor_principal, cfg.cor_destaque, cfg.brasao].join('|')).digest('hex').slice(0, 8),
    brasao: cfg.brasao ? '/api/brasao?v=' + require('crypto').createHash('md5').update(cfg.brasao).digest('hex').slice(0, 8) : null,
    sessao, vereadores, materias, votacao,
    total, presentes, quorum_minimo: Math.floor(total / 2) + 1, agora: new Date().toISOString(),
  };
}

module.exports = { estado, apurar, contar, QUORUM };
