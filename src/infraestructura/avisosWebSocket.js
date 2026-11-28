function crearAvisos() {
  const clientes = new Set();
  return {
    publicar(evento) {
      const mensaje = JSON.stringify(evento);
      for (const cliente of clientes) {
        if (cliente.readyState === 1) cliente.send(mensaje);
      }
    },
    conectar(socket) {
      clientes.add(socket);
      socket.on("close", () => clientes.delete(socket));
    },
  };
}

module.exports = { crearAvisos };
