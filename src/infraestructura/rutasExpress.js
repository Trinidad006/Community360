function tokenDe(req) {
  const encabezado = req.get("authorization") || "";
  return encabezado.startsWith("Bearer ") ? encabezado.slice(7).trim() : "";
}

function enviar(res, resultado) {
  if (resultado.status === 204) return res.status(204).end();
  return res.status(resultado.status).json(resultado.body);
}

function exigir(casos) {
  return (req, res, next) => {
    const sesion = casos.sesionDe(tokenDe(req));
    if (!sesion) return res.status(401).json({ error: "Se requiere una sesión válida." });
    req.token = tokenDe(req);
    next();
  };
}

function envolver(trabajo) {
  return (req, res, next) => {
    Promise.resolve(trabajo(req, res)).catch(next);
  };
}

function registrarRutas(app, casos) {
  const privado = exigir(casos);

  app.get("/api/salud", (_req, res) => {
    res.status(200).json({ estado: "ok" });
  });

  app.post("/api/auth/login", envolver((req, res) => {
    enviar(res, casos.iniciarSesion({ usuario: req.body?.usuario, clave: req.body?.clave }));
  }));

  app.post("/api/auth/logout", privado, envolver((req, res) => {
    enviar(res, casos.cerrarSesion(req.token));
  }));

  app.get("/api/usuarios", privado, envolver(async (req, res) => {
    enviar(res, await casos.listarUsuarios({
      estatus: req.query.estatus,
      plataforma: req.query.plataforma,
      q: req.query.q,
    }));
  }));

  app.get("/api/usuarios/:id", privado, envolver(async (req, res) => {
    enviar(res, await casos.obtenerUsuario(req.params.id));
  }));

  app.get("/api/interacciones", privado, envolver(async (req, res) => {
    enviar(res, await casos.listarInteracciones(req.query));
  }));

  app.get("/api/interacciones/:id", privado, envolver(async (req, res) => {
    enviar(res, await casos.obtenerInteraccion(req.params.id));
  }));

  app.post("/api/interacciones", privado, envolver(async (req, res) => {
    enviar(res, await casos.crearInteraccion(req.body || {}));
  }));

  app.put("/api/interacciones/:id", privado, envolver(async (req, res) => {
    enviar(res, await casos.actualizarInteraccion(req.params.id, req.body || {}));
  }));

  app.delete("/api/interacciones/:id", privado, envolver(async (req, res) => {
    enviar(res, await casos.eliminarInteraccion(req.params.id));
  }));

  app.get("/api/cuarentena", privado, envolver(async (req, res) => {
    enviar(res, await casos.listarCuarentena(req.query.q));
  }));

  app.get("/api/indicadores", privado, envolver(async (_req, res) => {
    enviar(res, await casos.indicadores());
  }));
}

module.exports = { registrarRutas };
