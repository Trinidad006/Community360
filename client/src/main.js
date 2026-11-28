import "./styles.css";

const TOKEN_KEY = "c360_token";
const COLORES = ["#2f6fed", "#0e8f8a", "#c47d28", "#6b5bd6", "#c44b73", "#3aa0d8", "#b56b3a", "#5b7cff"];
const COLOR_FIJO = {
  en_riesgo: "#c47d28",
  activo: "#0e8f8a",
  inactivo: "#8d95a8",
  mensaje: "#2f6fed",
  comentario: "#0e8f8a",
  reaccion: "#c47d28",
  respuesta_encuesta: "#6b5bd6",
  rsvp_evento: "#c44b73",
};

function colorDe(label, index) {
  return COLOR_FIJO[label] || COLORES[index % COLORES.length];
}

const state = {
  usuarios: [],
  interacciones: [],
  cuarentena: [],
  seccion: "resumen",
  canal: "",
  comunidad: "todos",
  riesgo: "en_riesgo",
  limite: 8,
  usuario: null,
  formulas: false,
  busqueda: "",
  socket: null,
};

let generacionSocket = 0;

const $ = (id) => document.getElementById(id);

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function contar(items, keyFn) {
  const map = new Map();
  items.forEach((item) => {
    const key = keyFn(item);
    if (!key) return;
    map.set(key, (map.get(key) || 0) + 1);
  });
  return [...map.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value);
}

function media(nums) {
  if (!nums.length) return 0;
  return nums.reduce((sum, n) => sum + n, 0) / nums.length;
}

function pct(part, total) {
  if (!total) return "0%";
  return `${((part / total) * 100).toFixed(1)}%`;
}

function etiqueta(texto) {
  return String(texto || "")
    .replaceAll("_", " ")
    .replace(/^./, (c) => c.toUpperCase());
}

function pillEstatus(estatus) {
  const clase = estatus === "activo" ? "ok" : estatus === "inactivo" ? "bad" : "warn";
  return `<span class="pill ${clase}">${esc(etiqueta(estatus))}</span>`;
}

function barras(items) {
  if (!items.length) return `<p class="empty">Sin registros para este filtro.</p>`;
  const max = Math.max(...items.map((item) => item.value), 1);
  return items.map((item, index) => `
    <div class="bar-row">
      <span>${esc(etiqueta(item.label))}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${(item.value / max) * 100}%;background:${colorDe(item.label, index)}"></div></div>
      <span class="bar-value">${item.value}</span>
    </div>
  `).join("");
}

function dona(items) {
  const total = items.reduce((sum, item) => sum + item.value, 0) || 1;
  const radio = 68;
  const circ = 2 * Math.PI * radio;
  let offset = 0;
  const arcos = items.map((item, index) => {
    const len = (item.value / total) * circ;
    const gap = items.length > 1 ? 3 : 0;
    const visible = Math.max(len - gap, 0);
    const arco = `
      <circle cx="100" cy="100" r="${radio}" fill="none"
        stroke="${colorDe(item.label, index)}" stroke-width="22"
        stroke-dasharray="${visible} ${circ - visible}"
        stroke-dashoffset="${-offset}"></circle>`;
    offset += len;
    return arco;
  }).join("");
  const leyenda = items.map((item, index) => `
    <div><i style="background:${colorDe(item.label, index)}"></i>${esc(etiqueta(item.label))} · ${item.value}</div>
  `).join("");
  return `
    <div class="donut-wrap">
      <svg viewBox="0 0 200 200" aria-hidden="true">
        <g transform="rotate(-90 100 100)">${arcos}</g>
        <text x="100" y="96" text-anchor="middle" font-size="28" font-weight="700" fill="#f5f5f7">${total}</text>
        <text x="100" y="116" text-anchor="middle" font-size="12" fill="#a1a1aa">total</text>
      </svg>
      <div class="legend">${leyenda}</div>
    </div>`;
}

