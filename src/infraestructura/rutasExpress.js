function enviar(res, resultado) {
  if (resultado.status === 204) return res.status(204).end();
  return res.status(resultado.status).json(resultado.body);
}

function envolver(trabajo) {
  return (req, res, next) => {
    Promise.resolve(trabajo(req, res)).catch(next);
  };
}

function registrarRutas(app, casos) {
  app.get("/api/salud", (_req, res) => {
    res.status(200).json({ estado: "ok" });
  });

  app.get("/api/usuarios", envolver(async (req, res) => {
    enviar(res, await casos.listarUsuarios({
      estatus: req.query.estatus,
      plataforma: req.query.plataforma,
      q: req.query.q,
    }));
  }));

  app.get("/api/usuarios/:id", envolver(async (req, res) => {
    enviar(res, await casos.obtenerUsuario(req.params.id));
  }));

  app.get("/api/interacciones", envolver(async (req, res) => {
    enviar(res, await casos.listarInteracciones(req.query));
  }));

  app.get("/api/interacciones/:id", envolver(async (req, res) => {
    enviar(res, await casos.obtenerInteraccion(req.params.id));
  }));

  app.post("/api/interacciones", envolver(async (req, res) => {
    enviar(res, await casos.crearInteraccion(req.body || {}));
  }));

  app.put("/api/interacciones/:id", envolver(async (req, res) => {
    enviar(res, await casos.actualizarInteraccion(req.params.id, req.body || {}));
  }));

  app.delete("/api/interacciones/:id", envolver(async (req, res) => {
    enviar(res, await casos.eliminarInteraccion(req.params.id));
  }));

  app.get("/api/cuarentena", envolver(async (req, res) => {
    enviar(res, await casos.listarCuarentena(req.query.q));
  }));

  app.get("/api/indicadores", envolver(async (_req, res) => {
    enviar(res, await casos.indicadores());
  }));
}

module.exports = { registrarRutas };
