{
  const destino = p => ({ admin: '/admin', mesa: '/mesa', vereador: '/vereador' }[p] || '/painel');
  const volta = new URLSearchParams(location.search).get('volta');
  const seguro = v => v && /^\/[a-z]*$/.test(v) ? v : null;
  api('/api/me').then(({ user }) => { if (user) location.href = seguro(volta) || destino(user.papel); }).catch(() => {});
  api('/api/estado').then(e => $('camara').textContent = e.camara).catch(() => {});
  $('fLogin').onsubmit = async ev => {
    ev.preventDefault();
    $('erro').hidden = true;
    try {
      const r = await api('/api/login', { body: { login: $('login').value, senha: $('senha').value } });
      location.href = seguro(volta) || destino(r.papel);
    } catch (e) { $('erro').textContent = e.message; $('erro').hidden = false; }
  };
}