function calor(interacciones) {
  const dias = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
  const franjas = ["00–06", "06–12", "12–18", "18–24"];
  const matriz = dias.map(() => franjas.map(() => 0));
  interacciones.forEach((item) => {
    const fecha = new Date(item.fecha_hora);
    if (Number.isNaN(fecha.getTime())) return;
    const dia = (fecha.getUTCDay() + 6) % 7;
    const franja = Math.min(3, Math.floor(fecha.getUTCHours() / 6));
    matriz[dia][franja] += 1;
  });
  const max = Math.max(...matriz.flat(), 1);
  const head = franjas.map((franja) => `<div class="h">${franja}</div>`).join("");
  const body = matriz.map((fila, dia) => `
    <div class="h">${dias[dia]}</div>
    ${fila.map((valor) => {
      const t = valor ? 0.18 + (valor / max) * 0.82 : 0;
      const mezcla = [42, 45, 52].map((canal, i) => {
        const destino = [92, 158, 255][i];
        return Math.round(canal + (destino - canal) * t);
      });
      const fondo = `rgb(${mezcla.join(",")})`;
      const color = t > 0.55 ? "#fff" : "#d5d8e0";
      return `<div class="cell" title="${dias[dia]} ${valor}" style="background:${fondo};color:${color};display:grid;place-items:center;">${valor || ""}</div>`;
    }).join("")}
  `).join("");
  return `<div class="heat"><div></div>${head}${body}</div>`;
}

function usuariosFiltrados() {
  return state.usuarios.filter((usuario) => {
    if (state.comunidad === "artistas") return usuario.es_artista;
    if (state.comunidad === "consentimiento") return usuario.consentimiento_datos;
    if (state.comunidad === "anonimos") return !usuario.consentimiento_datos;
    return true;
  });
}

function interaccionesFiltradas() {
  if (!state.canal) return state.interacciones;
  return state.interacciones.filter((item) => item.canal === state.canal);
}

function botones(opciones, actual, accion) {
  return `<div class="filters">${opciones.map(([id, label]) => `
    <button type="button" class="btn ${actual === id ? "btn-fill" : "btn-plain"}" data-action="${accion}" data-value="${esc(id)}">${esc(label)}</button>
  `).join("")}</div>`;
}

function formulas() {
  if (!state.formulas) return "";
  const miembros = state.usuarios.length;
  const riesgo = state.usuarios.filter((u) => u.estatus === "en_riesgo").length;
  const validas = state.interacciones.length;
  const rechazo = state.cuarentena.length;
  return `
    <div class="card">
      <h2>Cómo se calculan</h2>
      <div class="note">
        <p>Miembros = usuarios aceptados después de quitar duplicados de id y alias. Ahora: ${miembros}.</p>
        <p>Tasa de riesgo = usuarios con estatus en riesgo / miembros. Ahora: ${pct(riesgo, miembros)}.</p>
        <p>Sentimiento = promedio del campo sentimiento en interacciones válidas.</p>
        <p>Cuarentena = interacciones cuyo id de usuario no existe en el padrón. No se borran. Ahora: ${rechazo} de ${validas + rechazo}.</p>
        <p>La ubicación solo aparece si consentimiento de datos es sí.</p>
      </div>
    </div>`;
}

function vistaResumen() {
  const miembros = state.usuarios.length;
  const riesgo = state.usuarios.filter((u) => u.estatus === "en_riesgo").length;
  const sentimiento = media(state.interacciones.map((item) => Number(item.sentimiento) || 0));
  const artistas = state.usuarios.filter((u) => u.es_artista).length;
  return `
    <h1 class="page-title">Resumen</h1>
    <p class="sub">Lectura histórica del padrón depurado y de las interacciones válidas.</p>
    <div class="filters">
      <button type="button" class="btn ${state.formulas ? "btn-fill" : "btn-tint"}" data-action="formulas">Cómo se calculan</button>
    </div>
    <section class="stats">
      <article class="stat stat-ink"><b>${miembros}</b><span>Miembros</span></article>
      <article class="stat stat-teal"><b>${state.interacciones.length}</b><span>Interacciones válidas</span></article>
      <article class="stat stat-amber"><b>${state.cuarentena.length}</b><span>En cuarentena</span></article>
      <article class="stat stat-rose"><b>${pct(riesgo, miembros)}</b><span>Tasa de riesgo · ${riesgo}</span></article>
    </section>
    ${formulas()}
    <div class="grid-2">
      <article class="card">
        <h2>Estatus</h2>
        ${dona(contar(state.usuarios, (u) => u.estatus))}
      </article>
      <article class="card">
        <h2>Plataforma principal</h2>
        ${barras(contar(state.usuarios, (u) => u.plataforma_principal))}
        <p class="note">Sentimiento medio de interacciones: ${sentimiento.toFixed(2)}. Artistas: ${artistas}.</p>
      </article>
    </div>`;
}

