/* ==========================================================================
 *  Ventas y Pedidos · Conteo de inventario (todos los usuarios)
 *  - Productos: la foto que toma el script al empezar el conteo (la lista de
 *    PRODUCTOS_API con el saldo de INVENTARIO_API; sin saldo = 0).
 *  - Cada persona escribe SU cantidad de cada producto; el total es la suma
 *    de todas las personas y se muestra quién contó cuánto.
 *  - Celular: lista rápida con − / + (opción B). PC: planilla con teclado
 *    (Enter guarda y baja, flechas para moverse).
 *  - Lo escrito se guarda en el teléfono y se envía solo; sin señal queda
 *    pendiente y se envía cuando vuelva.
 *  - Empezar y cerrar un conteo: administradores. Al cerrar, el reporte de
 *    diferencias queda en la pestaña "Inventario · Diferencias".
 * ========================================================================== */

S.inv = {
  estado: null, cargando: false, error: '',
  form: { nombre: '', cats: {} }, creando: false,
  id: '', datos: null, cargandoConteo: false,
  cat: '', filtro: 'sin', buscar: '', limite: 40,
  abierto: '', borrador: '',
  pend: {}, enviando: false, errorEnvio: '',
  cerrando: false, resultado: null,
};

const INV_PAGINA_CEL = 40, INV_PAGINA_PC = 150;
const ICI = {
  caja: (t) => I('<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5"/><path d="M12 12v9"/>', t || 30, 2.1),
  check: (t) => I('<path d="M5 12.5l4.5 4.5L19 7"/>', t || 20, 2.8),
};
const normI = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const fmtI = (n) => (n === null || n === undefined || n === '' ? '' : Number(n).toLocaleString('es-CO', { maximumFractionDigits: 3 }));
const fmtDif = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmtI(Math.abs(n));
const redI = (n) => Math.round(n * 1000) / 1000;
/** "1.0011306E7" (número largo que la hoja mostró en notación científica) → "10011306". */
const refLimpia = (r) => { const t = String(r || '').trim(); return /^\d+(\.\d+)?E\+?\d+$/i.test(t) && isFinite(Number(t)) ? Number(t).toFixed(0) : t; };
/** "2,5" → 2.5 · "" → null · inválido → NaN */
function leerCant(t) {
  const s = String(t === null || t === undefined ? '' : t).trim().replace(/\s/g, '');
  if (!s) return null;
  const n = Number(s.replace(',', '.'));
  return isFinite(n) && n >= 0 && n <= 1000000 ? redI(n) : NaN;
}

/* ------------------------------------------------------------- Datos */

/** Productos del conteo como objetos (se arma una vez por cada carga). */
function invProductos() {
  const D = S.inv.datos;
  if (!D) return [];
  if (!D._prods) D._prods = D.productos.map((p) => ({ codigo: p[0], nombre: p[1], cat: p[2], ref: refLimpia(p[3]), unidad: p[4], saldo: Number(p[5]) || 0, valor: p[6] }));
  return D._prods;
}
const yoInv = () => (S.inv.datos && S.inv.datos.yo) || (yo() && yo().nombre) || '';

/** Lo contado de un producto: { mio, otros: [[nombre, cant]], total, contado }. */
function invInfo(codigo) {
  const D = S.inv.datos, I0 = S.inv;
  const lista = (D && D.totales[codigo]) || [];
  const quien = yoInv();
  const otros = lista.filter((x) => x[0] !== quien);
  const srv = lista.find((x) => x[0] === quien);
  const mio = Object.prototype.hasOwnProperty.call(I0.pend, codigo) ? I0.pend[codigo] : (srv ? srv[1] : null);
  const contado = otros.length > 0 || mio !== null;
  const total = redI(otros.reduce((s, x) => s + x[1], 0) + (mio || 0));
  return { mio, otros, total, contado };
}

function invResumen(prods) {
  let contados = 0;
  prods.forEach((p) => { if (invInfo(p.codigo).contado) contados++; });
  return { contados, total: prods.length };
}

function invCats() {
  const D = S.inv.datos;
  if (!D) return [];
  const orden = D.conteo.categorias.length ? D.conteo.categorias : [...new Set(invProductos().map((p) => p.cat))];
  return orden.map((nombre) => {
    const prods = invProductos().filter((p) => p.cat === nombre);
    return Object.assign({ nombre }, invResumen(prods));
  });
}

/** Productos de la categoría elegida, con el buscador y el filtro. */
function invFiltrados() {
  const I0 = S.inv;
  const cats = invCats();
  const cat = cats.some((c) => c.nombre === I0.cat) ? I0.cat : (cats[0] ? cats[0].nombre : '');
  const q = normI(I0.buscar.trim());
  const palabras = q.split(/\s+/).filter(String);
  return invProductos().filter((p) => {
    if (palabras.length) {
      const t = normI(p.codigo + ' ' + p.nombre + ' ' + p.ref);
      if (!palabras.every((w) => t.includes(w))) return false;
    } else if (p.cat !== cat) return false;
    const inf = invInfo(p.codigo);
    if (I0.filtro === 'sin') return !inf.contado || p.codigo === I0.abierto;
    if (I0.filtro === 'contados') return inf.contado;
    if (I0.filtro === 'dif') return inf.contado && redI(inf.total - p.saldo) !== 0;
    if (I0.filtro === 'cero') return p.saldo === 0;
    return true;
  });
}

function guardarPendInv() {
  Almacen.guardar('invPend', { id: S.inv.id, quien: yoInv(), pend: S.inv.pend }).catch(() => {});
}
const nPend = () => Object.keys(S.inv.pend).length;

/* ------------------------------------------------------------- Red */

