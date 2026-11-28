-- =====================================================================
-- 01_esquema.sql  Cadena de frío IoT (vacunas 2 a 8 °C)
--
-- QUIÉN LO CORRE: el administrador de MySQL (necesita CREATE y REFERENCES).
--   El usuario `mcu` de la API NO puede correrlo (solo tiene SELECT e INSERT)
--   y la API NUNCA crea ni altera tablas.
--   mysql -h <host> -u <admin> -p iot < sql/01_esquema.sql
--
-- HORAS: todas las columnas ts_* se guardan en UTC, sin zona (DATETIME(3)).
--   El servidor tiene @@time_zone = SYSTEM (hora del centro de México), por
--   eso no se usa NOW() ni CURRENT_TIMESTAMP: la API calcula las horas en
--   Python, en UTC.
--
-- Se puede correr más de una vez (CREATE TABLE IF NOT EXISTS): si una tabla
-- ya existe no la cambia.
-- =====================================================================

SET NAMES utf8mb4;

-- Envío (viaje) del contenedor. La API trabaja siempre con un envío activo
-- (ENVIO_ID en api/.env).
CREATE TABLE IF NOT EXISTS envios (
  id_envio     INT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Identificador del envío',
  codigo       VARCHAR(32)  NOT NULL COMMENT 'Código legible, p. ej. ENV-2026-001',
  descripcion  VARCHAR(255) NULL COMMENT 'Descripción libre',
  estado       ENUM('en_bodega','en_transito','entregado') NOT NULL DEFAULT 'en_bodega' COMMENT 'Estado del envío',
  ts_inicio    DATETIME(3)  NULL COMMENT 'Inicio del envío (UTC)',
  ts_fin       DATETIME(3)  NULL COMMENT 'Fin del envío (UTC)',
  PRIMARY KEY (id_envio),
  UNIQUE KEY uq_envio_codigo (codigo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Envíos (viajes) del contenedor de vacunas';

-- Nodos ESP8266 del contenedor (IDs fijos 1 a 5, igual que en el firmware).
CREATE TABLE IF NOT EXISTS nodos (
  nodo_id    TINYINT UNSIGNED NOT NULL COMMENT 'ID del nodo, igual al del firmware (sin AUTO_INCREMENT)',
  nombre     VARCHAR(40)  NOT NULL COMMENT 'Nombre funcional del nodo',
  ubicacion  VARCHAR(120) NOT NULL COMMENT 'Dónde va montado en el contenedor',
  PRIMARY KEY (nodo_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Nodos del contenedor';

-- Variables medidas, con unidad y rango físico válido.
CREATE TABLE IF NOT EXISTS variables (
  id_variable  SMALLINT UNSIGNED NOT NULL COMMENT 'Identificador de la variable',
  nombre       VARCHAR(32) NOT NULL COMMENT 'Nombre tal como llega en el JSON (temp, hum, ...)',
  unidad       VARCHAR(16) NOT NULL COMMENT 'Unidad de medida',
  min_valido   DOUBLE NULL COMMENT 'Mínimo físico válido (NULL = sin límite)',
  max_valido   DOUBLE NULL COMMENT 'Máximo físico válido (NULL = sin límite)',
  PRIMARY KEY (id_variable),
  UNIQUE KEY uq_variable_nombre (nombre)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Catálogo de variables';

-- Sensores físicos, cada uno montado en un nodo.
CREATE TABLE IF NOT EXISTS sensores (
  id_sensor    SMALLINT UNSIGNED NOT NULL COMMENT 'Identificador del sensor',
  nodo_id      TINYINT UNSIGNED NOT NULL COMMENT 'Nodo donde está montado',
  modelo       VARCHAR(40)  NOT NULL COMMENT 'Modelo (DHT22, MPU6050, ...)',
  descripcion  VARCHAR(255) NULL COMMENT 'Descripción',
  PRIMARY KEY (id_sensor),
  KEY idx_sensor_nodo (nodo_id),
  CONSTRAINT fk_sensor_nodo FOREIGN KEY (nodo_id) REFERENCES nodos (nodo_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Sensores por nodo';

-- Qué variables mide cada sensor. De aquí sale id_sensor por (nodo, variable).
CREATE TABLE IF NOT EXISTS sensor_variable (
  id_sensor    SMALLINT UNSIGNED NOT NULL COMMENT 'Sensor',
  id_variable  SMALLINT UNSIGNED NOT NULL COMMENT 'Variable que mide',
  PRIMARY KEY (id_sensor, id_variable),
  KEY idx_sv_variable (id_variable),
  CONSTRAINT fk_sv_sensor   FOREIGN KEY (id_sensor)   REFERENCES sensores (id_sensor),
  CONSTRAINT fk_sv_variable FOREIGN KEY (id_variable) REFERENCES variables (id_variable)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Mapa sensor -> variables';

-- Una fila por (línea de telemetría, variable).
CREATE TABLE IF NOT EXISTS mediciones (
  id_medicion   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'Identificador de la medición',
  id_envio      INT UNSIGNED      NOT NULL COMMENT 'Envío activo cuando llegó',
  id_sensor     SMALLINT UNSIGNED NOT NULL COMMENT 'Sensor que la produjo',
  id_variable   SMALLINT UNSIGNED NOT NULL COMMENT 'Variable medida',
  nodo_id       TINYINT UNSIGNED  NOT NULL COMMENT 'Nodo que la mandó',
  valor         DOUBLE            NOT NULL COMMENT 'Valor (booleanos como 0/1)',
  seq           INT UNSIGNED      NOT NULL COMMENT 'Número de secuencia de la línea en el nodo',
  sync          TINYINT(1)        NULL COMMENT '1 si el reloj del nodo estaba sincronizado (NTP)',
  ts_nodo       DATETIME(3)       NOT NULL COMMENT 'Hora de la lectura según el nodo (UTC)',
  ts_corregida  DATETIME(3)       NULL COMMENT 'Hora corregida si sync=0 (UTC, reservado)',
  ts_recepcion  DATETIME(3)       NOT NULL COMMENT 'Hora en que la API la recibió (UTC)',
  PRIMARY KEY (id_medicion),
  UNIQUE KEY uq_medicion (id_envio, nodo_id, seq, id_variable),
  KEY idx_nodo_ts (nodo_id, ts_nodo),
  KEY idx_envio_nodo_var_ts (id_envio, nodo_id, id_variable, ts_nodo),
  KEY idx_med_sensor (id_sensor),
  KEY idx_med_variable (id_variable),
  CONSTRAINT fk_med_envio    FOREIGN KEY (id_envio)    REFERENCES envios (id_envio),
  CONSTRAINT fk_med_sensor   FOREIGN KEY (id_sensor)   REFERENCES sensores (id_sensor),
  CONSTRAINT fk_med_variable FOREIGN KEY (id_variable) REFERENCES variables (id_variable),
  CONSTRAINT fk_med_nodo     FOREIGN KEY (nodo_id)     REFERENCES nodos (nodo_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Mediciones de telemetría';

-- Alarmas que genera el propio nodo (aseq = secuencia de alarmas del nodo).
CREATE TABLE IF NOT EXISTS alarmas (
  id_alarma     BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT COMMENT 'Identificador de la alarma',
  id_envio      INT UNSIGNED     NOT NULL COMMENT 'Envío activo cuando llegó',
  nodo_id       TINYINT UNSIGNED NOT NULL COMMENT 'Nodo que la generó',
  aseq          INT UNSIGNED     NOT NULL COMMENT 'Secuencia de alarmas del nodo',
  tipo          VARCHAR(40)      NOT NULL COMMENT 'Tipo de alarma (temp_alta, apertura, ...)',
  valor         DOUBLE           NULL COMMENT 'Valor que disparó la alarma',
  umbral        DOUBLE           NULL COMMENT 'Umbral configurado',
  sync          TINYINT(1)       NULL COMMENT '1 si el reloj del nodo estaba sincronizado',
  ts_nodo       DATETIME(3)      NULL COMMENT 'Hora según el nodo (UTC)',
  ts_recepcion  DATETIME(3)      NOT NULL COMMENT 'Hora de recepción en la API (UTC)',
  PRIMARY KEY (id_alarma),
  UNIQUE KEY uq_alarma (id_envio, nodo_id, aseq),
  KEY idx_alarma_nodo (nodo_id),
  CONSTRAINT fk_alarma_envio FOREIGN KEY (id_envio) REFERENCES envios (id_envio),
  CONSTRAINT fk_alarma_nodo  FOREIGN KEY (nodo_id)  REFERENCES nodos (nodo_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Alarmas de los nodos';

-- Estados / latidos de cada nodo, incluido el LWT de MQTT (sin timestamp).
CREATE TABLE IF NOT EXISTS estados_nodo (
  id_estado     BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT COMMENT 'Identificador',
  id_envio      INT UNSIGNED     NOT NULL COMMENT 'Envío activo cuando llegó',
  nodo_id       TINYINT UNSIGNED NOT NULL COMMENT 'Nodo',
  estado        VARCHAR(40)      NOT NULL COMMENT 'Estado reportado (en_linea, desconexion_anormal, ...)',
  seq           INT UNSIGNED     NULL COMMENT 'Último seq del nodo',
  pendientes    INT UNSIGNED     NULL COMMENT 'Líneas pendientes de enviar en el nodo',
  deriva_s      DOUBLE           NULL COMMENT 'Deriva del reloj en segundos',
  bat           DOUBLE           NULL COMMENT 'Voltaje de batería (V)',
  sync          TINYINT(1)       NULL COMMENT '1 si el reloj del nodo estaba sincronizado',
  ts_nodo       DATETIME(3)      NULL COMMENT 'Hora según el nodo (UTC); NULL en el LWT',
  ts_recepcion  DATETIME(3)      NOT NULL COMMENT 'Hora de recepción en la API (UTC)',
  PRIMARY KEY (id_estado),
  KEY idx_estado_envio_nodo (id_envio, nodo_id, ts_recepcion),
  KEY idx_estado_nodo (nodo_id),
  CONSTRAINT fk_estado_envio FOREIGN KEY (id_envio) REFERENCES envios (id_envio),
  CONSTRAINT fk_estado_nodo  FOREIGN KEY (nodo_id)  REFERENCES nodos (nodo_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Estados de los nodos';

-- Líneas que no pasaron la validación (evidencia de qué se rechazó y por qué).
-- nodo_id sin FK a propósito: puede venir un nodo que no existe.
CREATE TABLE IF NOT EXISTS registros_rechazados (
  id_rechazo    BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT COMMENT 'Identificador',
  id_envio      INT UNSIGNED     NULL COMMENT 'Envío activo cuando llegó',
  nodo_id       INT              NULL COMMENT 'Nodo que dice el bloque (sin FK)',
  topico        VARCHAR(255)     NULL COMMENT 'Tópico MQTT o endpoint de origen',
  linea         TEXT             NOT NULL COMMENT 'Línea original (JSON)',
  motivo        VARCHAR(255)     NOT NULL COMMENT 'Por qué se rechazó',
  ts_recepcion  DATETIME(3)      NOT NULL COMMENT 'Hora de recepción en la API (UTC)',
  PRIMARY KEY (id_rechazo),
  KEY idx_rechazo_envio (id_envio, ts_recepcion),
  CONSTRAINT fk_rechazo_envio FOREIGN KEY (id_envio) REFERENCES envios (id_envio)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Registros rechazados por validación';
