/* ==========================================================================
 *  Ventas y Pedidos · Control de Hierro (PC, Contabilidad, administradores)
 *  Reemplaza "Vendido contra entregado". Lee del script las pestañas
 *  "Hierro · Saldos" y "Hierro · Ventas": por categoría, cada producto con
 *  las unidades vendidas en el periodo (facturas − notas crédito, sin
 *  anuladas), sus documentos y el saldo actual en Siigo.
 *  Se carga después de contabilidad.js y usa sus utilidades.
 * ========================================================================== */

S.hie = {
  periodo: 'hoy',     // hoy | ayer | semana | mes | fechas
  desde: '', hasta: '',
  datos: null,
  cargando: false, actualizando: false, error: '',
  cerradas: {},       // categoría -> true si está cerrada
  abierto: '',        // código del producto con documentos abiertos
  buscar: '',
};

const fmtH = (v) => (v === null || v === undefined || v === '' || isNaN(v) ? '—' : Number(v).toLocaleString('es-CO', { maximumFractionDigits: 3 }));
const masDiasH = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const normH = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Fechas del periodo elegido. */
function rangoHierro(H) {
  const hoy = hoyISO();
  if (H.periodo === 'ayer') return [masDiasH(hoy, -1), masDiasH(hoy, -1)];
  if (H.periodo === 'semana') { const d = new Date(hoy + 'T12:00:00'); const dia = (d.getDay() + 6) % 7; return [masDiasH(hoy, -dia), hoy]; }
  if (H.periodo === 'mes') return [hoy.slice(0, 8) + '01', hoy];
  if (H.periodo === 'fechas') return [H.desde || hoy, H.hasta || H.desde || hoy];
  return [hoy, hoy];
}

async function cargarHierro(actualizar) {
  const H = S.hie;
  if (H.cargando || H.actualizando) return;
  if (!navigator.onLine) { H.error = 'Sin señal: se necesita conexión.'; render(); return; }
  const [desde, hasta] = rangoHierro(H);
  if (actualizar) H.actualizando = true; else H.cargando = true;
  H.error = ''; render();
  try {
    const r = await api(actualizar ? 'hierroActualizar' : 'hierroDatos', { desde, hasta });
    H.datos = r;
    if (actualizar) {
      const e = (r.actualizado && r.actualizado.errores) || [];
      aviso(e.length ? 'Actualizado, pero revisa: ' + e.join('; ') : 'Saldos y ventas de hoy actualizados desde Siigo.', !!e.length);
    }
  } catch (e) {
    if (e.codigo === 'NO_AUTORIZADO') S.sesionVencida = true;
    H.error = e.codigo === 'RED' ? 'No se pudo conectar. Revisa la señal e intenta de nuevo.' : e.message;
  } finally {
    H.cargando = false; H.actualizando = false;
    if (vista() === 'hierro') render();
  }
}

/** Productos de una categoría que pasan el buscador. */
function filtrarHierro(c, q) {
  if (!q) return c.productos;
  const palabras = normH(q).split(/\s+/).filter(String);
  return c.productos.filter((p) => { const t = normH(p.codigo + ' ' + p.nombre + ' ' + c.nombre); return palabras.every((w) => t.includes(w)); });
}

function textoDocs(p) {
  const f = p.docs.filter((d) => d.tipo === 'Factura').length, n = p.docs.length - f;
  return [f ? f + (f === 1 ? ' factura' : ' facturas') : '', n ? n + (n === 1 ? ' nota crédito' : ' notas crédito') : ''].filter(String).join(' · ');
}

function htmlDocsHierro(p) {
  return `<tr class="hie-docs"><td colspan="4"><div class="hie-docs-caja"><table>
    <thead><tr><th>Documento</th><th>Fecha</th><th>Cliente</th><th class="num">Unidades</th></tr></thead>
    <tbody>${p.docs.map((d) => `<tr class="${d.anulada ? 'anulada' : d.cant < 0 ? 'nota' : ''}">
      <td><b>${h(d.comp)}</b>${d.tipo === 'Nota crédito' ? `<br><span class="pequeno tenue">Nota crédito${d.afecta ? ' de la ' + h(d.afecta) : ''}</span>` : ''}
        ${d.anulada ? ' <span class="hie-pill anul">Anulada · no suma</span>' : ''}</td>
      <td>${h(fechaCortaISO(d.fecha))}/${h(d.fecha.slice(0, 4))}</td>
      <td>${h(d.cliente || d.ident)}</td>
      <td class="num grande">${d.cant > 0 ? '' : '− '}${fmtH(Math.abs(d.cant))}</td></tr>`).join('')}
      <tr class="hie-docs-total"><td colspan="3">Total vendido en el periodo</td><td class="num grande">${fmtH(p.vendidas)}</td></tr>
    </tbody></table></div></td></tr>`;
}

