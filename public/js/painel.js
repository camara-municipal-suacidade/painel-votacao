{
  let E = null, desvio = 0;
  const hoje = d => new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  function render() {
    if (!E) return;
    const V = E.votacao, aberta = V && V.status === 'aberta';
    $('tvTitle').textContent = E.sessao ? E.sessao.titulo : E.camara;
    $('tvSub').textContent = E.camara + (E.sessao ? ' · ' + hoje(E.sessao.data) + (E.sessao.status === 'encerrada' ? ' · sessão encerrada' : '') : '');
    $('live').className = 'live' + (aberta ? '' : ' off');
    $('tvCount').textContent = `Vereadores (${E.total}) · ${E.presentes} presentes`;
    $('tvGrid').innerHTML = E.vereadores.map(v => {
      let cls = '', st = v.presente ? 'Presente' : 'Ausente';
      const vv = V && V.votos[v.id];
      if (!v.presente) cls = 'aus';
      else if (vv) { cls = vv; st = LBL[vv]; }
      else if (aberta && !v.presidente) st = 'Aguardando';
      else if (v.presidente) st = 'Presidente';
      return `<div class="vc ${cls}">${v.presidente ? '<span class="pres">PRES</span>' : ''}${avatar(v)}<b>${esc(v.nome)}</b><span>${esc(v.partido)}</span><div class="st">${esc(st)}</div></div>`;
    }).join('');
    $('tvMat').textContent = V ? V.numero : 'Nenhuma matéria em votação';
    $('tvEmenta').textContent = V ? V.ementa : '';
    $('tvQuorum').textContent = V ? 'Quórum: ' + V.quorum_nome + (V.secreta ? ' · votação secreta' : '') : '';
    const st = $('tvStatus');
    if (aberta) { st.className = 'status aberta'; st.innerHTML = 'Votação aberta · <span id="tvTimer"></span>'; }
    else if (V) { st.className = 'status ' + V.resultado; st.textContent = (V.resultado === 'aprovado' ? 'Aprovado' : 'Rejeitado') + (V.motivo && V.resultado === 'rejeitado' ? ' · ' + V.motivo : ''); }
    else { st.className = 'status'; st.textContent = E.sessao && E.sessao.status === 'aberta' ? 'Aguardando abertura da votação' : 'Nenhuma sessão em andamento'; }
    const c = V ? V.contagem : { sim: 0, nao: 0, abstencao: 0 };
    const max = Math.max(1, E.presentes);
    $('tvBars').innerHTML = [['sim', 'Sim', 'var(--sim)'], ['nao', 'Não', 'var(--nao)'], ['abstencao', 'Abstenção', 'var(--abs)']]
      .map(([k, l, cor]) => `<div class="bar"><span>${l}</span><div class="t"><i style="width:${c[k] / max * 100}%;background:${cor}"></i></div><em>${c[k]}</em></div>`).join('');
    const votantes = E.vereadores.filter(v => v.presente && !v.presidente).length;
    $('tvVotaram').textContent = V ? `${V.contagem.votaram} de ${votantes} votaram` : '';
    $('tvMin').textContent = `Quórum mínimo: ${E.quorum_minimo} presentes`;
    tick();
  }
  function tick() {
    $('clock').textContent = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const t = $('tvTimer');
    if (t && E && E.votacao) t.textContent = fmtT(Date.now() + desvio - new Date(E.votacao.aberta_em));
  }
  setInterval(tick, 1000);
  aoVivo(e => { E = e; desvio = new Date(e.agora) - Date.now(); aplicarIdentidade(e); render(); });
  $('fs').onclick = () => { try { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}); } catch {} };
}
