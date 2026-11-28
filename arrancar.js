const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const raiz = __dirname;
const dist = path.join(raiz, "client", "dist", "index.html");

if (!fs.existsSync(dist)) {
  const vite = path.join(raiz, "node_modules", "vite", "bin", "vite.js");
  const build = spawnSync(process.execPath, [vite, "build", "--config", "client/vite.config.mjs"], {
    cwd: raiz,
    stdio: "inherit",
  });
  if (build.status !== 0) process.exit(build.status ?? 1);
}

const cert = path.join(raiz, "certs", "sophos-ca.pem");
const env = { ...process.env };
if (fs.existsSync(cert)) env.NODE_EXTRA_CA_CERTS = cert;

const args = [];
if (fs.existsSync(path.join(raiz, ".env"))) args.push("--env-file=.env");
args.push("servidor.js");

const hijo = spawn(process.execPath, args, {
  cwd: raiz,
  env,
  stdio: "inherit",
});

hijo.on("exit", (codigo) => process.exit(codigo ?? 0));
