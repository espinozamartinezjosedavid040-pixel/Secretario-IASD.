function blobToDataURL(blob) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); }); }
function dataURLToBlob(url) {
  const a = url.split(','), mime = (a[0].match(/:(.*?);/) || [])[1] || 'application/pdf', b = atob(a[1]);
  let n = b.length; const u = new Uint8Array(n); while (n--) u[n] = b.charCodeAt(n);
  return new Blob([u], { type: mime });
}

let peer = null, connections = [], syncTimer = null;
function openSyncModal() {
  const sc = localStorage.getItem(LS_SYNC_CODE) || '';
  if (sc) { document.getElementById('host-code-display').textContent = sc; document.getElementById('join-code-input').value = sc; }
  document.getElementById('modal-sync').classList.add('open');
}
function updateSyncPill(ok, lbl) {
  const p = document.getElementById('pill-sync'), m = document.getElementById('sync-status-msg');
  p.textContent = ok ? (lbl || '🟢 Vinculado') : '🔄 Vincular Cel/Tablet';
  p.classList.toggle('online', !!ok);
  if (m && lbl) m.textContent = 'Estado: ' + lbl;
}
function registerConnection(conn) {
  connections.push(conn); updateSyncPill(true, `🟢 Conectado (${connections.length})`);
  conn.on('data', async pkt => {
    if (!pkt || !pkt.type) return;
    if (pkt.type === 'REQUEST_SYNC') conn.send({ type:'FULL_SYNC', state, libros, historial: getHistorial(), plantilla: localStorage.getItem(LS_TEMPLATE)||null });
    else if (pkt.type === 'FULL_SYNC' || pkt.type === 'STATE_UPDATE') {
      isApplyingRemote = true;
      if (pkt.state) state = { ...createEmptyState(), ...pkt.state };
      if (pkt.libros) { libros = pkt.libros; saveLibros({ skipSync:true }); }
      if (pkt.historial) localStorage.setItem(LS_HISTORY, JSON.stringify(pkt.historial));
      if (pkt.plantilla) localStorage.setItem(LS_TEMPLATE, pkt.plantilla);
      saveState({ skipSync:true }); renderAll(); isApplyingRemote = false; showToast('🔄 Sincronizado');
    } else if (pkt.type === 'PDF_SYNC') {
      const blob = dataURLToBlob(pkt.dataUrl);
      await idbPutFile(pkt.bookId, { blob, name: pkt.name, type: blob.type });
      const b = libros.find(x => x.id === pkt.bookId); if (b) { b.pdfName = pkt.name; saveLibros({ skipSync:true }); renderLibros(); }
      showToast(`📘 PDF recibido: ${pkt.name}`);
    }
  });
  conn.on('close', () => { connections = connections.filter(c => c !== conn); updateSyncPill(connections.length > 0, connections.length ? `🟢 Conectado (${connections.length})` : 'Desconectado'); });
}
function iniciarModoHost() {
  if (typeof Peer === 'undefined') return showToast('Sin internet para vínculo en vivo. Usa Opción 2 (Paquete).');
  const code = localStorage.getItem(LS_SYNC_CODE) || String(Math.floor(100000 + Math.random()*900000));
  localStorage.setItem(LS_SYNC_CODE, code); document.getElementById('host-code-display').textContent = code;
  if (peer) peer.destroy(); connections = []; updateSyncPill(false, `Activando ${code}...`);
  peer = new Peer('iasd-sec-' + code);
  peer.on('open', () => { updateSyncPill(true, `🟢 Código activo: ${code}`); showToast(`Código ${code} listo`); });
  peer.on('connection', conn => conn.on('open', () => { registerConnection(conn); conn.send({ type:'FULL_SYNC', state, libros, historial: getHistorial(), plantilla: localStorage.getItem(LS_TEMPLATE)||null }); showToast('📱 ¡Celular conectado!'); }));
  peer.on('error', e => updateSyncPill(false, 'Error: ' + (e.type||'reintenta')));
}
function conectarComoCelular(autoCode) {
  if (typeof Peer === 'undefined') return showToast('Sin internet para vínculo en vivo. Usa Opción 2.');
  const code = (autoCode || document.getElementById('join-code-input').value || '').trim().toUpperCase();
  if (!code) return showToast('Escribe el código');
  localStorage.setItem(LS_SYNC_CODE, code); if (peer) peer.destroy(); connections = []; updateSyncPill(false, `Conectando a ${code}...`);
  peer = new Peer();
  peer.on('open', () => { const conn = peer.connect('iasd-sec-' + code, { reliable:true }); conn.on('open', () => { registerConnection(conn); conn.send({ type:'REQUEST_SYNC' }); showToast('🔗 ¡Vinculado!'); }); });
  peer.on('error', e => updateSyncPill(false, 'Error: ' + (e.type||'sin conexión')));
}
function scheduleP2PBroadcast() { if (!connections.length) return; clearTimeout(syncTimer); syncTimer = setTimeout(() => connections.forEach(c => { if (c.open) c.send({ type:'STATE_UPDATE', state, libros }); }), 300); }
async function enviarPdfPorConexiones(bookId, name, blob) { if (!connections.length) return; const dataUrl = await blobToDataURL(blob); connections.forEach(c => { if (c.open) c.send({ type:'PDF_SYNC', bookId, name, dataUrl }); }); }
async function enviarTodosLosPdfsP2P() { if (!connections.length) return showToast('Conecta el celular primero'); let n=0; for (const b of libros) { const r = await idbGetFile(b.id); if (r&&r.blob) { await enviarPdfPorConexiones(b.id, r.name, r.blob); n++; } } showToast(n?`📚 ${n} PDF(s) enviados`:'No hay PDFs cargados'); }
async function compartirEnlaceVinculo() {
  const code = localStorage.getItem(LS_SYNC_CODE) || document.getElementById('host-code-display').textContent;
  if (!code || code === '------') return showToast('Activa el código primero');
  const url = `${location.origin}${location.pathname}?vincular=${encodeURIComponent(code)}`;
  if (navigator.share) { try { await navigator.share({ title:'Vincular Secretaría IASD', text:`Código ${code}:`, url }); return; } catch(e){} }
  try { await navigator.clipboard.writeText(url); showToast('Enlace copiado'); } catch(e) { showToast(`Código: ${code}`); }
}
async function exportarPaqueteCompleto() {
  showToast('Empaquetando...'); const pdfs = {};
  for (const b of libros) { const r = await idbGetFile(b.id); if (r&&r.blob) pdfs[b.id] = { name: r.name, dataUrl: await blobToDataURL(r.blob) }; }
  const file = new File([JSON.stringify({ app:'secretaria-iasd-v1', state, libros, historial: getHistorial(), plantilla: localStorage.getItem(LS_TEMPLATE)||null, pdfs })], `respaldo-iasd-${state.junta.fecha||todayISO()}.json`, { type:'application/json' });
  if (navigator.canShare && navigator.canShare({ files:[file] })) { try { await navigator.share({ title:'Respaldo IASD', files:[file] }); return; } catch(e){} }
  const u = URL.createObjectURL(file), a = document.createElement('a'); a.href = u; a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); showToast('Paquete descargado');
}
async function importarPaqueteCompleto(e) {
  const f = e.target.files && e.target.files[0]; if (!f) return;
  try {
    const pkg = JSON.parse(await f.text()); if (pkg.app !== 'secretaria-iasd-v1') return showToast('Archivo no válido');
    isApplyingRemote = true;
    if (pkg.state) state = { ...createEmptyState(), ...pkg.state };
    if (pkg.libros) { libros = pkg.libros; saveLibros({ skipSync:true }); }
    if (pkg.historial) localStorage.setItem(LS_HISTORY, JSON.stringify(pkg.historial));
    if (pkg.plantilla) localStorage.setItem(LS_TEMPLATE, pkg.plantilla);
    if (pkg.pdfs) { for (const [id, info] of Object.entries(pkg.pdfs)) { const b = dataURLToBlob(info.dataUrl); await idbPutFile(id, { blob: b, name: info.name, type: b.type }); } }
    saveState({ skipSync:true }); renderAll(); isApplyingRemote = false; closeModal('modal-sync'); showToast('¡Todo cargado!');
  } catch(err) { showToast('Error al leer archivo'); }
  e.target.value = '';
}
window.addEventListener('load', () => {
  const code = new URLSearchParams(location.search).get('vincular');
  if (code) { document.getElementById('join-code-input').value = code; openSyncModal(); setTimeout(() => conectarComoCelular(code), 800); }
});