from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field

EstadoTicket = Literal["abierto", "en_progreso", "en_espera", "resuelto", "cerrado"]


# ============================================================================
# ESQUEMAS PARA POSTGRESQL
# ============================================================================

class TicketPGCreate(BaseModel):
    codigo: str = Field(..., min_length=3, max_length=20, examples=["INC-2026-008"])
    titulo: str = Field(..., min_length=3, max_length=150)
    descripcion: str = Field(..., min_length=3)
    estado: EstadoTicket = "abierto"
    etiquetas: List[str] = Field(default_factory=list)
    usuario_reporta_id: int = Field(..., gt=0)
    tecnico_asignado_id: Optional[int] = Field(default=None, gt=0)
    categoria_id: int = Field(..., gt=0)
    prioridad_id: int = Field(..., gt=0)


class TicketPGUpdate(BaseModel):
    titulo: Optional[str] = Field(default=None, min_length=3, max_length=150)
    descripcion: Optional[str] = Field(default=None, min_length=3)
    estado: Optional[EstadoTicket] = None
    etiquetas: Optional[List[str]] = None
    tecnico_asignado_id: Optional[int] = Field(default=None, gt=0)
    categoria_id: Optional[int] = Field(default=None, gt=0)
    prioridad_id: Optional[int] = Field(default=None, gt=0)
    activo: Optional[bool] = None


# ============================================================================
# ESQUEMAS PARA MONGODB
# ============================================================================

class UsuarioRefMongo(BaseModel):
    email: str
    nombre: str
    departamento: Optional[str] = "General"


class CategoriaRefMongo(BaseModel):
    nombre: str
    sla_horas: int = Field(default=24, gt=0)


class PrioridadRefMongo(BaseModel):
    nombre: str
    nivel: int = Field(default=2, ge=1, le=4)
    color_hex: str = "#F59E0B"


class TicketMongoCreate(BaseModel):
    ticket_codigo: str = Field(..., min_length=3, max_length=20, examples=["INC-2026-009"])
    titulo: str = Field(..., min_length=3, max_length=150)
    descripcion: str = Field(..., min_length=3)
    estado: EstadoTicket = "abierto"
    etiquetas: List[str] = Field(default_factory=list)
    usuario_reporta: UsuarioRefMongo
    tecnico_asignado: Optional[UsuarioRefMongo] = None
    categoria: CategoriaRefMongo
    prioridad: PrioridadRefMongo


class TicketMongoUpdate(BaseModel):
    titulo: Optional[str] = Field(default=None, min_length=3, max_length=150)
    descripcion: Optional[str] = Field(default=None, min_length=3)
    estado: Optional[EstadoTicket] = None
    etiquetas: Optional[List[str]] = None
    tecnico_asignado: Optional[UsuarioRefMongo] = None
    categoria: Optional[CategoriaRefMongo] = None
    prioridad: Optional[PrioridadRefMongo] = None
    activo: Optional[bool] = None
    autor_cambio: str = "admin@empresa.com"


class LogMongoCreate(BaseModel):
    ticket_codigo: str
    nivel: Literal["INFO", "WARN", "ERROR"] = "INFO"
    evento: str
    mensaje: str
    detalles: Dict[str, Any] = Field(default_factory=dict)


class ComentarioMongoCreate(BaseModel):
    ticket_codigo: str
    autor_email: str
    autor_nombre: str
    mensaje: str
    es_interno: bool = False
    adjuntos: List[str] = Field(default_factory=list)


class ResolucionMongoCreate(BaseModel):
    ticket_codigo: str
    causa_raiz: str
    pasos_aplicados: List[str] = Field(default_factory=list)
    tiempo_resolucion_min: int = Field(..., ge=1)
    resuelto_por: str
    satisfaccion_usuario: Optional[int] = Field(default=None, ge=1, le=5)