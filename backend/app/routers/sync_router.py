from typing import Literal
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from app.dao.mongo_dao import MongoDAO
from app.dao.postgres_dao import PostgreSQLDAO
from app.database import get_pg_connection
from app.services.sync_service import SyncService
from app.services.transform_service import TransformService

router = APIRouter(prefix="/api/sync", tags=["Transformación y Sincronización"])


class SyncRequest(BaseModel):
    direccion: Literal["ambas", "postgres_a_mongo", "mongo_a_postgres"] = "ambas"
    estrategia_conflicto: Literal["last_write_wins", "postgres_priority", "mongo_priority"] = "last_write_wins"


class MigracionInicialRequest(BaseModel):
    direccion: Literal["postgres_a_mongo", "mongo_a_postgres"] = "postgres_a_mongo"


@router.get("/estado")
def obtener_estado_sincronizacion():
    """Compara en tiempo real PostgreSQL vs MongoDB (sincronizados, faltantes y conflictos)."""
    return SyncService.comparar_estado()


@router.get("/reglas")
def obtener_reglas_transformacion():
    """RF-011: Devuelve las reglas explícitas de mapeo SQL <-> JSON."""
    return TransformService.obtener_reglas_transformacion()


@router.post("/transformar/sql-a-json/{ticket_id}")
def previsualizar_sql_a_json(ticket_id: int):
    """RF-009: Muestra en vivo cómo un registro de PostgreSQL se transforma a documento JSON."""
    fila_pg = PostgreSQLDAO.obtener_ticket_por_id(ticket_id)
    if not fila_pg:
        raise HTTPException(status_code=404, detail="Ticket no encontrado en PostgreSQL")
    return {
        "origen_postgresql": fila_pg,
        "transformado_mongodb_json": TransformService.sql_a_json(fila_pg),
    }


@router.post("/transformar/json-a-sql/{ticket_codigo}")
def previsualizar_json_a_sql(ticket_codigo: str):
    """RF-010: Muestra en vivo cómo un documento de MongoDB se normaliza a registro SQL."""
    doc_mongo = MongoDAO.obtener_ticket_por_codigo(ticket_codigo)
    if not doc_mongo:
        raise HTTPException(status_code=404, detail="Documento no encontrado en MongoDB")

    with get_pg_connection() as conn:
        usuarios, categorias, prioridades = SyncService._cargar_mapas_catalogos(conn)
        datos_sql, errores = TransformService.json_a_sql(doc_mongo, usuarios, categorias, prioridades)

    return {
        "origen_mongodb": doc_mongo,
        "transformado_postgresql_sql": datos_sql,
        "errores_validacion": errores,
    }


@router.post("/inicial")
def ejecutar_migracion_inicial(payload: MigracionInicialRequest):
    """RF-012: Migra todos los registros de un motor hacia el otro sin pérdida de información."""
    estrategia = "postgres_priority" if payload.direccion == "postgres_a_mongo" else "mongo_priority"
    return SyncService.sincronizar(
        direccion=payload.direccion,
        estrategia_conflicto=estrategia,
        es_inicial=True,
    )


@router.post("/bidireccional")
def ejecutar_sincronizacion_bidireccional(payload: SyncRequest):
    """RF-013: Sincroniza cambios manualmente en ambas direcciones con resolución de conflictos."""
    return SyncService.sincronizar(
        direccion=payload.direccion,
        estrategia_conflicto=payload.estrategia_conflicto,
        es_inicial=False,
    )


@router.get("/logs")
def obtener_logs_sincronizacion(limite: int = Query(default=20, ge=1, le=100)):
    """RF-014: Lista el historial de sincronizaciones, registros procesados y errores."""
    return SyncService.listar_logs(limite=limite)


@router.post("/benchmark")
def probar_rendimiento_1000_registros(cantidad: int = Query(default=1000, ge=100, le=5000)):
    """RNF-1: Verifica que sincronizar 1,000 registros tarde menos de 2 segundos."""
    return SyncService.ejecutar_benchmark(cantidad=cantidad)