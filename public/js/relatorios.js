{
  const N = { sim: 'SIM', nao: 'NÃO', abs: 'ABST.' }, COR_V = { sim: 'var(--sim)', nao: 'var(--nao)', abs: 'var(--abs)' };
  const Q = { simples: 'Maioria simples', absoluta: 'Maioria absoluta', dois_tercos: 'Dois terços' };
  async function carregar() {
    const sid = $('rSessao').value;
    $('rCsv').href = '/api/relatorios/votacoes.csv' + (sid ? '?sessao_id=' + sid : '');
    const rows = await api('/api/relatorios/votacoes' + (sid ? '?sessao_id=' + sid : ''));
    const enc = rows.filter(r => r.status === 'encerrada'), ap = enc.filter(r => r.resultado === 'aprovado').length;
    $('rKpi').innerHTML = [[enc.length, 'votações apuradas'], [ap, 'aprovadas'], [enc.length - ap, 'rejeitadas'], [rows.length - enc.length, 'anuladas']]
      .map(k => `<div><b>${k[0]}</b><small>${k[1]}</small></div>`).join('');
    $('rVazio').hidden = rows.length > 0;
    $('rBody').innerHTML = rows.map(r => `<tr>
      <td>${esc(r.data)}<br><small>${esc(new Date(r.encerrada_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))}</small></td>
      <td><b>${esc(r.numero)}</b><br><small>${esc(r.ementa)}</small><br><small>${esc(Q[r.quorum])}${r.secreta ? ' · secreta' : ''}</small></td>
      <td>${r.sim ?? '-'}</td><td>${r.nao ?? '-'}</td><td>${r.abstencao ?? '-'}</td>
      <td>${r.status === 'anulada' ? `<span class="tag anulada">Anulada</span><br><small>${esc(r.motivo)}</small>` : `<span class="tag ${esc(r.resultado)}">${r.resultado === 'aprovado' ? 'Aprovado' : 'Rejeitado'}</span>${r.motivo ? `<br><small>${esc(r.motivo)}</small>` : ''}`}</td>
      <td>${r.secreta ? '<small>Votação secreta</small>' : `<div class="dots">${r.votos.map(v => `<i style="background:${COR_V[v.voto]}" title="${esc(v.nome)} (${esc(v.partido)})">${esc(v.nome)}: ${N[v.voto]}${v.desempate ? ' (desempate)' : ''}</i>`).join('')}</div>`}</td></tr>`).join('');
  }
  exigirLogin().then(async () => {
    const s = await api('/api/sessoes');
    $('rSessao').insertAdjacentHTML('beforeend', s.map(x => `<option value="${x.id}">${esc(x.titulo)} · ${esc(x.data)}</option>`).join(''));
    $('rSessao').onchange = () => carregar().catch(e => toast(e.message));
    carregar().catch(e => toast(e.message));
  });
}
