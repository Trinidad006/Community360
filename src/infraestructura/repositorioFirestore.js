const { Timestamp } = require("firebase-admin/firestore");

function plano(valor) {
  if (valor instanceof Timestamp) return valor.toDate().toISOString();
  if (Array.isArray(valor)) return valor.map(plano);
  if (valor && typeof valor === "object") {
    const salida = {};
    for (const [clave, item] of Object.entries(valor)) salida[clave] = plano(item);
    return salida;
  }
  return valor;
}

function esCuota(error) {
  const codigo = error?.code;
  return codigo === 8 || codigo === "8" || codigo === "resource-exhausted" || /quota exceeded/i.test(String(error?.message || ""));
}

function crearRepositorioFirestore(db) {
  async function listar(coleccion) {
    let ultimo;
    for (let intento = 0; intento < 3; intento += 1) {
      try {
        const consulta = await db.collection(coleccion).get();
        return consulta.docs.map((doc) => plano(doc.data()));
      } catch (error) {
        ultimo = error;
        if (esCuota(error)) break;
        await new Promise((resolver) => setTimeout(resolver, 500 * (intento + 1)));
      }
    }
    throw ultimo;
  }

  async function uno(coleccion, campo, id) {
    const directo = await db.collection(coleccion).doc(id).get();
    if (directo.exists) {
      const data = plano(directo.data());
      if (!data[campo]) data[campo] = id;
      return { ref: directo.ref, data };
    }
    const consulta = await db.collection(coleccion).where(campo, "==", id).limit(1).get();
    if (consulta.empty) return null;
    const doc = consulta.docs[0];
    return { ref: doc.ref, data: plano(doc.data()) };
  }

  return {
    usuarios: () => listar("usuarios"),
    interacciones: () => listar("interacciones"),
    cuarentena: () => listar("cuarentena"),
    usuarioPorId: (id) => uno("usuarios", "id_usuario", id),
    interaccionPorId: (id) => uno("interacciones", "id_interaccion", id),
    async idOcupado(id) {
      const [interaccion, cuarentena] = await Promise.all([
        uno("interacciones", "id_interaccion", id),
        uno("cuarentena", "id_interaccion", id),
      ]);
      return Boolean(interaccion || cuarentena);
    },
    async idsInteraccion() {
      const [interacciones, cuarentena] = await Promise.all([
        db.collection("interacciones").select("id_interaccion").get(),
        db.collection("cuarentena").select("id_interaccion").get(),
      ]);
      return [...interacciones.docs, ...cuarentena.docs].map((doc) => String(doc.get("id_interaccion") || doc.id));
    },
    async agregarInteraccion(doc) {
      await db.collection("interacciones").doc(doc.id_interaccion).set(doc);
    },
    async reemplazarInteraccion(id, doc) {
      const actual = await uno("interacciones", "id_interaccion", id);
      if (!actual) return false;
      await actual.ref.set(doc);
      return true;
    },
    async quitarInteraccion(id) {
      const actual = await uno("interacciones", "id_interaccion", id);
      if (!actual) return null;
      await actual.ref.delete();
      return actual.data;
    },
    async agregarCuarentena(doc) {
      await db.collection("cuarentena").doc(doc.id_interaccion).set(doc);
    },
    async cuentaPorUsuario(usuario) {
      if (!usuario) return null;
      const directo = await db.collection("cuentas").doc(usuario).get();
      if (!directo.exists) return null;
      return plano(directo.data());
    },
    async guardarCuenta(cuenta) {
      await db.collection("cuentas").doc(cuenta.usuario).set(cuenta, { merge: true });
    },
  };
}

module.exports = { crearRepositorioFirestore };
