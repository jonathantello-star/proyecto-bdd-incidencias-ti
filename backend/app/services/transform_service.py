from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

ESTADOS_VALIDOS = {"abierto", "en_progreso", "en_espera", "resuelto", "cerrado"}
LOCAL_TZ = datetime.now().astimezone().tzinfo


def pg_ts_a_utc(valor: Optional[datetime]) -> Optional[datetime]:
    """Convierte TIMESTAMP de PostgreSQL (hora local sin zona) a datetime UTC."""
    if valor is None:
        return None
    if valor.tzinfo is None:
        return valor.replace(tzinfo=LOCAL_TZ).astimezone(timezone.utc)
    return valor.astimezone(timezone.utc)


def mongo_ts_a_utc(valor: Any) -> Optional[datetime]:
    """Convierte Date de MongoDB o texto ISO a datetime UTC con zona horaria."""
    if valor is None:
        return None
    if isinstance(valor, str):
        valor = datetime.fromisoformat(valor.replace("Z", "+00:00"))
    if valor.tzinfo is None:
        return valor.replace(tzinfo=timezone.utc)
    return valor.astimezone(timezone.utc)


def utc_a_pg_naive(valor: Any) -> Optional[datetime]:
    """Convierte datetime UTC a hora local naive compatible con TIMESTAMP de PostgreSQL."""
    dt_utc = mongo_ts_a_utc(valor)
    if dt_utc is None:
        return None
    return dt_utc.astimezone(LOCAL_TZ).replace(tzinfo=None)