function vistaComunidad() {
  const lista = usuariosFiltrados();
  return `
    <h1 class="page-title">Comunidad</h1>
    <p class="sub">${lista.length} miembros en este corte.</p>
    ${botones([
      ["todos", "Todos"],
      ["artistas", "Artistas"],
      ["consentimiento", "Con consentimiento"],
      ["anonimos", "Sin ubicación"],
    ], state.comunidad, "comunidad")}
    <div class="grid-2">
      <article class="card"><h2>Interés principal</h2>${barras(contar(lista, (u) => u.interes_principal))}</article>
      <article class="card">
        <h2>Edad y especie</h2>
        ${barras(contar(lista, (u) => u.rango_edad))}
        ${barras(contar(lista, (u) => u.especie_fursona).slice(0, 6))}
      </article>
    </div>`;
}

function vistaActividad() {
  const lista = interaccionesFiltradas();
  const canales = [["", "Todos"], ...contar(state.interacciones, (item) => item.canal).map((item) => [item.label, etiqueta(item.label)])];
  const sentimiento = media(lista.map((item) => Number(item.sentimiento) || 0));
  return `
    <h1 class="page-title">Actividad</h1>
    <p class="sub">${lista.length} interacciones · sentimiento medio ${sentimiento.toFixed(2)}</p>
    ${botones(canales, state.canal, "canal")}
    <div class="grid-2">
      <article class="card"><h2>Tipo</h2>${dona(contar(lista, (item) => item.tipo))}</article>
      <article class="card"><h2>Tema</h2>${barras(contar(lista, (item) => item.tema))}</article>
    </div>
    <article class="card">
      <h2>Mapa de calor</h2>
      <p class="note">Conteo de interacciones por día y franja horaria, en UTC.</p>
      ${calor(lista)}
    </article>`;
}

function vistaRiesgo() {
  const lista = state.usuarios
    .filter((usuario) => usuario.estatus === state.riesgo)
    .sort((a, b) => (a.metricas?.sentimiento_promedio || 0) - (b.metricas?.sentimiento_promedio || 0));
  const visibles = lista.slice(0, state.limite);
  const filas = visibles.map((usuario) => `
    <button type="button" class="btn row ${usuario.estatus === "activo" ? "ok" : usuario.estatus === "inactivo" ? "bad" : "warn"}" data-action="usuario" data-value="${esc(usuario.id_usuario)}">
      <span>
        <strong>${esc(usuario.alias)}</strong>
        <small>${esc(usuario.interes_principal)} · ${esc(usuario.plataforma_principal)} · sentimiento ${(usuario.metricas?.sentimiento_promedio ?? 0).toFixed(2)}</small>
      </span>
      ${pillEstatus(usuario.estatus)}
    </button>
  `).join("");
  const mas = lista.length > state.limite
    ? `<button type="button" class="btn btn-tint" data-action="mas">Mostrar más</button>`
    : "";
  return `
    <h1 class="page-title">Participación</h1>
    <p class="sub">${lista.length} miembros con este estatus, del sentimiento más bajo al más alto.</p>
    ${botones([
      ["en_riesgo", "En riesgo"],
      ["inactivo", "Inactivos"],
      ["activo", "Activos"],
    ], state.riesgo, "riesgo")}
    <div class="list">${filas || `<p class="empty">Sin miembros en este estatus.</p>`}</div>
    <div class="filters" style="margin-top:12px">${mas}</div>`;
}