async function cargarInvEstado() {
  const I0 = S.inv;
  if (I0.cargando) return;
  if (!navigator.onLine) { I0.error = I0.estado ? '' : 'Sin señal: se necesita conexión para ver los conteos.'; render(); return; }
  I0.cargando = true; I0.error = ''; render();
  try {
    I0.estado = await api('invEstado', {});
  } catch (e) {
    if (e.codigo === 'NO_AUTORIZADO') S.sesionVencida = true;
    I0.error = e.codigo === 'RED' ? 'No se pudo conectar. Revisa la señal e intenta de nuevo.' : e.message;
  } finally {
    I0.cargando = false;
    if (vista() === 'inventario') render();
  }
}

async function abrirConteoInv(id) {
  const I0 = S.inv;
  if (I0.id !== id) {
    I0.id = id; I0.datos = null; I0.cat = ''; I0.filtro = 'sin'; I0.buscar = ''; I0.abierto = ''; I0.borrador = '';
    I0.pend = {}; I0.errorEnvio = '';
  }
  I0.limite = esPC() ? INV_PAGINA_PC : INV_PAGINA_CEL;
  ir('invConteo');
  // Lo que quedó sin enviar en este teléfono
  try {
    const g = await Almacen.leer('invPend');
    if (g && g.id === id && g.pend && g.quien === ((yo() && yo().nombre) || '')) I0.pend = Object.assign({}, g.pend, I0.pend);
  } catch (e) { /* sin memoria: sigue */ }
  if (!I0.datos) {
    try {
      const g = await Almacen.leer('invConteo');
      if (g && g.conteo && g.conteo.id === id) { I0.datos = g; render(); }
    } catch (e) { /* nada guardado */ }
  }
  await recargarConteoInv();
  invEnviar();
}

async function recargarConteoInv() {
  const I0 = S.inv;
  if (!navigator.onLine || I0.cargandoConteo) { render(); return; }
  I0.cargandoConteo = true; render();
  try {
    const r = await api('invConteo', { id: I0.id });
    I0.datos = { conteo: r.conteo, productos: r.productos, totales: r.totales, yo: r.yo };
    Almacen.guardar('invConteo', { conteo: r.conteo, productos: r.productos, totales: r.totales, yo: r.yo }).catch(() => {});
  } catch (e) {
    if (e.codigo === 'NO_AUTORIZADO') S.sesionVencida = true;
    if (!I0.datos) I0.error = e.codigo === 'RED' ? 'No se pudo conectar. Revisa la señal e intenta de nuevo.' : e.message;
  } finally {
    I0.cargandoConteo = false;
    if (['invConteo', 'invCierre'].indexOf(vista()) >= 0) render();
  }
}

let invTemporizador = null;
function invProgramar(ms) {
  clearTimeout(invTemporizador);
  invTemporizador = setTimeout(invEnviar, ms === undefined ? 1500 : ms);
}

/** Envía lo pendiente (o, sin nada pendiente, trae el avance de los demás). */
async function invEnviar(soloTotales) {
  const I0 = S.inv;
  if (!I0.id || I0.enviando || !navigator.onLine || !S.sesion) return;
  const enviar = Object.assign({}, I0.pend);
  const codigos = Object.keys(enviar).slice(0, 250);
  if (!codigos.length && !soloTotales) return;
  I0.enviando = true; pintarEstadoInv();
  try {
    const r = await api('invGuardar', { id: I0.id, cantidades: codigos.map((c) => ({ codigo: c, cantidad: enviar[c] })) });
    if (I0.datos) { I0.datos.totales = r.totales; I0.datos.conteo = r.conteo; Almacen.guardar('invConteo', Object.assign({}, I0.datos, { _prods: undefined })).catch(() => {}); }
    codigos.forEach((c) => { if (I0.pend[c] === enviar[c]) delete I0.pend[c]; });
    I0.errorEnvio = '';
    guardarPendInv();
  } catch (e) {
    if (e.codigo === 'NO_AUTORIZADO') S.sesionVencida = true;
    if (e.codigo === 'CERRADO') { I0.pend = {}; guardarPendInv(); aviso(e.message, true); }
    else I0.errorEnvio = e.codigo === 'RED' ? 'Sin conexión: se enviará cuando vuelva la señal.' : e.message;
  } finally {
    I0.enviando = false;
    const escribiendo = document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName);
    if (vista() === 'invCierre' || (vista() === 'invConteo' && !escribiendo && !I0.abierto)) render(); else pintarEstadoInv();
    if (nPend() && !I0.errorEnvio) invProgramar(300);
  }
}

/** Fija la cantidad propia de un producto (null = quitar lo mío). */
function invFijar(codigo, valor) {
  const I0 = S.inv;
  const lista = (I0.datos && I0.datos.totales[codigo]) || [];
  const srv = lista.find((x) => x[0] === yoInv());
  const enServidor = srv ? srv[1] : null;
  if (valor === enServidor) delete I0.pend[codigo]; else I0.pend[codigo] = valor;
  guardarPendInv();
  invProgramar();
}

/* --------------------------------------------------------- Inicio */

function htmlBotonInventario() {
  return `<button type="button" class="modo inventario" data-accion="irInventario">
    <span class="fila">${ICI.caja(40)}<span><span class="nombre" style="font-size:26px">Conteo de inventario</span><br><span class="desc">Contar lo que hay en la bodega y comparar con Siigo</span></span></span>
  </button>`;
}

const barraInv = (sub, accionVolver, titulo) => barra(titulo || 'Conteo de inventario', sub, { clase: 'teal', accionVolver });
const tituloConteo = () => (S.inv.datos ? S.inv.datos.conteo.nombre : 'Conteo de inventario');

/* ------------------------------------------------- Lista de conteos */

