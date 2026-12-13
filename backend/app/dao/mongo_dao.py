import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from app.database import get_mongo_db


def _serializar(doc: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not doc:
        return None
    resultado = dict(doc)
    if "_id" in resultado:
        resultado["_id"] = str(resultado["_id"])
    return resultado


class MongoDAO:
    """Capa de acceso a datos para MongoDB."""

    @staticmethod
    def listar_tickets(
        estado: Optional[str] = None,
        activo: Optional[bool] = True,
        buscar: Optional[str] = None,
        pagina: int = 1,
        limite: int = 10,
    ) -> Dict[str, Any]:
        db = get_mongo_db()
        filtro: Dict[str, Any] = {}

        if activo is not None:
            filtro["activo"] = activo
        if estado:
            filtro["estado"] = estado
        if buscar:
            regex = {"$regex": re.escape(buscar), "$options": "i"}
            filtro["$or"] = [
                {"ticket_codigo": regex},
                {"titulo": regex},
                {"descripcion": regex},
            ]

        total = db.historial_cambios.count_documents(filtro)
        saltar = (pagina - 1) * limite
        cursor = (
            db.historial_cambios.find(filtro)
            .sort("actualizado_en", -1)
            .skip(saltar)
            .limit(limite)
        )
        items = [_serializar(doc) for doc in cursor]

        return {
            "total": total,
            "pagina": pagina,
            "limite": limite,
            "items": items,
        }

    @staticmethod
    def obtener_ticket_por_codigo(ticket_codigo: str) -> Optional[Dict[str, Any]]:
        db = get_mongo_db()
        doc = db.historial_cambios.find_one({"ticket_codigo": ticket_codigo})
        return _serializar(doc)

    @staticmethod
    def crear_ticket(datos: Dict[str, Any]) -> Dict[str, Any]:
        db = get_mongo_db()
        ahora = datetime.now(timezone.utc)
        documento = {
            "ticket_codigo": datos["ticket_codigo"],
            "pg_id": None,
            "titulo": datos["titulo"],
            "descripcion": datos["descripcion"],
            "estado": datos["estado"],
            "etiquetas": datos.get("etiquetas", []),
            "usuario_reporta": datos["usuario_reporta"],
            "tecnico_asignado": datos.get("tecnico_asignado"),
            "categoria": datos["categoria"],
            "prioridad": datos["prioridad"],
            "activo": True,
            "version": 1,
            "origen_ultima_modificacion": "mongodb",
            "creado_en": ahora,
            "actualizado_en": ahora,
            "cerrado_en": ahora if datos["estado"] == "cerrado" else None,
            "cambios": [
                {
                    "fecha": ahora,
                    "campo": "estado",
                    "valor_anterior": None,
                    "valor_nuevo": datos["estado"],
                    "autor": datos["usuario_reporta"]["email"],
                }
            ],
        }
        res = db.historial_cambios.insert_one(documento)
        creado = db.historial_cambios.find_one({"_id": res.inserted_id})
        return _serializar(creado)

    @staticmethod
    def actualizar_ticket(ticket_codigo: str, cambios: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        db = get_mongo_db()
        actual = db.historial_cambios.find_one({"ticket_codigo": ticket_codigo})
        if not actual:
            return None

        autor = cambios.pop("autor_cambio", "admin@empresa.com")
        ahora = datetime.now(timezone.utc)
        campos_set: Dict[str, Any] = {}
        nuevos_cambios: List[Dict[str, Any]] = []

        for campo, valor in cambios.items():
            if actual.get(campo) != valor:
                campos_set[campo] = valor
                nuevos_cambios.append(
                    {
                        "fecha": ahora,
                        "campo": campo,
                        "valor_anterior": actual.get(campo),
                        "valor_nuevo": valor,
                        "autor": autor,
                    }
                )

        if not campos_set:
            return _serializar(actual)

        campos_set["actualizado_en"] = ahora
        campos_set["origen_ultima_modificacion"] = "mongodb"
        if cambios.get("estado") == "cerrado" and not actual.get("cerrado_en"):
            campos_set["cerrado_en"] = ahora

        db.historial_cambios.update_one(
            {"ticket_codigo": ticket_codigo},
            {
                "$set": campos_set,
                "$inc": {"version": 1},
                "$push": {"cambios": {"$each": nuevos_cambios}},
            },
        )
        return MongoDAO.obtener_ticket_por_codigo(ticket_codigo)

    @staticmethod
    def eliminar_ticket(ticket_codigo: str, hard: bool = False) -> bool:
        db = get_mongo_db()
        if hard:
            res = db.historial_cambios.delete_one({"ticket_codigo": ticket_codigo})
            return res.deleted_count > 0

        ahora = datetime.now(timezone.utc)
        res = db.historial_cambios.update_one(
            {"ticket_codigo": ticket_codigo},
            {
                "$set": {
                    "activo": False,
                    "actualizado_en": ahora,
                    "origen_ultima_modificacion": "mongodb",
                },
                "$inc": {"version": 1},
                "$push": {
                    "cambios": {
                        "fecha": ahora,
                        "campo": "activo",
                        "valor_anterior": True,
                        "valor_nuevo": False,
                        "autor": "sistema",
                    }
                },
            },
        )
        return res.matched_count > 0

    # --- Colecciones complementarias: logs, comentarios y resoluciones ---

    @staticmethod
    def listar_logs(ticket_codigo: Optional[str] = None, nivel: Optional[str] = None, limite: int = 50) -> List[Dict[str, Any]]:
        db = get_mongo_db()
        filtro: Dict[str, Any] = {}
        if ticket_codigo:
            filtro["ticket_codigo"] = ticket_codigo
        if nivel:
            filtro["nivel"] = nivel
        return [_serializar(d) for d in db.logs.find(filtro).sort("fecha", -1).limit(limite)]

    @staticmethod
    def crear_log(datos: Dict[str, Any]) -> Dict[str, Any]:
        db = get_mongo_db()
        doc = {**datos, "fecha": datetime.now(timezone.utc)}
        res = db.logs.insert_one(doc)
        return _serializar(db.logs.find_one({"_id": res.inserted_id}))

    @staticmethod
    def listar_comentarios(ticket_codigo: str) -> List[Dict[str, Any]]:
        db = get_mongo_db()
        return [
            _serializar(d)
            for d in db.comentarios.find({"ticket_codigo": ticket_codigo}).sort("creado_en", -1)
        ]

    @staticmethod
    def crear_comentario(datos: Dict[str, Any]) -> Dict[str, Any]:
        db = get_mongo_db()
        doc = {**datos, "creado_en": datetime.now(timezone.utc)}
        res = db.comentarios.insert_one(doc)
        return _serializar(db.comentarios.find_one({"_id": res.inserted_id}))

    @staticmethod
    def obtener_resolucion(ticket_codigo: str) -> Optional[Dict[str, Any]]:
        db = get_mongo_db()
        return _serializar(db.resoluciones.find_one({"ticket_codigo": ticket_codigo}))

    @staticmethod
    def guardar_resolucion(datos: Dict[str, Any]) -> Dict[str, Any]:
        db = get_mongo_db()
        doc = {**datos, "resuelto_en": datetime.now(timezone.utc)}
        db.resoluciones.update_one(
            {"ticket_codigo": datos["ticket_codigo"]},
            {"$set": doc},
            upsert=True,
        )
        return MongoDAO.obtener_resolucion(datos["ticket_codigo"])