class TransformService:
    """
    RF-009, RF-010 y RF-011:
    Reglas explícitas de transformación bidireccional entre PostgreSQL (relacional)
    y MongoDB (documental).
    """

    @staticmethod
    def obtener_reglas_transformacion() -> Dict[str, Any]:
        """Devuelve la especificación formal de mapeo campo por campo (RF-011)."""
        return {
            "version": "1.0",
            "caso_uso": "Sistema de Incidencias TI",
            "reglas_sql_a_json": [
                {"origen_pg": "tickets.id (SERIAL)", "destino_mongo": "pg_id (int)", "regla": "Referencia numérica al ID relacional"},
                {"origen_pg": "tickets.codigo (VARCHAR)", "destino_mongo": "ticket_codigo (string)", "regla": "Clave natural única de correlación entre motores"},
                {"origen_pg": "tickets.titulo / descripcion", "destino_mongo": "titulo / descripcion", "regla": "Mapeo directo validando texto no vacío"},
                {"origen_pg": "tickets.estado (CHECK)", "destino_mongo": "estado (enum)", "regla": "Validado contra estados permitidos"},
                {"origen_pg": "tickets.etiquetas (TEXT[])", "destino_mongo": "etiquetas (array)", "regla": "Arreglo PostgreSQL a lista JSON; NULL -> []"},
                {"origen_pg": "JOIN usuarios (reporta)", "destino_mongo": "usuario_reporta {email, nombre, departamento}", "regla": "Desnormalización 1:N en subdocumento embebido"},
                {"origen_pg": "LEFT JOIN usuarios (técnico)", "destino_mongo": "tecnico_asignado {email, nombre} | null", "regla": "Si tecnico_asignado_id es NULL, se mapea a null"},
                {"origen_pg": "JOIN categorias", "destino_mongo": "categoria {nombre, sla_horas}", "regla": "Desnormalización con valor por defecto sla_horas=24"},
                {"origen_pg": "JOIN prioridades", "destino_mongo": "prioridad {nombre, nivel, color_hex}", "regla": "Desnormalización con metadatos visuales"},
                {"origen_pg": "creado_en / actualizado_en / cerrado_en (TIMESTAMP)", "destino_mongo": "Date UTC (ISO-8601)", "regla": "Conversión de hora local PostgreSQL a UTC para comparar conflictos"},
            ],
            "reglas_json_a_sql": [
                {"origen_mongo": "ticket_codigo", "destino_pg": "tickets.codigo", "regla": "Obligatorio (máx. 20 caracteres)"},
                {"origen_mongo": "titulo / descripcion", "destino_pg": "tickets.titulo / descripcion", "regla": "Obligatorios; titulo recortado a 150 caracteres"},
                {"origen_mongo": "estado", "destino_pg": "tickets.estado", "regla": "Validado contra CHECK; por defecto 'abierto'"},
                {"origen_mongo": "etiquetas", "destino_pg": "tickets.etiquetas (TEXT[])", "regla": "Lista de strings limpia; si falta -> []"},
                {"origen_mongo": "usuario_reporta.email", "destino_pg": "tickets.usuario_reporta_id (FK)", "regla": "Normalización por email; crea usuario si no existe para mantener integridad"},
                {"origen_mongo": "tecnico_asignado.email", "destino_pg": "tickets.tecnico_asignado_id (FK NULL)", "regla": "Opcional; si viene email se resuelve FK, si es null queda NULL"},
                {"origen_mongo": "categoria.nombre", "destino_pg": "tickets.categoria_id (FK)", "regla": "Normalización por nombre; crea categoría si no existe"},
                {"origen_mongo": "prioridad.nombre / nivel", "destino_pg": "tickets.prioridad_id (FK)", "regla": "Normalización contra catálogo 1..4; valor por defecto 'Media'"},
            ],
            "estrategias_conflicto": [
                "last_write_wins: conserva la versión con marca de tiempo actualizado_en más reciente (en UTC)",
                "postgres_priority: PostgreSQL prevalece ante diferencias simultáneas",
                "mongo_priority: MongoDB prevalece ante diferencias simultáneas",
            ],
        }

    @staticmethod
    def sql_a_json(fila_pg: Dict[str, Any]) -> Dict[str, Any]:
        """
        RF-009: Convierte una fila JOIN de PostgreSQL en un documento JSON completo para MongoDB.
        Maneja SERIAL, TIMESTAMP, TEXT[], relaciones desnormalizadas, nulos y valores por defecto.
        """
        etiquetas = list(fila_pg.get("etiquetas") or [])
        creado_utc = pg_ts_a_utc(fila_pg.get("creado_en")) or datetime.now(timezone.utc)
        actualizado_utc = pg_ts_a_utc(fila_pg.get("actualizado_en")) or creado_utc
        cerrado_utc = pg_ts_a_utc(fila_pg.get("cerrado_en"))

        tecnico_doc = None
        if fila_pg.get("tecnico_asignado_id") is not None and fila_pg.get("tecnico_email"):
            tecnico_doc = {
                "email": fila_pg["tecnico_email"],
                "nombre": fila_pg.get("tecnico_nombre") or "Técnico sin nombre",
            }

        return {
            "ticket_codigo": str(fila_pg["codigo"]).strip(),
            "pg_id": int(fila_pg["id"]),
            "titulo": str(fila_pg["titulo"]).strip(),
            "descripcion": str(fila_pg.get("descripcion") or "").strip(),
            "estado": fila_pg.get("estado") if fila_pg.get("estado") in ESTADOS_VALIDOS else "abierto",
            "etiquetas": [str(e).strip() for e in etiquetas if str(e).strip()],
            "usuario_reporta": {
                "email": fila_pg["usuario_reporta_email"],
                "nombre": fila_pg.get("usuario_reporta_nombre") or "Usuario",
                "departamento": fila_pg.get("usuario_reporta_departamento") or "General",
            },
            "tecnico_asignado": tecnico_doc,
            "categoria": {
                "nombre": fila_pg.get("categoria_nombre") or "Software",
                "sla_horas": int(fila_pg.get("categoria_sla_horas") or 24),
            },
            "prioridad": {
                "nombre": fila_pg.get("prioridad_nombre") or "Media",
                "nivel": int(fila_pg.get("prioridad_nivel") or 2),
                "color_hex": fila_pg.get("prioridad_color_hex") or "#F59E0B",
            },
            "activo": bool(fila_pg.get("activo", True)),
            "version": int(fila_pg.get("version") or 1),
            "origen_ultima_modificacion": fila_pg.get("origen_ultima_modificacion") or "postgresql",
            "creado_en": creado_utc,
            "actualizado_en": actualizado_utc,
            "cerrado_en": cerrado_utc,
        }

    @staticmethod
    def detectar_diferencias(fila_pg: Dict[str, Any], doc_mongo: Dict[str, Any]) -> List[Dict[str, Any]]:
        """Compara campos funcionales clave entre PostgreSQL y MongoDB."""
        diferencias: List[Dict[str, Any]] = []

        comparaciones = [
            ("titulo", fila_pg.get("titulo"), doc_mongo.get("titulo")),
            ("descripcion", fila_pg.get("descripcion"), doc_mongo.get("descripcion")),
            ("estado", fila_pg.get("estado"), doc_mongo.get("estado")),
            ("etiquetas", sorted(fila_pg.get("etiquetas") or []), sorted(doc_mongo.get("etiquetas") or [])),
            (
                "usuario_reporta",
                fila_pg.get("usuario_reporta_email"),
                (doc_mongo.get("usuario_reporta") or {}).get("email"),
            ),
            (
                "tecnico_asignado",
                fila_pg.get("tecnico_email"),
                (doc_mongo.get("tecnico_asignado") or {}).get("email"),
            ),
            (
                "categoria",
                fila_pg.get("categoria_nombre"),
                (doc_mongo.get("categoria") or {}).get("nombre"),
            ),
            (
                "prioridad",
                fila_pg.get("prioridad_nombre"),
                (doc_mongo.get("prioridad") or {}).get("nombre"),
            ),
            ("activo", bool(fila_pg.get("activo", True)), bool(doc_mongo.get("activo", True))),
        ]

        for campo, val_pg, val_mongo in comparaciones:
            if val_pg != val_mongo:
                diferencias.append(
                    {
                        "campo": campo,
                        "valor_postgresql": val_pg,
                        "valor_mongodb": val_mongo,
                    }
                )
        return diferencias

    @staticmethod
    def preparar_upsert_mongo(
        fila_pg: Dict[str, Any],
        doc_existente: Optional[Dict[str, Any]] = None,
    ) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
        """
        Prepara los campos para $set y las nuevas entradas de historial para $push
        evitando sobrescribir el historial existente en MongoDB.
        """
        campos_set = TransformService.sql_a_json(fila_pg)
        ahora = datetime.now(timezone.utc)
        nuevos_cambios: List[Dict[str, Any]] = []

        if doc_existente is None:
            nuevos_cambios.append(
                {
                    "fecha": ahora,
                    "campo": "sincronizacion_inicial",
                    "valor_anterior": None,
                    "valor_nuevo": campos_set["estado"],
                    "autor": "sync_service@postgresql",
                }
            )
        else:
            diffs = TransformService.detectar_diferencias(fila_pg, doc_existente)
            for diff in diffs:
                nuevos_cambios.append(
                    {
                        "fecha": ahora,
                        "campo": diff["campo"],
                        "valor_anterior": diff["valor_mongodb"],
                        "valor_nuevo": diff["valor_postgresql"],
                        "autor": "sync_service@postgresql",
                    }
                )

        return campos_set, nuevos_cambios

    @staticmethod
    def json_a_sql(
        doc_mongo: Dict[str, Any],
        mapa_usuarios: Dict[str, int],
        mapa_categorias: Dict[str, int],
        mapa_prioridades: Dict[str, int],
    ) -> Tuple[Optional[Dict[str, Any]], List[str]]:
        """
        RF-010: Valida y normaliza un documento de MongoDB a una estructura lista para PostgreSQL.
        Devuelve (datos_normalizados, lista_de_errores).
        """
        errores: List[str] = []

        codigo = str(doc_mongo.get("ticket_codigo") or "").strip()
        titulo = str(doc_mongo.get("titulo") or "").strip()
        descripcion = str(doc_mongo.get("descripcion") or "").strip()
        estado = str(doc_mongo.get("estado") or "abierto").strip()

        if not codigo or len(codigo) > 20:
            errores.append("ticket_codigo es requerido y debe tener máximo 20 caracteres")
        if not titulo:
            errores.append("titulo es requerido")
        if not descripcion:
            errores.append("descripcion es requerido")
        if estado not in ESTADOS_VALIDOS:
            errores.append(f"estado '{estado}' no está permitido por el constraint de PostgreSQL")

        usuario_rep = doc_mongo.get("usuario_reporta") or {}
        email_rep = str(usuario_rep.get("email") or "").strip().lower()
        if not email_rep or "@" not in email_rep:
            errores.append("usuario_reporta.email es requerido y debe tener formato de correo válido")

        categoria_doc = doc_mongo.get("categoria") or {}
        cat_nombre = str(categoria_doc.get("nombre") or "").strip()
        if not cat_nombre:
            errores.append("categoria.nombre es requerido para integridad referencial")

        if errores:
            return None, errores

        # Normalización de llaves foráneas
        usuario_reporta_id = mapa_usuarios.get(email_rep)
        if usuario_reporta_id is None:
            errores.append(f"No se encontró usuario_reporta '{email_rep}' en PostgreSQL")

        tecnico_doc = doc_mongo.get("tecnico_asignado")
        tecnico_asignado_id = None
        if isinstance(tecnico_doc, dict) and tecnico_doc.get("email"):
            email_tec = str(tecnico_doc["email"]).strip().lower()
            tecnico_asignado_id = mapa_usuarios.get(email_tec)

        categoria_id = mapa_categorias.get(cat_nombre.lower())
        if categoria_id is None:
            errores.append(f"No se encontró categoría '{cat_nombre}' en PostgreSQL")

        prioridad_doc = doc_mongo.get("prioridad") or {}
        prio_nombre = str(prioridad_doc.get("nombre") or "Media").strip().lower()
        prioridad_id = mapa_prioridades.get(prio_nombre) or mapa_prioridades.get("media")
        if prioridad_id is None:
            errores.append("No se pudo resolver prioridad_id en PostgreSQL")

        if errores:
            return None, errores

        etiquetas_raw = doc_mongo.get("etiquetas") or []
        etiquetas = [str(e).strip() for e in etiquetas_raw if str(e).strip()]

        datos_sql = {
            "codigo": codigo,
            "titulo": titulo[:150],
            "descripcion": descripcion,
            "estado": estado,
            "etiquetas": etiquetas,
            "usuario_reporta_id": usuario_reporta_id,
            "tecnico_asignado_id": tecnico_asignado_id,
            "categoria_id": categoria_id,
            "prioridad_id": prioridad_id,
            "activo": bool(doc_mongo.get("activo", True)),
            "version": max(1, int(doc_mongo.get("version") or 1)),
            "origen_ultima_modificacion": "mongodb",
            "cerrado_en": utc_a_pg_naive(doc_mongo.get("cerrado_en")),
        }
        return datos_sql, []