VISTAS.inventario = () => {
  const I0 = S.inv, E = I0.estado;
  const err = I0.error ? `<div class="tarjeta alerta" style="padding:10px 12px"><b>${h(I0.error)}</b></div>` : '';
  if (!E) return { barra: barraInv(I0.cargando ? 'Cargando…' : ''), ancho: esPC(), cuerpo: err || '<div class="cargando">Cargando conteos…</div>' };
  const abiertos = E.abiertos.map((c) => {
    const pct = c.productos ? Math.round((c.contados / c.productos) * 100) : 0;
    return `<article class="inv-tarjeta">
      <div class="inv-tarjeta-cab"><span class="inv-etq">Abierto</span><b class="grow">${h(c.nombre)}</b></div>
      <span class="tenue">${h(c.categorias.join(' · '))}</span>
      <div class="inv-barra" aria-hidden="true"><span style="width:${pct}%"></span></div>
      <span><b>${fmtI(c.contados)} de ${fmtI(c.productos)}</b> contados · empezó ${h(c.creadoPor)} el ${h(c.creadoEl)}</span>
      <button type="button" class="btn teal" data-accion="invEntrar" data-v="${h(c.id)}">Seguir contando</button>
    </article>`;
  }).join('');
  const cerrados = E.cerrados.length ? `<section class="inv-seccion"><h2>Cerrados</h2>${E.cerrados.map((c) => {
    const r = c.resumen || {};
    return `<div class="inv-cerrado"><b>${h(c.nombre)}</b><span class="tenue pequeno">${h(c.categorias.join(' · '))} · cerró ${h(c.cerradoPor)} el ${h(c.cerradoEl)}</span>
      <span class="pequeno">Cuadran ${fmtI(r.cuadran || 0)} · Sobran ${fmtI(r.sobran || 0)} · Faltan ${fmtI(r.faltan || 0)}${r.sinContar ? ' · Sin contar ' + fmtI(r.sinContar) : ''}</span></div>`;
  }).join('')}<p class="tenue pequeno">El reporte de cada conteo está en la pestaña «Inventario · Diferencias» de la hoja Ventas y Pedidos.</p></section>` : '';
  return {
    ancho: esPC(),
    barra: barraInv(E.abiertos.length ? (E.abiertos.length === 1 ? '1 conteo abierto' : E.abiertos.length + ' conteos abiertos') : 'Sin conteos abiertos'),
    cuerpo: `${err}
      ${abiertos || `<div class="tarjeta"><h2>No hay conteos abiertos</h2><p class="tenue">${E.puedeAdministrar ? 'Empieza uno abajo.' : 'Cuando un administrador empiece un conteo, aparecerá aquí para que cuentes.'}</p></div>`}
      ${E.puedeAdministrar ? htmlNuevoConteo() : ''}
      ${cerrados}`,
    despues: () => { const el = document.getElementById('inv-nombre'); if (el && !el.value) el.value = S.inv.form.nombre; },
  };
};

function htmlNuevoConteo() {
  const I0 = S.inv, E = I0.estado, F = I0.form;
  if (E.errorCatalogo) return `<div class="tarjeta alerta"><h2>No se pudo leer el catálogo</h2><p>${h(E.errorCatalogo)}</p></div>`;
  const ocupadas = {};
  E.abiertos.forEach((c) => c.categorias.forEach((x) => { ocupadas[x] = c.nombre; }));
  const cats = E.categorias || [];
  const n = cats.filter((c) => F.cats[c.nombre]).reduce((s, c) => s + c.total, 0);
  const libres = cats.filter((c) => !ocupadas[c.nombre]);
  const todas = libres.length && libres.every((c) => F.cats[c.nombre]);
  return `<section class="inv-seccion inv-nuevo">
    <h2>Empezar un conteo nuevo</h2>
    <div class="campo"><label for="inv-nombre">Nombre del conteo</label><input id="inv-nombre" maxlength="80" data-inv-form="nombre" placeholder="Ej.: Conteo de fin de año" value="${h(F.nombre)}"></div>
    <div class="entre"><span class="lbl" style="font-weight:700">Categorías a contar</span>
      ${libres.length ? `<button type="button" class="btn-borde teal" data-accion="invTodas">${todas ? 'Quitar todas' : 'Elegir todas'}</button>` : ''}</div>
    <div class="inv-cats">${cats.map((c) => {
      const sel = !!F.cats[c.nombre], oc = ocupadas[c.nombre];
      return `<button type="button" class="inv-cat ${sel ? 'sel' : ''}" data-accion="invCat" data-v="${h(c.nombre)}" aria-pressed="${sel}" ${oc ? 'disabled' : ''}>
        <span class="inv-caja">${sel ? ICI.check(20) : ''}</span>
        <span class="grow"><b>${h(c.nombre)}</b><br><span class="pequeno tenue">${oc ? 'Ya se cuenta en «' + h(oc) + '»' : fmtI(c.total) + (c.total === 1 ? ' producto · ' : ' productos · ') + fmtI(c.conSaldo) + ' con saldo en Siigo'}</span></span>
      </button>`;
    }).join('')}</div>
    <p class="tenue pequeno">Antes de empezar, actualiza INVENTARIO_API con su script: los saldos de Siigo quedan fijos desde que se empieza el conteo. Los productos sin saldo aparecen con 0.</p>
    <button type="button" class="btn teal" data-accion="invCrear" ${!n || I0.creando ? 'disabled' : ''}>${I0.creando ? 'Preparando la lista…' : n ? 'Empezar conteo · ' + fmtI(n) + ' productos' : 'Elige al menos una categoría'}</button>
  </section>`;
}

/* ------------------------------------------------------ Conteo */

function estadoEnvioTxt() {
  const I0 = S.inv, n = nPend();
  if (I0.enviando) return { cls: 'enviando', t: 'Guardando…' };
  if (n && I0.errorEnvio) return { cls: 'error', t: n + ' sin enviar · ' + I0.errorEnvio };
  if (n) return { cls: 'pend', t: n + (n === 1 ? ' cantidad' : ' cantidades') + ' por enviar' };
  return { cls: 'ok', t: 'Todo guardado en la hoja' };
}
function htmlEstadoInv() {
  const e = estadoEnvioTxt();
  return `<span id="inv-estado" class="inv-envio ${e.cls}" role="status">${e.cls === 'ok' ? ICI.check(18) : ''}${h(e.t)}</span>`;
}
function pintarEstadoInv() {
  const el = document.getElementById('inv-estado');
  if (el) el.outerHTML = htmlEstadoInv();
}

