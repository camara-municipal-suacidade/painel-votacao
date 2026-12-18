{
  let E = null, sel = null;
  const ST = { pendente: 'Pendente', votacao: 'Em votação', aprovado: 'Aprovado', rejeitado: 'Rejeitado', retirado: 'Retirado' };
  const acao = async (fn, ok) => { try { await fn(); if (ok) toast(ok, 'ok'); } catch (e) { toast(e.message); } };
  $('sData').value = new Date().toLocaleDateString('sv');

  function render() {
    const aberta = E.sessao && E.sessao.status === 'aberta';
    $('semSessao').hidden = aberta; $('comSessao').hidden = !aberta;
    if (!aberta) return;
    const V = E.votacao && E.votacao.status === 'aberta' ? E.votacao : null;
    $('mTitulo').textContent = E.sessao.titulo;
    if (!E.materias.some(m => m.id === sel && m.status === 'pendente')) sel = (E.materias.find(m => m.status === 'pendente') || {}).id || null;
    const ms = E.materias.find(m => m.id === sel);
    $('mSel').textContent = V ? V.numero : ms ? ms.numero : 'Nenhuma matéria pendente na pauta';
    $('mPauta').innerHTML = E.materias.map(m => `<li class="${m.id === sel && !V ? 'sel' : ''}"><div class="tx"><b>${esc(m.numero)}</b><small>${esc(m.ementa)}</small></div>
      <div class="row"><span class="tag ${m.status}">${ST[m.status]}</span>${m.status === 'pendente' ? `<button data-sel="${m.id}" ${V ? 'disabled' : ''}>Selecionar</button><button data-ret="${m.id}" ${V ? 'disabled' : ''}>Retirar</button>` : ''}</div></li>`).join('')
      || '<li class="mute">A pauta está vazia. Inclua as matérias abaixo.</li>';
    $('btAbrir').disabled = !!V || !ms; $('btEncerrar').disabled = !V; $('btAnular').disabled = !V;
    $('mQuorum').disabled = !!V; $('mSecreta').disabled = !!V; $('btEncSessao').disabled = !!V;
    if (V) { $('mQuorum').value = V.quorum; $('mSecreta').checked = V.secreta; }
    const votantes = E.vereadores.filter(v => v.presente && !v.presidente).length;
    $('mMsg').textContent = V
      ? `Votação aberta: ${V.contagem.votaram} de ${votantes} votos registrados.${V.empate ? ' Empate no momento: o presidente pode desempatar pela tela Votar.' : ''}`
      : E.presentes < E.quorum_minimo ? `Sem quórum: ${E.presentes} presentes, mínimo ${E.quorum_minimo}.` : 'Votação fechada. Selecione a matéria e abra a votação.';
    $('mPres').innerHTML = E.vereadores.map(v => `<li>${avatar(v)}<span class="nm"></span><button class="sw ${v.presente ? 'on' : ''}" data-pres="${v.id}" data-val="${!v.presente}">${v.presente ? 'Presente' : 'Ausente'}</button></li>`).join('');
    [...$('mPres').querySelectorAll('.nm')].forEach((el, i) => { const v = E.vereadores[i]; el.innerHTML = `${esc(v.nome)}<br><small>${esc(v.partido)}${v.presidente ? ' · Presidente' : ''}</small>`; });
    $('mPresCount').textContent = `${E.presentes} de ${E.total} presentes · quórum mínimo ${E.quorum_minimo}`;
  }

  $('fSessao').onsubmit = ev => { ev.preventDefault(); acao(() => api('/api/sessoes', { body: { titulo: $('sTitulo').value, data: $('sData').value } }), 'Sessão aberta.'); };
  $('btEncSessao').onclick = async () => { if (await confirmar('Encerrar a sessão? Depois disso não será possível votar nela.', { ok: 'Encerrar sessão' })) acao(() => api(`/api/sessoes/${E.sessao.id}/encerrar`, { body: {} }), 'Sessão encerrada.'); };
  $('fMateria').onsubmit = ev => { ev.preventDefault(); acao(async () => { await api('/api/materias', { body: { numero: $('maNum').value, ementa: $('maEme').value } }); $('maNum').value = $('maEme').value = ''; }, 'Matéria incluída.'); };
  $('mPauta').onclick = async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.sel) { sel = Number(b.dataset.sel); render(); }
    if (b.dataset.ret && await confirmar('Retirar esta matéria da pauta?', { ok: 'Retirar' })) acao(() => api(`/api/materias/${b.dataset.ret}/retirar`, { body: {} }));
  };
  $('btAbrir').onclick = () => acao(() => api('/api/votacoes', { body: { materia_id: sel, quorum: $('mQuorum').value, secreta: $('mSecreta').checked } }));
  $('btEncerrar').onclick = async () => {
    const V = E.votacao, votantes = E.vereadores.filter(v => v.presente && !v.presidente).length, falt = votantes - V.contagem.votaram;
    if (!(await confirmar(falt > 0 ? `Ainda faltam ${falt} votos. Encerrar e apurar assim mesmo?` : 'Encerrar a votação e apurar o resultado?', { ok: 'Encerrar e apurar' }))) return;
    acao(async () => { const r = await api(`/api/votacoes/${V.id}/encerrar`, { body: {} }); toast(`Resultado: ${r.resultado === 'aprovado' ? 'APROVADO' : 'REJEITADO'} (${r.sim} sim, ${r.nao} não, ${r.abstencao} abstenções)`, r.resultado === 'aprovado' ? 'ok' : 'err'); });
  };
  $('btAnular').onclick = async () => {
    const motivo = await confirmar('Anular esta votação? Os votos continuam guardados na auditoria, mas não contam.', { ok: 'Anular', campo: 'Motivo da anulação' });
    if (motivo) acao(() => api(`/api/votacoes/${E.votacao.id}/anular`, { body: { motivo } }), 'Votação anulada.');
  };
  $('mPres').onclick = ev => { const b = ev.target.closest('button[data-pres]'); if (b) acao(() => api('/api/presencas', { body: { vereador_id: Number(b.dataset.pres), presente: b.dataset.val === 'true' } })); };

  exigirLogin('mesa', 'admin').then(() => aoVivo(e => { E = e; aplicarIdentidade(e); render(); }));
}
