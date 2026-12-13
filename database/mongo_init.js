// ============================================================================
// PROYECTO FINAL: BASES DE DATOS DISTRIBUIDAS (PostgreSQL -> MongoDB)
// Caso de Uso: Sistema de Incidencias TI
// Archivo: database/mongo_init.js
// ============================================================================

db = db.getSiblingDB("incidencias_ti");

// Limpieza previa para ejecución repetible sin errores
["historial_cambios", "logs", "resoluciones", "comentarios", "sync_logs"].forEach(
  (col) => db.getCollection(col).drop()
);

// ============================================================================
// 1. COLECCIÓN: historial_cambios (Tickets desnormalizados + historial)
// ============================================================================

db.createCollection("historial_cambios", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: ["ticket_codigo", "titulo", "estado", "activo", "actualizado_en"],
      properties: {
        ticket_codigo: { bsonType: "string" },
        titulo: { bsonType: "string" },
        estado: {
          enum: ["abierto", "en_progreso", "en_espera", "resuelto", "cerrado"]
        },
        activo: { bsonType: "bool" }
      }
    }
  }
});

db.historial_cambios.insertMany([
  {
    ticket_codigo: "INC-2026-001",
    pg_id: 1,
    titulo: "Sin conexión a internet en piso 2",
    descripcion: "Varios equipos del área de Contabilidad perdieron acceso a la red cableada desde las 08:30.",
    estado: "en_progreso",
    etiquetas: ["red", "piso2", "urgente"],
    usuario_reporta: {
      email: "cmendoza@empresa.com",
      nombre: "Carlos Mendoza",
      departamento: "Contabilidad"
    },
    tecnico_asignado: {
      email: "sherrera@empresa.com",
      nombre: "Sofía Herrera"
    },
    categoria: { nombre: "Redes", sla_horas: 8 },
    prioridad: { nombre: "Crítica", nivel: 4, color_hex: "#EF4444" },
    activo: true,
    version: 1,
    origen_ultima_modificacion: "postgresql",
    creado_en: new Date("2026-11-26T08:35:00Z"),
    actualizado_en: new Date("2026-11-26T09:00:00Z"),
    cerrado_en: null,
    cambios: [
      {
        fecha: new Date("2026-11-26T08:35:00Z"),
        campo: "estado",
        valor_anterior: null,
        valor_nuevo: "abierto",
        autor: "cmendoza@empresa.com"
      },
      {
        fecha: new Date("2026-11-26T09:00:00Z"),
        campo: "estado",
        valor_anterior: "abierto",
        valor_nuevo: "en_progreso",
        autor: "sherrera@empresa.com"
      }
    ]
  },
  {
    ticket_codigo: "INC-2026-003",
    pg_id: 3,
    titulo: "Restablecer contraseña de correo corporativo",
    descripcion: "La cuenta quedó bloqueada después de tres intentos fallidos al iniciar sesión.",
    estado: "cerrado",
    etiquetas: ["correo", "acceso"],
    usuario_reporta: {
      email: "lparedes@empresa.com",
      nombre: "Lucía Paredes",
      departamento: "Ventas"
    },
    tecnico_asignado: {
      email: "asalazar@empresa.com",
      nombre: "Andrés Salazar"
    },
    categoria: { nombre: "Accesos y Seguridad", sla_horas: 4 },
    prioridad: { nombre: "Media", nivel: 2, color_hex: "#F59E0B" },
    activo: true,
    version: 1,
    origen_ultima_modificacion: "postgresql",
    creado_en: new Date("2026-11-25T14:00:00Z"),
    actualizado_en: new Date("2026-11-25T15:10:00Z"),
    cerrado_en: new Date("2026-11-25T15:10:00Z"),
    cambios: [
      {
        fecha: new Date("2026-11-25T14:00:00Z"),
        campo: "estado",
        valor_anterior: null,
        valor_nuevo: "abierto",
        autor: "lparedes@empresa.com"
      },
      {
        fecha: new Date("2026-11-25T15:10:00Z"),
        campo: "estado",
        valor_anterior: "en_progreso",
        valor_nuevo: "cerrado",
        autor: "asalazar@empresa.com"
      }
    ]
  },
  {
    // Ticket creado únicamente en MongoDB para probar sincronización Mongo -> PostgreSQL
    ticket_codigo: "INC-2026-007",
    pg_id: null,
    titulo: "Impresora de recepción atascada con código E04",
    descripcion: "La impresora multifunción muestra error de rodillo y no permite escanear ni imprimir.",
    estado: "abierto",
    etiquetas: ["impresora", "recepcion", "hardware"],
    usuario_reporta: {
      email: "lparedes@empresa.com",
      nombre: "Lucía Paredes",
      departamento: "Ventas"
    },
    tecnico_asignado: null,
    categoria: { nombre: "Hardware", sla_horas: 24 },
    prioridad: { nombre: "Media", nivel: 2, color_hex: "#F59E0B" },
    activo: true,
    version: 1,
    origen_ultima_modificacion: "mongodb",
    creado_en: new Date("2026-11-26T11:00:00Z"),
    actualizado_en: new Date("2026-11-26T11:00:00Z"),
    cerrado_en: null,
    cambios: [
      {
        fecha: new Date("2026-11-26T11:00:00Z"),
        campo: "estado",
        valor_anterior: null,
        valor_nuevo: "abierto",
        autor: "lparedes@empresa.com"
      }
    ]
  }
]);

// ============================================================================
// 2. COLECCIÓN: logs (Auditoría detallada y eventos flexibles)
// ============================================================================

