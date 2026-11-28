-- =====================================================================
-- 99_verificacion.sql  (SOLO LECTURA)
-- SELECTs para verificar las pruebas 1 a 4 del plan, siempre filtrados por
-- el envío de pruebas ENV-PRUEBAS. No modifica nada (solo usa una variable
-- de sesión @envio). Se puede correr con el usuario `mcu`.
--
-- Seq de prueba: 900001..900099 = pruebas/correr_pruebas.sh (pruebas 1-3)
--                900100..900199 = prueba 4 por MQTT (mosquitto_pub)
-- =====================================================================

SET @envio := (SELECT id_envio FROM envios WHERE codigo = 'ENV-PRUEBAS');
SELECT @envio AS id_envio_pruebas;

-- Prueba 1: bloque válido (nodo 1, seq 900001 y 900002, temp/hum/bat)
-- Esperado: 6 filas, una por variable, id_sensor 1 (DHT22) para temp/hum y
-- 7 (divisor n1) para bat, horas en UTC.
SELECT m.id_medicion, m.nodo_id, m.seq, v.nombre AS variable, m.valor, v.unidad,
       m.id_sensor, s.modelo, m.sync, m.ts_nodo, m.ts_recepcion
FROM mediciones m
JOIN variables v ON v.id_variable = m.id_variable
JOIN sensores s  ON s.id_sensor = m.id_sensor
WHERE m.id_envio = @envio AND m.nodo_id = 1 AND m.seq IN (900001, 900002)
ORDER BY m.seq, v.id_variable;

-- Prueba 2: reenvío del mismo bloque. Esperado: el conteo sigue en 6 y no
-- hay ninguna combinación (seq, variable) repetida.
SELECT COUNT(*) AS filas_prueba_1_y_2
FROM mediciones
WHERE id_envio = @envio AND nodo_id = 1 AND seq IN (900001, 900002);

SELECT nodo_id, seq, id_variable, COUNT(*) AS veces
FROM mediciones
WHERE id_envio = @envio
GROUP BY nodo_id, seq, id_variable
HAVING COUNT(*) > 1;

-- Prueba 2b: mismo seq con otra temp. Esperado: el valor guardado de temp
-- en seq 900001 es el de la prueba 1 (no se sobrescribe).
SELECT m.seq, v.nombre AS variable, m.valor, m.ts_nodo, m.ts_recepcion
FROM mediciones m
JOIN variables v ON v.id_variable = m.id_variable
WHERE m.id_envio = @envio AND m.nodo_id = 1 AND m.seq = 900001 AND v.nombre = 'temp';

-- Prueba 3: bloque de 3 líneas con una inválida (hum = 140).
-- Esperado: seq 900003 y 900004 con 3 filas cada uno; 900005 sin filas.
SELECT m.seq, COUNT(*) AS filas
FROM mediciones m
WHERE m.id_envio = @envio AND m.nodo_id = 1 AND m.seq BETWEEN 900003 AND 900005
GROUP BY m.seq
ORDER BY m.seq;

-- ... y la línea rechazada con su motivo
SELECT id_rechazo, nodo_id, topico, motivo, linea, ts_recepcion
FROM registros_rechazados
WHERE id_envio = @envio
ORDER BY id_rechazo DESC
LIMIT 10;

-- Prueba 4: dato por MQTT -> suscriptor -> API (seq 900100..900199)
SELECT m.nodo_id, m.seq, v.nombre AS variable, m.valor, v.unidad,
       m.id_sensor, m.ts_nodo, m.ts_recepcion
FROM mediciones m
JOIN variables v ON v.id_variable = m.id_variable
WHERE m.id_envio = @envio AND m.seq BETWEEN 900100 AND 900199
ORDER BY m.ts_recepcion DESC, m.seq DESC, v.id_variable
LIMIT 50;

-- Coherencia: el sensor de cada medición es del mismo nodo. Esperado: 0.
SELECT COUNT(*) AS sensores_de_otro_nodo
FROM mediciones m
JOIN sensores s ON s.id_sensor = m.id_sensor
WHERE m.id_envio = @envio AND s.nodo_id <> m.nodo_id;

-- Resumen del envío de pruebas
SELECT
  (SELECT COUNT(*) FROM mediciones           WHERE id_envio = @envio) AS mediciones,
  (SELECT COUNT(*) FROM registros_rechazados WHERE id_envio = @envio) AS rechazados,
  (SELECT COUNT(*) FROM alarmas              WHERE id_envio = @envio) AS alarmas,
  (SELECT COUNT(*) FROM estados_nodo         WHERE id_envio = @envio) AS estados;
