from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.database import get_pg_connection, get_mongo_db, mongo_client
from app.routers.postgres_router import router as postgres_router
from app.routers.mongo_router import router as mongo_router
from app.routers.sync_router import router as sync_router

app = FastAPI(
    title="Sistema de Incidencias TI - API Distribuida",
    description="Integración, transformación y sincronización bidireccional PostgreSQL <-> MongoDB",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(postgres_router)
app.include_router(mongo_router)
app.include_router(sync_router)


@app.get("/health", tags=["Sistema"])
def verificar_salud():
    """Verifica conexión en vivo con PostgreSQL y MongoDB."""
    estado = {"postgresql": "error", "mongodb": "error"}

    with get_pg_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) AS total FROM tickets;")
            total_pg = cur.fetchone()["total"]
            estado["postgresql"] = f"conectado ({total_pg} tickets)"

    mongo_client.admin.command("ping")
    db = get_mongo_db()
    total_mongo = db.historial_cambios.count_documents({})
    estado["mongodb"] = f"conectado ({total_mongo} documentos en historial_cambios)"

    return {"status": "ok", "motores": estado}