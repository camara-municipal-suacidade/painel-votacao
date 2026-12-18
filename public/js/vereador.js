{
  let E = null, U = null, enviando = false;
  function render() {
    if (!E || !U) return;
    const me = E.vereadores.find(v => v.id === U.vereador_id);
    if (!me) { $('vCard').innerHTML = '<p>Seu usuário não está vinculado a um vereador ativo. Procure a administração.</p>'; $('vBtns').hidden = $('vPres').hidden = true; return; }
    $('vCard').innerHTML = `${avatar(me)}<div><h2></h2><span class="mute"></span></div>`;
    $('vCard').querySelector('h2').textContent = me.nome;
    $('vCard').querySelector('.mute').textContent = me.partido + (me.presidente ? ' · Presidente da Câmara' : '');
    const sessaoAberta = E.sessao && E.sessao.status === 'aberta';
    $('vPres').textContent = me.presente ? 'Presença registrada' : 'Registrar presença';
    $('vPres').disabled = me.presente || !sessaoAberta;
    const V = E.votacao && E.votacao.status === 'aberta' ? E.votacao : null;
    const meu = V && V.votos[me.id];
    $('vMat').innerHTML = V ? `<b></b><br><span></span>` : (sessaoAberta ? 'Nenhuma votação aberta no momento.' : 'Nenhuma sessão em andamento.');
    if (V) { $('vMat').querySelector('b').textContent = V.numero; $('vMat').querySelector('span').textContent = V.ementa; }
    const desempate = V && me.presidente && V.empate && !meu;
    const pode = V && me.presente && !meu && (!me.presidente || desempate) && !enviando;
    $('vBtns').querySelectorAll('button').forEach(b => { b.disabled = !pode; b.hidden = desempate && b.dataset.v === 'abs'; });
    const m = $('vMsg');
    m.hidden = false;
    if (meu) m.textContent = meu === 'votou' ? 'Seu voto foi registrado.' : `Seu voto ${LBL[meu]} foi registrado.`;
    else if (desempate) m.textContent = 'Empate: como presidente, registre o voto de desempate.';
    else if (V && me.presidente) m.textContent = 'O presidente vota apenas em caso de empate.';
    else if (V && !me.presente) m.textContent = 'Registre presença para votar.';
    else m.hidden = true;
  }
  $('vPres').onclick = async () => { try { await api('/api/presenca/minha', { body: {} }); } catch (e) { toast(e.message); } };
  $('vBtns').onclick = async ev => {
    const k = ev.target.closest('button')?.dataset.v; if (!k || !E.votacao) return;
    const id = E.votacao.id;
    if (!(await confirmar(`Confirmar voto ${LBL[k]}? Depois de confirmado não pode ser alterado.`, { ok: 'Confirmar voto' }))) return;
    enviando = true; render();
    try { await api('/api/votos', { body: { votacao_id: id, voto: k } }); toast('Voto registrado.', 'ok'); }
    catch (e) { toast(e.message); }
    finally { enviando = false; render(); }
  };
  exigirLogin('vereador', 'mesa').then(u => { U = u; aoVivo(e => { E = e; aplicarIdentidade(e); render(); }); });
}
