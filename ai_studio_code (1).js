if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

const DB_NAME = 'iasd_secretaria_db', DB_STORE = 'libros_files';
function openDB() {
  return new Promise((res, rej) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = (e) => { if (!e.target.result.objectStoreNames.contains(DB_STORE)) e.target.result.createObjectStore(DB_STORE); };
    req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error);
  });
}
async function idbPutFile(key, obj) { const db = await openDB(); return new Promise((res, rej) => { const tx = db.transaction(DB_STORE,'readwrite'); tx.objectStore(DB_STORE).put(obj, key); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }); }
async function idbGetFile(key) { const db = await openDB(); return new Promise((res, rej) => { const tx = db.transaction(DB_STORE,'readonly'); const r = tx.objectStore(DB_STORE).get(key); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function idbDeleteFile(key) { const db = await openDB(); return new Promise((res, rej) => { const tx = db.transaction(DB_STORE,'readwrite'); tx.objectStore(DB_STORE).delete(key); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }); }

const LS_CURRENT = 'iasd_acta_actual_v1', LS_HISTORY = 'iasd_actas_historial_v1', LS_TEMPLATE = 'iasd_miembros_base_v1', LS_BOOKS = 'iasd_libros_meta_v1', LS_SYNC_CODE = 'iasd_sync_code_v1';
const DEFAULT_BOOKS = [
  { id: 'book_1', nombre: 'Manual de la Iglesia', desc: 'Normas y procedimientos oficiales IASD', url: '', pdfName: '' },
  { id: 'book_2', nombre: 'Libro de Actas', desc: 'Archivo histórico de juntas administrativas', url: '', pdfName: '' },
  { id: 'book_3', nombre: 'Registro de Feligresía', desc: 'Control de miembros y traslados', url: '', pdfName: '' },
  { id: 'book_4', nombre: 'Libro de Bautismos', desc: 'Actas de bautismos y profesión de fe', url: '', pdfName: '' },
  { id: 'book_5', nombre: 'Registro de Matrimonios', desc: 'Actas de ceremonias matrimoniales', url: '', pdfName: '' },
  { id: 'book_6', nombre: 'Libro de Dedicación de Niños', desc: 'Registro de presentaciones infantiles', url: '', pdfName: '' },
  { id: 'book_7', nombre: 'Reglamentos / Estatutos', desc: 'Estatutos locales y políticas de Asociación', url: '', pdfName: '' }
];

function todayISO() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
function nowTimeHHMM() { const d = new Date(); return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`; }
function createEmptyState() {
  return {
    id: 'acta_' + Date.now(),
    junta: { iniciada: false, iglesia: 'Iglesia Adventista del Séptimo Día', tipo: 'Ordinaria', fecha: todayISO(), horaInicio: '', horaOracion: '', quienOro: '' },
    asistencia: { lista: [], manualCount: null }, agenda: [],
    tesoreria: { saldoAnterior: '', diezmos: '', ofrendas: '', fondosLocales: '', salidas: '', saldoActualManual: '', editarManual: false, observaciones: '' },
    roles: [], minutas: [], cierre: { horaTermino: '', oracionFinal: '', secretario: '', firmaDataUrl: '' }
  };
}

let state = (() => { try { const r = localStorage.getItem(LS_CURRENT); if (r) return { ...createEmptyState(), ...JSON.parse(r) }; } catch(e){} return createEmptyState(); })();
let libros = (() => { try { const r = localStorage.getItem(LS_BOOKS); if (r) { const p = JSON.parse(r); if (Array.isArray(p) && p.length === 7) return p; } } catch(e){} return JSON.parse(JSON.stringify(DEFAULT_BOOKS)); })();
let currentPdfUrl = null, isApplyingRemote = false;

function saveState(opts = {}) {
  try { localStorage.setItem(LS_CURRENT, JSON.stringify(state)); } catch(e){}
  document.getElementById('pill-saved').textContent = `💾 ${new Date().toLocaleTimeString('es-MX', { hour:'2-digit', minute:'2-digit', second:'2-digit' })}`;
  updateTopCounters();
  if (!opts.skipSync && !isApplyingRemote && typeof scheduleP2PBroadcast === 'function') scheduleP2PBroadcast();
}
function saveLibros(opts = {}) {
  try { localStorage.setItem(LS_BOOKS, JSON.stringify(libros)); } catch(e){}
  if (!opts.skipSync && !isApplyingRemote && typeof scheduleP2PBroadcast === 'function') scheduleP2PBroadcast();
}

function escapeHtml(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
function showToast(msg) { const el = document.getElementById('toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(window._t); window._t = setTimeout(() => el.classList.remove('show'), 2800); }
function formatMoney(n) { return '$' + (parseFloat(n) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function formatDateReadable(iso) { if (!iso) return '—'; const [y,m,d] = iso.split('-'); if (!y||!m||!d) return iso; const ms = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre']; return `${parseInt(d,10)} de ${ms[parseInt(m,10)-1]||m} de ${y}`; }
function getDayName(iso) { if (!iso) return ''; const [y,m,d] = iso.split('-').map(Number); return ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'][new Date(y,m-1,d).getDay()] || ''; }

function updateTopCounters() {
  const p = getPresentesCount(), ag = state.agenda.filter(a => !a.tratado).length, min = state.minutas.length;
  document.getElementById('pill-presentes').textContent = `Presentes: ${p}`;
  document.getElementById('badge-asistencia').textContent = p; document.getElementById('mbadge-asistencia').textContent = p;
  document.getElementById('badge-agenda').textContent = ag; document.getElementById('mbadge-agenda').textContent = ag;
  document.getElementById('badge-minutas').textContent = min; document.getElementById('mbadge-minutas').textContent = min;
}

function switchSection(secId) {
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  const t = document.getElementById('sec-' + secId); if (t) t.classList.add('active');
  document.querySelectorAll('.nav-btn[data-sec]').forEach(b => b.classList.toggle('active', b.dataset.sec === secId));
  if (secId === 'cierre') renderActaPreview();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
document.querySelectorAll('.nav-btn[data-sec]').forEach(b => b.addEventListener('click', () => switchSection(b.dataset.sec)));

function renderInicio() {
  document.getElementById('junta-iglesia').value = state.junta.iglesia || '';
  document.getElementById('junta-fecha').value = state.junta.fecha || todayISO();
  document.getElementById('junta-hora-inicio').value = state.junta.horaInicio || '';
  document.getElementById('junta-hora-oracion').value = state.junta.horaOracion || '';
  document.getElementById('junta-quien-oro').value = state.junta.quienOro || '';
  document.getElementById('tipo-ordinaria').classList.toggle('active', state.junta.tipo === 'Ordinaria');
  document.getElementById('tipo-extraordinaria').classList.toggle('active', state.junta.tipo === 'Extraordinaria');
  const btn = document.getElementById('btn-iniciar-junta'), pill = document.getElementById('pill-junta-status');
  if (state.junta.iniciada) { btn.textContent = '✅ Junta en Curso'; btn.className = 'btn btn-gold btn-lg'; pill.textContent = `🟢 ${state.junta.tipo}`; pill.classList.add('active'); }
  else { btn.textContent = '▶️ Iniciar Junta'; btn.className = 'btn btn-success btn-lg'; pill.textContent = '⏳ Sin iniciar'; pill.classList.remove('active'); }
  document.getElementById('topbar-church').textContent = state.junta.iglesia || 'Iglesia Adventista del Séptimo Día';
}
function setTipoJunta(t) { state.junta.tipo = t; renderInicio(); saveState(); }
function iniciarJunta() { state.junta.iniciada = true; if (!state.junta.horaInicio) state.junta.horaInicio = nowTimeHHMM(); if (!state.junta.fecha) state.junta.fecha = todayISO(); renderInicio(); saveState(); showToast('¡Junta iniciada!'); }
function setNowTime(id, prop) { const t = nowTimeHHMM(); document.getElementById(id).value = t; if (prop === 'horaTermino') { state.cierre.horaTermino = t; renderActaPreview(); } else state.junta[prop] = t; saveState(); showToast(`Hora: ${t}`); }
['junta-iglesia','junta-fecha','junta-hora-inicio','junta-hora-oracion','junta-quien-oro'].forEach(id => {
  document.getElementById(id).addEventListener('input', e => {
    const m = { 'junta-iglesia':'iglesia', 'junta-fecha':'fecha', 'junta-hora-inicio':'horaInicio', 'junta-hora-oracion':'horaOracion', 'junta-quien-oro':'quienOro' };
    state.junta[m[id]] = e.target.value;
    if (id === 'junta-iglesia') document.getElementById('topbar-church').textContent = e.target.value || 'Iglesia Adventista del Séptimo Día';
    saveState();
  });
});

function getPresentesCount() { return (state.asistencia.manualCount !== null && state.asistencia.manualCount !== undefined) ? Math.max(0, parseInt(state.asistencia.manualCount, 10) || 0) : state.asistencia.lista.length; }
function toggleCargoLibre() { document.getElementById('wrap-cargo-libre').style.display = document.getElementById('asist-cargo').value === 'OTRO' ? 'flex' : 'none'; }
function addAsistente() {
  const nEl = document.getElementById('asist-nombre'), sel = document.getElementById('asist-cargo').value, lib = document.getElementById('asist-cargo-libre');
  const nombre = nEl.value.trim(), cargo = sel === 'OTRO' ? (lib.value.trim() || 'Miembro') : sel;
  if (!nombre) return showToast('Escribe el nombre');
  state.asistencia.lista.push({ id: 'as_' + Date.now() + Math.random().toString(16).slice(2,6), nombre, cargo });
  nEl.value = ''; lib.value = ''; nEl.focus(); renderAsistencia(); saveState(); showToast('Asistente agregado');
}
function removeAsistente(id) { state.asistencia.lista = state.asistencia.lista.filter(a => a.id !== id); renderAsistencia(); saveState(); }
function adjustPresentes(d) { state.asistencia.manualCount = Math.max(0, getPresentesCount() + d); renderAsistencia(); saveState(); }
document.getElementById('manual-presentes-input').addEventListener('input', e => {
  const v = parseInt(e.target.value, 10); state.asistencia.manualCount = isNaN(v) ? 0 : Math.max(0, v);
  document.getElementById('display-presentes').textContent = getPresentesCount(); document.getElementById('counter-mode-label').textContent = 'Ajuste manual activo'; saveState();
});
function syncPresentesAuto() { state.asistencia.manualCount = null; renderAsistencia(); saveState(); showToast('Contador automático'); }
function guardarPlantillaAsistentes() { if (!state.asistencia.lista.length) return showToast('Agrega miembros primero'); localStorage.setItem(LS_TEMPLATE, JSON.stringify(state.asistencia.lista)); showToast('Lista base guardada'); }
function cargarPlantillaAsistentes() {
  const r = localStorage.getItem(LS_TEMPLATE); if (!r) return showToast('Sin lista base guardada');
  const tpl = JSON.parse(r); state.asistencia.lista = tpl.map((x,i) => ({ id: 'as_'+Date.now()+'_'+i, nombre: x.nombre, cargo: x.cargo }));
  state.asistencia.manualCount = null; renderAsistencia(); saveState(); showToast(`Cargados ${tpl.length} miembros`);
}
function renderAsistencia() {
  const c = getPresentesCount();
  document.getElementById('display-presentes').textContent = c; document.getElementById('manual-presentes-input').value = c;
  document.getElementById('list-count-pill').textContent = `${state.asistencia.lista.length} en lista`;
  document.getElementById('counter-mode-label').textContent = state.asistencia.manualCount === null ? 'Calculado automáticamente' : 'Ajuste manual activo';
  document.getElementById('asistencia-list').innerHTML = state.asistencia.lista.length
    ? state.asistencia.lista.map((a,i) => `<div class="list-row"><div><strong>${i+1}. ${escapeHtml(a.nombre)}</strong><div style="color:var(--muted);font-size:14px;">Cargo: <strong>${escapeHtml(a.cargo)}</strong></div></div><button type="button" class="btn btn-danger btn-sm" onclick="removeAsistente('${a.id}')">🗑️ Quitar</button></div>`).join('')
    : '<div style="color:var(--muted);text-align:center;padding:16px;">Sin asistentes registrados.</div>';
  updateTopCounters(); renderMinutas();
}

function addAgendaItem() {
  const t = document.getElementById('agenda-titulo'), n = document.getElementById('agenda-notas');
  if (!t.value.trim()) return showToast('Escribe el punto');
  state.agenda.push({ id: 'ag_'+Date.now(), titulo: t.value.trim(), notas: n.value.trim(), tratado: false });
  t.value = ''; n.value = ''; renderAgenda(); saveState(); showToast('Punto agregado');
}
function toggleAgendaTratado(id) { const x = state.agenda.find(a => a.id === id); if (x) { x.tratado = !x.tratado; renderAgenda(); saveState(); } }
function removeAgendaItem(id) { state.agenda = state.agenda.filter(a => a.id !== id); renderAgenda(); saveState(); }
function convertirAgendaEnMinuta(id) { const x = state.agenda.find(a => a.id === id); if (!x) return; x.tratado = true; addMinuta({ titulo: x.titulo, descripcion: x.notas || '' }); renderAgenda(); saveState(); switchSection('minutas'); showToast('Convertido en Minuta'); }
function renderAgenda() {
  document.getElementById('agenda-list').innerHTML = state.agenda.length
    ? state.agenda.map((x,i) => `<div class="list-row ${x.tratado?'done':''}"><div style="display:flex;align-items:flex-start;gap:10px;flex:1;min-width:200px;"><input type="checkbox" class="check-big" ${x.tratado?'checked':''} onchange="toggleAgendaTratado('${x.id}')" /><div><strong style="${x.tratado?'text-decoration:line-through;color:var(--success);':''}">${i+1}. ${escapeHtml(x.titulo)}</strong>${x.notas?`<div style="font-size:13px;color:var(--muted);">${escapeHtml(x.notas)}</div>`:''}</div></div><div style="display:flex;gap:8px;"><button type="button" class="btn btn-primary btn-sm" onclick="convertirAgendaEnMinuta('${x.id}')">🗳️ A Minuta</button><button type="button" class="btn btn-danger btn-sm" onclick="removeAgendaItem('${x.id}')">🗑️</button></div></div>`).join('')
    : '<div style="color:var(--muted);text-align:center;padding:16px;">No hay puntos en agenda.</div>';
  updateTopCounters();
}

function calcTesoreria() {
  const ant = parseFloat(state.tesoreria.saldoAnterior)||0, diez = parseFloat(state.tesoreria.diezmos)||0, ofr = parseFloat(state.tesoreria.ofrendas)||0, loc = parseFloat(state.tesoreria.fondosLocales)||0, sal = parseFloat(state.tesoreria.salidas)||0;
  const totalEnt = diez + ofr + loc, calcAct = ant + totalEnt - sal;
  return { ant, diez, ofr, loc, totalEnt, sal, finalAct: state.tesoreria.editarManual ? (parseFloat(state.tesoreria.saldoActualManual)||0) : calcAct };
}
function renderTesoreria() {
  const t = state.tesoreria, c = calcTesoreria();
  document.getElementById('tes-saldo-ant').value = t.saldoAnterior; document.getElementById('tes-diezmos').value = t.diezmos;
  document.getElementById('tes-ofrendas').value = t.ofrendas; document.getElementById('tes-locales').value = t.fondosLocales;
  document.getElementById('tes-salidas').value = t.salidas; document.getElementById('tes-obs').value = t.observaciones;
  document.getElementById('tes-manual-check').checked = !!t.editarManual;
  const act = document.getElementById('tes-saldo-actual'); act.readOnly = !t.editarManual; act.value = t.editarManual ? t.saldoActualManual : c.finalAct.toFixed(2);
  document.getElementById('sum-ant').textContent = formatMoney(c.ant); document.getElementById('sum-ent').textContent = formatMoney(c.totalEnt);
  document.getElementById('sum-sal').textContent = formatMoney(c.sal); document.getElementById('sum-act').textContent = formatMoney(c.finalAct);
}
[['tes-saldo-ant','saldoAnterior'],['tes-diezmos','diezmos'],['tes-ofrendas','ofrendas'],['tes-locales','fondosLocales'],['tes-salidas','salidas'],['tes-saldo-actual','saldoActualManual'],['tes-obs','observaciones']].forEach(([id,p]) => {
  document.getElementById(id).addEventListener('input', e => { state.tesoreria[p] = e.target.value; renderTesoreria(); saveState(); });
});
document.getElementById('tes-manual-check').addEventListener('change', e => { state.tesoreria.editarManual = e.target.checked; if (e.target.checked && !state.tesoreria.saldoActualManual) state.tesoreria.saldoActualManual = calcTesoreria().finalAct.toFixed(2); renderTesoreria(); saveState(); });

function addRolRow() { state.roles.push({ id: 'rol_'+Date.now()+Math.random().toString(16).slice(2,6), fecha: state.junta.fecha||todayISO(), culto: 'Sábado - Culto Divino', predicador: '', anciano: '' }); renderRoles(); saveState(); }
function updateRol(id,p,v) { const r = state.roles.find(x => x.id === id); if (r) { r[p] = v; if (p==='fecha') { const el = document.getElementById('rolday_'+id); if (el) el.textContent = getDayName(v); } saveState(); } }
function removeRol(id) { state.roles = state.roles.filter(r => r.id !== id); renderRoles(); saveState(); }
function renderRoles() {
  document.getElementById('roles-tbody').innerHTML = state.roles.length
    ? state.roles.map(r => `<tr><td><input type="date" value="${escapeHtml(r.fecha)}" onchange="updateRol('${r.id}','fecha',this.value)" /><small id="rolday_${r.id}" style="color:var(--muted);font-weight:700;">${escapeHtml(getDayName(r.fecha))}</small></td><td><input type="text" list="cultos-sugeridos" value="${escapeHtml(r.culto)}" oninput="updateRol('${r.id}','culto',this.value)" /></td><td><input type="text" value="${escapeHtml(r.predicador)}" placeholder="Predicador" oninput="updateRol('${r.id}','predicador',this.value)" /></td><td><input type="text" value="${escapeHtml(r.anciano)}" placeholder="Anciano" oninput="updateRol('${r.id}','anciano',this.value)" /></td><td><button type="button" class="btn btn-danger btn-sm" onclick="removeRol('${r.id}')">🗑️</button></td></tr>`).join('')
    : '<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:16px;">Sin fechas asignadas.</td></tr>';
}

function getMesAnioFromJunta() { const p = (state.junta.fecha||todayISO()).split('-'); return p.length>=2 ? `${p[1].padStart(2,'0')}-${p[0]}` : `12-${new Date().getFullYear()}`; }
function getNextMinutaCode() { let m = 0; state.minutas.forEach(x => { const p = parseInt((x.codigo||'').split('/')[0],10); if (!isNaN(p) && p > m) m = p; }); return `${String(m+1).padStart(3,'0')}/${getMesAnioFromJunta()}`; }
function addMinuta(pre = {}) { state.minutas.push({ id: 'min_'+Date.now()+Math.random().toString(16).slice(2,6), codigo: getNextMinutaCode(), titulo: pre.titulo||'', descripcion: pre.descripcion||'', favor: 0, contra: 0, abstenciones: 0 }); renderMinutas(); saveState(); }
function updateMinuta(id,p,v) { const m = state.minutas.find(x => x.id === id); if (!m) return; m[p] = (p==='favor'||p==='contra'||p==='abstenciones') ? Math.max(0, parseInt(v,10)||0) : v; saveState(); }
function adjustVote(id,p,d) { const m = state.minutas.find(x => x.id === id); if (!m) return; m[p] = Math.max(0, (parseInt(m[p],10)||0)+d); renderMinutas(); saveState(); }
function votarUnanimidad(id) { const m = state.minutas.find(x => x.id === id); if (!m) return; m.favor = getPresentesCount(); m.contra = 0; m.abstenciones = 0; renderMinutas(); saveState(); showToast(`Unanimidad (${m.favor})`); }
function removeMinuta(id) { if (!confirm('¿Eliminar minuta?')) return; state.minutas = state.minutas.filter(m => m.id !== id); renderMinutas(); saveState(); }
function syncMinutasMesAnio() { const s = getMesAnioFromJunta(); state.minutas.forEach((m,i) => { m.codigo = `${(m.codigo||'').split('/')[0]||String(i+1).padStart(3,'0')}/${s}`; }); renderMinutas(); saveState(); showToast(`Actualizado a /${s}`); }
function renderMinutas() {
  const pres = getPresentesCount();
  document.getElementById('minutas-list').innerHTML = state.minutas.length
    ? state.minutas.map(m => `<div class="minuta-card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;"><div style="display:flex;align-items:center;gap:8px;"><span class="minuta-code-badge">VOTO</span><input type="text" value="${escapeHtml(m.codigo)}" style="width:160px;font-weight:800;color:var(--navy);" oninput="updateMinuta('${m.id}','codigo',this.value)" /></div><button type="button" class="btn btn-danger btn-sm" onclick="removeMinuta('${m.id}')">🗑️ Eliminar</button></div><div class="field"><label>Título</label><input type="text" value="${escapeHtml(m.titulo)}" placeholder="Título..." oninput="updateMinuta('${m.id}','titulo',this.value)" /></div><div class="field"><label>Descripción / Acuerdo</label><textarea placeholder="Se acuerda..." oninput="updateMinuta('${m.id}','descripcion',this.value)">${escapeHtml(m.descripcion)}</textarea></div><div class="vote-box"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;"><div><strong>Votación</strong> <span class="pill pill-presentes">Presentes: ${pres}</span></div><button type="button" class="btn btn-success btn-sm" onclick="votarUnanimidad('${m.id}')">✅ Unanimidad (${pres})</button></div><div class="vote-grid"><div class="vote-control"><label style="color:var(--success);">👍 A Favor</label><div class="mini-step"><button type="button" onclick="adjustVote('${m.id}','favor',-1)">−</button><input type="number" min="0" value="${m.favor}" oninput="updateMinuta('${m.id}','favor',this.value)" /><button type="button" onclick="adjustVote('${m.id}','favor',1)">+</button></div></div><div class="vote-control"><label style="color:var(--danger);">👎 En Contra</label><div class="mini-step"><button type="button" onclick="adjustVote('${m.id}','contra',-1)">−</button><input type="number" min="0" value="${m.contra}" oninput="updateMinuta('${m.id}','contra',this.value)" /><button type="button" onclick="adjustVote('${m.id}','contra',1)">+</button></div></div><div class="vote-control"><label style="color:var(--warning);">✋ Abstenc.</label><div class="mini-step"><button type="button" onclick="adjustVote('${m.id}','abstenciones',-1)">−</button><input type="number" min="0" value="${m.abstenciones}" oninput="updateMinuta('${m.id}','abstenciones',this.value)" /><button type="button" onclick="adjustVote('${m.id}','abstenciones',1)">+</button></div></div></div></div></div>`).join('')
    : `<div class="card" style="text-align:center;color:var(--muted);padding:24px;">Sin minutas todavía.<br><br><button type="button" class="btn btn-primary" onclick="addMinuta()">➕ Crear primera minuta (${getNextMinutaCode()})</button></div>`;
  updateTopCounters();
}

function renderLibros() {
  const q = (document.getElementById('libros-search').value || '').trim().toLowerCase();
  const fil = libros.filter(b => b.nombre.toLowerCase().includes(q) || (b.desc||'').toLowerCase().includes(q) || (b.pdfName||'').toLowerCase().includes(q));
  document.getElementById('libros-grid').innerHTML = fil.length
    ? fil.map(b => `<div class="book-card"><div><div style="display:flex;justify-content:space-between;gap:8px;"><h3 style="margin:0;font-size:17px;color:var(--navy);">📘 ${escapeHtml(b.nombre)}</h3><span style="font-size:12px;font-weight:700;color:var(--gold);">#${libros.indexOf(b)+1}</span></div><p style="margin:6px 0;font-size:13.5px;color:var(--muted);">${escapeHtml(b.desc||'')}</p><div class="book-meta">${b.pdfName?`<div>📄 PDF: <strong>${escapeHtml(b.pdfName)}</strong></div>`:'<div>📄 Sin PDF</div>'}${b.url?'<div>🔗 Enlace listo</div>':''}</div></div><div style="display:flex;gap:8px;flex-wrap:wrap;">${b.pdfName?`<button type="button" class="btn btn-primary btn-sm" style="flex:1;" onclick="abrirPdfLibro('${b.id}')">📖 Abrir PDF</button>`:''}${b.url?`<a href="${escapeHtml(b.url)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm" style="flex:1;text-decoration:none;">🔗 Enlace</a>`:''}<button type="button" class="btn btn-gold btn-sm" onclick="openEditarLibro('${b.id}')">✏️ Editar / Subir</button></div></div>`).join('')
    : '<div class="card" style="grid-column:1/-1;text-align:center;color:var(--muted);">No se encontraron libros.</div>';
}
function openEditarLibro(id) {
  const b = libros.find(x => x.id === id); if (!b) return;
  document.getElementById('edit-libro-id').value = b.id; document.getElementById('edit-libro-nombre').value = b.nombre;
  document.getElementById('edit-libro-desc').value = b.desc||''; document.getElementById('edit-libro-url').value = b.url||'';
  document.getElementById('edit-libro-pdf').value = ''; document.getElementById('edit-libro-pdf-info').textContent = b.pdfName ? `Actual: ${b.pdfName}` : 'Sin PDF.';
  document.getElementById('modal-libro').classList.add('open');
}
async function guardarEdicionLibro() {
  const id = document.getElementById('edit-libro-id').value, b = libros.find(x => x.id === id); if (!b) return;
  b.nombre = document.getElementById('edit-libro-nombre').value.trim() || b.nombre;
  b.desc = document.getElementById('edit-libro-desc').value.trim(); b.url = document.getElementById('edit-libro-url').value.trim();
  const fi = document.getElementById('edit-libro-pdf');
  if (fi.files && fi.files[0]) { const f = fi.files[0]; await idbPutFile(b.id, { blob: f, name: f.name, type: f.type||'application/pdf' }); b.pdfName = f.name; if (typeof enviarPdfPorConexiones === 'function') enviarPdfPorConexiones(b.id, f.name, f); }
  saveLibros(); renderLibros(); closeModal('modal-libro'); showToast('Libro guardado');
}
async function eliminarPdfLibro() { const id = document.getElementById('edit-libro-id').value, b = libros.find(x => x.id === id); if (!b) return; await idbDeleteFile(b.id); b.pdfName = ''; saveLibros(); renderLibros(); document.getElementById('edit-libro-pdf-info').textContent = 'PDF eliminado.'; showToast('PDF quitado'); }
async function abrirPdfLibro(id) {
  const b = libros.find(x => x.id === id), rec = await idbGetFile(id);
  if (!rec || !rec.blob) return showToast('No hay PDF guardado en este equipo.');
  if (currentPdfUrl) URL.revokeObjectURL(currentPdfUrl); currentPdfUrl = URL.createObjectURL(rec.blob);
  document.getElementById('visor-pdf-title').textContent = `${b?b.nombre:'PDF'} — ${rec.name}`;
  document.getElementById('visor-pdf-frame').src = currentPdfUrl;
  const dl = document.getElementById('visor-pdf-download'); dl.href = currentPdfUrl; dl.download = rec.name || 'documento.pdf';
  document.getElementById('modal-visor-pdf').classList.add('open');
}
function cerrarVisorPdf() { document.getElementById('visor-pdf-frame').src = 'about:blank'; if (currentPdfUrl) { URL.revokeObjectURL(currentPdfUrl); currentPdfUrl = null; } closeModal('modal-visor-pdf'); }
function closeModal(id) { document.getElementById(id).classList.remove('open'); }

const sigCanvas = document.getElementById('sig-canvas'), sigCtx = sigCanvas.getContext('2d'); let isDrawing = false;
function initSignatureFromState() { sigCtx.clearRect(0,0,sigCanvas.width,sigCanvas.height); if (state.cierre.firmaDataUrl) { const img = new Image(); img.onload = () => sigCtx.drawImage(img,0,0); img.src = state.cierre.firmaDataUrl; } }
function getPt(e) { const r = sigCanvas.getBoundingClientRect(), cx = e.touches?e.touches[0].clientX:e.clientX, cy = e.touches?e.touches[0].clientY:e.clientY; return { x:(cx-r.left)*(sigCanvas.width/r.width), y:(cy-r.top)*(sigCanvas.height/r.height) }; }
function startDraw(e) { isDrawing = true; const p = getPt(e); sigCtx.beginPath(); sigCtx.moveTo(p.x,p.y); sigCtx.lineWidth = 2.5; sigCtx.lineCap = 'round'; sigCtx.strokeStyle = '#13294B'; }
function moveDraw(e) { if (!isDrawing) return; if (e.cancelable) e.preventDefault(); const p = getPt(e); sigCtx.lineTo(p.x,p.y); sigCtx.stroke(); }
function endDraw() { if (!isDrawing) return; isDrawing = false; state.cierre.firmaDataUrl = sigCanvas.toDataURL('image/png'); saveState(); renderActaPreview(); }
sigCanvas.addEventListener('mousedown', startDraw); sigCanvas.addEventListener('mousemove', moveDraw); window.addEventListener('mouseup', endDraw);
sigCanvas.addEventListener('touchstart', startDraw, { passive:true }); sigCanvas.addEventListener('touchmove', moveDraw, { passive:false }); sigCanvas.addEventListener('touchend', endDraw);
function clearSignature() { sigCtx.clearRect(0,0,sigCanvas.width,sigCanvas.height); state.cierre.firmaDataUrl = ''; saveState(); renderActaPreview(); }
[['cierre-hora','horaTermino'],['cierre-oracion','oracionFinal'],['cierre-secretario','secretario']].forEach(([id,p]) => document.getElementById(id).addEventListener('input', e => { state.cierre[p] = e.target.value; saveState(); renderActaPreview(); }));
function renderCierreInputs() { document.getElementById('cierre-hora').value = state.cierre.horaTermino||''; document.getElementById('cierre-oracion').value = state.cierre.oracionFinal||''; document.getElementById('cierre-secretario').value = state.cierre.secretario||''; }

function buildActaHTML() {
  const j = state.junta, c = calcTesoreria(), pres = getPresentesCount();
  const asR = state.asistencia.lista.length ? state.asistencia.lista.map((a,i) => `<tr><td>${i+1}</td><td>${escapeHtml(a.nombre)}</td><td>${escapeHtml(a.cargo)}</td></tr>`).join('') : '<tr><td colspan="3">Sin asistentes en lista.</td></tr>';
  const roR = state.roles.length ? state.roles.map(r => `<tr><td>${escapeHtml(r.fecha)} (${escapeHtml(getDayName(r.fecha))})</td><td>${escapeHtml(r.culto)}</td><td>${escapeHtml(r.predicador)}</td><td>${escapeHtml(r.anciano)}</td></tr>`).join('') : '<tr><td colspan="4">Sin roles.</td></tr>';
  const miH = state.minutas.length ? state.minutas.map(m => `<div class="print-minuta" style="border:1px solid #D9E1EC;border-left:4px solid #13294B;padding:10px;margin-bottom:8px;border-radius:6px;"><div style="font-weight:bold;color:#13294B;">Minuta / Voto ${escapeHtml(m.codigo)} — ${escapeHtml(m.titulo||'Sin título')}</div><div style="white-space:pre-wrap;margin:5px 0;">${escapeHtml(m.descripcion||'')}</div><div style="font-size:0.9em;"><strong>Votación</strong> (Presentes: ${pres}): A favor: <strong>${m.favor}</strong> | En contra: <strong>${m.contra}</strong> | Abstenciones: <strong>${m.abstenciones}</strong></div></div>`).join('') : '<p>Sin minutas.</p>';
  return `<div style="text-align:center;margin-bottom:14px;"><h1 style="margin:0;font-size:20px;color:#13294B;">${escapeHtml(j.iglesia)}</h1><div style="font-weight:bold;">ACTA DE JUNTA DIRECTIVA (${escapeHtml(j.tipo.toUpperCase())})</div><div style="color:#444;">Fecha: ${escapeHtml(formatDateReadable(j.fecha))}</div></div><h3>1. Apertura</h3><p><strong>Inicio junta:</strong> ${escapeHtml(j.horaInicio||'—')} | <strong>Oración:</strong> ${escapeHtml(j.horaOracion||'—')} | <strong>Oró:</strong> ${escapeHtml(j.quienOro||'—')}</p><h3>2. Asistencia (Presentes: ${pres})</h3><table><thead><tr><th>#</th><th>Nombre</th><th>Cargo</th></tr></thead><tbody>${asR}</tbody></table><h3>3. Tesorería</h3><p><strong>Saldo Ant:</strong> ${formatMoney(c.ant)} | <strong>Diezmos:</strong> ${formatMoney(c.diez)} | <strong>Ofrendas:</strong> ${formatMoney(c.ofr)} | <strong>Locales:</strong> ${formatMoney(c.loc)}<br><strong>Total Entradas:</strong> ${formatMoney(c.totalEnt)} | <strong>Salidas:</strong> ${formatMoney(c.sal)} | <strong>Saldo Actual:</strong> <u>${formatMoney(c.finalAct)}</u></p>${state.tesoreria.observaciones?`<p><strong>Obs:</strong> ${escapeHtml(state.tesoreria.observaciones)}</p>`:''}<h3>4. Rol de Predicadores</h3><table><thead><tr><th>Fecha</th><th>Culto</th><th>Predicador</th><th>Anciano</th></tr></thead><tbody>${roR}</tbody></table><h3>5. Minutas y Votos</h3>${miH}<h3>6. Término y Cierre</h3><p><strong>Término:</strong> ${escapeHtml(state.cierre.horaTermino||'—')} | <strong>Oración final:</strong> ${escapeHtml(state.cierre.oracionFinal||'—')}</p><div style="margin-top:20px;text-align:center;">${state.cierre.firmaDataUrl?`<img src="${state.cierre.firmaDataUrl}" class="print-sig-img" style="max-height:70px;" />`:'<div style="height:36px;"></div>'}<div style="border-top:1px solid #333;width:240px;margin:4px auto 0;padding-top:4px;"><strong>${escapeHtml(state.cierre.secretario||'Secretario/a')}</strong><br><small>Secretario/a</small></div></div>`;
}
function renderActaPreview() { const h = buildActaHTML(); document.getElementById('acta-preview-box').innerHTML = h; document.getElementById('printable-acta').innerHTML = h; }
function imprimirActaPDF() { renderActaPreview(); window.print(); }
async function copiarActaTexto() {
  const j = state.junta, c = calcTesoreria(), pres = getPresentesCount();
  let t = `${j.iglesia.toUpperCase()}\nACTA (${j.tipo.toUpperCase()}) - ${formatDateReadable(j.fecha)}\n\n1. APERTURA: Inicio ${j.horaInicio||'—'} | Oración ${j.horaOracion||'—'} | Oró: ${j.quienOro||'—'}\n\n2. ASISTENCIA (Presentes: ${pres})\n`;
  t += (state.asistencia.lista.length ? state.asistencia.lista.map((a,i)=>`${i+1}. ${a.nombre} (${a.cargo})`).join('\n') : '(Sin lista)') + '\n\n';
  t += `3. TESORERÍA: Ant ${formatMoney(c.ant)} | Entradas ${formatMoney(c.totalEnt)} | Salidas ${formatMoney(c.sal)} | Actual ${formatMoney(c.finalAct)}\n${state.tesoreria.observaciones?'Obs: '+state.tesoreria.observaciones+'\n':''}\n`;
  t += `4. ROLES:\n${state.roles.length?state.roles.map(r=>`• ${r.fecha} | ${r.culto} | ${r.predicador||'—'} | Anc: ${r.anciano||'—'}`).join('\n'):'(Sin roles)'}\n\n`;
  t += `5. MINUTAS:\n${state.minutas.length?state.minutas.map(m=>`VOTO ${m.codigo}: ${m.titulo}\n${m.descripcion}\n(Presentes ${pres}: Favor ${m.favor}, Contra ${m.contra}, Abst ${m.abstenciones})`).join('\n---\n'):'(Sin minutas)'}\n\n`;
  t += `6. CIERRE: Término ${state.cierre.horaTermino||'—'} | Oró: ${state.cierre.oracionFinal||'—'} | Sec: ${state.cierre.secretario||'—'}`;
  try { await navigator.clipboard.writeText(t); } catch(e) { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
  showToast('¡Acta copiada!');
}
function getHistorial() { try { return JSON.parse(localStorage.getItem(LS_HISTORY) || '[]'); } catch(e) { return []; } }
function archivarYNuevaJunta() {
  if (!confirm('¿Guardar esta acta en historial y empezar una nueva?')) return;
  const h = getHistorial(), i = h.findIndex(x => x.id === state.id);
  if (i >= 0) h[i] = state; else h.unshift(state);
  localStorage.setItem(LS_HISTORY, JSON.stringify(h));
  const ig = state.junta.iglesia, sec = state.cierre.secretario;
  state = createEmptyState(); state.junta.iglesia = ig; state.cierre.secretario = sec;
  renderAll(); saveState(); switchSection('inicio'); showToast('Acta archivada');
}
function openHistorialModal() {
  const h = getHistorial();
  document.getElementById('historial-list').innerHTML = h.length
    ? h.map(x => `<div class="list-row"><div><strong>${escapeHtml(x.junta.iglesia)}</strong><div style="font-size:13px;color:var(--muted);">${escapeHtml(formatDateReadable(x.junta.fecha))} • ${x.minutas.length} minutas</div></div><div style="display:flex;gap:8px;"><button type="button" class="btn btn-primary btn-sm" onclick="cargarDesdeHistorial('${x.id}')">📂 Abrir</button><button type="button" class="btn btn-danger btn-sm" onclick="borrarDeHistorial('${x.id}')">🗑️</button></div></div>`).join('')
    : '<div style="text-align:center;color:var(--muted);padding:18px;">Sin actas archivadas.</div>';
  document.getElementById('modal-historial').classList.add('open');
}
function cargarDesdeHistorial(id) { const x = getHistorial().find(h => h.id === id); if (!x) return; state = { ...createEmptyState(), ...x }; renderAll(); saveState(); closeModal('modal-historial'); showToast('Acta cargada'); }
function borrarDeHistorial(id) { if (!confirm('¿Borrar?')) return; localStorage.setItem(LS_HISTORY, JSON.stringify(getHistorial().filter(h => h.id !== id))); openHistorialModal(); }

function renderAll() { renderInicio(); renderAsistencia(); renderAgenda(); renderTesoreria(); renderRoles(); renderMinutas(); renderLibros(); renderCierreInputs(); initSignatureFromState(); renderActaPreview(); updateTopCounters(); }
renderAll();