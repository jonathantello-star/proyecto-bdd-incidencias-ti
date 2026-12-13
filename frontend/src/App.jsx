import React, { useEffect, useState } from "react";
import { api } from "./api";
import DashboardSync from "./components/DashboardSync";
import PostgresCrud from "./components/PostgresCrud";
import MongoCrud from "./components/MongoCrud";
import TransformLogs from "./components/TransformLogs";
import "./App.css";

export default function App() {
  const [tab, setTab] = useState("dashboard");
  const [health, setHealth] = useState(null);

  const cargarSalud = async () => {
    try {
      const data = await api.getHealth();
      setHealth(data.motores);
    } catch {
      setHealth(null);
    }
  };

  useEffect(() => {
    cargarSalud();
  }, []);

  return (
    <div className="app-shell">
      <header className="app-header">
        <div>
          <h1>Sistema de Incidencias TI — Integración Distribuida</h1>
          <p>Sincronización y Transformación Bidireccional PostgreSQL ↔ MongoDB</p>
        </div>
        <div className="health-pills">
          <span className="health-pill">
            PostgreSQL: {health ? health.postgresql : "sin conexión"}
          </span>
          <span className="health-pill">
            MongoDB: {health ? health.mongodb : "sin conexión"}
          </span>
        </div>
      </header>

      <nav className="app-nav">
        <button
          className={`nav-tab ${tab === "dashboard" ? "active" : ""}`}
          onClick={() => setTab("dashboard")}
        >
          Dashboard y Sincronización
        </button>
        <button
          className={`nav-tab ${tab === "postgres" ? "active" : ""}`}
          onClick={() => setTab("postgres")}
        >
          CRUD PostgreSQL
        </button>
        <button
          className={`nav-tab ${tab === "mongo" ? "active" : ""}`}
          onClick={() => setTab("mongo")}
        >
          CRUD MongoDB
        </button>
        <button
          className={`nav-tab ${tab === "transform" ? "active" : ""}`}
          onClick={() => setTab("transform")}
        >
          Transformación y Logs
        </button>
      </nav>

      <main className="app-main">
        {tab === "dashboard" && <DashboardSync onDataChanged={cargarSalud} />}
        {tab === "postgres" && <PostgresCrud onDataChanged={cargarSalud} />}
        {tab === "mongo" && <MongoCrud onDataChanged={cargarSalud} />}
        {tab === "transform" && <TransformLogs />}
      </main>
    </div>
  );
}