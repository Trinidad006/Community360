const CANALES = ["Telegram", "Facebook", "Instagram", "TikTok", "Twitter/X", "Discord"];
const TIPOS = ["mensaje", "comentario", "reaccion", "respuesta_encuesta", "rsvp_evento"];

function texto(valor) {
  return typeof valor === "string" ? valor.trim() : "";
}

function entero(valor) {
  const numero = Number(valor);
  return Number.isInteger(numero) ? numero : null;
}

function nuevoId(identificadores) {
  let mayor = 0;
  for (const id of identificadores) {
    if (/^I\d+$/.test(id)) mayor = Math.max(mayor, Number(id.slice(1)));
  }
  return `I${String(mayor + 1).padStart(7, "0")}`;
}

function validarInteraccion(cuerpo, id) {
  const errores = [];
  const idUsuario = texto(cuerpo.id_usuario);
  const canal = texto(cuerpo.canal);
  const tipo = texto(cuerpo.tipo);
  const tema = texto(cuerpo.tema);
  const idioma = texto(cuerpo.idioma);
  const dispositivo = texto(cuerpo.dispositivo);
  const sentimiento = Number(cuerpo.sentimiento);
  const longitud = entero(cuerpo.longitud_texto);
  const reacciones = entero(cuerpo.reacciones_recibidas);

  if (!idUsuario) errores.push("id_usuario es obligatorio.");
  if (!CANALES.includes(canal)) errores.push(`canal debe ser uno de: ${CANALES.join(", ")}.`);
  if (!TIPOS.includes(tipo)) errores.push(`tipo debe ser uno de: ${TIPOS.join(", ")}.`);
  if (!tema) errores.push("tema es obligatorio.");
  if (!idioma) errores.push("idioma es obligatorio.");
  if (!dispositivo) errores.push("dispositivo es obligatorio.");
  if (!Number.isFinite(sentimiento) || sentimiento < -1 || sentimiento > 1) {
    errores.push("sentimiento debe ser un número entre -1 y 1.");
  }
  if (longitud === null || longitud < 0) errores.push("longitud_texto debe ser un entero mayor o igual a 0.");
  if (reacciones === null || reacciones < 0) errores.push("reacciones_recibidas debe ser un entero mayor o igual a 0.");
  if (!/^I\d+$/.test(id)) errores.push("id_interaccion debe empezar con I seguida de dígitos.");

  let etiquetas = [];
  if (cuerpo.etiquetas !== undefined && !Array.isArray(cuerpo.etiquetas)) {
    errores.push("etiquetas debe ser una lista.");
  } else if (Array.isArray(cuerpo.etiquetas)) {
    etiquetas = cuerpo.etiquetas.map((etiqueta) => String(etiqueta).trim().toLowerCase()).filter(Boolean);
  }

  let fecha = null;
  if (cuerpo.fecha_hora) {
    const parseada = new Date(cuerpo.fecha_hora);
    if (Number.isNaN(parseada.getTime())) errores.push("fecha_hora no es una fecha válida.");
    else fecha = parseada.toISOString();
  }

  return {
    errores,
    id,
    idUsuario,
    doc: {
      id_interaccion: id,
      id_usuario: idUsuario,
      fecha_hora: fecha,
      canal,
      tipo,
      tema,
      sentimiento: Number.isFinite(sentimiento) ? Number(sentimiento.toFixed(4)) : null,
      idioma,
      dispositivo,
      longitud_texto: longitud,
      reacciones_recibidas: reacciones,
      etiquetas,
    },
    texto: cuerpo.texto,
    ubicacion: cuerpo.ubicacion,
  };
}

function aplicarPrivacidad(doc, usuario, textoMensaje, ubicacion) {
  const resultado = { ...doc };
  if (resultado.tipo !== "reaccion" && texto(textoMensaje)) resultado.texto = texto(textoMensaje);
  if (usuario.consentimiento_datos && ubicacion && typeof ubicacion === "object" && texto(ubicacion.pais)) {
    resultado.ubicacion = {
      pais: texto(ubicacion.pais),
      estado: texto(ubicacion.estado) || null,
      ciudad: texto(ubicacion.ciudad) || null,
    };
  }
  return resultado;
}

function fichaCuarentena(id, idUsuario, registro, fecha) {
  return {
    id_interaccion: id,
    id_usuario_referido: idUsuario,
    motivo: "Referencia inexistente: id_usuario no existe en el padron",
    id_ejecucion: "API",
    registro_original: registro,
    fecha_registro: fecha,
  };
}

function contar(lista, campo) {
  const mapa = {};
  for (const item of lista) {
    const clave = item[campo];
    if (!clave) continue;
    mapa[clave] = (mapa[clave] || 0) + 1;
  }
  return mapa;
}

function calcularIndicadores(usuarios, interacciones, cuarentena) {
  const miembros = usuarios.length;
  const riesgo = usuarios.filter((usuario) => usuario.estatus === "en_riesgo").length;
  const sentimientos = interacciones.map((item) => Number(item.sentimiento) || 0);
  const promedio = sentimientos.length
    ? sentimientos.reduce((suma, valor) => suma + valor, 0) / sentimientos.length
    : 0;
  return {
    miembros,
    interacciones_validas: interacciones.length,
    cuarentena: cuarentena.length,
    en_riesgo: riesgo,
    tasa_riesgo: miembros ? Number((riesgo / miembros).toFixed(4)) : 0,
    sentimiento_promedio: Number(promedio.toFixed(4)),
    artistas: usuarios.filter((usuario) => usuario.es_artista).length,
    por_estatus: contar(usuarios, "estatus"),
    por_plataforma: contar(usuarios, "plataforma_principal"),
    por_canal: contar(interacciones, "canal"),
    por_tipo: contar(interacciones, "tipo"),
    por_tema: contar(interacciones, "tema"),
  };
}

module.exports = {
  texto,
  nuevoId,
  validarInteraccion,
  aplicarPrivacidad,
  fichaCuarentena,
  calcularIndicadores,
};