function filaMiembro(usuario) {
  return `
    <button type="button" class="btn row" data-action="usuario" data-value="${esc(usuario.id_usuario)}">
      <span>
        <strong>${esc(usuario.alias)}</strong>
        <small>${esc(usuario.id_usuario)} · ${esc(usuario.interes_principal)} · ${esc(usuario.plataforma_principal)}</small>
      </span>
      ${pillEstatus(usuario.estatus)}
    </button>`;
}

function vistaBusqueda() {
  const q = state.busqueda.toLowerCase();
  const incluye = (...valores) => valores.some((valor) => String(valor ?? "").toLowerCase().includes(q));
  const miembros = state.usuarios.filter((usuario) => incluye(
    usuario.alias,
    usuario.id_usuario,
    usuario.interes_principal,
    usuario.plataforma_principal,
    usuario.estatus,
  ));
  const actividad = state.interacciones.filter((item) => incluye(
    item.id_interaccion,
    item.id_usuario,
    item.canal,
    item.tipo,
    item.tema,
    item.texto,
  ));
  const retenidas = state.cuarentena.filter((item) => incluye(
    item.id_interaccion,
    item.id_usuario_referido,
    item.motivo,
    item.registro_original && item.registro_original.canal,
    item.registro_original && item.registro_original.tema,
  ));
  const bloque = (titulo, filas, vacio) => `
    <article class="card">
      <h2>${titulo}</h2>
      <div class="list">${filas || `<p class="empty">${vacio}</p>`}</div>
    </article>`;
  return `
    <h1 class="page-title">Búsqueda</h1>
    <p class="sub">${miembros.length + actividad.length + retenidas.length} coincidencias para “${esc(state.busqueda)}”.</p>
    ${bloque("Miembros", miembros.slice(0, 8).map(filaMiembro).join(""), "Ningún miembro coincide.")}
    ${bloque("Interacciones", actividad.slice(0, 8).map((item) => `
      <div class="btn row">
        <span>
          <strong>${esc(item.id_interaccion)}</strong>
          <small>${esc(item.canal)} · ${esc(etiqueta(item.tipo))} · ${esc(item.tema)} · ${esc(item.id_usuario)}</small>
        </span>
      </div>`).join(""), "Ninguna interacción coincide.")}
    ${bloque("Cuarentena", retenidas.slice(0, 8).map((item) => `
      <div class="btn row">
        <span>
          <strong>${esc(item.id_interaccion)}</strong>
          <small>${esc(item.id_usuario_referido)} · ${esc(item.motivo)}</small>
        </span>
      </div>`).join(""), "Nada en cuarentena coincide.")}`;
}

function pintar() {
  const nav = [
    ["resumen", "Resumen"],
    ["comunidad", "Comunidad"],
    ["actividad", "Actividad"],
    ["riesgo", "Participación"],
  ];
  $("nav").innerHTML = nav.map(([id, label]) => `
    <button type="button" class="btn ${state.seccion === id ? "is-on" : ""}" data-action="seccion" data-value="${id}">${label}</button>
  `).join("");
  const vistas = {
    resumen: vistaResumen,
    comunidad: vistaComunidad,
    actividad: vistaActividad,
    riesgo: vistaRiesgo,
  };
  $("view").innerHTML = state.busqueda ? vistaBusqueda() : vistas[state.seccion]();
  pintarFicha();
}

