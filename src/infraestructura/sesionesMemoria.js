const crypto = require("crypto");

function crearSesiones({ ahora, duracionMs }) {
  const activas = new Map();
  return {
    abrir(usuario) {
      const token = crypto.randomBytes(32).toString("hex");
      activas.set(token, { usuario, expira: ahora() + duracionMs });
      return token;
    },
    cerrar(token) {
      activas.delete(token);
    },
    leer(token) {
      const sesion = activas.get(token);
      if (!sesion || sesion.expira < ahora()) {
        activas.delete(token);
        return null;
      }
      return sesion;
    },
  };
}

module.exports = { crearSesiones };
