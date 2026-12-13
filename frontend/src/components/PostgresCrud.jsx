import React, { useEffect, useState } from "react";
import { api } from "../api";
import "./CrudPanel.css";

const FORM_INICIAL = {
  codigo: "",
  titulo: "",
  descripcion: "",
  estado: "abierto",
  etiquetas: "",
  usuario_reporta_id: "1",
  tecnico_asignado_id: "",
  categoria_id: "1",
  prioridad_id: "2",
};

export default function PostgresCrud({ onDataChanged }) {
  const [catalogos, setCatalogos] = useState({ usuarios: [], categorias: [], prioridades: [] });
  const [tickets, setTickets] = useState([]);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(1);
  const limite = 6;

  // Filtros
  const [buscar, setBuscar] = useState("");
  const [filtroEstado, setFiltroEstado] = useState("");
  const [filtroCategoria, setFiltroCategoria] = useState("");
  const [filtroActivo, setFiltroActivo] = useState("true");

  // Formulario
  const [form, setForm] = useState(FORM_INICIAL);
  const [editandoId, setEditandoId] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [mensaje, setMensaje] = useState(null);
  const [error, setError] = useState(null);

  const cargarCatalogos = async () => {
    try {
      const data = await api.getCatalogos();
      setCatalogos(data);
      if (data.usuarios.length > 0 && data.categorias.length > 0 && data.prioridades.length > 0) {
        setForm((prev) => ({
          ...prev,
          usuario_reporta_id: prev.usuario_reporta_id || String(data.usuarios[0].id),
          categoria_id: prev.categoria_id || String(data.categorias[0].id),
          prioridad_id: prev.prioridad_id || String(data.prioridades[0].id),
        }));
      }
    } catch (err) {
      setError(`Error cargando catálogos: ${err.message}`);
    }
  };

  const cargarTickets = async (pagActual = pagina) => {
    setCargando(true);
    setError(null);
    try {
      const data = await api.getTicketsPG({
        buscar: buscar.trim(),
        estado: filtroEstado,
        categoria_id: filtroCategoria,
        activo: filtroActivo,
        pagina: pagActual,
        limite,
      });
      setTickets(data.items || []);
      setTotal(data.total || 0);
    } catch (err) {
      setError(`Error consultando PostgreSQL: ${err.message}`);
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    cargarCatalogos();
  }, []);

  useEffect(() => {
    cargarTickets(pagina);
  }, [pagina, filtroEstado, filtroCategoria, filtroActivo]);

  const handleBuscar = (e) => {
    e.preventDefault();
    setPagina(1);
    cargarTickets(1);
  };

  const handleGuardar = async (e) => {
    e.preventDefault();
    setError(null);
    setMensaje(null);

    const etiquetasLista = form.etiquetas
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      if (editandoId) {
        await api.actualizarTicketPG(editandoId, {
          titulo: form.titulo.trim(),
          descripcion: form.descripcion.trim(),
          estado: form.estado,
          etiquetas: etiquetasLista,
          tecnico_asignado_id: form.tecnico_asignado_id ? Number(form.tecnico_asignado_id) : null,
          categoria_id: Number(form.categoria_id),
          prioridad_id: Number(form.prioridad_id),
          activo: true,
        });
        setMensaje(`Ticket #${editandoId} actualizado en PostgreSQL.`);
      } else {
        await api.crearTicketPG({
          codigo: form.codigo.trim().toUpperCase(),
          titulo: form.titulo.trim(),
          descripcion: form.descripcion.trim(),
          estado: form.estado,
          etiquetas: etiquetasLista,
          usuario_reporta_id: Number(form.usuario_reporta_id),
          tecnico_asignado_id: form.tecnico_asignado_id ? Number(form.tecnico_asignado_id) : null,
          categoria_id: Number(form.categoria_id),
          prioridad_id: Number(form.prioridad_id),
        });
        setMensaje(`Ticket ${form.codigo.trim().toUpperCase()} creado en PostgreSQL.`);
      }
      setForm(FORM_INICIAL);
      setEditandoId(null);
      await cargarTickets(1);
      setPagina(1);
      if (onDataChanged) onDataChanged();
    } catch (err) {
      setError(err.message);
    }
  };

  const iniciarEdicion = (ticket) => {
    setEditandoId(ticket.id);
    setForm({
      codigo: ticket.codigo,
      titulo: ticket.titulo,
      descripcion: ticket.descripcion,
      estado: ticket.estado,
      etiquetas: (ticket.etiquetas || []).join(", "),
      usuario_reporta_id: String(ticket.usuario_reporta_id),
      tecnico_asignado_id: ticket.tecnico_asignado_id ? String(ticket.tecnico_asignado_id) : "",
      categoria_id: String(ticket.categoria_id),
      prioridad_id: String(ticket.prioridad_id),
    });
    setMensaje(null);
    setError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleEliminar = async (ticket, hard) => {
    const tipo = hard ? "ELIMINAR PERMANENTEMENTE" : "desactivar (soft-delete)";
    if (!window.confirm(`¿Deseas ${tipo} el ticket ${ticket.codigo} en PostgreSQL?`)) return;
    setError(null);
    setMensaje(null);
    try {
      const res = await api.eliminarTicketPG(ticket.id, hard);
      setMensaje(res.mensaje);
      await cargarTickets(pagina);
      if (onDataChanged) onDataChanged();
    } catch (err) {
      setError(err.message);
    }
  };

  const totalPaginas = Math.max(1, Math.ceil(total / limite));
  const tecnicos = catalogos.usuarios.filter((u) => u.rol === "tecnico" || u.rol === "admin");

  return (
    <div className="crud-container">
      {error && <div className="alert alert-error">{error}</div>}
      {mensaje && <div className="alert alert-success">{mensaje}</div>}

      {/* Formulario Crear / Editar */}
      <div className="card">
        <div className="crud-header">
          <span className="crud-title-pg">
            {editandoId ? `Editando Ticket #${editandoId} (PostgreSQL)` : "Nuevo Ticket en PostgreSQL"}
          </span>
          {editandoId && (
            <button
              className="btn btn-outline btn-sm"
              onClick={() => {
                setEditandoId(null);
                setForm(FORM_INICIAL);
              }}
            >
              Cancelar edición
            </button>
          )}
        </div>

        <form onSubmit={handleGuardar}>
          <div className="crud-form-grid">
            <div className="crud-field">
              <label>Código único *</label>
              <input
                required
                disabled={Boolean(editandoId)}
                placeholder="Ej: INC-2026-008"
                value={form.codigo}
                onChange={(e) => setForm({ ...form, codigo: e.target.value })}
              />
            </div>

            <div className="crud-field">
              <label>Título *</label>
              <input
                required
                placeholder="Resumen corto de la incidencia"
                value={form.titulo}
                onChange={(e) => setForm({ ...form, titulo: e.target.value })}
              />
            </div>

            <div className="crud-field">
              <label>Estado</label>
              <select value={form.estado} onChange={(e) => setForm({ ...form, estado: e.target.value })}>
                <option value="abierto">Abierto</option>
                <option value="en_progreso">En progreso</option>
                <option value="en_espera">En espera</option>
                <option value="resuelto">Resuelto</option>
                <option value="cerrado">Cerrado</option>
              </select>
            </div>

            <div className="crud-field">
              <label>Usuario que reporta</label>
              <select
                disabled={Boolean(editandoId)}
                value={form.usuario_reporta_id}
                onChange={(e) => setForm({ ...form, usuario_reporta_id: e.target.value })}
              >
                {catalogos.usuarios.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nombre} ({u.departamento})
                  </option>
                ))}
              </select>
            </div>

            <div className="crud-field">
              <label>Técnico asignado</label>
              <select
                value={form.tecnico_asignado_id}
                onChange={(e) => setForm({ ...form, tecnico_asignado_id: e.target.value })}
              >
                <option value="">Sin asignar</option>
                {tecnicos.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div className="crud-field">
              <label>Categoría</label>
              <select
                value={form.categoria_id}
                onChange={(e) => setForm({ ...form, categoria_id: e.target.value })}
              >
                {catalogos.categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre} (SLA {c.sla_horas}h)
                  </option>
                ))}
              </select>
            </div>

            <div className="crud-field">
              <label>Prioridad</label>
              <select
                value={form.prioridad_id}
                onChange={(e) => setForm({ ...form, prioridad_id: e.target.value })}
              >
                {catalogos.prioridades.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre} (Nivel {p.nivel})
                  </option>
                ))}
              </select>
            </div>

            <div className="crud-field">
              <label>Etiquetas (separadas por coma)</label>
              <input
                placeholder="red, urgente, piso2"
                value={form.etiquetas}
                onChange={(e) => setForm({ ...form, etiquetas: e.target.value })}
              />
            </div>

            <div className="crud-field crud-field-full">
              <label>Descripción *</label>
              <textarea
                required
                rows={2}
                placeholder="Detalle del problema reportado..."
                value={form.descripcion}
                onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
              />
            </div>
          </div>

          <div className="crud-form-actions">
            <button type="submit" className="btn btn-pg">
              {editandoId ? "Guardar Cambios en PostgreSQL" : "Crear Ticket en PostgreSQL"}
            </button>
          </div>
        </form>
      </div>

      {/* Tabla con Filtros y Paginación */}
      <div className="card">
        <div className="crud-header">
          <span className="crud-title-pg">Registros en PostgreSQL ({total})</span>
        </div>

        <form className="filter-bar" onSubmit={handleBuscar}>
          <input
            className="filter-search"
            placeholder="Buscar por código, título o descripción..."
            value={buscar}
            onChange={(e) => setBuscar(e.target.value)}
          />
          <select
            value={filtroEstado}
            onChange={(e) => {
              setFiltroEstado(e.target.value);
              setPagina(1);
            }}
          >
            <option value="">Todos los estados</option>
            <option value="abierto">Abierto</option>
            <option value="en_progreso">En progreso</option>
            <option value="en_espera">En espera</option>
            <option value="resuelto">Resuelto</option>
            <option value="cerrado">Cerrado</option>
          </select>
          <select
            value={filtroCategoria}
            onChange={(e) => {
              setFiltroCategoria(e.target.value);
              setPagina(1);
            }}
          >
            <option value="">Todas las categorías</option>
            {catalogos.categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
          <select
            value={filtroActivo}
            onChange={(e) => {
              setFiltroActivo(e.target.value);
              setPagina(1);
            }}
          >
            <option value="true">Solo activos</option>
            <option value="false">Inactivos (soft-delete)</option>
          </select>
          <button type="submit" className="btn btn-outline">
            Buscar
          </button>
        </form>

        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Código</th>
                <th>Título</th>
                <th>Estado</th>
                <th>Categoría / Prioridad</th>
                <th>Asignado</th>
                <th>Etiquetas</th>
                <th>Ver.</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {cargando ? (
                <tr>
                  <td colSpan={8}>Cargando registros...</td>
                </tr>
              ) : tickets.length === 0 ? (
                <tr>
                  <td colSpan={8}>No hay tickets con los filtros seleccionados.</td>
                </tr>
              ) : (
                tickets.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <strong>{t.codigo}</strong>
                    </td>
                    <td>{t.titulo}</td>
                    <td>
                      <span className={`badge badge-${t.estado}`}>{t.estado.replace("_", " ")}</span>
                    </td>
                    <td>
                      <div>{t.categoria_nombre}</div>
                      <small>
                        <span className={`prio-dot prio-${t.prioridad_nivel}`} />
                        {t.prioridad_nombre}
                      </small>
                    </td>
                    <td>{t.tecnico_nombre || "Sin asignar"}</td>
                    <td>
                      <div className="tag-list">
                        {(t.etiquetas || []).map((et) => (
                          <span key={et} className="tag-pill">
                            {et}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>v{t.version}</td>
                    <td>
                      <div className="row-actions">
                        <button className="btn btn-outline btn-sm" onClick={() => iniciarEdicion(t)}>
                          Editar
                        </button>
                        {t.activo && (
                          <button
                            className="btn btn-outline btn-sm"
                            onClick={() => handleEliminar(t, false)}
                          >
                            Soft Del
                          </button>
                        )}
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={() => handleEliminar(t, true)}
                        >
                          Borrar
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="pagination-bar">
          <span>
            Página {pagina} de {totalPaginas} (Total: {total})
          </span>
          <div className="pagination-controls">
            <button
              className="btn btn-outline btn-sm"
              disabled={pagina <= 1}
              onClick={() => setPagina((p) => p - 1)}
            >
              Anterior
            </button>
            <button
              className="btn btn-outline btn-sm"
              disabled={pagina >= totalPaginas}
              onClick={() => setPagina((p) => p + 1)}
            >
              Siguiente
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}