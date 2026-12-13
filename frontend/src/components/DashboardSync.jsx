import React, { useEffect, useState } from "react";
import { api } from "../api";
import "./DashboardSync.css";

const ESTADOS = ["abierto", "en_progreso", "en_espera", "resuelto", "cerrado"];

export default function DashboardSync({ onDataChanged }) {
  const [estadoSync, setEstadoSync] = useState(null);
  const [pgItems, setPgItems] = useState([]);
  const [mongoItems, setMongoItems] = useState([]);
  const [direccion, setDireccion] = useState("ambas");
  const [estrategia, setEstrategia] = useState("last_write_wins");
  const [cargando, setCargando] = useState(true);
  const [ejecutando, setEjecutando] = useState(false);
  const [mensaje, setMensaje] = useState(null);
  const [error, setError] = useState(null);
  const [benchmarkRes, setBenchmarkRes] = useState(null);

  const cargarDatos = async () => {
    setCargando(true);
    setError(null);
    try {
      const [est, pg, mg] = await Promise.all([
        api.getEstadoSync(),
        api.getTicketsPG({ limite: 100 }),
        api.getTicketsMongo({ limite: 100 }),
      ]);
      setEstadoSync(est);
      setPgItems(pg.items || []);
      setMongoItems(mg.items || []);
    } catch (err) {
      setError(`No se pudo conectar con el backend: ${err.message}`);
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    cargarDatos();
  }, []);

  const ejecutarSync = async () => {
    setEjecutando(true);
    setMensaje(null);
    setError(null);
    try {
      const res = await api.ejecutarSyncBidireccional(direccion, estrategia);
      setMensaje(
        `Sincronización (${res.direccion}) completada en ${res.duracion_ms} ms. ` +
          `PG → Mongo: ${res.pg_a_mongo} | Mongo → PG: ${res.mongo_a_pg} | Conflictos resueltos: ${res.conflictos_resueltos}.`
      );
      await cargarDatos();
      if (onDataChanged) onDataChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setEjecutando(false);
    }
  };

  const ejecutarInicial = async () => {
    setEjecutando(true);
    setMensaje(null);
    setError(null);
    try {
      const dirInicial = direccion === "mongo_a_postgres" ? "mongo_a_postgres" : "postgres_a_mongo";
      const res = await api.ejecutarMigracionInicial(dirInicial);
      setMensaje(
        `Migración inicial (${res.direccion}) finalizada en ${res.duracion_ms} ms. ` +
          `Registros sincronizados: ${res.registros_sincronizados}.`
      );
      await cargarDatos();
      if (onDataChanged) onDataChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setEjecutando(false);
    }
  };

  const ejecutarBenchmark = async () => {
    setEjecutando(true);
    setError(null);
    try {
      const res = await api.ejecutarBenchmark(1000);
      setBenchmarkRes(res);
      await cargarDatos();
    } catch (err) {
      setError(err.message);
    } finally {
      setEjecutando(false);
    }
  };

  const contarPorEstado = (lista, estado) =>
    lista.filter((item) => item.estado === estado).length;

  const maxConteo = Math.max(
    1,
    ...ESTADOS.map((e) => Math.max(contarPorEstado(pgItems, e), contarPorEstado(mongoItems, e)))
  );

  if (cargando && !estadoSync) {
    return <div className="card">Cargando estado distribuido...</div>;
  }

  return (
    <div className="dash-container">
      {error && <div className="alert alert-error">{error}</div>}
      {mensaje && <div className="alert alert-success">{mensaje}</div>}

      {/* Tarjetas KPI */}
      {estadoSync && (
        <div className="kpi-grid">
          <div className="kpi-card kpi-pg">
            <div className="kpi-label">Tickets PostgreSQL</div>
            <div className="kpi-value">{estadoSync.total_postgresql}</div>
            <div className="kpi-sub">Motor Relacional</div>
          </div>
          <div className="kpi-card kpi-mongo">
            <div className="kpi-label">Documentos MongoDB</div>
            <div className="kpi-value">{estadoSync.total_mongodb}</div>
            <div className="kpi-sub">Colección historial_cambios</div>
          </div>
          <div className="kpi-card kpi-ok">
            <div className="kpi-label">Sincronizados</div>
            <div className="kpi-value">{estadoSync.sincronizados}</div>
            <div className="kpi-sub">Consistentes en ambos</div>
          </div>
          <div className="kpi-card kpi-warn">
            <div className="kpi-label">Pendientes / Conflictos</div>
            <div className="kpi-value">
              {estadoSync.solo_en_postgresql.length +
                estadoSync.solo_en_mongodb.length +
                estadoSync.cantidad_conflictos}
            </div>
            <div className="kpi-sub">
              {estadoSync.cantidad_conflictos} conflicto(s) detectado(s)
            </div>
          </div>
        </div>
      )}

      {/* Centro de control + Gráfico */}
      <div className="dash-two-col">
        <div className="card">
          <div className="section-title">
            <span>Control de Sincronización Bidireccional</span>
            <button className="btn btn-outline" onClick={cargarDatos} disabled={ejecutando}>
              Actualizar
            </button>
          </div>

          <div className="sync-form">
            <div className="form-group">
              <label>Dirección de sincronización</label>
              <select value={direccion} onChange={(e) => setDireccion(e.target.value)}>
                <option value="ambas">Bidireccional (Ambas)</option>
                <option value="postgres_a_mongo">PostgreSQL → MongoDB</option>
                <option value="mongo_a_postgres">MongoDB → PostgreSQL</option>
              </select>
            </div>

            <div className="form-group">
              <label>Resolución de conflictos</label>
              <select value={estrategia} onChange={(e) => setEstrategia(e.target.value)}>
                <option value="last_write_wins">Última actualización (UTC)</option>
                <option value="postgres_priority">Prioridad PostgreSQL</option>
                <option value="mongo_priority">Prioridad MongoDB</option>
              </select>
            </div>
          </div>

          <div className="sync-actions">
            <button className="btn btn-primary" onClick={ejecutarSync} disabled={ejecutando}>
              {ejecutando ? "Procesando..." : "Sincronizar Ahora"}
            </button>
            <button className="btn btn-pg" onClick={ejecutarInicial} disabled={ejecutando}>
              Migración Inicial
            </button>
            <button className="btn btn-mongo" onClick={ejecutarBenchmark} disabled={ejecutando}>
              Benchmark 1,000 Registros
            </button>
          </div>

          {benchmarkRes && (
            <div className="result-box">
              <strong>Resultado RNF-1 (1,000 registros):</strong>{" "}
              {benchmarkRes.duracion_ms} ms ({benchmarkRes.duracion_segundos} s) —{" "}
              <span className={`badge ${benchmarkRes.cumple_requisito_menor_2s ? "badge-ok" : "badge-error"}`}>
                {benchmarkRes.cumple_requisito_menor_2s ? "CUMPLE < 2s" : "EXCEDE 2s"}
              </span>
            </div>
          )}
        </div>

        {/* Gráfico de barras comparativo */}
        <div className="card">
          <div className="section-title">Distribución por Estado (PG vs Mongo)</div>
          <div className="chart-legend">
            <span>
              <span className="legend-dot dot-pg" />
              PostgreSQL
            </span>
            <span>
              <span className="legend-dot dot-mongo" />
              MongoDB
            </span>
          </div>

          <div className="chart-list">
            {ESTADOS.map((est) => {
              const countPg = contarPorEstado(pgItems, est);
              const countMg = contarPorEstado(mongoItems, est);
              const pctPg = (countPg / maxConteo) * 100;
              const pctMg = (countMg / maxConteo) * 100;

              return (
                <div key={est}>
                  <div className="chart-row-header">
                    <span className={`badge badge-${est}`}>{est.replace("_", " ")}</span>
                    <span>
                      PG: <strong>{countPg}</strong> | Mongo: <strong>{countMg}</strong>
                    </span>
                  </div>
                  <div className="chart-bars">
                    <div className="bar-track">
                      <div className="bar-fill-pg" style={{ width: `${pctPg}%` }} />
                    </div>
                    <div className="bar-track">
                      <div className="bar-fill-mongo" style={{ width: `${pctMg}%` }} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Diferencias y conflictos detectados */}
      {estadoSync && (
        <div className="card">
          <div className="section-title">Estado de Consistencia entre Motores</div>

          <div className="dash-two-col">
            <div>
              <strong>Solo en PostgreSQL ({estadoSync.solo_en_postgresql.length}):</strong>
              {estadoSync.solo_en_postgresql.length === 0 ? (
                <p className="empty-note">Ninguno pendiente de migrar a MongoDB.</p>
              ) : (
                <div className="chip-list">
                  {estadoSync.solo_en_postgresql.map((c) => (
                    <span key={c} className="code-chip">{c}</span>
                  ))}
                </div>
              )}
            </div>

            <div>
              <strong>Solo en MongoDB ({estadoSync.solo_en_mongodb.length}):</strong>
              {estadoSync.solo_en_mongodb.length === 0 ? (
                <p className="empty-note">Ninguno pendiente de migrar a PostgreSQL.</p>
              ) : (
                <div className="chip-list">
                  {estadoSync.solo_en_mongodb.map((c) => (
                    <span key={c} className="code-chip">{c}</span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {estadoSync.conflictos.length > 0 && (
            <div className="table-wrapper" style={{ marginTop: "16px" }}>
              <table>
                <thead>
                  <tr>
                    <th>Ticket</th>
                    <th>Campos con diferencias</th>
                    <th>Actualizado PG (UTC)</th>
                    <th>Actualizado Mongo (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  {estadoSync.conflictos.map((conf) => (
                    <tr key={conf.ticket_codigo}>
                      <td><strong>{conf.ticket_codigo}</strong></td>
                      <td>
                        {conf.diferencias.map((d) => (
                          <div key={d.campo}>
                            <strong>{d.campo}:</strong> PG="{String(d.valor_postgresql)}" vs Mongo="{String(d.valor_mongodb)}"
                          </div>
                        ))}
                      </td>
                      <td>{new Date(conf.actualizado_pg_utc).toLocaleString()}</td>
                      <td>{new Date(conf.actualizado_mongo_utc).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}