function subConteo() {
  const D = S.inv.datos;
  if (!D) return '';
  const r = invResumen(invProductos());
  return fmtI(r.contados) + ' de ' + fmtI(r.total) + ' contados';
}

VISTAS.invConteo = () => {
  const I0 = S.inv, D = I0.datos;
  if (!D) return { barra: barraInv('Cargando…', 'invVolver'), cuerpo: I0.error ? `<div class="tarjeta alerta"><b>${h(I0.error)}</b></div>` : '<div class="cargando">Cargando productos…</div>' };
  const cerrado = D.conteo.estado !== 'Abierto';
  const aviso0 = cerrado ? '<div class="tarjeta amarilla" style="padding:10px 12px"><b>Este conteo ya se cerró. Solo se puede consultar.</b></div>' : '';
  const pie = `<div class="entre">${htmlEstadoInv()}<button type="button" class="btn chico sec" data-accion="invIrCierre">${S.inv.estado && S.inv.estado.puedeAdministrar && !cerrado ? 'Diferencias y cerrar' : 'Ver diferencias'}</button></div>`;
  if (esPC()) {
    return { completo: true, barra: barraInv(subConteo(), 'invVolver', tituloConteo()), cuerpo: aviso0 + htmlPlanilla(cerrado), pie,
      despues: () => { if (I0.alVolver) { I0.enfocar = I0.alVolver; I0.alVolver = ''; } if (I0.enfocar) { const el = appEl.querySelector('[data-inv-pc="' + CSS.escape(I0.enfocar) + '"]'); I0.enfocar = ''; if (el) { el.focus(); el.select(); } } } };
  }
  const cats = invCats();
  const catSel = cats.some((c) => c.nombre === I0.cat) ? I0.cat : (cats[0] ? cats[0].nombre : '');
  const chips = cats.length > 1 ? `<div class="inv-chips" role="group" aria-label="Categoría">${cats.map((c) => `<button type="button" class="chip ${c.nombre === catSel && !I0.buscar ? 'sel teal' : ''}" data-accion="invVerCat" data-v="${h(c.nombre)}">${h(c.nombre)} · ${fmtI(c.contados)}/${fmtI(c.total)}</button>`).join('')}</div>` : '';
  return {
    barra: barraInv(subConteo(), 'invVolver', tituloConteo()),
    cuerpo: `${aviso0}${chips}
      <div class="buscador"><input id="inv-buscar" type="search" placeholder="Buscar: nombre, código o referencia" value="${h(I0.buscar)}" data-inv-buscar="1" autocomplete="off" aria-label="Buscar producto"></div>
      ${htmlFiltros(false)}
      <div id="inv-lista" class="inv-lista">${htmlListaCel(cerrado)}</div>`,
    pie,
    despues: () => {
      if (I0.alVolver) { const c = I0.alVolver; I0.alVolver = ''; setTimeout(() => invAbrirProducto(c), 0); return; }
      const el = document.getElementById('inv-cant'); if (el && I0.enfocar) { I0.enfocar = ''; el.focus(); }
    },
  };
};

function htmlFiltros(pc) {
  const I0 = S.inv;
  const base = (() => { const f = I0.filtro; I0.filtro = 'todos'; const x = invFiltrados(); I0.filtro = f; return x; })();
  const n = { sin: 0, contados: 0, dif: 0, cero: 0 };
  base.forEach((p) => { const inf = invInfo(p.codigo); if (inf.contado) { n.contados++; if (redI(inf.total - p.saldo)) n.dif++; } else n.sin++; if (!p.saldo) n.cero++; });
  const b = (v, t) => `<button type="button" class="inv-filtro ${I0.filtro === v ? 'sel' : ''}" data-accion="invFiltro" data-v="${v}" aria-pressed="${I0.filtro === v}">${t}</button>`;
  return `<div id="inv-filtros" class="inv-filtros ${pc ? 'pc' : ''}" role="group" aria-label="Mostrar">
    ${b('sin', 'Sin contar · ' + fmtI(n.sin))}${b('contados', 'Contados · ' + fmtI(n.contados))}${pc ? b('dif', 'Con diferencia · ' + fmtI(n.dif)) + b('cero', 'En 0 en Siigo · ' + fmtI(n.cero)) : ''}${b('todos', 'Todos · ' + fmtI(base.length))}
  </div>`;
}

const textoOtros = (otros) => otros.map((x) => h(x[0]) + ' ' + fmtI(x[1])).join(' · ');

function htmlListaCel(cerrado) {
  const I0 = S.inv;
  const xs = invFiltrados();
  if (!xs.length) {
    return `<div class="tarjeta" style="align-items:flex-start"><h2>${I0.buscar ? 'Nada coincide con «' + h(I0.buscar) + '»' : I0.filtro === 'sin' ? '¡Categoría completa!' : 'No hay productos aquí'}</h2>
      <p class="tenue">${I0.buscar ? 'Busca por parte del nombre, el código o la referencia.' : I0.filtro === 'sin' ? 'Todos los productos de esta categoría ya tienen cantidad. Revisa «Contados» o pasa a otra categoría.' : ''}</p></div>`;
  }
  const vis = xs.slice(0, I0.limite);
  return vis.map((p) => (p.codigo === I0.abierto && !cerrado ? htmlEditor(p) : htmlFilaCel(p))).join('') +
    (xs.length > vis.length ? `<button type="button" class="btn-linea teal" data-accion="invMas">Ver ${fmtI(Math.min(xs.length - vis.length, INV_PAGINA_CEL))} más de ${fmtI(xs.length - vis.length)}</button>` : '') +
    '<p class="tenue pequeno" style="text-align:center">Toca un producto para escribir cuántos contaste. Se guarda en el celular aunque no haya señal.</p>';
}

