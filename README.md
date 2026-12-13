# Sistema de Incidencias TI — Integración y Transformación PostgreSQL ↔ MongoDB

Proyecto Final de la asignatura **Bases de Datos Distribuidas** (Universidad Internacional SEK — UISEK).  
Aplicación distribuida que integra **PostgreSQL** (motor relacional) y **MongoDB** (motor documental) mediante una API REST unificada en **FastAPI** y una interfaz web en **React**, con transformación explícita SQL ↔ JSON, sincronización bidireccional, resolución de conflictos y registro de auditoría.

## Estructura del Repositorio

```text
proyecto-bdd-tickets/
├── backend/          # API REST en FastAPI (capas: routers, services, dao, schemas)
├── frontend/         # Interfaz web en React + Vite (Dashboard, CRUDs, Transformación y Logs)
├── database/         # Scripts de inicialización: postgres_init.sql y mongo_init.js
├── docs/             # Documentación técnica (PDF) y carpeta evidencias/
└── README.md         # Instrucciones de instalación y ejecución
```

## Requisitos Previos

- **PostgreSQL 13+** (probado en PostgreSQL 18)
- **MongoDB 5.0+** y `mongosh` (probado en MongoDB 9.0)
- **Python 3.12+**
- **Node.js 18+** y `npm`

## 1. Inicializar las Bases de Datos

1. Crea la base de datos `incidencias_ti` en PostgreSQL y carga el script relacional:

```bash
psql -h localhost -U postgres -c "CREATE DATABASE incidencias_ti;"
psql -h localhost -U postgres -d incidencias_ti -f database/postgres_init.sql
```

2. Carga las colecciones, índices y documentos de prueba en MongoDB:

```bash
mongosh database/mongo_init.js
```

## 2. Configurar y Ejecutar el Backend (FastAPI)

### En macOS / Linux

```bash
cd backend
cp .env.example .env
# Edita .env con tu contraseña de PostgreSQL si es distinta

python3.12 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

### En Windows (PowerShell o CMD)

```powershell
cd backend
copy .env.example .env
# Edita .env con tu contraseña de PostgreSQL si es distinta

python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

- API disponible en: `http://127.0.0.1:8000`
- Documentación interactiva (Swagger): `http://127.0.0.1:8000/docs`

## 3. Ejecutar el Frontend (React + Vite)

En una segunda terminal:

```bash
cd frontend
npm install
npm run dev
```

- Aplicación web disponible en: `http://localhost:5173`

## Funcionalidades Implementadas

- **CRUD completo** en PostgreSQL (`/api/postgres/tickets`) y MongoDB (`/api/mongo/tickets`, logs, comentarios y resoluciones), con filtros, búsqueda, paginación, *soft-delete* y *hard-delete*.
- **Transformación bidireccional SQL ↔ JSON** con desnormalización, normalización de llaves foráneas y especificación formal de reglas (`/api/sync/reglas`).
- **Sincronización inicial y manual bidireccional** con estrategias de resolución de conflictos (*Last Write Wins* en UTC, prioridad PostgreSQL y prioridad MongoDB).
- **Auditoría y rendimiento:** registro automático en `sync_logs` y prueba de rendimiento con 1,000 registros completada en menos de 2 segundos (`POST /api/sync/benchmark`).