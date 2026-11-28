-- =====================================================================
-- 02_seed.sql  Catálogo inicial (envíos, nodos, sensores, variables)
--
-- QUIÉN LO CORRE: el administrador de MySQL, después de 01_esquema.sql.
--   Usa INSERT ... ON DUPLICATE KEY UPDATE (necesita UPDATE), así que el
--   usuario `mcu` no puede correrlo. La API no lo ejecuta.
--   mysql -h <host> -u <admin> -p iot < sql/02_seed.sql
--
-- IDs fijos: se puede correr dos veces sin duplicar nada. En `envios` NO se
-- reescriben estado ni fechas, para no deshacer cambios hechos a mano.
-- Horas en UTC.
-- =====================================================================

SET NAMES utf8mb4;
START TRANSACTION;

-- Envíos: el real y uno aislado para las pruebas (ENVIO_ID=ENV-PRUEBAS)
INSERT INTO envios (id_envio, codigo, descripcion, estado, ts_inicio, ts_fin) VALUES
  (1, 'ENV-2026-001', 'Envío real de vacunas, contenedor 01', 'en_transito', '2026-11-26 00:00:00.000', NULL),
  (2, 'ENV-PRUEBAS',  'Envío para pruebas de la API (filas de prueba, seq 900000+)', 'en_transito', '2026-11-26 00:00:00.000', NULL)
AS nuevo
ON DUPLICATE KEY UPDATE descripcion = nuevo.descripcion;

-- Nodos
INSERT INTO nodos (nodo_id, nombre, ubicacion) VALUES
  (1, 'Térmico',   'Dentro del contenedor'),
  (2, 'Dinámico',  'Base del contenedor'),
  (3, 'Intrusión', 'Borde del contenedor, imán en la tapa'),
  (4, 'Carga',     'Cara interior de la tapa'),
  (5, 'Presencia', 'Por fuera del contenedor')
AS nuevo
ON DUPLICATE KEY UPDATE nombre = nuevo.nombre, ubicacion = nuevo.ubicacion;

-- Variables (nombre igual al del JSON del firmware)
INSERT INTO variables (id_variable, nombre, unidad, min_valido, max_valido) VALUES
  (1, 'temp',        '°C',     -40,  80),
  (2, 'hum',         '%',        0, 100),
  (3, 'accel',       'g',     NULL, NULL),
  (4, 'inclinacion', 'grados',   0, 180),
  (5, 'apertura',    '0/1',      0,   1),
  (6, 'luz',         '0/1',      0,   1),
  (7, 'distancia',   'cm',       2, 400),
  (8, 'presencia',   '0/1',      0,   1),
  (9, 'bat',         'V',      2.5, 4.3)
AS nuevo
ON DUPLICATE KEY UPDATE nombre = nuevo.nombre, unidad = nuevo.unidad,
  min_valido = nuevo.min_valido, max_valido = nuevo.max_valido;

-- Sensores (11)
INSERT INTO sensores (id_sensor, nodo_id, modelo, descripcion) VALUES
  ( 1, 1, 'DHT22',      'Temperatura y humedad dentro del contenedor'),
  ( 2, 2, 'MPU6050',    'Acelerómetro/giroscopio: aceleración e inclinación'),
  ( 3, 3, 'Reed switch','Apertura de la tapa (imán en la tapa)'),
  ( 4, 3, 'Módulo LDR', 'Luz dentro del contenedor (0/1)'),
  ( 5, 4, 'HC-SR04P',   'Ultrasónico: distancia a la carga'),
  ( 6, 5, 'PIR AM312',  'Presencia de personas fuera del contenedor'),
  ( 7, 1, 'Divisor A0', 'Divisor de voltaje para batería, nodo 1'),
  ( 8, 2, 'Divisor A0', 'Divisor de voltaje para batería, nodo 2'),
  ( 9, 3, 'Divisor A0', 'Divisor de voltaje para batería, nodo 3'),
  (10, 4, 'Divisor A0', 'Divisor de voltaje para batería, nodo 4'),
  (11, 5, 'Divisor A0', 'Divisor de voltaje para batería, nodo 5')
AS nuevo
ON DUPLICATE KEY UPDATE nodo_id = nuevo.nodo_id, modelo = nuevo.modelo, descripcion = nuevo.descripcion;

-- Mapa sensor -> variable
INSERT INTO sensor_variable (id_sensor, id_variable) VALUES
  ( 1, 1),  -- DHT22      -> temp
  ( 1, 2),  -- DHT22      -> hum
  ( 2, 3),  -- MPU6050    -> accel
  ( 2, 4),  -- MPU6050    -> inclinacion
  ( 3, 5),  -- reed       -> apertura
  ( 4, 6),  -- LDR        -> luz
  ( 5, 7),  -- HC-SR04P   -> distancia
  ( 6, 8),  -- PIR        -> presencia
  ( 7, 9),  -- divisor n1 -> bat
  ( 8, 9),  -- divisor n2 -> bat
  ( 9, 9),  -- divisor n3 -> bat
  (10, 9),  -- divisor n4 -> bat
  (11, 9)   -- divisor n5 -> bat
AS nuevo
ON DUPLICATE KEY UPDATE id_variable = nuevo.id_variable;

COMMIT;

-- Comprobación rápida
SELECT n.nodo_id, n.nombre, v.nombre AS variable, v.unidad, s.id_sensor, s.modelo
FROM sensor_variable sv
JOIN sensores s  ON s.id_sensor = sv.id_sensor
JOIN nodos n     ON n.nodo_id = s.nodo_id
JOIN variables v ON v.id_variable = sv.id_variable
ORDER BY n.nodo_id, v.id_variable;
