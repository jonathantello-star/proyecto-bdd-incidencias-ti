import React, { useEffect, useRef, useState } from "react";
import { api } from "../api";
import "./CrudPanel.css";

const FORM_INICIAL = {
  ticket_codigo: "",
  titulo: "",
  descripcion: "",
  estado: "abierto",
  etiquetas: "",
  usuario_email: "cmendoza@empresa.com",
  tecnico_email: "",
  categoria_nombre: "Software",
  prioridad_nombre: "Media",
};

export default function MongoCrud({ onDataChanged }) {
  const [catalogos, setCatalogos] = useState({ usuarios: [], categorias: [], prioridades: [] });
  const [docs, setDocs] = useState([]);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(1);
  const limite = 6;

  // Filtros
  const [buscar, setBuscar] = useState("");
  const [filtroEstado, setFiltroEstado] = useState("");
  const [filtroActivo, setFiltroActivo] = useState("true");

  // Formulario
  const [form, setForm] = useState(FORM_INICIAL);
  const [editandoCodigo, setEditandoCodigo] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [mensaje, setMensaje] = useState(null);
  const [error, setError] = useState(null);

  // Panel de detalle (historial + comentarios)
  const [docDetalle, setDocDetalle] = useState(null);
  const [comentarios, setComentarios] = useState([]);
  const [nuevoComentario, setNuevoComentario] = useState("");
  const detalleRef = useRef(null);

  useEffect(() => {
    if (docDetalle && detalleRef.current) {
      detalleRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [docDetalle]);

  const cargarCatalogos = async () => {
    try {
      const data = await api.getCatalogos();
      setCatalogos(data);
    } catch {
      // Si falla, mantiene opciones por defecto
    }
  };

  const cargarDocs = async (pagActual = pagina) => {
    setCargando(true);
    setError(null);
    try {
      const data = await api.getTicketsMongo({
        buscar: buscar.trim(),
        estado: filtroEstado,
        activo: filtroActivo,
        pagina: pagActual,
        limite,
      });
      setDocs(data.items || []);
      setTotal(data.total || 0);
    } catch (err) {
      setError(`Error consultando MongoDB: ${err.message}`);
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    cargarCatalogos();
  }, []);

  useEffect(() => {
    cargarDocs(pagina);
  }, [pagina, filtroEstado, filtroActivo]);

  const buscarUsuario = (email) =>
    catalogos.usuarios.find((u) => u.email === email) || {
      email,
      nombre: email.split("@")[0],
      departamento: "General",
    };

  const buscarCategoria = (nombre) =>
    catalogos.categorias.find((c) => c.nombre === nombre) || { nombre, sla_horas: 24 };

  const buscarPrioridad = (nombre) =>
    catalogos.prioridades.find((p) => p.nombre === nombre) || {
      nombre,
      nivel: 2,
      color_hex: "#F59E0B",
    };

  const handleGuardar = async (e) => {
    e.preventDefault();
    setError(null);
    setMensaje(null);

    const etiquetasLista = form.etiquetas
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const usuarioObj = buscarUsuario(form.usuario_email);
    const tecnicoObj = form.tecnico_email ? buscarUsuario(form.tecnico_email) : null;
    const catObj = buscarCategoria(form.categoria_nombre);
    const prioObj = buscarPrioridad(form.prioridad_nombre);

    try {
      if (editandoCodigo) {
        await api.actualizarTicketMongo(editandoCodigo, {
          titulo: form.titulo.trim(),
          descripcion: form.descripcion.trim(),
          estado: form.estado,
          etiquetas: etiquetasLista,
          tecnico_asignado: tecnicoObj
            ? { email: tecnicoObj.email, nombre: tecnicoObj.nombre }
            : null,
          categoria: { nombre: catObj.nombre, sla_horas: catObj.sla_horas },
          prioridad: {
            nombre: prioObj.nombre,
            nivel: prioObj.nivel,
            color_hex: prioObj.color_hex,
          },
          activo: true,
          autor_cambio: "admin@empresa.com",
        });
        setMensaje(`Documento ${editandoCodigo} actualizado en MongoDB (historial registrado).`);
      } else {
        await api.crearTicketMongo({
          ticket_codigo: form.ticket_codigo.trim().toUpperCase(),
          titulo: form.titulo.trim(),
          descripcion: form.descripcion.trim(),
          estado: form.estado,
          etiquetas: etiquetasLista,
          usuario_reporta: {
            email: usuarioObj.email,
            nombre: usuarioObj.nombre,
            departamento: usuarioObj.departamento || "General",
          },
          tecnico_asignado: tecnicoObj
            ? { email: tecnicoObj.email, nombre: tecnicoObj.nombre }
            : null,
          categoria: { nombre: catObj.nombre, sla_horas: catObj.sla_horas },
          prioridad: {
            nombre: prioObj.nombre,
            nivel: prioObj.nivel,
            color_hex: prioObj.color_hex,
          },
        });
        setMensaje(`Documento ${form.ticket_codigo.trim().toUpperCase()} creado en MongoDB.`);
      }
      setForm(FORM_INICIAL);
      setEditandoCodigo(null);
      await cargarDocs(1);
      setPagina(1);
      if (onDataChanged) onDataChanged();
    } catch (err) {
      setError(err.message);
    }
  };

  const iniciarEdicion = (doc) => {
    setEditandoCodigo(doc.ticket_codigo);
    setForm({
      ticket_codigo: doc.ticket_codigo,
      titulo: doc.titulo,
      descripcion: doc.descripcion,
      estado: doc.estado,
      etiquetas: (doc.etiquetas || []).join(", "),
      usuario_email: doc.usuario_reporta?.email || "cmendoza@empresa.com",
      tecnico_email: doc.tecnico_asignado?.email || "",
      categoria_nombre: doc.categoria?.nombre || "Software",
      prioridad_nombre: doc.prioridad?.nombre || "Media",
    });
    setMensaje(null);
    setError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleEliminar = async (doc, hard) => {
    const tipo = hard ? "ELIMINAR PERMANENTEMENTE" : "desactivar (soft-delete)";
    if (!window.confirm(`¿Deseas ${tipo} el documento ${doc.ticket_codigo} en MongoDB?`)) return;
    try {
      const res = await api.eliminarTicketMongo(doc.ticket_codigo, hard);
      setMensaje(res.mensaje);
      if (docDetalle?.ticket_codigo === doc.ticket_codigo) setDocDetalle(null);
      await cargarDocs(pagina);
      if (onDataChanged) onDataChanged();
    } catch (err) {
      setError(err.message);
    }
  };

  const abrirDetalle = async (doc) => {
    setDocDetalle({ ...doc });
    try {
      const lista = await api.getComentariosMongo(doc.ticket_codigo);
      setComentarios(lista);
    } catch {
      setComentarios([]);
    }
  };

  const agregarComentario = async (e) => {
    e.preventDefault();
    if (!nuevoComentario.trim() || !docDetalle) return;
    try {
      await api.crearComentarioMongo({
        ticket_codigo: docDetalle.ticket_codigo,
        autor_email: "admin@empresa.com",
        autor_nombre: "Mateo Admin",
        mensaje: nuevoComentario.trim(),
        es_interno: false,
        adjuntos: [],
      });
      setNuevoComentario("");
      const lista = await api.getComentariosMongo(docDetalle.ticket_codigo);
      setComentarios(lista);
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

      {/* Formulario Crear / Editar Documento */}
      <div className="card">
        <div className="crud-header">
          <span className="crud-title-mongo">
            {editandoCodigo
              ? `Editando Documento ${editandoCodigo} (MongoDB)`
              : "Nuevo Documento en MongoDB (historial_cambios)"}
          </span>
          {editandoCodigo && (
            <button
              className="btn btn-outline btn-sm"
              onClick={() => {
                setEditandoCodigo(null);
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
              <label>ticket_codigo *</label>
              <input
                required
                disabled={Boolean(editandoCodigo)}
                placeholder="Ej: INC-2026-009"
                value={form.ticket_codigo}
                onChange={(e) => setForm({ ...form, ticket_codigo: e.target.value })}
              />
            </div>

            <div className="crud-field">
              <label>Título *</label>
              <input
                required
                placeholder="Resumen de la incidencia"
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
              <label>Usuario que reporta (subdocumento)</label>
              <select
                disabled={Boolean(editandoCodigo)}
                value={form.usuario_email}
                onChange={(e) => setForm({ ...form, usuario_email: e.target.value })}
              >
                {catalogos.usuarios.map((u) => (
                  <option key={u.email} value={u.email}>
                    {u.nombre} ({u.email})
                  </option>
                ))}
              </select>
            </div>

            <div className="crud-field">
              <label>Técnico asignado</label>
              <select
                value={form.tecnico_email}
                onChange={(e) => setForm({ ...form, tecnico_email: e.target.value })}
              >
                <option value="">Sin asignar</option>
                {tecnicos.map((t) => (
                  <option key={t.email} value={t.email}>
                    {t.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div className="crud-field">
              <label>Categoría embebida</label>
              <select
                value={form.categoria_nombre}
                onChange={(e) => setForm({ ...form, categoria_nombre: e.target.value })}
              >
                {catalogos.categorias.map((c) => (
                  <option key={c.nombre} value={c.nombre}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div className="crud-field">
              <label>Prioridad embebida</label>
              <select
                value={form.prioridad_nombre}
                onChange={(e) => setForm({ ...form, prioridad_nombre: e.target.value })}
              >
                {catalogos.prioridades.map((p) => (
                  <option key={p.nombre} value={p.nombre}>
                    {p.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div className="crud-field">
              <label>Etiquetas (array JSON)</label>
              <input
                placeholder="mongo, documento, auditoria"
                value={form.etiquetas}
                onChange={(e) => setForm({ ...form, etiquetas: e.target.value })}
              />
            </div>

            <div className="crud-field crud-field-full">
              <label>Descripción *</label>
              <textarea
                required
                rows={2}
                placeholder="Detalle del documento en MongoDB..."
                value={form.descripcion}
                onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
              />
            </div>
          </div>

          <button type="submit" className="btn btn-mongo">
            {editandoCodigo ? "Actualizar Documento en MongoDB" : "Crear Documento en MongoDB"}
          </button>
        </form>
      </div>

      {/* Tabla de Documentos MongoDB */}
      <div className="card">
        <div className="crud-header">
          <span className="crud-title-mongo">Documentos en MongoDB ({total})</span>
        </div>

        <form
          className="filter-bar"
          onSubmit={(e) => {
            e.preventDefault();
            setPagina(1);
            cargarDocs(1);
          }}
        >
          <input
            className="filter-search"
            placeholder="Buscar en documentos MongoDB..."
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
                <th>PG ID</th>
                <th>Título</th>
                <th>Estado</th>
                <th>Categoría / Prioridad</th>
                <th>Origen</th>
                <th>Cambios</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {cargando ? (
                <tr>
                  <td colSpan={8}>Cargando documentos...</td>
                </tr>
              ) : docs.length === 0 ? (
                <tr>
                  <td colSpan={8}>No hay documentos con los filtros seleccionados.</td>
                </tr>
              ) : (
                docs.map((d) => (
                  <tr key={d._id}>
                    <td>
                      <strong>{d.ticket_codigo}</strong>
                    </td>
                    <td>{d.pg_id ? `#${d.pg_id}` : "Solo Mongo"}</td>
                    <td>{d.titulo}</td>
                    <td>
                      <span className={`badge badge-${d.estado}`}>{d.estado.replace("_", " ")}</span>
                    </td>
                    <td>
                      <div>{d.categoria?.nombre}</div>
                      <small>
                        <span className={`prio-dot prio-${d.prioridad?.nivel || 2}`} />
                        {d.prioridad?.nombre}
                      </small>
                    </td>
                    <td>
                      <span
                        className={`origin-badge ${
                          d.origen_ultima_modificacion === "postgresql"
                            ? "origin-pg"
                            : "origin-mongo"
                        }`}
                      >
                        {d.origen_ultima_modificacion}
                      </span>
                    </td>
                    <td>{(d.cambios || []).length} reg.</td>
                    <td>
                      <div className="row-actions">
                        <button className="btn btn-outline btn-sm" onClick={() => abrirDetalle(d)}>
                          Historial
                        </button>
                        <button className="btn btn-outline btn-sm" onClick={() => iniciarEdicion(d)}>
                          Editar
                        </button>
                        {d.activo && (
                          <button
                            className="btn btn-outline btn-sm"
                            onClick={() => handleEliminar(d, false)}
                          >
                            Soft Del
                          </button>
                        )}
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={() => handleEliminar(d, true)}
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

      {/* Detalle del documento: historial embebido + comentarios */}
      {docDetalle && (
        <div className="card" ref={detalleRef}>
          <div className="crud-header">
            <span className="crud-title-mongo">
              Detalle Documental de {docDetalle.ticket_codigo} — {docDetalle.titulo}
            </span>
            <button className="btn btn-outline btn-sm" onClick={() => setDocDetalle(null)}>
              Cerrar panel
            </button>
          </div>

          <div className="detail-panel">
            <div>
              <div className="detail-subtitle">Historial de Cambios Embebido</div>
              <div className="timeline-list">
                {(docDetalle.cambios || []).map((c, idx) => (
                  <div key={idx} className="timeline-item">
                    <div className="timeline-meta">
                      {new Date(c.fecha).toLocaleString()} — {c.autor}
                    </div>
                    <div>
                      <strong>{c.campo}:</strong> {String(c.valor_anterior)} →{" "}
                      <strong>{String(c.valor_nuevo)}</strong>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="detail-subtitle">Comentarios ({comentarios.length})</div>
              <div className="timeline-list">
                {comentarios.length === 0 ? (
                  <p className="empty-note">Sin comentarios registrados aún.</p>
                ) : (
                  comentarios.map((com) => (
                    <div key={com._id} className="timeline-item">
                      <div className="timeline-meta">
                        {com.autor_nombre} — {new Date(com.creado_en).toLocaleString()}
                      </div>
                      <div>{com.mensaje}</div>
                    </div>
                  ))
                )}
              </div>

              <form className="comment-form" onSubmit={agregarComentario}>
                <input
                  className="comment-input"
                  placeholder="Agregar comentario a este ticket en MongoDB..."
                  value={nuevoComentario}
                  onChange={(e) => setNuevoComentario(e.target.value)}
                />
                <button type="submit" className="btn btn-mongo btn-sm">
                  Enviar
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}