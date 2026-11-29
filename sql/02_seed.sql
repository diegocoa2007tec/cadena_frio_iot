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
--
-- Ya trae la distribución del contrato v3 (sección 5). En una instalación
-- nueva basta con 01 + 02. En una base que se creó con la distribución
-- anterior hay que correr además 03_catalogo_v3.sql, que quita las
-- relaciones viejas (este archivo no borra nada). Si se cambia el
-- catálogo, hay que cambiar 02 y 03.
-- =====================================================================

SET NAMES utf8mb4;
START TRANSACTION;

-- Envíos: el real y uno aislado para las pruebas (ENVIO_ID=ENV-PRUEBAS)
INSERT INTO envios (id_envio, codigo, descripcion, estado, ts_inicio, ts_fin) VALUES
  (1, 'ENV-2026-001', 'Envío real de vacunas, contenedor 01', 'en_transito', '2026-11-26 00:00:00.000', NULL),
  (2, 'ENV-PRUEBAS',  'Envío para pruebas de la API (filas de prueba, seq 900000+)', 'en_transito', '2026-11-26 00:00:00.000', NULL)
AS nuevo
ON DUPLICATE KEY UPDATE descripcion = nuevo.descripcion;

-- Nodos (contrato v3, sección 5)
INSERT INTO nodos (nodo_id, nombre, ubicacion) VALUES
  (1, 'Termómetro A',                             'Dentro del contenedor'),
  (2, 'Termómetro B',                             'Dentro del contenedor'),
  (3, 'Termómetro + fotosensor',                  'Dentro del contenedor'),
  (4, 'Termómetro + acelerómetro',                'Dentro del contenedor'),
  (5, 'Actuadores (buzzer y motor de vibración)', 'En el contenedor')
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

-- Sensores (15). 2, 5 y 6 son de la distribución anterior: se quedan
-- retirados (sin variables) para que los IDs sean iguales en todas las bases.
INSERT INTO sensores (id_sensor, nodo_id, modelo, descripcion) VALUES
  ( 1, 1, 'DHT11',       'Temperatura y humedad, nodo 1'),
  ( 2, 2, 'MPU6050',     'Acelerómetro/giroscopio: aceleración e inclinación (retirado 2026-11-28)'),
  ( 3, 3, 'Reed switch', 'Apertura de la tapa (imán en la tapa), por si se instala'),
  ( 4, 3, 'Módulo LDR',  'Luz dentro del contenedor (0/1)'),
  ( 5, 4, 'HC-SR04P',    'Ultrasónico: distancia a la carga (retirado 2026-11-28)'),
  ( 6, 5, 'PIR AM312',   'Presencia de personas fuera del contenedor (retirado 2026-11-28)'),
  ( 7, 1, 'Divisor A0',  'Divisor de voltaje para batería, nodo 1'),
  ( 8, 2, 'Divisor A0',  'Divisor de voltaje para batería, nodo 2'),
  ( 9, 3, 'Divisor A0',  'Divisor de voltaje para batería, nodo 3'),
  (10, 4, 'Divisor A0',  'Divisor de voltaje para batería, nodo 4'),
  (11, 5, 'Divisor A0',  'Divisor de voltaje para batería, nodo 5'),
  (12, 2, 'por definir', 'Termómetro/higrómetro nodo 2'),
  (13, 3, 'por definir', 'Termómetro nodo 3'),
  (14, 4, 'por definir', 'Termómetro nodo 4'),
  (15, 4, 'ADXL335',     'ADXL335 nodo 4: acelerómetro analógico (accel e inclinación), se lee con un multiplexor CD4052')
AS nuevo
ON DUPLICATE KEY UPDATE nodo_id = nuevo.nodo_id, modelo = nuevo.modelo, descripcion = nuevo.descripcion;

-- Mapa sensor -> variable (igual que 03_catalogo_v3.sql)
INSERT INTO sensor_variable (id_sensor, id_variable) VALUES
  ( 1, 1),  -- nodo 1: DHT11         -> temp
  ( 1, 2),  -- nodo 1: DHT11         -> hum
  ( 7, 9),  -- nodo 1: divisor       -> bat
  (12, 1),  -- nodo 2: termómetro    -> temp
  (12, 2),  -- nodo 2: termómetro    -> hum
  ( 8, 9),  -- nodo 2: divisor       -> bat
  (13, 1),  -- nodo 3: termómetro    -> temp
  ( 4, 6),  -- nodo 3: LDR           -> luz
  ( 3, 5),  -- nodo 3: reed          -> apertura
  ( 9, 9),  -- nodo 3: divisor       -> bat
  (14, 1),  -- nodo 4: termómetro    -> temp
  (15, 3),  -- nodo 4: ADXL335       -> accel
  (15, 4),  -- nodo 4: ADXL335       -> inclinacion
  (10, 9),  -- nodo 4: divisor       -> bat
  (11, 9)   -- nodo 5: divisor       -> bat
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