function htmlListaHierro() {
  const H = S.hie, D = H.datos;
  if (!D) return '';
  const q = H.buscar.trim();
  const cats = D.categorias.map((c) => ({ c, productos: filtrarHierro(c, q) })).filter((x) => x.productos.length);
  if (!cats.length) return `<div class="tarjeta" style="align-items:flex-start"><h2>Nada coincide con "${h(q)}"</h2><p class="tenue">Busca por código o por parte del nombre, por ejemplo 1/2 o 020088.</p></div>`;
  return cats.map(({ c, productos }) => {
    const abierta = q ? true : !H.cerradas[c.nombre];
    const vend = c.productos.reduce((s, p) => s + p.vendidas, 0);
    const saldo = c.productos.reduce((s, p) => s + (p.saldo || 0), 0);
    return `<section class="hie-cat ${abierta ? 'abierta' : ''}">
      <button type="button" class="hie-cat-cab" data-accion="hieCat" data-v="${h(c.nombre)}" aria-expanded="${abierta}">
        <span class="hie-cat-nombre">${h(c.nombre)}</span>
        <span class="tenue">${c.productos.length === 1 ? '1 producto' : c.productos.length + ' productos'}</span>
        <span class="grow"></span>
        <span class="tenue">Vendidas <b class="hie-n">${vend ? fmtH(Math.round(vend * 1000) / 1000) : '—'}</b></span>
        <span class="tenue">Saldo <b class="hie-n">${fmtH(Math.round(saldo * 1000) / 1000)}</b></span>
        <span class="hie-ver">${abierta ? 'Ocultar ▲' : 'Mostrar ▼'}</span>
      </button>
      ${abierta ? `<div class="hie-tabla"><table>
        <colgroup><col style="width:42%"><col style="width:16%"><col style="width:24%"><col style="width:18%"></colgroup>
        <thead><tr><th>Producto</th><th class="num">Vendidas en el periodo</th><th>Documentos</th><th class="num">Saldo en el sistema</th></tr></thead>
        <tbody>${productos.map((p) => {
          const abierto = H.abierto === p.codigo && p.docs.length > 0;
          const bajo = p.minimo !== null && p.saldo !== null && p.saldo < p.minimo;
          return `<tr class="${abierto ? 'sel' : ''}">
            <td><b class="hie-prod">${h(p.nombre)}</b><br><span class="pequeno tenue">${h(p.codigo)}</span></td>
            <td class="num hie-grande ${p.vendidas ? '' : 'cero'}">${p.vendidas ? fmtH(p.vendidas) : '—'}</td>
            <td>${p.docs.length ? `<button type="button" class="hie-btn-docs ${abierto ? 'sel' : ''}" data-accion="hieProd" data-v="${h(p.codigo)}" aria-expanded="${abierto}">${h(textoDocs(p))} ${abierto ? '▲' : '▼'}</button>` : '<span class="tenue">Sin ventas</span>'}</td>
            <td class="num"><span class="hie-saldo">${bajo ? `<span class="hie-pill bajo">Saldo bajo · mín. ${fmtH(p.minimo)}</span>` : ''}<b class="hie-grande">${p.saldo === null ? '<span class="tenue">Sin leer</span>' : fmtH(p.saldo)}</b></span></td>
          </tr>${abierto ? htmlDocsHierro(p) : ''}`;
        }).join('')}</tbody></table></div>` : ''}
    </section>`;
  }).join('');
}

