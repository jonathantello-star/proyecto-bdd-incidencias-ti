import React, { useEffect, useState } from "react";
import { api } from "../api";
import "./TransformLogs.css";

export default function TransformLogs() {
  const [pgTickets, setPgTickets] = useState([]);
  const [mongoDocs, setMongoDocs] = useState([]);
  const [selectedPgId, setSelectedPgId] = useState("");
  const [selectedMongoCode, setSelectedMongoCode] = useState("");

  const [previewSqlJson, setPreviewSqlJson] = useState(null);
  const [previewJsonSql, setPreviewJsonSql] = useState(null);
  const [syncLogs, setSyncLogs] = useState([]);
  const [reglas, setReglas] = useState(null);
  const [error, setError] = useState(null);

  const cargarTodo = async () => {
    setError(null);
    try {
      const [pg, mg, logs, reg] = await Promise.all([
        api.getTicketsPG({ limite: 100 }),
        api.getTicketsMongo({ limite: 100 }),
        api.getSyncLogs(25),
        api.getReglas(),
      ]);
      const itemsPg = pg.items || [];
      const itemsMg = mg.items || [];
      setPgTickets(itemsPg);
      setMongoDocs(itemsMg);
      setSyncLogs(logs || []);
      setReglas(reg);

      if (itemsPg.length > 0 && !selectedPgId) setSelectedPgId(String(itemsPg[0].id));
      if (itemsMg.length > 0 && !selectedMongoCode) setSelectedMongoCode(itemsMg[0].ticket_codigo);
    } catch (err) {
      setError(`Error cargando datos: ${err.message}`);
    }
  };

  useEffect(() => {
    cargarTodo();
  }, []);

  const verSqlAJson = async () => {
    if (!selectedPgId) return;
    setError(null);
    try {
      const data = await api.previewSqlAJson(selectedPgId);
      setPreviewSqlJson(data);
    } catch (err) {
      setError(err.message);
    }
  };

  const verJsonASql = async () => {
    if (!selectedMongoCode) return;
    setError(null);
    try {
      const data = await api.previewJsonASql(selectedMongoCode);
      setPreviewJsonSql(data);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="tl-container">
      {error && <div className="alert alert-error">{error}</div>}

      {/* Simulador de transformación en vivo */}
      <div className="card">
        <div className="section-title">
          <span>Demostración de Transformación Bidireccional (RF-009 / RF-010)</span>
          <button className="btn btn-outline btn-sm" onClick={cargarTodo}>
            Recargar
          </button>
        </div>

        <div className="tl-controls">
          <div className="preview-box">
            <div className="preview-bar">
              <select value={selectedPgId} onChange={(e) => setSelectedPgId(e.target.value)}>
                {pgTickets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.codigo} — {t.titulo}
                  </option>
                ))}
              </select>
              <button className="btn btn-pg btn-sm" onClick={verSqlAJson}>
                Transformar SQL → JSON
              </button>
            </div>

            {previewSqlJson && (
              <div className="json-grid">
                <div>
                  <div className="json-col-title">Fila PostgreSQL (Relacional)</div>
                  <pre className="json-pre">
                    {JSON.stringify(previewSqlJson.origen_postgresql, null, 2)}
                  </pre>
                </div>
                <div>
                  <div className="json-col-title">Documento MongoDB (Desnormalizado)</div>
                  <pre className="json-pre">
                    {JSON.stringify(previewSqlJson.transformado_mongodb_json, null, 2)}
                  </pre>
                </div>
              </div>
            )}
          </div>

          <div className="preview-box">
            <div className="preview-bar">
              <select
                value={selectedMongoCode}
                onChange={(e) => setSelectedMongoCode(e.target.value)}
              >
                {mongoDocs.map((d) => (
                  <option key={d.ticket_codigo} value={d.ticket_codigo}>
                    {d.ticket_codigo} — {d.titulo}
                  </option>
                ))}
              </select>
              <button className="btn btn-mongo btn-sm" onClick={verJsonASql}>
                Transformar JSON → SQL
              </button>
            </div>

            {previewJsonSql && (
              <div className="json-grid">
                <div>
                  <div className="json-col-title">Documento MongoDB</div>
                  <pre className="json-pre">
                    {JSON.stringify(previewJsonSql.origen_mongodb, null, 2)}
                  </pre>
                </div>
                <div>
                  <div className="json-col-title">Registro SQL Normalizado</div>
                  <pre className="json-pre">
                    {JSON.stringify(
                      {
                        datos_sql: previewJsonSql.transformado_postgresql_sql,
                        errores_validacion: previewJsonSql.errores_validacion,
                      },
                      null,
                      2
                    )}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Historial de sync_logs */}
      <div className="card">
        <div className="section-title">
          <span>Historial de Sincronizaciones — sync_logs (RF-014)</span>
          <button className="btn btn-outline btn-sm" onClick={cargarTodo}>
            Actualizar Logs
          </button>
        </div>

        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Fecha y Hora</th>
                <th>Dirección</th>
                <th>Estrategia</th>
                <th>Sincronizados</th>
                <th>Conflictos</th>
                <th>Duración</th>
                <th>Estado</th>
                <th>Nota</th>
              </tr>
            </thead>
            <tbody>
              {syncLogs.map((log) => (
                <tr key={log._id}>
                  <td>{new Date(log.fecha_hora).toLocaleString()}</td>
                  <td>
                    <strong>{log.direccion}</strong>
                  </td>
                  <td>{log.estrategia_conflicto || "—"}</td>
                  <td>
                    {log.registros_sincronizados}{" "}
                    {log.pg_a_mongo !== undefined && (
                      <small>
                        (PG→M: {log.pg_a_mongo} | M→PG: {log.mongo_a_pg})
                      </small>
                    )}
                  </td>
                  <td>{log.conflictos_resueltos ?? 0}</td>
                  <td>{log.duracion_ms} ms</td>
                  <td>
                    <span className={`badge ${log.estado === "OK" ? "badge-ok" : "badge-error"}`}>
                      {log.estado}
                    </span>
                  </td>
                  <td>{log.nota}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Reglas explícitas de transformación RF-011 */}
      {reglas && (
        <div className="card rules-grid">
          <div className="section-title">Reglas Explícitas de Mapeo Campo a Campo (RF-011)</div>

          <div>
            <div className="json-col-title">PostgreSQL → MongoDB (Desnormalización)</div>
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Origen PostgreSQL</th>
                    <th>Destino MongoDB</th>
                    <th>Regla de Transformación</th>
                  </tr>
                </thead>
                <tbody>
                  {reglas.reglas_sql_a_json.map((r, i) => (
                    <tr key={i}>
                      <td>
                        <code>{r.origen_pg}</code>
                      </td>
                      <td>
                        <code>{r.destino_mongo}</code>
                      </td>
                      <td>{r.regla}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <div className="json-col-title">MongoDB → PostgreSQL (Normalización e Integridad)</div>
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Origen MongoDB</th>
                    <th>Destino PostgreSQL</th>
                    <th>Regla de Validación</th>
                  </tr>
                </thead>
                <tbody>
                  {reglas.reglas_json_a_sql.map((r, i) => (
                    <tr key={i}>
                      <td>
                        <code>{r.origen_mongo}</code>
                      </td>
                      <td>
                        <code>{r.destino_pg}</code>
                      </td>
                      <td>{r.regla}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <div className="json-col-title">Estrategias de Resolución de Conflictos</div>
            <ul className="strategy-list">
              {reglas.estrategias_conflicto.map((est, i) => (
                <li key={i}>{est}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}