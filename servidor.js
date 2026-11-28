const crypto = require("crypto");
const http = require("http");
const path = require("path");
const express = require("express");
const { WebSocketServer } = require("ws");
const { initializeApp, cert } = require("firebase-admin/app");
const { initializeFirestore } = require("firebase-admin/firestore");
const { crearCasos } = require("./src/aplicacion/casosDeUso");
const { crearRepositorioFirestore } = require("./src/infraestructura/repositorioFirestore");
const { credencialFirebase } = require("./src/infraestructura/credencialesFirebase");
const { crearSesiones } = require("./src/infraestructura/sesionesMemoria");
const { crearAvisos } = require("./src/infraestructura/avisosWebSocket");
const { registrarRutas } = require("./src/infraestructura/rutasExpress");

const PUERTO = process.env.PORT || 3000;
const RAIZ = __dirname;
const CUENTAS = [
  {
    usuario: "admin",
    nombre: "Administrador",
    sal: "c360-sal",
    hash_clave: "6b8a50c55ab9e22856f6fa6893c87f3688413ed66ad9753f4d482bd0add05aaf",
  },
  {
    usuario: "lizandro.reyes",
    nombre: "Lizandro Reyes",
    correo: "lizandro.reyes@utmetropolitana.edu.mx",
    sal: "c360-docente",
    hash_clave: "829615478179b901b65df2ea01ac24f534a6d890038f107ad2e9b6022110b16d",
  },
];

function claveCoincide(clave, cuenta) {
  const digest = crypto.scryptSync(String(clave ?? ""), String(cuenta?.sal ?? ""), 32);
  const esperado = Buffer.from(String(cuenta?.hash_clave ?? ""), "hex");
  if (!esperado.length || digest.length !== esperado.length) return false;
  return crypto.timingSafeEqual(digest, esperado);
}

const credencial = credencialFirebase();
const firebase = initializeApp({ credential: cert(credencial) });
const db = initializeFirestore(firebase, { preferRest: true });
const repositorio = crearRepositorioFirestore(db);
const avisos = crearAvisos();
const casos = crearCasos({
  repositorio,
  sesiones: crearSesiones({ ahora: () => Date.now(), duracionMs: 8 * 60 * 60 * 1000 }),
  avisos,
  credenciales: { claveCoincide },
  ahora: () => new Date().toISOString(),
});

async function asegurarCuentas() {
  for (const cuenta of CUENTAS) {
    const actual = await repositorio.cuentaPorUsuario(cuenta.usuario);
    if (actual?.hash_clave && actual?.sal) continue;
    await repositorio.guardarCuenta({
      ...cuenta,
      algoritmo: "scrypt",
      actualizado_en: new Date().toISOString(),
    });
  }
}

const app = express();
app.use(express.json({ limit: "2mb" }));
registrarRutas(app, casos);
function mensajeDeFallo(error) {
  const texto = String(error?.message || "");
  if (texto.includes("Blocked site") || texto.includes("restricted access")) {
    return "La red bloquea firestore.googleapis.com (Sophos, categoría Proxys). Desde otra red el panel sí lee Firestore.";
  }
  if (texto.includes("self-signed certificate")) {
    return "El filtro de la red intercepta la conexión a Firestore.";
  }
  return "No se pudo consultar Firestore.";
}

app.use((error, _req, res, next) => {
  if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
    return res.status(400).json({ error: "El cuerpo no es JSON válido." });
  }
  const causa = String(error?.message || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 180);
  console.error(mensajeDeFallo(error), error?.code || "", causa);
  return res.status(503).json({ error: mensajeDeFallo(error) });
});
app.use(express.static(path.join(RAIZ, "client", "dist")));

const servidor = http.createServer(app);
const wss = new WebSocketServer({ server: servidor, path: "/api/tiempo-real" });
wss.on("connection", (socket, req) => {
  const url = new URL(req.url, "http://localhost");
  if (!casos.sesionDe(url.searchParams.get("token") || "")) {
    socket.close(1008, "Sesión no válida");
    return;
  }
  avisos.conectar(socket);
});

servidor.listen(PUERTO, "0.0.0.0", () => {
  console.log(`Community 360 en el puerto ${PUERTO}`);
});

asegurarCuentas().catch((error) => {
  console.error("Las cuentas no se pudieron comprobar en Firestore. El panel sigue en línea.", error?.code || "", String(error?.message || "").slice(0, 180));
});
