const API_BASE = "http://127.0.0.1:8000";

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detalle =
      typeof data.detail === "string"
        ? data.detail
        : JSON.stringify(data.detail || "Error en la solicitud");
    throw new Error(detalle);
  }
  return data;
}

export const api = {
  // Salud del sistema
  getHealth: () => request("/health"),

  // PostgreSQL CRUD
  getCatalogos: () => request("/api/postgres/catalogos"),
  getTicketsPG: (params = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== "" && v !== null && v !== undefined)
    ).toString();
    return request(`/api/postgres/tickets${qs ? `?${qs}` : ""}`);
  },
  crearTicketPG: (payload) =>
    request("/api/postgres/tickets", { method: "POST", body: JSON.stringify(payload) }),
  actualizarTicketPG: (id, payload) =>
    request(`/api/postgres/tickets/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  eliminarTicketPG: (id, hard = false) =>
    request(`/api/postgres/tickets/${id}?hard=${hard}`, { method: "DELETE" }),

  // MongoDB CRUD
  getTicketsMongo: (params = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== "" && v !== null && v !== undefined)
    ).toString();
    return request(`/api/mongo/tickets${qs ? `?${qs}` : ""}`);
  },
  crearTicketMongo: (payload) =>
    request("/api/mongo/tickets", { method: "POST", body: JSON.stringify(payload) }),
  actualizarTicketMongo: (codigo, payload) =>
    request(`/api/mongo/tickets/${encodeURIComponent(codigo)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  eliminarTicketMongo: (codigo, hard = false) =>
    request(`/api/mongo/tickets/${encodeURIComponent(codigo)}?hard=${hard}`, {
      method: "DELETE",
    }),
  getLogsMongo: (ticketCodigo = "") =>
    request(`/api/mongo/logs${ticketCodigo ? `?ticket_codigo=${encodeURIComponent(ticketCodigo)}` : ""}`),
  getComentariosMongo: (ticketCodigo) =>
    request(`/api/mongo/comentarios/${encodeURIComponent(ticketCodigo)}`),
  crearComentarioMongo: (payload) =>
    request("/api/mongo/comentarios", { method: "POST", body: JSON.stringify(payload) }),

  // Transformación y Sincronización
  getEstadoSync: () => request("/api/sync/estado"),
  getReglas: () => request("/api/sync/reglas"),
  previewSqlAJson: (ticketId) =>
    request(`/api/sync/transformar/sql-a-json/${ticketId}`, { method: "POST" }),
  previewJsonASql: (codigo) =>
    request(`/api/sync/transformar/json-a-sql/${encodeURIComponent(codigo)}`, { method: "POST" }),
  ejecutarMigracionInicial: (direccion) =>
    request("/api/sync/inicial", { method: "POST", body: JSON.stringify({ direccion }) }),
  ejecutarSyncBidireccional: (direccion, estrategia_conflicto) =>
    request("/api/sync/bidireccional", {
      method: "POST",
      body: JSON.stringify({ direccion, estrategia_conflicto }),
    }),
  getSyncLogs: (limite = 20) => request(`/api/sync/logs?limite=${limite}`),
  ejecutarBenchmark: (cantidad = 1000) =>
    request(`/api/sync/benchmark?cantidad=${cantidad}`, { method: "POST" }),
};