function htmlFilaCel(p) {
  const inf = invInfo(p.codigo);
  return `<button type="button" class="inv-fila" data-accion="invAbrir" data-v="${h(p.codigo)}">
    <span class="grow"><b>${h(p.nombre)}</b><span class="pequeno tenue">${h(p.codigo)} · Siigo ${fmtI(p.saldo)}${inf.otros.length || inf.mio !== null ? ' · ' + (inf.mio !== null ? 'tú ' + fmtI(inf.mio) + (inf.otros.length ? ' · ' : '') : '') + textoOtros(inf.otros) : ''}</span></span>
    <span class="inv-cifra ${inf.contado ? 'con' : ''}">${inf.contado ? fmtI(inf.total) : 'Contar'}</span>
  </button>`;
}

function htmlEditor(p) {
  const I0 = S.inv, inf = invInfo(p.codigo);
  const dif = inf.contado ? redI(inf.total - p.saldo) : null;
  return `<article class="inv-editor" id="inv-editor">
    <div><b class="inv-nombre">${h(p.nombre)}</b><br><span class="pequeno tenue">${h(p.codigo)}${p.ref ? ' · Ref. ' + h(p.ref) : ''}${p.unidad ? ' · ' + h(p.unidad) : ''}</span></div>
    <div class="inv-datos"><span>Siigo <b>${fmtI(p.saldo)}</b></span><span>Total contado <b id="inv-total">${inf.contado ? fmtI(inf.total) : '—'}</b></span>
      <span>Diferencia <b id="inv-dif" class="${dif ? (dif > 0 ? 'sobra' : 'falta') : ''}">${dif === null ? '—' : fmtDif(dif)}</b></span></div>
    ${inf.otros.length ? `<span class="pequeno">Ya contaron: <b>${textoOtros(inf.otros)}</b>. Lo que escribas se <b>suma</b>.</span>` : ''}
    <label for="inv-cant" class="inv-lbl">${inf.otros.length ? 'Tu parte' : 'Cantidad contada'}</label>
    <div class="inv-contador">
      <button type="button" class="inv-mm" data-accion="invMas1" data-d="-1" aria-label="Quitar uno">−</button>
      <input id="inv-cant" type="text" inputmode="decimal" autocomplete="off" value="${h(I0.borrador)}" data-inv-cant="1" placeholder="0">
      <button type="button" class="inv-mm" data-accion="invMas1" data-d="1" aria-label="Sumar uno">+</button>
    </div>
    <div class="inv-botones">
      <button type="button" class="btn sec chico" data-accion="invCero">No hay (0)</button>
      <button type="button" class="btn teal chico" data-accion="invListo">Listo · siguiente</button>
    </div>
    ${inf.mio !== null ? '<button type="button" class="inv-quitar" data-accion="invQuitar">Quitar lo que yo conté</button>' : ''}
  </article>`;
}

/* ------------------------------------------------------- PC */

function htmlPlanilla(cerrado) {
  const I0 = S.inv;
  const cats = invCats();
  const catSel = cats.some((c) => c.nombre === I0.cat) ? I0.cat : (cats[0] ? cats[0].nombre : '');
  const xs = invFiltrados();
  const vis = xs.slice(0, I0.limite);
  const nav = `<nav class="inv-nav" aria-label="Categorías">${cats.map((c) => {
    const pct = c.total ? Math.round((c.contados / c.total) * 100) : 0;
    return `<button type="button" class="inv-nav-item ${c.nombre === catSel && !I0.buscar ? 'sel' : ''}" data-accion="invVerCat" data-v="${h(c.nombre)}">
      <span class="entre"><b>${h(c.nombre)}</b><span class="pequeno tenue">${fmtI(c.contados)}/${fmtI(c.total)}</span></span>
      <span class="inv-barra" aria-hidden="true"><span style="width:${pct}%"></span></span></button>`;
  }).join('')}</nav>`;
  return `<div class="inv-pc">${cats.length > 1 ? nav : ''}<div class="inv-pc-der">
    <div class="inv-pc-cab"><h1>${h(I0.buscar ? 'Resultados' : catSel)}</h1>
      <div class="buscador"><input id="inv-buscar" type="search" placeholder="Buscar en todo el conteo: nombre, código o referencia" value="${h(I0.buscar)}" data-inv-buscar="1" autocomplete="off" aria-label="Buscar producto"></div></div>
    ${htmlFiltros(true)}
    <div id="inv-lista">${htmlTablaPC(xs, vis, cerrado)}</div>
  </div></div>`;
}

function celdasPC(p) {
  const inf = invInfo(p.codigo);
  const dif = inf.contado ? redI(inf.total - p.saldo) : null;
  return {
    otros: inf.otros.length ? textoOtros(inf.otros) : '<span class="tenue">—</span>',
    total: inf.contado ? fmtI(inf.total) : '<span class="tenue">—</span>',
    dif: dif === null ? '' : `<span class="${dif ? (dif > 0 ? 'sobra' : 'falta') : 'cuadra'}">${dif ? fmtDif(dif) : '0'}</span>`,
    mio: inf.mio === null ? '' : String(inf.mio).replace('.', ','),
  };
}

