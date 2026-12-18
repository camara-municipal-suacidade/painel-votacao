{
  const acao = async (fn, ok) => { try { await fn(); if (ok) toast(ok, 'ok'); await carregar(); } catch (e) { toast(e.message); } };
  const PAPEL = { admin: 'Administrador', mesa: 'Mesa', vereador: 'Vereador' };
  let ID = null;
  function previa() {
    $('prev').style.background = $('iCor1').value;
    $('prev').style.color = '#fff';
    $('prevTag').style.background = $('iCor2').value; $('prevTag').style.color = '#fff';
    $('prevNome').textContent = $('cCamara').value;
    $('prevImg').hidden = !(ID && ID.brasao); if (ID && ID.brasao) $('prevImg').src = ID.brasao;
  }
  $('iCor1').oninput = $('iCor2').oninput = previa;
  $('iBrasao').onchange = () => { const f = $('iBrasao').files[0]; if (f) acao(async () => { await api('/api/identidade', { method: 'PUT', body: { brasao: await lerFoto(f, true) } }); $('iBrasao').value = ''; }, 'Imagem da câmara atualizada.'); };
  $('btTiraBrasao').onclick = async () => { if (await confirmar('Remover a imagem da câmara?', { ok: 'Remover' })) acao(() => api('/api/identidade', { method: 'PUT', body: { brasao: null } }), 'Imagem removida.'); };
  $('btCores').onclick = () => acao(() => api('/api/identidade', { method: 'PUT', body: { cor_principal: $('iCor1').value, cor_destaque: $('iCor2').value } }), 'Cores salvas. Telão e tablets atualizam sozinhos.');
  $('btPadrao').onclick = () => acao(() => api('/api/identidade', { method: 'PUT', body: { padrao: true } }), 'Cores originais restauradas.');

  // Reduz a foto para 400px antes de enviar.
  function lerFoto(file, png = false) {
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const k = Math.min(1, (png ? 600 : 400) / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        res(png ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => rej(new Error('Não foi possível ler a imagem.'));
      img.src = url;
    });
  }

  async function carregar() {
    const [ver, usu, est] = await Promise.all([api('/api/vereadores'), api('/api/usuarios'), api('/api/estado')]);
    if (document.activeElement !== $('cCamara')) $('cCamara').value = est.camara;
    const id = await api('/api/identidade');
    $('iCor1').value = id.cor_principal; $('iCor2').value = id.cor_destaque; ID = id; previa();
    aplicarIdentidade({ ...id, tema_v: est.tema_v });
    $('aVer').innerHTML = ver.map(v => `<li style="${v.ativo ? '' : 'opacity:.5'}">${avatar({ ...v, foto: v.tem_foto ? `/api/vereadores/${v.id}/foto?t=${Date.now()}` : null })}
      <span class="nm">${esc(v.nome)}<br><small>${esc(v.partido)} · login ${esc(v.login || '—')}${v.presidente ? ' · Presidente' : ''}${v.ativo ? '' : ' · inativo'}</small></span>
      ${v.ativo && !v.presidente ? `<button class="sw" data-pres="${v.id}">Tornar presidente</button>` : ''}
      <button class="sw" data-foto="${v.id}">Foto</button>
      <button class="sw" data-ativo="${v.id}" data-val="${!v.ativo}">${v.ativo ? 'Desativar' : 'Reativar'}</button></li>`).join('') || '<li class="mute">Nenhum vereador cadastrado.</li>';
    $('aUsu').innerHTML = usu.filter(u => u.papel !== 'vereador' || !u.vereador_id).map(u => `<li style="${u.ativo ? '' : 'opacity:.5'}"><span class="nm">${esc(u.nome)}<br><small>${esc(u.login)} · ${PAPEL[u.papel]}${u.vereador_id ? ' (vereador)' : ''}</small></span>
      <button class="sw" data-senha="${u.id}">Nova senha</button><button class="sw" data-uativo="${u.id}" data-val="${!u.ativo}">${u.ativo ? 'Desativar' : 'Reativar'}</button></li>`).join('');
    const aud = await api('/api/auditoria');
    $('aAud').innerHTML = aud.map(a => `<tr><td>${esc(new Date(a.quando).toLocaleString('pt-BR'))}</td><td>${esc(a.login || '—')}</td><td>${esc(a.acao.replace(/_/g, ' '))}</td><td><small>${esc(JSON.stringify(a.detalhes))}</small></td></tr>`).join('');
  }

  $('fVer').onsubmit = ev => {
    ev.preventDefault();
    acao(async () => {
      const f = $('vFoto').files[0];
      await api('/api/vereadores', { body: { nome: $('vNome').value, partido: $('vPart').value, login: $('vLogin').value, senha: $('vSenha').value, foto: f ? await lerFoto(f) : null } });
      $('fVer').reset();
    }, 'Vereador cadastrado.');
  };
  $('aVer').onclick = async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.pres && await confirmar('Definir como presidente? O login dele passa a conduzir as sessões.', { ok: 'Definir' }))
      acao(() => api('/api/vereadores/' + b.dataset.pres, { method: 'PUT', body: { presidente: true } }), 'Presidente definido.');
    if (b.dataset.ativo) acao(() => api('/api/vereadores/' + b.dataset.ativo, { method: 'PUT', body: { ativo: b.dataset.val === 'true' } }));
    if (b.dataset.foto) {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp';
      inp.onchange = () => inp.files[0] && acao(async () => api('/api/vereadores/' + b.dataset.foto, { method: 'PUT', body: { foto: await lerFoto(inp.files[0]) } }), 'Foto atualizada.');
      inp.click();
    }
  };
  $('fUsu').onsubmit = ev => { ev.preventDefault(); acao(async () => { await api('/api/usuarios', { body: { nome: $('uNome').value, login: $('uLogin').value, papel: $('uPapel').value, senha: $('uSenha').value } }); $('fUsu').reset(); }, 'Usuário criado.'); };
  $('aUsu').onclick = async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.senha) { const s = await confirmar('Nova senha (mínimo 8 caracteres). A pessoa deverá trocá-la no próximo acesso.', { ok: 'Salvar', campo: 'Nova senha', senha: true }); if (s) acao(() => api(`/api/usuarios/${b.dataset.senha}/senha`, { body: { senha: s } }), 'Senha redefinida.'); }
    if (b.dataset.uativo) acao(() => api(`/api/usuarios/${b.dataset.uativo}/ativo`, { body: { ativo: b.dataset.val === 'true' } }));
  };
  $('fCfg').onsubmit = ev => { ev.preventDefault(); acao(() => api('/api/config', { method: 'PUT', body: { camara: $('cCamara').value } }), 'Salvo.'); };
  $('btVerif').onclick = async () => {
    try {
      const r = await api('/api/auditoria/verificar'), m = $('audMsg');
      m.hidden = false; m.className = 'msg ' + (r.ok ? 'ok' : 'err');
      m.textContent = r.ok ? `Integridade confirmada: ${r.total} registros sem alteração.` : `Atenção: a trilha foi alterada a partir do registro ${r.quebra_em}.`;
    } catch (e) { toast(e.message); }
  };
  exigirLogin('admin').then(() => carregar().catch(e => toast(e.message)));
}
