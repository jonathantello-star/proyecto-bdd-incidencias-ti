from typing import Optional
from fastapi import APIRouter, HTTPException, Query, status
from pymongo.errors import DuplicateKeyError
from app.dao.mongo_dao import MongoDAO
from app.schemas import (
    ComentarioMongoCreate,
    LogMongoCreate,
    ResolucionMongoCreate,
    TicketMongoCreate,
    TicketMongoUpdate,
)

router = APIRouter(prefix="/api/mongo", tags=["MongoDB CRUD"])


@router.get("/tickets")
def listar_tickets_mongo(
    estado: Optional[str] = None,
    activo: Optional[bool] = True,
    buscar: Optional[str] = None,
    pagina: int = Query(default=1, ge=1),
    limite: int = Query(default=10, ge=1, le=100),
):
    """RF-006: Consulta documentos en historial_cambios con filtros, búsqueda y paginación."""
    return MongoDAO.listar_tickets(
        estado=estado,
        activo=activo,
        buscar=buscar,
        pagina=pagina,
        limite=limite,
    )


@router.get("/tickets/{ticket_codigo}")
def obtener_ticket_mongo(ticket_codigo: str):
    doc = MongoDAO.obtener_ticket_por_codigo(ticket_codigo)
    if not doc:
        raise HTTPException(status_code=404, detail="Documento no encontrado en MongoDB")
    return doc


@router.post("/tickets", status_code=status.HTTP_201_CREATED)
def crear_ticket_mongo(payload: TicketMongoCreate):
    """RF-005: Crea un documento de ticket en MongoDB."""
    try:
        return MongoDAO.crear_ticket(payload.model_dump())
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="Ya existe un documento con ese ticket_codigo en MongoDB")


@router.put("/tickets/{ticket_codigo}")
@router.patch("/tickets/{ticket_codigo}")
def actualizar_ticket_mongo(ticket_codigo: str, payload: TicketMongoUpdate):
    """RF-007: Modifica un documento en MongoDB registrando historial de cambios."""
    cambios = payload.model_dump(exclude_unset=True)
    actualizado = MongoDAO.actualizar_ticket(ticket_codigo, cambios)
    if not actualizado:
        raise HTTPException(status_code=404, detail="Documento no encontrado en MongoDB")
    return actualizado


@router.delete("/tickets/{ticket_codigo}")
def eliminar_ticket_mongo(ticket_codigo: str, hard: bool = False):
    """RF-008: Elimina un documento (soft-delete por defecto; hard=true para borrado físico)."""
    eliminado = MongoDAO.eliminar_ticket(ticket_codigo, hard=hard)
    if not eliminado:
        raise HTTPException(status_code=404, detail="Documento no encontrado en MongoDB")
    tipo = "hard-delete" if hard else "soft-delete"
    return {"mensaje": f"Documento {ticket_codigo} eliminado ({tipo}) en MongoDB"}


@router.get("/logs")
def listar_logs(ticket_codigo: Optional[str] = None, nivel: Optional[str] = None, limite: int = 50):
    return MongoDAO.listar_logs(ticket_codigo=ticket_codigo, nivel=nivel, limite=limite)


@router.post("/logs", status_code=status.HTTP_201_CREATED)
def crear_log(payload: LogMongoCreate):
    return MongoDAO.crear_log(payload.model_dump())


@router.get("/comentarios/{ticket_codigo}")
def listar_comentarios(ticket_codigo: str):
    return MongoDAO.listar_comentarios(ticket_codigo)


@router.post("/comentarios", status_code=status.HTTP_201_CREATED)
def crear_comentario(payload: ComentarioMongoCreate):
    return MongoDAO.crear_comentario(payload.model_dump())


@router.get("/resoluciones/{ticket_codigo}")
def obtener_resolucion(ticket_codigo: str):
    res = MongoDAO.obtener_resolucion(ticket_codigo)
    if not res:
        raise HTTPException(status_code=404, detail="No existe resolución registrada para este ticket")
    return res


@router.post("/resoluciones", status_code=status.HTTP_201_CREATED)
def guardar_resolucion(payload: ResolucionMongoCreate):
    return MongoDAO.guardar_resolucion(payload.model_dump())