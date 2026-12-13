import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Tuple
from psycopg2.extras import execute_values
from pymongo import UpdateOne

from app.dao.postgres_dao import BASE_SELECT_TICKETS
from app.database import get_mongo_db, get_pg_connection
from app.services.transform_service import (
    TransformService,
    mongo_ts_a_utc,
    pg_ts_a_utc,
)

EstrategiaConflicto = Literal["last_write_wins", "postgres_priority", "mongo_priority"]
DireccionSync = Literal["ambas", "postgres_a_mongo", "mongo_a_postgres"]


class SyncService:
    """Orquesta sincronización inicial, bidireccional, resolución de conflictos y logs."""

    @staticmethod
    def _cargar_todos_pg(conn) -> Dict[str, Dict[str, Any]]:
        with conn.cursor() as cur:
            cur.execute(f"{BASE_SELECT_TICKETS} ORDER BY t.id;")
            return {fila["codigo"]: dict(fila) for fila in cur.fetchall()}

    @staticmethod
    def _cargar_todos_mongo() -> Dict[str, Dict[str, Any]]:
        db = get_mongo_db()
        return {
            doc["ticket_codigo"]: doc
            for doc in db.historial_cambios.find({})
            if doc.get("ticket_codigo")
        }

    @staticmethod
    def _cargar_mapas_catalogos(conn) -> Tuple[Dict[str, int], Dict[str, int], Dict[str, int]]:
        with conn.cursor() as cur:
            cur.execute("SELECT id, LOWER(email) AS email FROM usuarios;")
            usuarios = {f["email"]: f["id"] for f in cur.fetchall()}

            cur.execute("SELECT id, LOWER(nombre) AS nombre FROM categorias;")
            categorias = {f["nombre"]: f["id"] for f in cur.fetchall()}

            cur.execute("SELECT id, LOWER(nombre) AS nombre FROM prioridades;")
            prioridades = {f["nombre"]: f["id"] for f in cur.fetchall()}
        return usuarios, categorias, prioridades

    @staticmethod
    def _asegurar_referencias_pg(
        conn,
        doc_mongo: Dict[str, Any],
        mapa_usuarios: Dict[str, int],
        mapa_categorias: Dict[str, int],
    ) -> None:
        """Crea usuarios o categorías faltantes en PostgreSQL antes de insertar un ticket desde MongoDB."""
        with conn.cursor() as cur:
            usuario_rep = doc_mongo.get("usuario_reporta") or {}
            email_rep = str(usuario_rep.get("email") or "").strip().lower()
            if email_rep and "@" in email_rep and email_rep not in mapa_usuarios:
                cur.execute(
                    """
                    INSERT INTO usuarios (nombre, email, password_hash, rol, departamento)
                    VALUES (%s, %s, 'hash_sync_mongodb', 'usuario', %s)
                    ON CONFLICT (email) DO UPDATE SET nombre = EXCLUDED.nombre
                    RETURNING id;
                    """,
                    (
                        usuario_rep.get("nombre") or "Usuario Sincronizado",
                        email_rep,
                        usuario_rep.get("departamento") or "General",
                    ),
                )
                mapa_usuarios[email_rep] = cur.fetchone()["id"]

            tecnico = doc_mongo.get("tecnico_asignado")
            if isinstance(tecnico, dict) and tecnico.get("email"):
                email_tec = str(tecnico["email"]).strip().lower()
                if "@" in email_tec and email_tec not in mapa_usuarios:
                    cur.execute(
                        """
                        INSERT INTO usuarios (nombre, email, password_hash, rol, departamento)
                        VALUES (%s, %s, 'hash_sync_mongodb', 'tecnico', 'Soporte TI')
                        ON CONFLICT (email) DO UPDATE SET nombre = EXCLUDED.nombre
                        RETURNING id;
                        """,
                        (tecnico.get("nombre") or "Técnico Sincronizado", email_tec),
                    )
                    mapa_usuarios[email_tec] = cur.fetchone()["id"]

            cat = doc_mongo.get("categoria") or {}
            cat_nombre = str(cat.get("nombre") or "").strip()
            if cat_nombre and cat_nombre.lower() not in mapa_categorias:
                sla = max(1, int(cat.get("sla_horas") or 24))
                cur.execute(
                    """
                    INSERT INTO categorias (nombre, descripcion, sla_horas)
                    VALUES (%s, 'Categoría creada automáticamente por sincronización', %s)
                    ON CONFLICT (nombre) DO UPDATE SET sla_horas = EXCLUDED.sla_horas
                    RETURNING id;
                    """,
                    (cat_nombre[:60], sla),
                )
                mapa_categorias[cat_nombre.lower()] = cur.fetchone()["id"]

    @staticmethod
    def _upsert_ticket_en_pg(conn, datos_sql: Dict[str, Any]) -> int:
        sql = """
        INSERT INTO tickets (
            codigo, titulo, descripcion, estado, etiquetas,
            usuario_reporta_id, tecnico_asignado_id, categoria_id, prioridad_id,
            activo, version, origen_ultima_modificacion, cerrado_en
        )
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        ON CONFLICT (codigo) DO UPDATE SET
            titulo = EXCLUDED.titulo,
            descripcion = EXCLUDED.descripcion,
            estado = EXCLUDED.estado,
            etiquetas = EXCLUDED.etiquetas,
            usuario_reporta_id = EXCLUDED.usuario_reporta_id,
            tecnico_asignado_id = EXCLUDED.tecnico_asignado_id,
            categoria_id = EXCLUDED.categoria_id,
            prioridad_id = EXCLUDED.prioridad_id,
            activo = EXCLUDED.activo,
            version = GREATEST(tickets.version, EXCLUDED.version) + 1,
            origen_ultima_modificacion = 'mongodb',
            cerrado_en = EXCLUDED.cerrado_en
        RETURNING id;
        """
        with conn.cursor() as cur:
            cur.execute(
                sql,
                (
                    datos_sql["codigo"],
                    datos_sql["titulo"],
                    datos_sql["descripcion"],
                    datos_sql["estado"],
                    datos_sql["etiquetas"],
                    datos_sql["usuario_reporta_id"],
                    datos_sql["tecnico_asignado_id"],
                    datos_sql["categoria_id"],
                    datos_sql["prioridad_id"],
                    datos_sql["activo"],
                    datos_sql["version"],
                    "mongodb",
                    datos_sql["cerrado_en"],
                ),
            )
            return cur.fetchone()["id"]

    @staticmethod
    def _registrar_log(
        direccion: str,
        estrategia: str,
        pg_a_mongo: int,
        mongo_a_pg: int,
        conflictos: List[Dict[str, Any]],
        errores: List[str],
        duracion_ms: float,
        nota: str = "",
    ) -> Dict[str, Any]:
        db = get_mongo_db()
        log_doc = {
            "fecha_hora": datetime.now(timezone.utc),
            "direccion": direccion,
            "estrategia_conflicto": estrategia,
            "registros_sincronizados": pg_a_mongo + mongo_a_pg,
            "pg_a_mongo": pg_a_mongo,
            "mongo_a_pg": mongo_a_pg,
            "conflictos_resueltos": len(conflictos),
            "detalle_conflictos": conflictos,
            "errores": errores,
            "duracion_ms": round(duracion_ms, 2),
            "estado": "OK" if not errores else "PARCIAL_CON_ERRORES",
            "nota": nota,
        }
        res = db.sync_logs.insert_one(log_doc)
        log_doc["_id"] = str(res.inserted_id)
        return log_doc

    @staticmethod
    def comparar_estado() -> Dict[str, Any]:
        """Compara en vivo qué registros están sincronizados, faltantes o en conflicto."""
        with get_pg_connection() as conn:
            mapa_pg = SyncService._cargar_todos_pg(conn)
        mapa_mongo = SyncService._cargar_todos_mongo()

        codigos_pg = set(mapa_pg.keys())
        codigos_mongo = set(mapa_mongo.keys())

        solo_pg = sorted(codigos_pg - codigos_mongo)
        solo_mongo = sorted(codigos_mongo - codigos_pg)
        en_ambos = sorted(codigos_pg & codigos_mongo)

        sincronizados: List[str] = []
        conflictos: List[Dict[str, Any]] = []

        for codigo in en_ambos:
            diffs = TransformService.detectar_diferencias(mapa_pg[codigo], mapa_mongo[codigo])
            if not diffs:
                sincronizados.append(codigo)
            else:
                conflictos.append(
                    {
                        "ticket_codigo": codigo,
                        "actualizado_pg_utc": pg_ts_a_utc(mapa_pg[codigo]["actualizado_en"]),
                        "actualizado_mongo_utc": mongo_ts_a_utc(mapa_mongo[codigo].get("actualizado_en")),
                        "diferencias": diffs,
                    }
                )

        return {
            "total_postgresql": len(mapa_pg),
            "total_mongodb": len(mapa_mongo),
            "sincronizados": len(sincronizados),
            "solo_en_postgresql": solo_pg,
            "solo_en_mongodb": solo_mongo,
            "cantidad_conflictos": len(conflictos),
            "conflictos": conflictos,
        }

    @staticmethod
    def sincronizar(
        direccion: DireccionSync = "ambas",
        estrategia_conflicto: EstrategiaConflicto = "last_write_wins",
        es_inicial: bool = False,
    ) -> Dict[str, Any]:
        """
        RF-012 y RF-013: Ejecuta migración inicial o sincronización bidireccional
        con control de conflictos y registro obligatorio en sync_logs (RF-014).
        """
        inicio = time.perf_counter()
        db = get_mongo_db()
        errores: List[str] = []
        conflictos_resueltos: List[Dict[str, Any]] = []
        ops_mongo: List[UpdateOne] = []
        enviados_pg_a_mongo = 0
        enviados_mongo_a_pg = 0

        with get_pg_connection() as conn:
            mapa_pg = SyncService._cargar_todos_pg(conn)
            mapa_mongo = SyncService._cargar_todos_mongo()
            mapa_usuarios, mapa_categorias, mapa_prioridades = SyncService._cargar_mapas_catalogos(conn)

            todos_los_codigos = sorted(set(mapa_pg.keys()) | set(mapa_mongo.keys()))

            for codigo in todos_los_codigos:
                fila_pg = mapa_pg.get(codigo)
                doc_mongo = mapa_mongo.get(codigo)

                # Caso 1: Solo existe en PostgreSQL -> migrar a MongoDB
                if fila_pg and not doc_mongo:
                    if direccion in ("ambas", "postgres_a_mongo"):
                        campos_set, nuevos_cambios = TransformService.preparar_upsert_mongo(fila_pg, None)
                        update_doc: Dict[str, Any] = {"$set": campos_set}
                        if nuevos_cambios:
                            update_doc["$push"] = {"cambios": {"$each": nuevos_cambios}}
                        ops_mongo.append(UpdateOne({"ticket_codigo": codigo}, update_doc, upsert=True))
                        enviados_pg_a_mongo += 1
                    continue

                # Caso 2: Solo existe en MongoDB -> migrar a PostgreSQL
                if doc_mongo and not fila_pg:
                    if direccion in ("ambas", "mongo_a_postgres"):
                        try:
                            SyncService._asegurar_referencias_pg(conn, doc_mongo, mapa_usuarios, mapa_categorias)
                            datos_sql, errs = TransformService.json_a_sql(
                                doc_mongo, mapa_usuarios, mapa_categorias, mapa_prioridades
                            )
                            if errs or not datos_sql:
                                errores.append(f"{codigo}: {'; '.join(errs)}")
                                continue
                            nuevo_pg_id = SyncService._upsert_ticket_en_pg(conn, datos_sql)
                            ops_mongo.append(
                                UpdateOne({"ticket_codigo": codigo}, {"$set": {"pg_id": nuevo_pg_id}})
                            )
                            enviados_mongo_a_pg += 1
                        except Exception as exc:
                            errores.append(f"{codigo} (Mongo->PG): {str(exc)}")
                    continue

                # Caso 3: Existe en ambos -> verificar si hay diferencias reales (conflicto)
                diffs = TransformService.detectar_diferencias(fila_pg, doc_mongo)
                if not diffs:
                    continue

                # Determinar ganador según dirección y estrategia de conflicto
                if direccion == "postgres_a_mongo":
                    ganador = "postgresql"
                    motivo = "Dirección forzada PostgreSQL -> MongoDB"
                elif direccion == "mongo_a_postgres":
                    ganador = "mongodb"
                    motivo = "Dirección forzada MongoDB -> PostgreSQL"
                else:
                    ts_pg = pg_ts_a_utc(fila_pg["actualizado_en"]) or datetime.min.replace(tzinfo=timezone.utc)
                    ts_mongo = mongo_ts_a_utc(doc_mongo.get("actualizado_en")) or datetime.min.replace(tzinfo=timezone.utc)

                    if estrategia_conflicto == "postgres_priority":
                        ganador = "postgresql"
                        motivo = "Prioridad de origen: PostgreSQL"
                    elif estrategia_conflicto == "mongo_priority":
                        ganador = "mongodb"
                        motivo = "Prioridad de origen: MongoDB"
                    else:
                        if ts_pg >= ts_mongo:
                            ganador = "postgresql"
                            motivo = f"Última actualización: PG ({ts_pg.isoformat()}) >= Mongo ({ts_mongo.isoformat()})"
                        else:
                            ganador = "mongodb"
                            motivo = f"Última actualización: Mongo ({ts_mongo.isoformat()}) > PG ({ts_pg.isoformat()})"

                conflictos_resueltos.append(
                    {
                        "ticket_codigo": codigo,
                        "ganador": ganador,
                        "motivo": motivo,
                        "campos_en_conflicto": [d["campo"] for d in diffs],
                    }
                )

                if ganador == "postgresql":
                    campos_set, nuevos_cambios = TransformService.preparar_upsert_mongo(fila_pg, doc_mongo)
                    update_doc = {"$set": campos_set}
                    if nuevos_cambios:
                        update_doc["$push"] = {"cambios": {"$each": nuevos_cambios}}
                    ops_mongo.append(UpdateOne({"ticket_codigo": codigo}, update_doc, upsert=True))
                    enviados_pg_a_mongo += 1
                else:
                    try:
                        SyncService._asegurar_referencias_pg(conn, doc_mongo, mapa_usuarios, mapa_categorias)
                        datos_sql, errs = TransformService.json_a_sql(
                            doc_mongo, mapa_usuarios, mapa_categorias, mapa_prioridades
                        )
                        if errs or not datos_sql:
                            errores.append(f"{codigo}: {'; '.join(errs)}")
                            continue
                        pg_id = SyncService._upsert_ticket_en_pg(conn, datos_sql)
                        ops_mongo.append(UpdateOne({"ticket_codigo": codigo}, {"$set": {"pg_id": pg_id}}))
                        enviados_mongo_a_pg += 1
                    except Exception as exc:
                        errores.append(f"{codigo} (Conflicto Mongo->PG): {str(exc)}")

            if ops_mongo:
                db.historial_cambios.bulk_write(ops_mongo, ordered=False)

        duracion_ms = (time.perf_counter() - inicio) * 1000
        etiqueta_dir = f"INICIAL:{direccion}" if es_inicial else direccion.upper()
        log = SyncService._registrar_log(
            direccion=etiqueta_dir,
            estrategia=estrategia_conflicto,
            pg_a_mongo=enviados_pg_a_mongo,
            mongo_a_pg=enviados_mongo_a_pg,
            conflictos=conflictos_resueltos,
            errores=errores,
            duracion_ms=duracion_ms,
            nota="Migración inicial completa" if es_inicial else "Sincronización manual ejecutada",
        )
        return log

    @staticmethod
    def listar_logs(limite: int = 20) -> List[Dict[str, Any]]:
        db = get_mongo_db()
        logs = []
        for doc in db.sync_logs.find({}).sort("fecha_hora", -1).limit(limite):
            item = dict(doc)
            item["_id"] = str(item["_id"])
            logs.append(item)
        return logs

    @staticmethod
    def ejecutar_benchmark(cantidad: int = 1000) -> Dict[str, Any]:
        """
        RNF-1: Demuestra sincronización de 1,000 registros en menos de 2 segundos.
        Inserta registros sintéticos BENCH-XXXX, mide exclusivamente la sincronización
        PostgreSQL -> MongoDB y luego limpia los registros de prueba.
        """
        db = get_mongo_db()
        prefijo = "BENCH-"

        with get_pg_connection() as conn:
            with conn.cursor() as cur:
                # Limpiar restos previos si los hubiera
                cur.execute("DELETE FROM tickets WHERE codigo LIKE %s;", (f"{prefijo}%",))
                db.historial_cambios.delete_many({"ticket_codigo": {"$regex": f"^{prefijo}"}})

                # Obtener IDs válidos de catálogos
                cur.execute("SELECT id FROM usuarios ORDER BY id LIMIT 1;")
                usuario_id = cur.fetchone()["id"]
                cur.execute("SELECT id FROM categorias ORDER BY id LIMIT 1;")
                categoria_id = cur.fetchone()["id"]
                cur.execute("SELECT id FROM prioridades ORDER BY id LIMIT 1;")
                prioridad_id = cur.fetchone()["id"]

                # Crear registros sintéticos en PostgreSQL
                filas = [
                    (
                        f"{prefijo}{i:04d}",
                        f"Incidencia de prueba de rendimiento #{i}",
                        f"Registro generado para benchmark RNF-1 (#{i}).",
                        "abierto",
                        ["benchmark", "rendimiento"],
                        usuario_id,
                        None,
                        categoria_id,
                        prioridad_id,
                    )
                    for i in range(1, cantidad + 1)
                ]
                execute_values(
                    cur,
                    """
                    INSERT INTO tickets (
                        codigo, titulo, descripcion, estado, etiquetas,
                        usuario_reporta_id, tecnico_asignado_id, categoria_id, prioridad_id
                    ) VALUES %s;
                    """,
                    filas,
                )
            conn.commit()

            # === INICIO DE MEDICIÓN DE SINCRONIZACIÓN ===
            inicio = time.perf_counter()

            with conn.cursor() as cur:
                cur.execute(f"{BASE_SELECT_TICKETS} WHERE t.codigo LIKE %s;", (f"{prefijo}%",))
                registros_pg = [dict(f) for f in cur.fetchall()]

            operaciones = []
            for fila in registros_pg:
                campos_set, nuevos_cambios = TransformService.preparar_upsert_mongo(fila, None)
                operaciones.append(
                    UpdateOne(
                        {"ticket_codigo": campos_set["ticket_codigo"]},
                        {"$set": campos_set, "$push": {"cambios": {"$each": nuevos_cambios}}},
                        upsert=True,
                    )
                )

            if operaciones:
                db.historial_cambios.bulk_write(operaciones, ordered=False)

            duracion_ms = (time.perf_counter() - inicio) * 1000
            # === FIN DE MEDICIÓN ===

            # Limpieza de registros de prueba para mantener limpias las BD
            with conn.cursor() as cur:
                cur.execute("DELETE FROM tickets WHERE codigo LIKE %s;", (f"{prefijo}%",))
            conn.commit()
            db.historial_cambios.delete_many({"ticket_codigo": {"$regex": f"^{prefijo}"}})

        cumple = duracion_ms < 2000.0
        log = SyncService._registrar_log(
            direccion="BENCHMARK_PG_A_MONGO",
            estrategia="bulk_upsert",
            pg_a_mongo=len(registros_pg),
            mongo_a_pg=0,
            conflictos=[],
            errores=[],
            duracion_ms=duracion_ms,
            nota=f"Prueba RNF-1 con {cantidad} registros ({'CUMPLE < 2s' if cumple else 'EXCEDE 2s'})",
        )

        return {
            "registros_probados": len(registros_pg),
            "duracion_ms": round(duracion_ms, 2),
            "duracion_segundos": round(duracion_ms / 1000.0, 4),
            "limite_requisito_ms": 2000,
            "cumple_requisito_menor_2s": cumple,
            "datos_prueba_limpiados": True,
            "log_id": log["_id"],
        }