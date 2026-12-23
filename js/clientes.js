/* ==========================================================================
 *  Ventas y Pedidos · Clientes y promociones (administradores)
 *  Clientes que se siguen (sobre todo maestros de obra) con su cumpleaños.
 *  - Celular: agenda (próximos cumpleaños arriba, clientes abajo).
 *  - PC: cumpleaños a la izquierda y la tabla de clientes a la derecha.
 *  - El inicio muestra un aviso con los cumpleaños cercanos, según los días
 *    de anticipación de cada cliente, hasta que se marque "saludado".
 *  - El buscador encuentra clientes en la pestaña "Clientes" de la app y,
 *    por cédula o NIT, en Siigo, para traer sus datos y agregar el cumpleaños.
 *  Las promociones se agregarán más adelante.
 *  Se carga después de contabilidad.js (usa hoyISO y sus utilidades).
 * ========================================================================== */

S.cli = {
  lista: null,          // clientes de la pestaña "Clientes y cumpleaños"
  cargando: false, error: '', pedido: false,
  buscar: '', oficio: 'Todos', rango: 15,
  resultados: null, buscando: false, buscado: '',
  ficha: '',            // id del cliente abierto
  form: null,           // cliente que se está escribiendo
  guardando: false,
};

const CLI_OFICIOS = ['Maestro de obra', 'Contratista', 'Ferretería', 'Particular'];
const CLI_MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const CLI_MES_C = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const CLI_DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const ICC = {
  personas: (t) => I('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7"/><path d="M18 14.8c2 .7 3.2 2.4 3.6 5.2"/>', t || 30, 2.1),
  torta: (t) => I('<path d="M4 21h16"/><path d="M5 21v-7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7"/><path d="M5 16c2 1.5 4 1.5 7 0s5-1.5 7 0"/><path d="M12 12V8"/>', t || 26, 2.2),
  whatsapp: (t) => I('<path d="M21 12a9 9 0 0 1-13.5 7.8L3 21l1.2-4.4A9 9 0 1 1 21 12z"/>', t || 22, 2.2),
  tel: (t) => I('<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>', t || 22, 2.2),
};

const pad2 = (n) => String(n).padStart(2, '0');
const normC = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const masDiasC = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
const iniciales = (n) => String(n || '').trim().split(/\s+/).slice(0, 2).map((p) => p[0] || '').join('').toUpperCase();