function pintarFicha() {
  const sheet = $("sheet");
  if (!state.usuario) {
    sheet.hidden = true;
    sheet.innerHTML = "";
    return;
  }
  const usuario = state.usuarios.find((item) => item.id_usuario === state.usuario);
  if (!usuario) return;
  const ubicacion = usuario.ubicacion
    ? `${usuario.ubicacion.ciudad || ""}, ${usuario.ubicacion.estado || ""}, ${usuario.ubicacion.pais || ""}`
    : "Oculta: no hay consentimiento para datos geográficos.";
  const metricas = usuario.metricas || {};
  sheet.hidden = false;
  sheet.innerHTML = `
    <div class="sheet-card" role="dialog" aria-modal="true" aria-labelledby="ficha-titulo">
      ${pillEstatus(usuario.estatus)}
      <h2 id="ficha-titulo">${esc(usuario.alias)}</h2>
      <p class="note">${esc(usuario.id_usuario)} · ingresó ${esc((usuario.fecha_ingreso || "").slice(0, 10))}</p>
      <div class="meta">
        <div><span>Interés</span><b>${esc(usuario.interes_principal)}</b></div>
        <div><span>Plataforma</span><b>${esc(usuario.plataforma_principal)}</b></div>
        <div><span>Mensajes 30 días</span><b>${metricas.mensajes_30d ?? 0}</b></div>
        <div><span>Reacciones 30 días</span><b>${metricas.reacciones_30d ?? 0}</b></div>
        <div><span>Eventos</span><b>${metricas.eventos_asistidos ?? 0}</b></div>
        <div><span>Sentimiento</span><b>${(metricas.sentimiento_promedio ?? 0).toFixed(2)}</b></div>
      </div>
      <p class="note">Ubicación: ${esc(ubicacion)}</p>
      <div class="actions">
        <button type="button" class="btn btn-fill" data-action="cerrar">Cerrar</button>
      </div>
    </div>`;
}

function mostrarApp(visible) {
  $("login").hidden = visible;
  $("app").hidden = !visible;
}

function token() {
  return sessionStorage.getItem(TOKEN_KEY) || "";
}

async function api(ruta, opciones = {}) {
  const headers = new Headers(opciones.headers || {});
  if (token()) headers.set("Authorization", `Bearer ${token()}`);
  if (opciones.body) headers.set("Content-Type", "application/json");
  const respuesta = await fetch(ruta, { ...opciones, headers });
  if (respuesta.status === 401) {
    sessionStorage.removeItem(TOKEN_KEY);
    mostrarApp(false);
    throw new Error("sesion");
  }
  return respuesta;
}

const AVISOS = {
  creada: "Nueva interacción",
  actualizada: "Interacción actualizada",
  eliminada: "Interacción eliminada",
  cuarentena: "Pasó a cuarentena",
};

function marcarVivo(estado, texto) {
  const nodo = $("en-vivo");
  nodo.hidden = false;
  nodo.dataset.estado = estado;
  nodo.textContent = texto;
}

function horaLocal(valor) {
  const fecha = valor ? new Date(valor) : new Date();
  if (Number.isNaN(fecha.getTime())) return String(valor || "");
  return fecha.toLocaleString("es-MX", { hour12: false });
}

function registrarAviso(dato) {
  const interaccion = dato.interaccion || dato.cuarentena || {};
  const id = interaccion.id_interaccion || "sin id";
  const usuario = interaccion.id_usuario || interaccion.id_usuario_referido || "sin usuario";
  const hecho = interaccion.fecha_hora || interaccion.fecha_registro || "";
  const item = document.createElement("li");
  item.textContent = `${horaLocal()} · ${AVISOS[dato.evento] || "Aviso"} · ${id} · usuario ${usuario}${hecho ? ` · hecho a las ${horaLocal(hecho)}` : ""}`;
  $("bitacora-lista").prepend(item);
  $("bitacora-vacio").hidden = true;
}

function cortarTiempoReal() {
  generacionSocket += 1;
  if (state.socket) {
    state.socket.onclose = null;
    state.socket.close();
    state.socket = null;
  }
  $("en-vivo").hidden = true;
}

function conectarTiempoReal() {
  if (state.socket && state.socket.readyState < 2) return;
  const generacion = ++generacionSocket;
  const protocolo = location.protocol === "https:" ? "wss" : "ws";
  const socket = new WebSocket(`${protocolo}://${location.host}/api/tiempo-real?token=${encodeURIComponent(token())}`);
  state.socket = socket;
  socket.onopen = () => marcarVivo("on", "En vivo");
  socket.onmessage = (mensaje) => {
    let dato = {};
    try {
      dato = JSON.parse(mensaje.data) || {};
    } catch {
      dato = {};
    }
    marcarVivo("on", AVISOS[dato.evento] || "En vivo");
    registrarAviso(dato);
    cargar(true).catch(() => {});
  };
  socket.onclose = () => {
    if (state.socket === socket) state.socket = null;
    if (generacion !== generacionSocket) return;
    marcarVivo("retry", "Reconectando");
    setTimeout(() => {
      if (generacion === generacionSocket) conectarTiempoReal();
    }, 2000);
  };
}

