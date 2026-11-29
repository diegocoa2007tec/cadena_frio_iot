-- =====================================================================
-- 03_catalogo_v3.sql  Catálogo con la distribución del contrato v3
--                     (sección 5, vigente desde el 26 de noviembre)
--
-- QUIÉN LO CORRE: el administrador de MySQL, en una base que ya tiene
--   01_esquema.sql y 02_seed.sql (necesita INSERT, UPDATE y DELETE en el
--   catálogo; el usuario `mcu` de la API no puede correrlo).
--   mysql -h <host> -u <admin> -p iot < sql/03_catalogo_v3.sql
--
-- DESPUÉS DE CORRERLO HAY QUE REINICIAR LA API: el catálogo en memoria
--   agrega relaciones nuevas solo, pero no se entera de las que se quitan.
--
-- NO BORRA MEDICIONES: solo quita 4 filas de sensor_variable. Las llaves
--   foráneas de `mediciones` van a `sensores` y `variables`, no a
--   sensor_variable, y aquí no se borra ningún sensor ni variable.
--
-- Una sola transacción, sin DDL. Se puede correr las veces que sea: el
-- resultado es el mismo (upserts con IDs fijos).
--
-- Una instalación nueva no lo necesita: 02_seed.sql ya trae esta misma
-- distribución. Si se cambia el catálogo, hay que cambiar los dos archivos.
-- =====================================================================

SET NAMES utf8mb4;
START TRANSACTION;

-- Nodos (contrato v3, sección 5)
INSERT INTO nodos (nodo_id, nombre, ubicacion) VALUES
  (1, 'Termómetro A',                             'Dentro del contenedor'),
  (2, 'Termómetro B',                             'Dentro del contenedor'),
  (3, 'Termómetro + fotosensor',                  'Dentro del contenedor'),
  (4, 'Termómetro + acelerómetro',                'Dentro del contenedor'),
  (5, 'Actuadores (buzzer y motor de vibración)', 'En el contenedor')
AS nuevo
ON DUPLICATE KEY UPDATE nombre = nuevo.nombre, ubicacion = nuevo.ubicacion;

-- Variables: no hay nuevas. Se reafirman nombres, unidades y rangos.
-- distancia y presencia se quedan por el historial (ya ningún nodo las manda).
INSERT INTO variables (id_variable, nombre, unidad, min_valido, max_valido) VALUES
  (1, 'temp',        '°C',     -40,  80),
  (2, 'hum',         '%',        0, 100),
  (3, 'accel',       'g',     NULL, NULL),
  (4, 'inclinacion', 'grados',   0, 180),
  (5, 'apertura',    '0/1',      0,   1),
  (6, 'luz',         '0/1',      0,   1),
  (9, 'bat',         'V',      2.5, 4.3)
AS nuevo
ON DUPLICATE KEY UPDATE nombre = nuevo.nombre, unidad = nuevo.unidad,
  min_valido = nuevo.min_valido, max_valido = nuevo.max_valido;

-- Sensores que siguen en uso (no se mueven de nodo) y los nuevos 12 a 15.
-- Los de "por definir" los puede editar el admin cuando se sepa el modelo.
INSERT INTO sensores (id_sensor, nodo_id, modelo, descripcion) VALUES
  ( 1, 1, 'DHT11',       'Temperatura y humedad, nodo 1'),
  ( 3, 3, 'Reed switch', 'Apertura de la tapa (imán en la tapa), por si se instala'),
  ( 4, 3, 'Módulo LDR',  'Luz dentro del contenedor (0/1)'),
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

-- Sensores retirados (2 MPU6050, 5 HC-SR04P, 6 PIR): se conservan porque
-- `mediciones` les apunta; solo se marca la descripción, sin duplicar la marca.
UPDATE sensores
SET descripcion = TRIM(CONCAT(COALESCE(descripcion, ''), ' (retirado 2026-11-28)'))
WHERE id_sensor IN (2, 5, 6)
  AND (descripcion IS NULL OR descripcion NOT LIKE '%(retirado 2026-11-28)%');

-- Relaciones viejas que el contrato v3 ya no asigna:
--   2 MPU6050 -> accel, 2 MPU6050 -> inclinacion, 5 HC-SR04P -> distancia, 6 PIR -> presencia
DELETE FROM sensor_variable
WHERE (id_sensor, id_variable) IN ((2, 3), (2, 4), (5, 7), (6, 8));

-- Mapa sensor -> variable final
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

-- Verificación (solo lectura). Esperado: 15 filas, igual a la tabla de arriba.
SELECT n.nodo_id, n.nombre AS nodo, v.nombre AS variable, v.unidad, s.id_sensor, s.modelo
FROM sensor_variable sv
JOIN sensores s  ON s.id_sensor = sv.id_sensor
JOIN nodos n     ON n.nodo_id = s.nodo_id
JOIN variables v ON v.id_variable = sv.id_variable
ORDER BY n.nodo_id, v.id_variable, s.id_sensor;

-- Esperado: ninguna fila (cada nodo tiene un solo sensor por variable).
SELECT s.nodo_id, v.nombre AS variable, COUNT(*) AS sensores
FROM sensor_variable sv
JOIN sensores s  ON s.id_sensor = sv.id_sensor
JOIN variables v ON v.id_variable = sv.id_variable
GROUP BY s.nodo_id, v.nombre
HAVING COUNT(*) > 1;

-- Sensores retirados: deben decir "(retirado 2026-11-28)" una sola vez.
SELECT id_sensor, nodo_id, modelo, descripcion
FROM sensores
WHERE id_sensor IN (2, 5, 6)
ORDER BY id_sensor;