VISTAS.hierro = () => {
  const H = S.hie, D = H.datos;
  const base = (contenido) => ({
    completo: true,
    clase: 'conta-cuerpo',
    barra: barra('Contabilidad', 'Control de Hierro', { clase: 'verde' }),
    cuerpo: `<div class="conta">${navConta('hierro')}<div class="conta-main"><div class="conta-col" style="flex-basis:100%;max-width:1240px">${contenido}</div></div></div>`,
  });
  if (!esPC()) return soloPC();
  if (!esAdmin()) return base('<div class="tarjeta amarilla"><h2>Solo para administradores</h2><p>El control de hierro lo revisa un administrador.</p></div>');
  const [desde, hasta] = rangoHierro(H);
  const chip = (v, t) => `<button type="button" class="chip ${H.periodo === v ? 'sel' : ''}" data-accion="hiePeriodo" data-v="${v}" aria-pressed="${H.periodo === v}">${t}</button>`;
  const ocupado = H.cargando || H.actualizando;
  const leido = D && D.saldoLeido ? `Saldo leído el ${h(fechaCorta(D.saldoLeido))} a las ${h(hora(D.saldoLeido))}` : 'Saldo sin leer todavía';
  const min = (D && D.inicioHistorial) || '2026-12-01';
  const resumen = D ? D.categorias.map((c) => {
    const vend = c.productos.reduce((s, p) => s + p.vendidas, 0), saldo = c.productos.reduce((s, p) => s + (p.saldo || 0), 0);
    return `<div class="hie-res"><b>${h(c.nombre)}</b><span class="tenue">Vendidas <b class="hie-n">${vend ? fmtH(Math.round(vend * 1000) / 1000) : '—'}</b></span><span class="tenue">Saldo <b>${fmtH(Math.round(saldo * 1000) / 1000)}</b></span></div>`;
  }).join('') : '';
  return base(`
    <div class="hie-cabeza">
      <div class="grow"><h1 class="hie-h1">Control de Hierro</h1>
        <span class="tenue">Unidades vendidas en el periodo (facturas menos notas crédito), sus documentos y el saldo actual en Siigo.</span></div>
      <span class="pequeno tenue">${leido}</span>
      <button type="button" class="btn-borde" data-accion="hieActualizar" ${ocupado ? 'disabled' : ''}>
        <span class="${H.actualizando ? 'girando-ic' : ''}">${IC.sync(20)}</span> ${H.actualizando ? 'Consultando Siigo…' : 'Actualizar desde Siigo'}</button>
    </div>
    <section class="panel hie-filtros">
      <div class="hie-campo"><span class="hie-et">Periodo</span>
        <div class="chips">${chip('hoy', 'Hoy')}${chip('ayer', 'Ayer')}${chip('semana', 'Esta semana')}${chip('mes', 'Este mes')}${chip('fechas', 'Elegir fechas')}</div></div>
      <div class="hie-fechas">
        <label class="hie-campo"><span class="hie-et">Desde</span><input type="date" min="${min}" max="${hoyISO()}" value="${h(desde)}" data-hief="desde"></label>
        <label class="hie-campo"><span class="hie-et">Hasta</span><input type="date" min="${min}" max="${hoyISO()}" value="${h(hasta)}" data-hief="hasta"></label>
      </div>
      <label class="hie-campo grow"><span class="hie-et">Buscar</span><input type="search" id="hie-buscar" placeholder="Producto o código, por ejemplo 1/2 o 020088" value="${h(H.buscar)}" data-hieb="1" autocomplete="off"></label>
    </section>
    ${H.error ? `<div class="tarjeta alerta" style="padding:10px 12px"><b>${h(H.error)}</b></div>` : ''}
    ${D ? `<div class="hie-resumen">${resumen}</div>` : ''}
    ${!D ? `<p class="tenue">${H.cargando ? 'Leyendo el control de hierro…' : ''}</p>` : `<div id="hie-lista" class="hie-lista">${htmlListaHierro()}</div>`}
    ${D ? `<p class="pequeno tenue">Vendidas: facturas de Siigo del periodo menos sus notas crédito; las anuladas no suman. Historial desde el ${h(fechaCortaISO(min))}/${h(min.slice(0, 4))}.
      Saldo: existencias actuales en Siigo. "Saldo bajo" sale cuando el saldo es menor que el stock mínimo escrito en la pestaña "Hierro · Saldos".</p>` : ''}`);
};

Object.assign(ACCIONES, {
  irHierro() {
    if (vista() !== 'hierro') ir('hierro'); else render();
    cargarHierro(false);
  },
  hiePeriodo(d) {
    const H = S.hie;
    if (d.v === 'fechas' && H.periodo !== 'fechas') { const [a, b] = rangoHierro(H); H.desde = a; H.hasta = b; }
    H.periodo = d.v; H.abierto = '';
    cargarHierro(false);
  },
  hieActualizar() { cargarHierro(true); },
  hieCat(d) { const H = S.hie; H.cerradas[d.v] = !H.cerradas[d.v]; render(); },
  hieProd(d) { const H = S.hie; H.abierto = H.abierto === d.v ? '' : d.v; render(); },
});

appEl.addEventListener('input', (e) => {
  const el = e.target;
  if (!el.dataset || !el.dataset.hieb) return;
  S.hie.buscar = el.value;
  const lista = document.getElementById('hie-lista');
  if (lista) lista.innerHTML = htmlListaHierro();
});

appEl.addEventListener('change', (e) => {
  const el = e.target;
  if (!el.dataset || !el.dataset.hief || !el.value) return;
  const H = S.hie;
  const [a, b] = rangoHierro(H);
  H.periodo = 'fechas';
  H.desde = el.dataset.hief === 'desde' ? el.value : a;
  H.hasta = el.dataset.hief === 'hasta' ? el.value : b;
  if (H.hasta < H.desde) { if (el.dataset.hief === 'desde') H.hasta = H.desde; else H.desde = H.hasta; }
  H.abierto = '';
  cargarHierro(false);
});