function htmlTablaPC(xs, vis, cerrado) {
  const I0 = S.inv;
  if (!xs.length) return `<div class="tarjeta"><h2>${I0.buscar ? 'Nada coincide con «' + h(I0.buscar) + '»' : 'No hay productos con este filtro'}</h2></div>`;
  return `<div class="inv-tabla"><table>
    <colgroup><col class="c-cod"><col><col class="c-n"><col class="c-otros"><col class="c-in"><col class="c-n"><col class="c-dif"></colgroup>
    <thead><tr><th>Código</th><th>Producto</th><th class="num">Siigo</th><th>Contaron otros</th><th class="num">Mi conteo</th><th class="num">Total</th><th class="num">Diferencia</th></tr></thead>
    <tbody>${vis.map((p) => {
      const c = celdasPC(p);
      return `<tr data-inv-fila="${h(p.codigo)}">
        <td class="tenue">${h(p.codigo)}</td><td class="inv-prod"><b>${h(p.nombre)}</b>${p.ref || p.unidad ? `<span class="pequeno tenue">${h([p.ref ? 'Ref. ' + p.ref : '', p.unidad].filter(String).join(' · '))}</span>` : ''}</td>
        <td class="num">${fmtI(p.saldo)}</td><td class="pequeno" data-c="otros">${c.otros}</td>
        <td class="num"><input type="text" inputmode="decimal" autocomplete="off" class="inv-in" data-inv-pc="${h(p.codigo)}" value="${h(c.mio)}" aria-label="Mi conteo de ${h(p.nombre)}" ${cerrado ? 'disabled' : ''}></td>
        <td class="num" data-c="total"><b>${c.total}</b></td><td class="num" data-c="dif"><b>${c.dif}</b></td></tr>`;
    }).join('')}</tbody></table></div>
    ${xs.length > vis.length ? `<button type="button" class="btn-linea teal" data-accion="invMas">Mostrar ${fmtI(Math.min(xs.length - vis.length, INV_PAGINA_PC))} más (faltan ${fmtI(xs.length - vis.length)})</button>` : ''}
    <p class="tenue pequeno"><b>Enter</b> guarda y baja al siguiente · <b>↑ ↓</b> para moverse · escribe solo lo que contaste tú: se suma a lo de los demás. Deja la casilla vacía para quitar lo tuyo.</p>`;
}

/** Guarda la casilla del PC y repinta solo esa fila. */
function invCommitPC(el) {
  const cod = el.dataset.invPc;
  const v = leerCant(el.value);
  if (Number.isNaN(v)) { el.classList.add('mal'); aviso('Escribe un número (puede llevar coma decimal).', true); return false; }
  el.classList.remove('mal');
  const antes = invInfo(cod).mio;
  if (v !== antes) invFijar(cod, v);
  const tr = el.closest('tr'), p = invProductos().find((x) => x.codigo === cod);
  if (tr && p) {
    const c = celdasPC(p);
    tr.querySelector('[data-c="otros"]').innerHTML = c.otros;
    tr.querySelector('[data-c="total"]').innerHTML = '<b>' + c.total + '</b>';
    tr.querySelector('[data-c="dif"]').innerHTML = '<b>' + c.dif + '</b>';
  }
  pintarEstadoInv();
  const filtros = document.getElementById('inv-filtros');
  if (filtros) filtros.outerHTML = htmlFiltros(true);
  const nav = document.querySelector('.inv-nav');
  if (nav) {
    const cats = invCats();
    nav.querySelectorAll('.inv-nav-item').forEach((b, i) => {
      const c = cats[i]; if (!c) return;
      b.querySelector('.pequeno').textContent = fmtI(c.contados) + '/' + fmtI(c.total);
      b.querySelector('.inv-barra > span').style.width = (c.total ? Math.round((c.contados / c.total) * 100) : 0) + '%';
    });
  }
  const barraSub = document.querySelector('.barra .sub');
  if (barraSub) barraSub.textContent = subConteo();
  return true;
}

/* ------------------------------------------------------ Cierre */

function calcCierre() {
  const out = { cuadran: 0, sobran: [], faltan: [], sinContar: [], sinContarCero: 0, valorSobra: 0, valorFalta: 0 };
  invProductos().forEach((p) => {
    const inf = invInfo(p.codigo);
    if (!inf.contado) { if (p.saldo) out.sinContar.push(p); else out.sinContarCero++; return; }
    const dif = redI(inf.total - p.saldo);
    if (!dif) { out.cuadran++; return; }
    const x = { p, inf, dif, valor: p.valor === '' || p.valor === null ? null : Math.round(dif * p.valor) };
    if (dif > 0) { out.sobran.push(x); if (x.valor !== null) out.valorSobra += x.valor; } else { out.faltan.push(x); if (x.valor !== null) out.valorFalta += x.valor; }
  });
  return out;
}

const pesosInv = (n) => '$ ' + Math.round(Math.abs(n)).toLocaleString('es-CO');

