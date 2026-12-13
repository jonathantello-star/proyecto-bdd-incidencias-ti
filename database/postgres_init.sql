-- ============================================================================
-- PROYECTO FINAL: BASES DE DATOS DISTRIBUIDAS (PostgreSQL -> MongoDB)
-- Caso de Uso: Sistema de Incidencias TI
-- Archivo: database/postgres_init.sql
-- ============================================================================

-- Limpieza previa para que el script pueda ejecutarse varias veces sin errores
DROP TABLE IF EXISTS tickets CASCADE;
DROP TABLE IF EXISTS prioridades CASCADE;
DROP TABLE IF EXISTS categorias CASCADE;
DROP TABLE IF EXISTS usuarios CASCADE;
DROP FUNCTION IF EXISTS actualizar_timestamp() CASCADE;

-- ============================================================================
-- 1. TABLAS CON NORMALIZACIÓN Y CONSTRAINTS
-- ============================================================================

CREATE TABLE usuarios (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE CHECK (email LIKE '%@%.%'),
    password_hash VARCHAR(255) NOT NULL,
    rol VARCHAR(20) NOT NULL DEFAULT 'usuario'
        CHECK (rol IN ('usuario', 'tecnico', 'admin')),
    departamento VARCHAR(80) NOT NULL DEFAULT 'General',
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE categorias (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(60) NOT NULL UNIQUE,
    descripcion TEXT,
    sla_horas INTEGER NOT NULL DEFAULT 24 CHECK (sla_horas > 0),
    activo BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE prioridades (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(30) NOT NULL UNIQUE,
    nivel INTEGER NOT NULL UNIQUE CHECK (nivel BETWEEN 1 AND 4),
    color_hex VARCHAR(7) NOT NULL DEFAULT '#6B7280'
        CHECK (color_hex ~ '^#[0-9A-Fa-f]{6}$'),
    tiempo_respuesta_horas INTEGER NOT NULL CHECK (tiempo_respuesta_horas > 0)
);

CREATE TABLE tickets (
    id SERIAL PRIMARY KEY,
    codigo VARCHAR(20) NOT NULL UNIQUE,
    titulo VARCHAR(150) NOT NULL,
    descripcion TEXT NOT NULL,
    estado VARCHAR(25) NOT NULL DEFAULT 'abierto'
        CHECK (estado IN ('abierto', 'en_progreso', 'en_espera', 'resuelto', 'cerrado')),
    etiquetas TEXT[] NOT NULL DEFAULT '{}',
    usuario_reporta_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
    tecnico_asignado_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    categoria_id INTEGER NOT NULL REFERENCES categorias(id) ON DELETE RESTRICT,
    prioridad_id INTEGER NOT NULL REFERENCES prioridades(id) ON DELETE RESTRICT,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    origen_ultima_modificacion VARCHAR(20) NOT NULL DEFAULT 'postgresql'
        CHECK (origen_ultima_modificacion IN ('postgresql', 'mongodb')),
    creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    cerrado_en TIMESTAMP NULL
);

-- ============================================================================
-- 2. TRIGGER PARA ACTUALIZAR FECHA DE MODIFICACIÓN AUTOMÁTICAMENTE
-- ============================================================================

CREATE OR REPLACE FUNCTION actualizar_timestamp()
RETURNS TRIGGER AS $$
BEGIN
    NEW.actualizado_en = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_usuarios_actualizado
BEFORE UPDATE ON usuarios
FOR EACH ROW EXECUTE FUNCTION actualizar_timestamp();

CREATE TRIGGER trg_tickets_actualizado
BEFORE UPDATE ON tickets
FOR EACH ROW EXECUTE FUNCTION actualizar_timestamp();

-- ============================================================================
-- 3. ÍNDICES PARA CONSULTAS RÁPIDAS Y SINCRONIZACIÓN
-- ============================================================================

CREATE INDEX idx_usuarios_rol ON usuarios(rol);
CREATE INDEX idx_tickets_estado ON tickets(estado);
CREATE INDEX idx_tickets_activo ON tickets(activo);
CREATE INDEX idx_tickets_categoria ON tickets(categoria_id);
CREATE INDEX idx_tickets_prioridad ON tickets(prioridad_id);
CREATE INDEX idx_tickets_actualizado ON tickets(actualizado_en DESC);
CREATE INDEX idx_tickets_etiquetas_gin ON tickets USING GIN(etiquetas);

-- ============================================================================
-- 4. DATOS DE PRUEBA
-- ============================================================================

INSERT INTO usuarios (nombre, email, password_hash, rol, departamento) VALUES
('Carlos Mendoza', 'cmendoza@empresa.com', 'hash_demo_carlos_123', 'usuario', 'Contabilidad'),
('Lucía Paredes', 'lparedes@empresa.com', 'hash_demo_lucia_123', 'usuario', 'Ventas'),
('Andrés Salazar', 'asalazar@empresa.com', 'hash_demo_andres_123', 'tecnico', 'Soporte TI'),
('Sofía Herrera', 'sherrera@empresa.com', 'hash_demo_sofia_123', 'tecnico', 'Infraestructura'),
('Mateo Admin', 'admin@empresa.com', 'hash_demo_admin_123', 'admin', 'Dirección TI');

INSERT INTO categorias (nombre, descripcion, sla_horas) VALUES
('Hardware', 'Fallas en equipos de cómputo, impresoras y periféricos', 24),
('Software', 'Errores en aplicaciones empresariales y sistema operativo', 12),
('Redes', 'Problemas de conectividad Wi-Fi, VPN y red cableada', 8),
('Accesos y Seguridad', 'Creación de cuentas, permisos y restablecimiento de claves', 4);

INSERT INTO prioridades (nombre, nivel, color_hex, tiempo_respuesta_horas) VALUES
('Baja', 1, '#10B981', 48),
('Media', 2, '#F59E0B', 24),
('Alta', 3, '#F97316', 8),
('Crítica', 4, '#EF4444', 2);

INSERT INTO tickets (
    codigo, titulo, descripcion, estado, etiquetas,
    usuario_reporta_id, tecnico_asignado_id, categoria_id, prioridad_id,
    cerrado_en
) VALUES
(
    'INC-2026-001',
    'Sin conexión a internet en piso 2',
    'Varios equipos del área de Contabilidad perdieron acceso a la red cableada desde las 08:30.',
    'en_progreso',
    ARRAY['red', 'piso2', 'urgente'],
    1, 4, 3, 4, NULL
),
(
    'INC-2026-002',
    'Error al exportar facturas a PDF',
    'El sistema ERP se cierra inesperadamente al intentar generar el reporte mensual.',
    'abierto',
    ARRAY['erp', 'pdf', 'contabilidad'],
    1, 3, 2, 3, NULL
),
(
    'INC-2026-003',
    'Restablecer contraseña de correo corporativo',
    'La cuenta quedó bloqueada después de tres intentos fallidos al iniciar sesión.',
    'cerrado',
    ARRAY['correo', 'acceso'],
    2, 3, 4, 2, CURRENT_TIMESTAMP - INTERVAL '2 hours'
),
(
    'INC-2026-004',
    'Monitor principal parpadea intermitentemente',
    'La pantalla del puesto 14 pierde señal durante algunos segundos cada pocos minutos.',
    'en_espera',
    ARRAY['monitor', 'hardware', 'garantia'],
    2, 4, 1, 2, NULL
),
(
    'INC-2026-005',
    'Solicitud de acceso a carpeta compartida de Ventas',
    'Nuevo asesor requiere permisos de lectura y escritura en el servidor de archivos.',
    'abierto',
    ARRAY['permisos', 'ventas'],
    2, NULL, 4, 1, NULL
),
(
    'INC-2026-006',
    'Lentitud severa en conexión VPN remota',
    'Al conectarse desde fuera de la oficina, el tiempo de respuesta supera los 15 segundos.',
    'resuelto',
    ARRAY['vpn', 'remoto', 'red'],
    1, 4, 3, 3, NULL
);