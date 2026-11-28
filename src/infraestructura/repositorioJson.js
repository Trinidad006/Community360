const fs = require("fs");
const path = require("path");

function crearRepositorio(directorio) {
  const leer = (nombre) => JSON.parse(fs.readFileSync(path.join(directorio, nombre), "utf8"));
  const usuarios = leer("usuarios_limpios.json");
  let interacciones = leer("interacciones_limpias.json");
  let cuarentena = leer("cuarentena_interacciones.json");

  const guardar = (nombre, datos) => {
    fs.writeFileSync(path.join(directorio, nombre), JSON.stringify(datos, null, 2), "utf8");
  };

  return {
    usuarios: () => usuarios,
    interacciones: () => interacciones,
    cuarentena: () => cuarentena,
    agregarInteraccion(doc) {
      interacciones.push(doc);
      guardar("interacciones_limpias.json", interacciones);
    },
    reemplazarInteraccion(id, doc) {
      const indice = interacciones.findIndex((item) => item.id_interaccion === id);
      if (indice < 0) return false;
      interacciones[indice] = doc;
      guardar("interacciones_limpias.json", interacciones);
      return true;
    },
    quitarInteraccion(id) {
      const indice = interacciones.findIndex((item) => item.id_interaccion === id);
      if (indice < 0) return null;
      const [retirada] = interacciones.splice(indice, 1);
      guardar("interacciones_limpias.json", interacciones);
      return retirada;
    },
    agregarCuarentena(doc) {
      cuarentena.push(doc);
      guardar("cuarentena_interacciones.json", cuarentena);
    },
  };
}

module.exports = { crearRepositorio };