VISTAS.invCierre = () => {
  const I0 = S.inv, D = I0.datos;
  if (!D) return { barra: barraInv('Cierre'), cuerpo: '<div class="cargando">Cargando…</div>' };
  if (I0.resultado) {
    const r = I0.resultado;
    return {
      ancho: esPC(), barra: barraInv('Conteo cerrado', 'invVolverLista'),
      cuerpo: `<div class="tarjeta inv-ok"><h1 style="font-size:26px">Conteo cerrado ${ICI.check(26)}</h1>
        <p>Cuadran <b>${fmtI(r.cuadran)}</b> · Sobran <b>${fmtI(r.sobran)}</b> · Faltan <b>${fmtI(r.faltan)}</b>${r.sinContar ? ' · Sin contar <b>' + fmtI(r.sinContar) + '</b>' : ''}</p>
        <p>El reporte quedó en la pestaña <b>«Inventario · Diferencias»</b> de la hoja Ventas y Pedidos, con el ID ${h(D.conteo.id)}. Desde ahí lo puedes filtrar o descargar para hacer los ajustes en Siigo.</p></div>`,
      pie: '<button type="button" class="btn teal" data-accion="invVolverLista">Volver a los conteos</button>',
    };
  }
  const C = calcCierre();
  const cerrado = D.conteo.estado !== 'Abierto';
  const admin = !!(I0.estado && I0.estado.puedeAdministrar);
  const item = (x) => `<article class="inv-dif">
    <div><b>${h(x.p.nombre)}</b><br><span class="pequeno tenue">${h(x.p.codigo)} · ${h(x.p.cat)}${x.inf.otros.length || x.inf.mio !== null ? ' · contaron: ' + [x.inf.mio !== null ? 'tú ' + fmtI(x.inf.mio) : '', textoOtros(x.inf.otros)].filter(String).join(' · ') : ''}</span></div>
    <div class="inv-dif-n"><span><span class="tenue pequeno">Siigo</span><b>${fmtI(x.p.saldo)}</b></span><span><span class="tenue pequeno">Contado</span><b>${fmtI(x.inf.total)}</b></span>
      <span class="${x.dif > 0 ? 'sobra' : 'falta'}"><span class="tenue pequeno">Diferencia</span><b>${fmtDif(x.dif)}</b></span></div>
    ${cerrado ? '' : `<button type="button" class="btn-borde teal" data-accion="invRecontar" data-v="${h(x.p.codigo)}">Volver a contar</button>`}
  </article>`;
  const difs = C.faltan.concat(C.sobran).sort((a, b) => Math.abs(b.valor || 0) - Math.abs(a.valor || 0) || Math.abs(b.dif) - Math.abs(a.dif));
  const pend = nPend();
  return {
    ancho: esPC(),
    barra: barraInv('Diferencias contra Siigo', undefined, D.conteo.nombre),
    cuerpo: `<div class="inv-resumen">
        <div class="inv-res"><b>${fmtI(C.cuadran)}</b><span>Cuadran</span></div>
        <div class="inv-res sobra"><b>${fmtI(C.sobran.length)}</b><span>Sobran${C.valorSobra ? '<br>' + pesosInv(C.valorSobra) : ''}</span></div>
        <div class="inv-res falta"><b>${fmtI(C.faltan.length)}</b><span>Faltan${C.valorFalta ? '<br>' + pesosInv(C.valorFalta) : ''}</span></div>
      </div>
      ${C.sinContar.length ? `<button type="button" class="btn aviso-btn" data-accion="invVerSinContar"><span>${fmtI(C.sinContar.length)} con saldo en Siigo aún sin contar</span><span>Ver ›</span></button>` : ''}
      ${C.sinContarCero ? `<p class="tenue pequeno">${fmtI(C.sinContarCero)} productos sin contar tienen 0 en Siigo: si no se cuentan, se toman como que no hay y no van al reporte.</p>` : ''}
      <h2>Productos con diferencia</h2>
      ${difs.length ? difs.map(item).join('') : '<p class="tenue">Ningún producto contado tiene diferencia.</p>'}
      ${C.sinContar.length ? '<p class="tenue pequeno">Al cerrar, los productos con saldo que no se contaron quedan en el reporte como «Sin contar».</p>' : ''}`,
    pie: cerrado ? '<p class="tenue">Este conteo ya está cerrado.</p>' : admin
      ? `${pend ? `<p class="pequeno"><b>${pend} cantidades aún no llegan a la hoja.</b> Espera a que se envíen para cerrar.</p>` : ''}
         <button type="button" class="btn teal" data-accion="invCerrar" ${pend || I0.cerrando ? 'disabled' : ''}>${I0.cerrando ? 'Cerrando…' : 'Cerrar conteo y guardar el reporte'}</button>`
      : '<p class="tenue pequeno">Un administrador cierra el conteo cuando todos terminen.</p>',
  };
};

/* --------------------------------------------------- Acciones */

function invAbrirProducto(codigo) {
  const I0 = S.inv;
  invCommitCel();
  I0.abierto = codigo;
  const inf = invInfo(codigo);
  I0.borrador = inf.mio === null ? '' : String(inf.mio).replace('.', ',');
  I0.enfocar = codigo;
  render();
  const el = document.getElementById('inv-editor');
  if (el) el.scrollIntoView({ block: 'center' });
}

/** Guarda lo que está en el editor del celular. Devuelve false si no es un número. */
function invCommitCel() {
  const I0 = S.inv;
  if (!I0.abierto) return true;
  const v = leerCant(I0.borrador);
  if (Number.isNaN(v)) { aviso('Escribe un número (puede llevar coma decimal).', true); return false; }
  const antes = invInfo(I0.abierto).mio;
  if (v !== antes) invFijar(I0.abierto, v);
  return true;
}

function invSiguiente() {
  const I0 = S.inv;
  const lista = invFiltrados();
  const i = lista.findIndex((p) => p.codigo === I0.abierto);
  if (!invCommitCel()) return;
  const libre = (p) => p.codigo !== I0.abierto && (I0.filtro !== 'sin' || !invInfo(p.codigo).contado);
  // El siguiente de la lista; en "Sin contar", si no hay más abajo, vuelve al primero que falte.
  const sig = lista.slice(i + 1).find(libre) || (I0.filtro === 'sin' ? lista.slice(0, Math.max(i, 0)).find(libre) : null);
  if (sig) invAbrirProducto(sig.codigo);
  else { I0.abierto = ''; I0.borrador = ''; render(); aviso('Listo: no quedan más productos en esta lista.'); }
}