async function cargar(silencioso = false) {
  if (!silencioso) $("view").innerHTML = `<p class="sub">Cargando datos…</p>`;
  const rutas = ["/api/usuarios", "/api/interacciones", "/api/cuarentena"];
  const respuestas = await Promise.all(rutas.map((ruta) => api(ruta)));
  const fallo = respuestas.find((respuesta) => !respuesta.ok);
  if (fallo) {
    let detalle = "La API no entregó los datos del panel.";
    try {
      const cuerpo = await fallo.json();
      if (cuerpo && cuerpo.error) detalle = cuerpo.error;
    } catch {
      /* la respuesta no trae JSON */
    }
    const error = new Error(detalle);
    error.detalle = detalle;
    throw error;
  }
  const [usuarios, interacciones, cuarentena] = await Promise.all(respuestas.map((respuesta) => respuesta.json()));
  state.usuarios = usuarios.datos;
  state.interacciones = interacciones.datos;
  state.cuarentena = cuarentena.datos;
  pintar();
  conectarTiempoReal();
}

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) {
    if (event.target.id === "sheet") {
      state.usuario = null;
      pintarFicha();
    }
    return;
  }
  const action = button.dataset.action;
  const value = button.dataset.value ?? "";
  if (action === "seccion") {
    state.seccion = value;
    state.limite = 8;
  } else if (action === "canal") {
    state.canal = value;
  } else if (action === "comunidad") {
    state.comunidad = value;
  } else if (action === "riesgo") {
    state.riesgo = value;
    state.limite = 8;
  } else if (action === "mas") {
    state.limite += 8;
  } else if (action === "usuario") {
    state.usuario = value;
    pintarFicha();
    return;
  } else if (action === "cerrar") {
    state.usuario = null;
    pintarFicha();
    return;
  } else if (action === "formulas") {
    state.formulas = !state.formulas;
  }
  pintar();
});

$("buscar").addEventListener("input", (event) => {
  state.busqueda = event.target.value.trim();
  if (state.usuarios.length || state.interacciones.length || state.cuarentena.length) pintar();
});

$("logout").addEventListener("click", () => {
  const aviso = token() ? api("/api/auth/logout", { method: "POST" }) : Promise.resolve();
  aviso.finally(() => {
    sessionStorage.removeItem(TOKEN_KEY);
    cortarTiempoReal();
    state.usuario = null;
    state.busqueda = "";
    $("buscar").value = "";
    $("bitacora-lista").replaceChildren();
    $("bitacora-vacio").hidden = false;
    mostrarApp(false);
  });
});

$("login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const usuario = $("usuario").value.trim();
  const clave = $("clave").value;
  const error = $("login-error");
  error.textContent = "Usuario o contraseña incorrectos.";
  try {
    const respuesta = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usuario, clave }),
    });
    if (!respuesta.ok) {
      const data = await respuesta.json().catch(() => ({}));
      error.textContent = data.error || "Usuario o contraseña incorrectos.";
      error.hidden = false;
      return;
    }
    const data = await respuesta.json();
    sessionStorage.setItem(TOKEN_KEY, data.token);
  } catch {
    error.textContent = "No se pudo contactar la API.";
    error.hidden = false;
    return;
  }
  error.hidden = true;
  $("clave").value = "";
  mostrarApp(true);
  cargar().catch((error) => {
    const aviso = document.createElement("p");
    aviso.className = "empty";
    aviso.textContent = error.detalle || "La API no entregó los datos del panel.";
    $("view").replaceChildren(aviso);
  });
});

if (token()) {
  mostrarApp(true);
  cargar().catch(() => {
    sessionStorage.removeItem(TOKEN_KEY);
    mostrarApp(false);
  });
}
