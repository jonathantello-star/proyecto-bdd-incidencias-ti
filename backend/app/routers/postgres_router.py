from typing import Optional
from fastapi import APIRouter, HTTPException, Query, status
from psycopg2 import errors
from app.dao.postgres_dao import PostgreSQLDAO
from app.schemas import TicketPGCreate, TicketPGUpdate

router = APIRouter(prefix="/api/postgres", tags=["PostgreSQL CRUD"])


@router.get("/catalogos")
def listar_catalogos():
    """Devuelve usuarios, categorías y prioridades disponibles en PostgreSQL."""
    return PostgreSQLDAO.obtener_catalogos()


@router.get("/tickets")
def listar_tickets_pg(
    estado: Optional[str] = None,
    categoria_id: Optional[int] = None,
    prioridad_id: Optional[int] = None,
    activo: Optional[bool] = True,
    buscar: Optional[str] = None,
    pagina: int = Query(default=1, ge=1),
    limite: int = Query(default=10, ge=1, le=100),
):
    """RF-002: Consulta de tickets en PostgreSQL con filtros, búsqueda y paginación."""
    return PostgreSQLDAO.listar_tickets(
        estado=estado,
        categoria_id=categoria_id,
        prioridad_id=prioridad_id,
        activo=activo,
        buscar=buscar,
        pagina=pagina,
        limite=limite,
    )


@router.get("/tickets/{ticket_id}")
def obtener_ticket_pg(ticket_id: int):
    ticket = PostgreSQLDAO.obtener_ticket_por_id(ticket_id)
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket no encontrado en PostgreSQL")
    return ticket


@router.post("/tickets", status_code=status.HTTP_201_CREATED)
def crear_ticket_pg(payload: TicketPGCreate):
    """RF-001: Crea un ticket validando llaves foráneas y constraints en PostgreSQL."""
    try:
        return PostgreSQLDAO.crear_ticket(payload.model_dump())
    except errors.UniqueViolation:
        raise HTTPException(status_code=409, detail="Ya existe un ticket con ese código en PostgreSQL")
    except (errors.ForeignKeyViolation, errors.CheckViolation) as exc:
        raise HTTPException(status_code=400, detail=f"Violación de integridad referencial o constraint: {exc.pgerror}")


@router.put("/tickets/{ticket_id}")
@router.patch("/tickets/{ticket_id}")
def actualizar_ticket_pg(ticket_id: int, payload: TicketPGUpdate):
    """RF-003: Actualiza un ticket existente en PostgreSQL."""
    cambios = payload.model_dump(exclude_unset=True)
    try:
        actualizado = PostgreSQLDAO.actualizar_ticket(ticket_id, cambios)
    except (errors.ForeignKeyViolation, errors.CheckViolation) as exc:
        raise HTTPException(status_code=400, detail=f"Dato inválido en actualización: {exc.pgerror}")
    if not actualizado:
        raise HTTPException(status_code=404, detail="Ticket no encontrado en PostgreSQL")
    return actualizado


@router.delete("/tickets/{ticket_id}")
def eliminar_ticket_pg(ticket_id: int, hard: bool = False):
    """RF-004: Elimina un ticket (soft-delete por defecto; hard=true para borrado físico)."""
    eliminado = PostgreSQLDAO.eliminar_ticket(ticket_id, hard=hard)
    if not eliminado:
        raise HTTPException(status_code=404, detail="Ticket no encontrado en PostgreSQL")
    tipo = "hard-delete" if hard else "soft-delete"
    return {"mensaje": f"Ticket {ticket_id} eliminado ({tipo}) en PostgreSQL"}