Object.assign(ACCIONES, {
  irInventario() {
    if (vista() !== 'inventario') ir('inventario'); else render();
    cargarInvEstado();
  },
  invCat(d) { S.inv.form.cats[d.v] = !S.inv.form.cats[d.v]; render(); },
  invTodas() {
    const E = S.inv.estado, F = S.inv.form;
    const ocupadas = {};
    E.abiertos.forEach((c) => c.categorias.forEach((x) => { ocupadas[x] = true; }));
    const libres = (E.categorias || []).filter((c) => !ocupadas[c.nombre]);
    const todas = libres.every((c) => F.cats[c.nombre]);
    libres.forEach((c) => { F.cats[c.nombre] = !todas; });
    render();
  },
  async invCrear() {
    const I0 = S.inv, F = I0.form;
    const el = document.getElementById('inv-nombre');
    if (el) F.nombre = el.value;
    if (!String(F.nombre).trim()) { aviso('Escribe un nombre para el conteo.', true); if (el) el.focus(); return; }
    const cats = (I0.estado.categorias || []).filter((c) => F.cats[c.nombre]).map((c) => c.nombre);
    if (!navigator.onLine) { aviso('Sin señal: se necesita conexión para empezar un conteo.', true); return; }
    I0.creando = true; render();
    try {
      const r = await api('invCrear', { nombre: F.nombre.trim(), categorias: cats });
      I0.estado = r; I0.form = { nombre: '', cats: {} };
      aviso('Conteo creado. ¡A contar!');
      I0.creando = false;
      abrirConteoInv(r.id);
    } catch (e) {
      I0.creando = false;
      aviso(e.codigo === 'RED' ? 'No se pudo crear: sin conexión.' : e.message, true);
      render();
    }
  },
  invEntrar(d) { abrirConteoInv(d.v); },
  invVolver() { invCommitCel(); S.inv.abierto = ''; irRaiz(['inicio', 'inventario']); cargarInvEstado(); invEnviar(); },
  invVolverLista() { S.inv.resultado = null; S.inv.id = ''; S.inv.datos = null; irRaiz(['inicio', 'inventario']); cargarInvEstado(); },
  invVerCat(d) { invCommitCel(); const I0 = S.inv; I0.cat = d.v; I0.buscar = ''; I0.abierto = ''; I0.limite = esPC() ? INV_PAGINA_PC : INV_PAGINA_CEL; render(); window.scrollTo(0, 0); },
  invFiltro(d) { invCommitCel(); const I0 = S.inv; I0.filtro = d.v; I0.abierto = ''; I0.limite = esPC() ? INV_PAGINA_PC : INV_PAGINA_CEL; render(); },
  invMas() { S.inv.limite += esPC() ? INV_PAGINA_PC : INV_PAGINA_CEL; render(); },
  invAbrir(d) { invAbrirProducto(d.v); },
  invMas1(d) {
    const I0 = S.inv;
    const v = leerCant(I0.borrador);
    const n = Math.max(0, redI((Number.isNaN(v) || v === null ? 0 : v) + Number(d.d)));
    I0.borrador = String(n).replace('.', ',');
    const el = document.getElementById('inv-cant');
    if (el) el.value = I0.borrador;
  },
  invCero() { S.inv.borrador = '0'; invSiguiente(); },
  invListo() { invSiguiente(); },
  invQuitar() { const I0 = S.inv; I0.borrador = ''; invFijar(I0.abierto, null); render(); },
  invIrCierre() { invCommitCel(); S.inv.abierto = ''; S.inv.resultado = null; ir('invCierre'); invEnviar(true); },
  invRecontar(d) {
    const I0 = S.inv, p = invProductos().find((x) => x.codigo === d.v);
    I0.filtro = 'todos'; I0.buscar = esPC() ? d.v : ''; if (p) I0.cat = p.cat;
    I0.alVolver = d.v; atras();
  },
  invVerSinContar() { const I0 = S.inv; I0.filtro = 'sin'; I0.buscar = ''; atras(); },
  async invCerrar() {
    const I0 = S.inv;
    if (nPend()) { aviso('Espera a que se envíen las cantidades pendientes.', true); return; }
    if (!navigator.onLine) { aviso('Sin señal: se necesita conexión para cerrar.', true); return; }
    if (!confirm('¿Cerrar el conteo «' + I0.datos.conteo.nombre + '»? Después nadie podrá cambiar las cantidades.')) return;
    I0.cerrando = true; render();
    try {
      const r = await api('invCerrar', { id: I0.id });
      I0.estado = r; I0.resultado = r.resumen;
      I0.datos.conteo.estado = 'Cerrado';
      Almacen.guardar('invConteo', null).catch(() => {});
    } catch (e) {
      aviso(e.codigo === 'RED' ? 'No se pudo cerrar: sin conexión.' : e.message, true);
    } finally {
      I0.cerrando = false; render();
    }
  },
});

/* --------------------------------------------------- Eventos */

let invBuscarT = null;
appEl.addEventListener('input', (e) => {
  const el = e.target;
  if (!el.dataset) return;
  if (el.dataset.invForm) { S.inv.form[el.dataset.invForm] = el.value; return; }
  if (el.dataset.invCant) { S.inv.borrador = el.value; return; }
  if (el.dataset.invBuscar) {
    S.inv.buscar = el.value; S.inv.abierto = ''; S.inv.limite = esPC() ? INV_PAGINA_PC : INV_PAGINA_CEL;
    clearTimeout(invBuscarT);
    invBuscarT = setTimeout(() => {
      const lista = document.getElementById('inv-lista'), filtros = document.getElementById('inv-filtros');
      const cerrado = S.inv.datos && S.inv.datos.conteo.estado !== 'Abierto';
      if (lista) {
        if (esPC()) { const xs = invFiltrados(); lista.innerHTML = htmlTablaPC(xs, xs.slice(0, S.inv.limite), cerrado); const t = document.querySelector('.inv-pc-cab h1'); if (t) t.textContent = S.inv.buscar ? 'Resultados' : (S.inv.cat || (invCats()[0] || {}).nombre || ''); }
        else lista.innerHTML = htmlListaCel(cerrado);
      }
      if (filtros) filtros.outerHTML = htmlFiltros(esPC());
    }, 150);
  }
});
appEl.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset && el.dataset.invPc) invCommitPC(el);
});
appEl.addEventListener('keydown', (e) => {
  const el = e.target;
  if (!el.dataset) return;
  if (el.dataset.invCant && e.key === 'Enter') { e.preventDefault(); invSiguiente(); return; }
  if (el.dataset.invPc && (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    if (!invCommitPC(el)) return;
    const todos = [...appEl.querySelectorAll('[data-inv-pc]')];
    const i = todos.indexOf(el) + (e.key === 'ArrowUp' ? -1 : 1);
    if (todos[i]) { todos[i].focus(); todos[i].select(); }
  }
});

window.addEventListener('online', () => { if (S.inv.id && nPend()) { S.inv.errorEnvio = ''; invEnviar(); } });
// Cada 30 s, en el conteo: envía lo pendiente o trae lo que contaron los demás.
setInterval(() => {
  if (vista() !== 'invConteo' || !S.inv.id || document.visibilityState !== 'visible') return;
  if (nPend()) { S.inv.errorEnvio = ''; invEnviar(); } else invEnviar(true);
}, 30000);
