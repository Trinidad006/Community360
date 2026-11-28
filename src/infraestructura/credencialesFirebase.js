function normalizarClave(valor) {
  let clave = String(valor ?? "").trim();
  if (
    (clave.startsWith('"') && clave.endsWith('"')) ||
    (clave.startsWith("'") && clave.endsWith("'"))
  ) {
    clave = clave.slice(1, -1).trim();
  }
  clave = clave.replace(/\\n/g, "\n").replace(/\r/g, "").trim();
  const encabezado = "-----BEGIN PRIVATE KEY-----";
  const pie = "-----END PRIVATE KEY-----";
  const inicio = clave.indexOf(encabezado);
  const fin = clave.indexOf(pie);
  if (inicio === -1 || fin === -1 || fin <= inicio) return clave;
  const cuerpo = clave
    .slice(inicio + encabezado.length, fin)
    .replace(/[^A-Za-z0-9+/=]/g, "");
  const lineas = cuerpo.match(/.{1,64}/g) || [];
  return `${encabezado}\n${lineas.join("\n")}\n${pie}\n`;
}

function credencialFirebase() {
  const projectId = String(process.env.FIREBASE_PROJECT_ID || "").trim();
  const clientEmail = String(process.env.FIREBASE_CLIENT_EMAIL || "").trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY;
  if (!projectId || !clientEmail || !privateKey) {
    throw new Error("Faltan FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL o FIREBASE_PRIVATE_KEY.");
  }
  return {
    projectId,
    clientEmail,
    privateKey: normalizarClave(privateKey),
  };
}

module.exports = { credencialFirebase };