db.logs.insertMany([
  {
    ticket_codigo: "INC-2026-001",
    nivel: "WARN",
    evento: "SWITCH_SIN_RESPUESTA",
    mensaje: "El switch del rack piso 2 dejó de responder al ping.",
    detalles: { ip: "192.168.20.1", puertos_afectados: 12, detectado_por: "monitor_red" },
    fecha: new Date("2026-11-26T08:32:00Z")
  },
  {
    ticket_codigo: "INC-2026-001",
    nivel: "INFO",
    evento: "TECNICO_ASIGNADO",
    mensaje: "Ticket asignado automáticamente a Sofía Herrera.",
    detalles: { tecnico_email: "sherrera@empresa.com", metodo: "regla_categoria" },
    fecha: new Date("2026-11-26T08:40:00Z")
  },
  {
    ticket_codigo: "INC-2026-003",
    nivel: "INFO",
    evento: "CLAVE_RESTABLECIDA",
    mensaje: "Se envió enlace temporal de recuperación y se desbloqueó el usuario.",
    detalles: { metodo_verificacion: "SMS", intentos_previos: 3 },
    fecha: new Date("2026-11-25T15:05:00Z")
  },
  {
    ticket_codigo: "INC-2026-007",
    nivel: "ERROR",
    evento: "ERROR_HARDWARE_IMPRESORA",
    mensaje: "Código E04 reportado por panel frontal de impresora.",
    detalles: { modelo: "Epson EcoTank", ubicacion: "Recepción PB" },
    fecha: new Date("2026-11-26T11:00:00Z")
  }
]);

// ============================================================================
// 3. COLECCIÓN: resoluciones (Detalles técnicos de cierre)
// ============================================================================

db.resoluciones.insertMany([
  {
    ticket_codigo: "INC-2026-003",
    causa_raiz: "Bloqueo preventivo tras múltiples contraseñas incorrectas",
    pasos_aplicados: [
      "Verificación de identidad del usuario",
      "Desbloqueo de cuenta en directorio activo",
      "Generación de contraseña temporal de un solo uso"
    ],
    tiempo_resolucion_min: 35,
    resuelto_por: "asalazar@empresa.com",
    satisfaccion_usuario: 5,
    resuelto_en: new Date("2026-11-25T15:10:00Z")
  },
  {
    ticket_codigo: "INC-2026-006",
    causa_raiz: "Saturación de túnel VPN por configuración de DNS antigua",
    pasos_aplicados: [
      "Actualización del perfil OpenVPN del cliente",
      "Cambio de servidor DNS primario",
      "Prueba de latencia confirmada por debajo de 45 ms"
    ],
    tiempo_resolucion_min: 50,
    resuelto_por: "sherrera@empresa.com",
    satisfaccion_usuario: 4,
    resuelto_en: new Date("2026-11-26T10:15:00Z")
  }
]);

// ============================================================================
// 4. COLECCIÓN: comentarios (Conversación en cada incidencia)
// ============================================================================

db.comentarios.insertMany([
  {
    ticket_codigo: "INC-2026-001",
    autor_email: "cmendoza@empresa.com",
    autor_nombre: "Carlos Mendoza",
    mensaje: "Ninguno de los 6 equipos de Contabilidad puede abrir el sistema contable.",
    es_interno: false,
    adjuntos: ["captura_red.png"],
    creado_en: new Date("2026-11-26T08:36:00Z")
  },
  {
    ticket_codigo: "INC-2026-001",
    autor_email: "sherrera@empresa.com",
    autor_nombre: "Sofía Herrera",
    mensaje: "Revisando fuente de poder del switch en cuarto de cableado.",
    es_interno: true,
    adjuntos: [],
    creado_en: new Date("2026-11-26T09:05:00Z")
  },
  {
    ticket_codigo: "INC-2026-003",
    autor_email: "lparedes@empresa.com",
    autor_nombre: "Lucía Paredes",
    mensaje: "Ya pude ingresar con la nueva clave, muchas gracias.",
    es_interno: false,
    adjuntos: [],
    creado_en: new Date("2026-11-25T15:08:00Z")
  }
]);

// ============================================================================
// 5. COLECCIÓN: sync_logs (Registro obligatorio de sincronizaciones - RF-014)
// ============================================================================

db.sync_logs.insertOne({
  fecha_hora: new Date(),
  direccion: "INICIALIZACION",
  registros_sincronizados: 0,
  conflictos_resueltos: 0,
  errores: [],
  duracion_ms: 0,
  estado: "OK",
  nota: "Colección inicializada y lista para registrar sincronizaciones"
});

// ============================================================================
// 6. ÍNDICES DE OPTIMIZACIÓN EN MONGODB
// ============================================================================

db.historial_cambios.createIndex({ ticket_codigo: 1 }, { unique: true });
db.historial_cambios.createIndex({ estado: 1, activo: 1 });
db.historial_cambios.createIndex({ actualizado_en: -1 });
db.historial_cambios.createIndex({ titulo: "text", descripcion: "text" });

db.logs.createIndex({ ticket_codigo: 1, fecha: -1 });
db.logs.createIndex({ nivel: 1 });

db.resoluciones.createIndex({ ticket_codigo: 1 }, { unique: true });
db.comentarios.createIndex({ ticket_codigo: 1, creado_en: -1 });
db.sync_logs.createIndex({ fecha_hora: -1 });

// Resumen de verificación
print("=== MONGODB INICIALIZADO CORRECTAMENTE ===");
print("historial_cambios:", db.historial_cambios.countDocuments());
print("logs:", db.logs.countDocuments());
print("resoluciones:", db.resoluciones.countDocuments());
print("comentarios:", db.comentarios.countDocuments());
print("sync_logs:", db.sync_logs.countDocuments());