/** Próximo cumpleaños: { fecha, dias, edad } o null si no tiene fecha. */
function proximoCumple(c, hoy) {
  if (!c.dia || !c.mes) return null;
  hoy = hoy || hoyISO();
  const mk = (y) => {
    let d = c.dia;
    if (c.mes === 2 && d === 29 && !((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0)) d = 28;
    return y + '-' + pad2(c.mes) + '-' + pad2(d);
  };
  const y = Number(hoy.slice(0, 4));
  let f = mk(y);
  if (f < hoy) f = mk(y + 1);
  const dias = Math.round((new Date(f + 'T12:00:00') - new Date(hoy + 'T12:00:00')) / 864e5);
  return { fecha: f, dias, edad: c.anio ? Number(f.slice(0, 4)) - c.anio : null };
}
/** Ya se saludó para este cumpleaños (en el mes anterior o el mismo día). */
function saludado(c, pc) { return !!(pc && c.ultimoSaludo && c.ultimoSaludo >= masDiasC(pc.fecha, -30) && c.ultimoSaludo <= pc.fecha); }
function cuandoTxt(pc) {
  if (!pc) return '';
  if (pc.dias === 0) return 'Hoy';
  if (pc.dias === 1) return 'Mañana';
  const dia = CLI_DIAS[new Date(pc.fecha + 'T12:00:00').getDay()];
  return 'En ' + pc.dias + ' días' + (pc.dias < 7 ? ' · ' + dia : '');
}
const fechaCumple = (c) => (c.dia && c.mes ? c.dia + ' ' + CLI_MES_C[c.mes - 1] : '');

/** Clientes cuyo cumpleaños está dentro de su aviso y aún no se han saludado. */
function avisosCumple() {
  const hoy = hoyISO();
  return (S.cli.lista || []).map((c) => ({ c, pc: proximoCumple(c, hoy) }))
    .filter((x) => x.pc && x.pc.dias <= (x.c.avisar || 7) && !saludado(x.c, x.pc))
    .sort((a, b) => a.pc.dias - b.pc.dias);
}

/* ------------------------------------------------------------- Datos */

function recibirClientes(lista) {
  S.cli.lista = lista || [];
  Almacen.guardar('clientes', { lista: S.cli.lista }).catch(() => {});
}

async function cargarClientes(silencioso) {
  const C = S.cli;
  if (C.cargando || !esAdmin()) return;
  if (!navigator.onLine) { if (!silencioso) { C.error = 'Sin señal: se muestran los últimos datos guardados.'; render(); } return; }
  C.cargando = true; C.pedido = true;
  if (!silencioso) { C.error = ''; render(); }
  try {
    const r = await api('clientesLista', {});
    recibirClientes(r.clientes);
    C.error = '';
  } catch (e) {
    if (e.codigo === 'NO_AUTORIZADO') S.sesionVencida = true;
    if (!silencioso) C.error = e.codigo === 'RED' ? 'No se pudo conectar. Se muestran los últimos datos guardados.' : e.message;
  } finally {
    C.cargando = false;
    if (['clientes', 'clienteFicha', 'inicio'].indexOf(vista()) >= 0) render();
  }
}

/** Lo llama el inicio después de pintarse: trae la lista una vez por sesión, sin bloquear. */
function cliAlInicio() {
  if (esAdmin() && !S.cli.pedido && !S.cli.cargando) cargarClientes(true);
}

/* ------------------------------------------------------- Piezas del inicio */

function htmlAvisoCumples() {
  if (!esAdmin()) return '';
  const a = avisosCumple();
  if (!a.length) return '';
  const p = a[0];
  const primero = p.pc.dias === 0 ? 'Hoy cumple ' + p.c.nombre : p.pc.dias === 1 ? 'Mañana cumple ' + p.c.nombre : p.c.nombre + ' cumple en ' + p.pc.dias + ' días';
  const resto = a.length - 1;
  return `<button type="button" class="cli-aviso" data-accion="irClientes">
    <span class="cli-aviso-ic">${ICC.torta(28)}</span>
    <span class="grow"><b>${h(primero)}</b><br><span class="pequeno">${resto ? 'Y ' + resto + (resto === 1 ? ' cumpleaños más por saludar' : ' cumpleaños más por saludar') : 'Toca para saludar'}</span></span>
    ${IC.sig(22)}</button>`;
}

function htmlBotonClientes() {
  if (!esAdmin()) return '';
  const n = avisosCumple().length;
  return `<button type="button" class="modo clientes" data-accion="irClientes">
    <span class="fila">${ICC.personas(40)}<span><span class="nombre" style="font-size:26px">Clientes y promociones</span>${n ? ` <span class="cli-num" aria-label="${n} cumpleaños por saludar">${n}</span>` : ''}<br><span class="desc">Maestros de obra, cumpleaños y saludos</span></span></span>
  </button>`;
}

/* ----------------------------------------------------------- Lista */

function htmlProximos(rango, conChips) {
  const hoy = hoyISO();
  const xs = (S.cli.lista || []).map((c) => ({ c, pc: proximoCumple(c, hoy) })).filter((x) => x.pc && x.pc.dias <= rango).sort((a, b) => a.pc.dias - b.pc.dias);
  const chip = (v, t) => `<button type="button" class="chip ${S.cli.rango === v ? 'sel' : ''}" data-accion="cliRango" data-v="${v}" aria-pressed="${S.cli.rango === v}">${t}</button>`;
  return `<section class="cli-prox">
    <div class="cli-prox-cab"><h2>Próximos cumpleaños</h2>${conChips ? '' : `<span class="pequeno tenue">Próximos ${rango} días</span>`}</div>
    ${conChips ? `<div class="chips">${chip(7, 'Esta semana')}${chip(15, '15 días')}${chip(31, 'Este mes')}</div>` : ''}
    ${!xs.length ? `<p class="tenue">${S.cli.lista ? 'Nadie cumple años en estos días.' : 'Cargando…'}</p>` : xs.map(({ c, pc }) => {
      const hoyEs = pc.dias === 0, ya = saludado(c, pc);
      return `<article class="cli-cumple ${hoyEs ? 'hoy' : ''}">
        <div class="cli-cumple-fila">
          <span class="cli-fecha ${hoyEs ? 'hoy' : ''}"><b>${Number(pc.fecha.slice(8))}</b><span>${CLI_MES_C[Number(pc.fecha.slice(5, 7)) - 1]}</span></span>
          <button type="button" class="cli-cumple-txt" data-accion="cliFicha" data-v="${h(c.id)}">
            <span class="cli-cuando">${h(cuandoTxt(pc).toUpperCase())}${ya ? ' · SALUDADO ✓' : ''}</span>
            <b class="cli-nombre">${h(c.nombre)}</b>
            <span class="pequeno tenue">${h([c.oficio, pc.edad ? 'cumple ' + pc.edad : '', c.municipio].filter(String).join(' · '))}</span>
          </button>
          ${!hoyEs && c.celular ? `<a class="cli-wa-ic" href="${h(enlaceWa(c))}" target="_blank" rel="noopener" aria-label="Escribir por WhatsApp a ${h(c.nombre)}">${ICC.whatsapp(22)}</a>` : ''}
        </div>
        ${hoyEs ? `<div class="cli-acciones">
          ${c.celular ? `<a class="btn chico verde" href="${h(enlaceWa(c))}" target="_blank" rel="noopener">${ICC.whatsapp(20)} WhatsApp</a>
          <a class="btn chico sec" href="tel:${h(c.celular)}">${ICC.tel(20)} Llamar</a>` : '<span class="pequeno tenue">Sin celular registrado</span>'}
        </div>
        <button type="button" class="cli-saludado ${ya ? 'ya' : ''}" data-accion="cliSaludado" data-v="${h(c.id)}" ${ya ? 'data-deshacer="1"' : ''}>${IC.check(20)} ${ya ? 'Saludado · deshacer' : 'Marcar como saludado'}</button>` : ''}
      </article>`;
    }).join('')}
  </section>`;
}

function enlaceWa(c) {
  const nombre = String(c.nombre || '').trim().split(/\s+/)[0] || '';
  const n = nombre ? nombre.charAt(0).toUpperCase() + nombre.slice(1).toLowerCase() : '';
  const t = '¡Feliz cumpleaños' + (n ? ', ' + n : '') + '! Te deseamos un gran día. Gracias por confiar en nosotros.';
  return 'https://wa.me/57' + String(c.celular || '').replace(/\D/g, '').slice(-10) + '?text=' + encodeURIComponent(t);
}

function clientesFiltrados() {
  const C = S.cli;
  const palabras = normC(C.buscar).split(/\s+/).filter(String);
  return (C.lista || []).filter((c) => (C.oficio === 'Todos' || c.oficio === C.oficio || (C.oficio === 'Otros' && CLI_OFICIOS.slice(0, 2).indexOf(c.oficio) < 0)) &&
    palabras.every((w) => normC(c.nombre + ' ' + c.ident + ' ' + c.celular + ' ' + c.municipio).includes(w)))
    .sort((a, b) => normC(a.nombre) < normC(b.nombre) ? -1 : 1);
}

function htmlResultadosBusqueda() {
  const C = S.cli;
  const q = C.buscar.trim();
  if (q.length < 3) return '';
  if (C.buscando) return '<p class="tenue">Buscando en Siigo y en los clientes de la app…</p>';
  if (C.resultados && C.buscado === q) {
    const rs = C.resultados.filter((r) => !r.registradoId);
    return `<section class="cli-encontrados"><h3>Encontrados para agregar</h3>
      ${!rs.length ? '<p class="tenue">No hay más clientes con esa búsqueda (los registrados ya están en la lista).</p>' : rs.map((r, i) => `
        <div class="cli-res"><span class="grow"><b>${h(r.nombre)}</b><br><span class="pequeno tenue">${h([r.ident ? 'C.C./NIT ' + r.ident : '', r.celular, r.municipio, r.fuente].filter(String).join(' · '))}</span></span>
          <button type="button" class="btn chico morado" data-accion="cliAgregarRes" data-i="${C.resultados.indexOf(r)}">Agregar cumpleaños</button></div>`).join('')}
    </section>`;
  }
  return `<button type="button" class="btn sec chico cli-buscar-mas" data-accion="cliBuscarFuera">${IC.buscar(20)} Buscar «${h(q)}» en Siigo y en los clientes de la app</button>`;
}

function htmlListaClientes(pc) {
  const xs = clientesFiltrados();
  const C = S.cli;
  const vacio = !xs.length ? `<p class="tenue" style="padding:12px 14px">${C.lista && C.lista.length ? 'Ningún cliente registrado coincide.' : 'Todavía no hay clientes. Búscalos arriba o toca «Nuevo».'}</p>` : '';
  const falta = (c) => `<button type="button" class="cli-falta" data-accion="cliEditar" data-v="${h(c.id)}">Falta cumpleaños · agregar</button>`;
  const lista = pc
    ? `<div class="cli-tabla"><table><thead><tr><th>Cliente</th><th>Oficio</th><th>Celular</th><th>Municipio</th><th>Cumpleaños</th><th><span class="oculto">Ficha</span></th></tr></thead><tbody>
      ${xs.map((c) => { const pc2 = proximoCumple(c); return `<tr class="${pc2 && pc2.dias === 0 ? 'hoy' : ''}">
        <td><b>${h(c.nombre)}</b>${c.ident ? `<br><span class="pequeno tenue">${h(c.ident)}</span>` : ''}</td><td>${h(c.oficio)}</td><td>${h(c.celular)}</td><td>${h(c.municipio)}</td>
        <td>${pc2 ? `<b>${h(fechaCumple(c))}</b> <span class="cli-falta-txt">${pc2.dias <= 31 ? h(cuandoTxt(pc2).toLowerCase()) : ''}</span>` : falta(c)}</td>
        <td class="num"><button type="button" class="enlace" data-accion="cliFicha" data-v="${h(c.id)}">Ver ficha</button></td></tr>`; }).join('')}
      </tbody></table>${vacio}</div>`
    : `<div class="cli-lista-cel">${xs.map((c) => `<div class="cli-fila">
        <button type="button" class="cli-fila-btn" data-accion="cliFicha" data-v="${h(c.id)}"><span class="cli-ini">${h(iniciales(c.nombre))}</span>
          <span class="grow"><b>${h(c.nombre)}</b><br><span class="pequeno tenue">${h([c.oficio, c.dia ? 'cumple ' + fechaCumple(c) : ''].filter(String).join(' · '))}</span></span>${IC.sig(20)}</button>
        ${c.dia ? '' : falta(c)}</div>`).join('')}${vacio}</div>`;
  return `${lista}${htmlResultadosBusqueda()}`;
}

function htmlClientesBloque(pc) {
  const C = S.cli;
  const chip = (v) => `<button type="button" class="chip ${C.oficio === v ? 'sel' : ''}" data-accion="cliOficioFiltro" data-v="${v}" aria-pressed="${C.oficio === v}">${v === 'Maestro de obra' ? 'Maestros de obra' : v === 'Contratista' ? 'Contratistas' : v}</button>`;
  return `<section class="cli-clientes">
    <div class="cli-prox-cab"><h2>Clientes <span class="tenue" style="font-weight:400;font-size:16px">${C.lista ? C.lista.length : ''}</span></h2>
      <button type="button" class="btn chico morado" data-accion="cliNuevo">${IC.mas(20)} Nuevo cliente</button></div>
    <label class="cli-campo"><span>Buscar</span><input type="search" id="cli-buscar" placeholder="Nombre, cédula o celular" value="${h(C.buscar)}" data-cli-buscar="1" autocomplete="off"></label>
    <div class="chips">${chip('Todos')}${chip('Maestro de obra')}${chip('Contratista')}${chip('Otros')}</div>
    <div id="cli-lista">${htmlListaClientes(pc)}</div>
  </section>`;
}

const barraCli = (sub, accion) => barra('Clientes y promociones', sub, { clase: 'morado', accionVolver: accion });

VISTAS.clientes = () => {
  const C = S.cli;
  if (!esAdmin()) return { barra: barraCli(''), cuerpo: '<div class="tarjeta amarilla"><h2>Solo para administradores</h2></div>' };
  const err = C.error ? `<div class="tarjeta alerta" style="padding:10px 12px"><b>${h(C.error)}</b></div>` : '';
  const sub = C.lista ? C.lista.length + (C.lista.length === 1 ? ' cliente' : ' clientes') : (C.cargando ? 'Cargando…' : '');
  if (esPC()) {
    return { ancho: true, barra: barraCli(sub), cuerpo: `${err}<div class="cli-pc"><div class="cli-pc-izq">${htmlProximos(C.rango, true)}</div><div class="cli-pc-der">${htmlClientesBloque(true)}</div></div>` };
  }
  return { barra: barraCli(sub), cuerpo: `${err}${htmlProximos(15, false)}${htmlClientesBloque(false)}` };
};

/* ----------------------------------------------------------- Ficha */

VISTAS.clienteFicha = () => {
  const c = (S.cli.lista || []).find((x) => x.id === S.cli.ficha);
  if (!c) return { barra: barraCli('Ficha'), cuerpo: '<p class="tenue">Ese cliente ya no está en la lista.</p>' };
  const pc = proximoCumple(c), ya = saludado(c, pc);
  const dato = (t, v) => `<div class="cli-dato"><span class="tenue">${t}</span><b>${v ? h(v) : '<span class="tenue" style="font-weight:400">—</span>'}</b></div>`;
  return {
    ancho: esPC(),
    barra: barraCli('Ficha del cliente'),
    cuerpo: `<div class="cli-ficha">
      <section class="panel">
        <div class="cli-ficha-cab"><span class="cli-ini grande">${h(iniciales(c.nombre))}</span>
          <span class="grow"><h1 style="font-size:24px">${h(c.nombre)}</h1><span class="tenue">${h([c.oficio, c.municipio].filter(String).join(' · '))}</span></span>
          <button type="button" class="btn-borde" data-accion="cliEditar" data-v="${h(c.id)}">${IC.lapiz(20)} Editar</button></div>
        ${pc ? `<div class="cli-cumple-caja ${pc.dias <= (c.avisar || 7) ? 'cerca' : ''}">${ICC.torta(26)}<span class="grow"><b>${pc.dias === 0 ? 'Hoy cumple' + (pc.edad ? ' ' + pc.edad + ' años' : ' años') : 'Cumpleaños: ' + c.dia + ' de ' + CLI_MESES[c.mes - 1]}</b><br>
            <span class="pequeno">${pc.dias === 0 ? c.dia + ' de ' + CLI_MESES[c.mes - 1] : cuandoTxt(pc) + (pc.edad ? ' · cumplirá ' + pc.edad : '')} · avisar ${c.avisar || 7} días antes</span></span></div>`
          : `<button type="button" class="cli-falta grande" data-accion="cliEditar" data-v="${h(c.id)}">Falta la fecha de cumpleaños · agregarla</button>`}
        <div class="cli-acciones">
          ${c.celular ? `<a class="btn verde" href="${h(enlaceWa(c))}" target="_blank" rel="noopener">${ICC.whatsapp(22)} ${pc && pc.dias === 0 ? 'Saludar por WhatsApp' : 'WhatsApp'}</a>
            <a class="btn sec" href="tel:${h(c.celular)}">${ICC.tel(22)} Llamar</a>` : '<span class="tenue">Sin celular: agrégalo con «Editar» para escribirle por WhatsApp.</span>'}
        </div>
        ${pc ? `<button type="button" class="cli-saludado ${ya ? 'ya' : ''}" data-accion="cliSaludado" data-v="${h(c.id)}" ${ya ? 'data-deshacer="1"' : ''}>${IC.check(20)} ${ya ? 'Saludado el ' + h(c.ultimoSaludo.slice(8) + '/' + c.ultimoSaludo.slice(5, 7)) + (c.saludadoPor ? ' por ' + h(c.saludadoPor) : '') + ' · deshacer' : 'Marcar como saludado'}</button>` : ''}
      </section>
      <section class="panel">
        <h2>Datos</h2>
        ${dato('Celular', c.celular)}${dato('Cédula o NIT', c.ident)}${dato('Oficio', c.oficio)}${dato('Municipio', c.municipio)}
        ${c.anio ? dato('Año de nacimiento', String(c.anio)) : ''}
        <div class="cli-dato col"><span class="tenue">Notas</span><span>${c.notas ? h(c.notas) : '<span class="tenue">—</span>'}</span></div>
        <span class="pequeno tenue">Origen: ${h(c.origen || 'Manual')}</span>
      </section>
    </div>`,
  };
};

/* ------------------------------------------------------- Formulario */

function nuevoForm(base) {
  return Object.assign({ id: '', nombre: '', ident: '', celular: '', oficio: 'Maestro de obra', municipio: '', dia: '', mes: '', anio: '', avisar: 7, notas: '', origen: 'Manual' }, base || {});
}

VISTAS.clienteForm = () => {
  const F = S.cli.form || (S.cli.form = nuevoForm());
  const campo = (k, t, extra, ayuda) => `<label class="cli-campo"><span>${t}${ayuda ? ` <span class="tenue" style="font-weight:400;font-size:14px">${ayuda}</span>` : ''}</span><input ${extra || 'type="text"'} value="${h(F[k])}" data-cli-f="${k}" autocomplete="off"></label>`;
  const oficio = (v) => `<button type="button" class="cli-opcion ${F.oficio === v ? 'sel' : ''}" data-accion="cliOficio" data-v="${v}" aria-pressed="${F.oficio === v}">${v}</button>`;
  const aviso = (v) => `<button type="button" class="cli-opcion ${Number(F.avisar) === v ? 'sel' : ''}" data-accion="cliAvisar" data-v="${v}" aria-pressed="${Number(F.avisar) === v}">${v} días antes</button>`;
  return {
    ancho: esPC(),
    barra: barraCli(F.id ? 'Editar cliente' : 'Nuevo cliente'),
    cuerpo: `<form class="cli-form" data-cli-form="1">
      ${F.origen && F.origen !== 'Manual' && !F.id ? `<div class="tarjeta" style="padding:10px 14px"><b>Datos traídos de ${h(F.origen)}</b><span class="pequeno tenue">Revísalos y agrega el cumpleaños.</span></div>` : ''}
      <section class="panel">
        <h2>Datos básicos</h2>
        ${campo('nombre', 'Nombre completo', 'type="text" maxlength="120" placeholder="Ej.: Pedro Ramírez"')}
        ${campo('celular', 'Celular', 'type="tel" inputmode="numeric" maxlength="20" placeholder="310 000 0000"')}
        ${campo('ident', 'Cédula o NIT', 'type="text" inputmode="numeric" maxlength="20"', 'Opcional')}
        <fieldset class="cli-grupo"><legend>Oficio</legend><div class="cli-opciones dos">${CLI_OFICIOS.map(oficio).join('')}</div></fieldset>
        ${campo('municipio', 'Municipio', 'type="text" maxlength="60" placeholder="Ej.: Samacá"')}
      </section>
      <section class="panel cli-panel-cumple">
        <h2>Cumpleaños</h2>
        <div class="cli-fecha-campos">
          <label class="cli-campo"><span>Día</span><input type="number" min="1" max="31" inputmode="numeric" value="${h(F.dia)}" data-cli-f="dia" class="centro"></label>
          <label class="cli-campo"><span>Mes</span><select data-cli-f="mes"><option value="">Elige…</option>${CLI_MESES.map((m, i) => `<option value="${i + 1}" ${Number(F.mes) === i + 1 ? 'selected' : ''}>${m.charAt(0).toUpperCase() + m.slice(1)}</option>`).join('')}</select></label>
        </div>
        ${campo('anio', 'Año de nacimiento', 'type="number" min="1900" inputmode="numeric" placeholder="Ej.: 1974"', 'Opcional · para saber cuántos cumple')}
        <fieldset class="cli-grupo"><legend>Avisarme</legend><div class="cli-opciones tres">${[3, 7, 15].map(aviso).join('')}</div></fieldset>
      </section>
      <label class="cli-campo"><span>Notas <span class="tenue" style="font-weight:400;font-size:14px">Opcional</span></span><textarea maxlength="500" rows="3" data-cli-f="notas" placeholder="Ej.: trabaja en obras de Samacá, prefiere WhatsApp">${h(F.notas)}</textarea></label>
      <button type="submit" class="btn morado" ${S.cli.guardando ? 'disabled' : ''}>${S.cli.guardando ? 'Guardando…' : F.id ? 'Guardar cambios' : 'Guardar cliente'}</button>
    </form>`,
  };
};

async function guardarClienteForm() {
  const C = S.cli, F = C.form;
  if (!F || C.guardando) return;
  if (!String(F.nombre).trim()) { aviso('Escribe el nombre del cliente.', true); return; }
  if ((F.dia === '' || !F.mes) && (F.dia !== '' || F.mes)) { aviso('Para el cumpleaños escribe el día y elige el mes.', true); return; }
  if (!navigator.onLine) { aviso('Sin señal: se necesita conexión para guardar.', true); return; }
  C.guardando = true; render();
  try {
    const r = await api('clienteGuardar', { cliente: F });
    recibirClientes(r.clientes);
    C.form = null; C.ficha = r.id; C.resultados = null;
    aviso(F.id ? 'Cliente actualizado.' : 'Cliente guardado.');
    S.pila[S.pila.length - 1] = 'clienteFicha';
  } catch (e) {
    if (e.codigo === 'NO_AUTORIZADO') S.sesionVencida = true;
    aviso(e.codigo === 'RED' ? 'No se pudo guardar: sin conexión.' : e.message, true);
  } finally {
    C.guardando = false; render();
  }
}

/* --------------------------------------------------------- Acciones */

Object.assign(ACCIONES, {
  irClientes() {
    if (vista() !== 'clientes') ir('clientes'); else render();
    if (!S.cli.lista) Almacen.leer('clientes').then((g) => { if (g && g.lista && !S.cli.lista) { S.cli.lista = g.lista; render(); } }).catch(() => {});
    cargarClientes(false);
  },
  cliRango(d) { S.cli.rango = Number(d.v) || 15; render(); },
  cliOficioFiltro(d) { S.cli.oficio = d.v; refrescarLista(); render(); },
  cliFicha(d) { S.cli.ficha = d.v; ir('clienteFicha'); },
  cliNuevo() { S.cli.form = nuevoForm({ nombre: /\d/.test(S.cli.buscar) ? '' : S.cli.buscar.trim() }); ir('clienteForm'); },
  cliEditar(d) {
    const c = (S.cli.lista || []).find((x) => x.id === d.v);
    if (!c) return;
    S.cli.form = nuevoForm({ id: c.id, nombre: c.nombre, ident: c.ident, celular: c.celular, oficio: c.oficio, municipio: c.municipio,
      dia: c.dia || '', mes: c.mes || '', anio: c.anio || '', avisar: c.avisar || 7, notas: c.notas, origen: c.origen });
    ir('clienteForm');
  },
  cliAgregarRes(d) {
    const r = (S.cli.resultados || [])[Number(d.i)];
    if (!r) return;
    S.cli.form = nuevoForm({ nombre: r.nombre, ident: r.ident, celular: r.celular, municipio: r.municipio, origen: r.fuente });
    ir('clienteForm');
  },
  cliOficio(d) { S.cli.form.oficio = d.v; render(); },
  cliAvisar(d) { S.cli.form.avisar = Number(d.v); render(); },
  async cliBuscarFuera() {
    const C = S.cli, q = C.buscar.trim();
    if (q.length < 3 || C.buscando) return;
    if (!navigator.onLine) { aviso('Sin señal: se necesita conexión para buscar en Siigo.', true); return; }
    C.buscando = true; refrescarLista();
    try {
      const r = await api('clientesBuscar', { q });
      C.resultados = r.resultados || []; C.buscado = q;
    } catch (e) {
      aviso(e.codigo === 'RED' ? 'No se pudo buscar: sin conexión.' : e.message, true);
    } finally {
      C.buscando = false; refrescarLista();
    }
  },
  async cliSaludado(d) {
    if (!navigator.onLine) { aviso('Sin señal: se necesita conexión.', true); return; }
    try {
      const r = await api('clienteSaludado', { id: d.v, deshacer: !!d.deshacer });
      recibirClientes(r.clientes);
      aviso(d.deshacer ? 'Se quitó la marca de saludado.' : 'Listo: marcado como saludado.');
    } catch (e) {
      aviso(e.codigo === 'RED' ? 'Sin conexión.' : e.message, true);
    }
    render();
  },
});

function refrescarLista() {
  const el = document.getElementById('cli-lista');
  if (el) el.innerHTML = htmlListaClientes(esPC() && vista() === 'clientes');
}

appEl.addEventListener('input', (e) => {
  const el = e.target;
  if (!el.dataset) return;
  if (el.dataset.cliBuscar) { S.cli.buscar = el.value; if (S.cli.buscado !== el.value.trim()) S.cli.resultados = null; refrescarLista(); return; }
  if (el.dataset.cliF && S.cli.form) S.cli.form[el.dataset.cliF] = el.value;
});
appEl.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset && el.dataset.cliF && S.cli.form) S.cli.form[el.dataset.cliF] = el.value;
});
appEl.addEventListener('submit', (e) => {
  if (e.target.dataset && e.target.dataset.cliForm) { e.preventDefault(); guardarClienteForm(); }
});
appEl.addEventListener('keydown', (e) => {
  const el = e.target;
  if (e.key === 'Enter' && el.dataset && el.dataset.cliBuscar) { e.preventDefault(); ACCIONES.cliBuscarFuera(); }
});

Almacen.leer('clientes').then((g) => { if (g && g.lista && !S.cli.lista) { S.cli.lista = g.lista; if (vista() === 'inicio') render(); } }).catch(() => {});
