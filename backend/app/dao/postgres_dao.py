from typing import Any, Dict, List, Optional
from app.database import get_pg_connection


BASE_SELECT_TICKETS = """
SELECT
    t.id,
    t.codigo,
    t.titulo,
    t.descripcion,
    t.estado,
    t.etiquetas,
    t.usuario_reporta_id,
    u_rep.nombre AS usuario_reporta_nombre,
    u_rep.email AS usuario_reporta_email,
    u_rep.departamento AS usuario_reporta_departamento,
    t.tecnico_asignado_id,
    u_tec.nombre AS tecnico_nombre,
    u_tec.email AS tecnico_email,
    t.categoria_id,
    c.nombre AS categoria_nombre,
    c.sla_horas AS categoria_sla_horas,
    t.prioridad_id,
    p.nombre AS prioridad_nombre,
    p.nivel AS prioridad_nivel,
    p.color_hex AS prioridad_color_hex,
    t.activo,
    t.version,
    t.origen_ultima_modificacion,
    t.creado_en,
    t.actualizado_en,
    t.cerrado_en
FROM tickets t
INNER JOIN usuarios u_rep ON t.usuario_reporta_id = u_rep.id
LEFT JOIN usuarios u_tec ON t.tecnico_asignado_id = u_tec.id
INNER JOIN categorias c ON t.categoria_id = c.id
INNER JOIN prioridades p ON t.prioridad_id = p.id
"""


class PostgreSQLDAO:
    """Capa de acceso a datos para PostgreSQL."""

    @staticmethod
    def listar_tickets(
        estado: Optional[str] = None,
        categoria_id: Optional[int] = None,
        prioridad_id: Optional[int] = None,
        activo: Optional[bool] = True,
        buscar: Optional[str] = None,
        pagina: int = 1,
        limite: int = 10,
    ) -> Dict[str, Any]:
        condiciones: List[str] = []
        parametros: List[Any] = []

        if activo is not None:
            condiciones.append("t.activo = %s")
            parametros.append(activo)
        if estado:
            condiciones.append("t.estado = %s")
            parametros.append(estado)
        if categoria_id:
            condiciones.append("t.categoria_id = %s")
            parametros.append(categoria_id)
        if prioridad_id:
            condiciones.append("t.prioridad_id = %s")
            parametros.append(prioridad_id)
        if buscar:
            condiciones.append("(t.codigo ILIKE %s OR t.titulo ILIKE %s OR t.descripcion ILIKE %s)")
            patron = f"%{buscar}%"
            parametros.extend([patron, patron, patron])

        where_sql = f" WHERE {' AND '.join(condiciones)}" if condiciones else ""
        offset = (pagina - 1) * limite

        with get_pg_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(f"SELECT COUNT(*) AS total FROM tickets t{where_sql};", parametros)
                total = cur.fetchone()["total"]

                consulta = f"{BASE_SELECT_TICKETS}{where_sql} ORDER BY t.actualizado_en DESC, t.id DESC LIMIT %s OFFSET %s;"
                cur.execute(consulta, parametros + [limite, offset])
                items = [dict(fila) for fila in cur.fetchall()]

        return {
            "total": total,
            "pagina": pagina,
            "limite": limite,
            "items": items,
        }

    @staticmethod
    def obtener_ticket_por_id(ticket_id: int) -> Optional[Dict[str, Any]]:
        with get_pg_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(f"{BASE_SELECT_TICKETS} WHERE t.id = %s;", (ticket_id,))
                fila = cur.fetchone()
                return dict(fila) if fila else None

    @staticmethod
    def obtener_ticket_por_codigo(codigo: str) -> Optional[Dict[str, Any]]:
        with get_pg_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(f"{BASE_SELECT_TICKETS} WHERE t.codigo = %s;", (codigo,))
                fila = cur.fetchone()
                return dict(fila) if fila else None

    @staticmethod
    def crear_ticket(datos: Dict[str, Any]) -> Dict[str, Any]:
        sql = """
        INSERT INTO tickets (
            codigo, titulo, descripcion, estado, etiquetas,
            usuario_reporta_id, tecnico_asignado_id, categoria_id, prioridad_id,
            origen_ultima_modificacion, cerrado_en
        )
        VALUES (
            %s, %s, %s, %s, %s,
            %s, %s, %s, %s,
            'postgresql',
            CASE WHEN %s = 'cerrado' THEN CURRENT_TIMESTAMP ELSE NULL END
        )
        RETURNING id;
        """
        valores = (
            datos["codigo"],
            datos["titulo"],
            datos["descripcion"],
            datos["estado"],
            datos.get("etiquetas", []),
            datos["usuario_reporta_id"],
            datos.get("tecnico_asignado_id"),
            datos["categoria_id"],
            datos["prioridad_id"],
            datos["estado"],
        )
        with get_pg_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(sql, valores)
                nuevo_id = cur.fetchone()["id"]
        return PostgreSQLDAO.obtener_ticket_por_id(nuevo_id)

    @staticmethod
    def actualizar_ticket(ticket_id: int, cambios: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        campos_permitidos = {
            "titulo",
            "descripcion",
            "estado",
            "etiquetas",
            "tecnico_asignado_id",
            "categoria_id",
            "prioridad_id",
            "activo",
        }
        partes_set: List[str] = []
        parametros: List[Any] = []

        for campo, valor in cambios.items():
            if campo in campos_permitidos:
                partes_set.append(f"{campo} = %s")
                parametros.append(valor)

        if not partes_set:
            return PostgreSQLDAO.obtener_ticket_por_id(ticket_id)

        if cambios.get("estado") == "cerrado":
            partes_set.append("cerrado_en = COALESCE(cerrado_en, CURRENT_TIMESTAMP)")

        partes_set.append("version = version + 1")
        partes_set.append("origen_ultima_modificacion = 'postgresql'")
        parametros.append(ticket_id)

        sql = f"UPDATE tickets SET {', '.join(partes_set)} WHERE id = %s RETURNING id;"
        with get_pg_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(sql, parametros)
                fila = cur.fetchone()
                if not fila:
                    return None
        return PostgreSQLDAO.obtener_ticket_por_id(ticket_id)

    @staticmethod
    def eliminar_ticket(ticket_id: int, hard: bool = False) -> bool:
        with get_pg_connection() as conn:
            with conn.cursor() as cur:
                if hard:
                    cur.execute("DELETE FROM tickets WHERE id = %s RETURNING id;", (ticket_id,))
                else:
                    cur.execute(
                        """
                        UPDATE tickets
                        SET activo = FALSE,
                            version = version + 1,
                            origen_ultima_modificacion = 'postgresql'
                        WHERE id = %s
                        RETURNING id;
                        """,
                        (ticket_id,),
                    )
                return cur.fetchone() is not None

    @staticmethod
    def obtener_catalogos() -> Dict[str, List[Dict[str, Any]]]:
        with get_pg_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT id, nombre, email, rol, departamento FROM usuarios WHERE activo = TRUE ORDER BY id;"
                )
                usuarios = [dict(f) for f in cur.fetchall()]
                cur.execute(
                    "SELECT id, nombre, descripcion, sla_horas FROM categorias WHERE activo = TRUE ORDER BY id;"
                )
                categorias = [dict(f) for f in cur.fetchall()]
                cur.execute(
                    "SELECT id, nombre, nivel, color_hex, tiempo_respuesta_horas FROM prioridades ORDER BY nivel;"
                )
                prioridades = [dict(f) for f in cur.fetchall()]
        return {
            "usuarios": usuarios,
            "categorias": categorias,
            "prioridades": prioridades,
        }