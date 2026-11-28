const {
  texto,
  nuevoId,
  validarInteraccion,
  aplicarPrivacidad,
  fichaCuarentena,
  calcularIndicadores,
} = require("../dominio/interaccion");

function busqueda(q) {
  const texto = String(q ?? "").trim().toLowerCase();
  return texto;
}

function coincide(q, ...valores) {
  if (!q) return true;
  return valores.some((valor) => String(valor ?? "").toLowerCase().includes(q));
}

function crearCasos({ repositorio, sesiones, avisos, credenciales, ahora }) {
  async function preparar(cuerpo, idForzado) {
    const id = idForzado || texto(cuerpo.id_interaccion) || nuevoId(await repositorio.idsInteraccion());
    const validado = validarInteraccion(cuerpo, id);
    if (!validado.doc.fecha_hora) validado.doc.fecha_hora = ahora();
    return validado;
  }

  return {
    async iniciarSesion({ usuario, clave }) {
      const nombre = texto(usuario);
      let cuenta = await repositorio.cuentaPorUsuario(nombre);
      if (!cuenta) {
        const prevista = (credenciales.cuentas || []).find((item) => item.usuario === nombre);
        if (!prevista) return { status: 401, body: { error: "Usuario o contraseña incorrectos." } };
        await repositorio.guardarCuenta({ ...prevista, algoritmo: "scrypt", actualizado_en: ahora() });
        cuenta = await repositorio.cuentaPorUsuario(nombre);
      }
      if (!cuenta || !credenciales.claveCoincide(clave, cuenta)) {
        return { status: 401, body: { error: "Usuario o contraseña incorrectos." } };
      }
      return { status: 200, body: { token: sesiones.abrir(cuenta.usuario), usuario: cuenta.usuario } };
    },

    cerrarSesion(token) {
      sesiones.cerrar(token);
      return { status: 204 };
    },

    sesionDe(token) {
      return sesiones.leer(token);
    },

    async listarUsuarios({ estatus, plataforma, q }) {
      const consulta = busqueda(q);
      let datos = await repositorio.usuarios();
      if (estatus) datos = datos.filter((usuario) => usuario.estatus === estatus);
      if (plataforma) datos = datos.filter((usuario) => usuario.plataforma_principal === plataforma);
      if (consulta) {
        datos = datos.filter((usuario) => coincide(
          consulta,
          usuario.alias,
          usuario.id_usuario,
          usuario.interes_principal,
          usuario.plataforma_principal,
          usuario.estatus,
        ));
      }
      return { status: 200, body: { total: datos.length, datos } };
    },

    async obtenerUsuario(id) {
      const encontrado = await repositorio.usuarioPorId(id);
      if (!encontrado) return { status: 404, body: { error: "Usuario no encontrado." } };
      return { status: 200, body: encontrado.data };
    },

    async listarInteracciones(consulta) {
      const q = busqueda(consulta.q);
      const datos = (await repositorio.interacciones()).filter((item) => {
        if (consulta.canal && item.canal !== consulta.canal) return false;
        if (consulta.tipo && item.tipo !== consulta.tipo) return false;
        if (consulta.tema && item.tema !== consulta.tema) return false;
        if (consulta.id_usuario && item.id_usuario !== consulta.id_usuario) return false;
        if (q && !coincide(q, item.id_interaccion, item.id_usuario, item.canal, item.tipo, item.tema, item.texto)) return false;
        return true;
      });
      return { status: 200, body: { total: datos.length, datos } };
    },

    async obtenerInteraccion(id) {
      const encontrado = await repositorio.interaccionPorId(id);
      if (!encontrado) return { status: 404, body: { error: "Interacción no encontrada." } };
      return { status: 200, body: encontrado.data };
    },

    async crearInteraccion(cuerpo) {
      const validado = await preparar(cuerpo || {});
      if (validado.errores.length) {
        return { status: 400, body: { error: "Datos inválidos.", detalles: validado.errores } };
      }
      if (await repositorio.idOcupado(validado.id)) {
        return { status: 409, body: { error: "Ese id de interacción ya existe." } };
      }
      const usuario = await repositorio.usuarioPorId(validado.idUsuario);
      if (!usuario) {
        const registro = { ...validado.doc };
        if (validado.doc.tipo !== "reaccion" && texto(validado.texto)) registro.texto = texto(validado.texto);
        const cuarentena = fichaCuarentena(validado.id, validado.idUsuario, registro, ahora());
        await repositorio.agregarCuarentena(cuarentena);
        avisos.publicar({ evento: "cuarentena", cuarentena });
        return {
          status: 422,
          body: { error: "El usuario no existe en el padrón. La interacción quedó en cuarentena.", cuarentena },
        };
      }
      const doc = aplicarPrivacidad(validado.doc, usuario.data, validado.texto, validado.ubicacion);
      await repositorio.agregarInteraccion(doc);
      avisos.publicar({ evento: "creada", interaccion: doc });
      return { status: 201, body: doc };
    },

    async actualizarInteraccion(id, cuerpo) {
      if (!(await repositorio.interaccionPorId(id))) {
        return { status: 404, body: { error: "Interacción no encontrada." } };
      }
      const validado = await preparar({ ...cuerpo, id_interaccion: id }, id);
      if (validado.errores.length) {
        return { status: 400, body: { error: "Datos inválidos.", detalles: validado.errores } };
      }
      const usuario = await repositorio.usuarioPorId(validado.idUsuario);
      if (!usuario) {
        const retiro = await repositorio.quitarInteraccion(id);
        const cuarentena = fichaCuarentena(id, validado.idUsuario, { ...validado.doc, anterior: retiro.id_usuario }, ahora());
        await repositorio.agregarCuarentena(cuarentena);
        avisos.publicar({ evento: "cuarentena", interaccion: retiro, cuarentena });
        return {
          status: 422,
          body: { error: "El usuario no existe en el padrón. La interacción pasó a cuarentena.", cuarentena },
        };
      }
      const doc = aplicarPrivacidad(validado.doc, usuario.data, validado.texto, validado.ubicacion);
      await repositorio.reemplazarInteraccion(id, doc);
      avisos.publicar({ evento: "actualizada", interaccion: doc });
      return { status: 200, body: doc };
    },

    async eliminarInteraccion(id) {
      const retirada = await repositorio.quitarInteraccion(id);
      if (!retirada) return { status: 404, body: { error: "Interacción no encontrada." } };
      avisos.publicar({ evento: "eliminada", interaccion: retirada });
      return { status: 204 };
    },

    async listarCuarentena(q) {
      const consulta = busqueda(q);
      let datos = await repositorio.cuarentena();
      if (consulta) {
        datos = datos.filter((item) => coincide(
          consulta,
          item.id_interaccion,
          item.id_usuario_referido,
          item.motivo,
          item.registro_original && item.registro_original.canal,
          item.registro_original && item.registro_original.tema,
        ));
      }
      return { status: 200, body: { total: datos.length, datos } };
    },

    async indicadores() {
      const [usuarios, interacciones, cuarentena] = await Promise.all([
        repositorio.usuarios(),
        repositorio.interacciones(),
        repositorio.cuarentena(),
      ]);
      return { status: 200, body: calcularIndicadores(usuarios, interacciones, cuarentena) };
    },
  };
}

module.exports = { crearCasos };
