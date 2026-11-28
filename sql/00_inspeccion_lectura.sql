-- =====================================================================
-- 00_inspeccion_lectura.sql  (SOLO LECTURA)
-- Cadena de frío IoT: revisión del servidor, permisos y tablas de `iot`.
--
-- No modifica nada. Se puede correr con el usuario `mcu`.
-- Si alguna tabla todavía no existe, SHOW CREATE TABLE y COUNT(*) dan
-- error 1146; para que el cliente siga con las demás consultas usa --force:
--   mysql --force -h <host> -u mcu -p iot < sql/00_inspeccion_lectura.sql
-- =====================================================================

-- 1. Servidor y zona horaria (SYSTEM = hora local del servidor, no UTC)
SELECT VERSION() AS version, @@global.time_zone AS tz_global,
       @@session.time_zone AS tz_sesion, @@system_time_zone AS tz_sistema,
       @@sql_mode AS sql_mode;

-- 2. Permisos del usuario actual
SHOW GRANTS FOR CURRENT_USER();

-- 3. Tablas de la base
SHOW FULL TABLES;

-- 4. Conteo aproximado sin fallar aunque falten tablas
SELECT TABLE_NAME, ENGINE, TABLE_COLLATION, TABLE_ROWS AS filas_aprox
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE()
ORDER BY TABLE_NAME;

-- 5. Definición de cada tabla del plan
SHOW CREATE TABLE envios;
SHOW CREATE TABLE nodos;
SHOW CREATE TABLE variables;
SHOW CREATE TABLE sensores;
SHOW CREATE TABLE sensor_variable;
SHOW CREATE TABLE mediciones;
SHOW CREATE TABLE alarmas;
SHOW CREATE TABLE estados_nodo;
SHOW CREATE TABLE registros_rechazados;

-- 6. Conteos exactos
SELECT 'envios' AS tabla, COUNT(*) AS filas FROM envios
UNION ALL SELECT 'nodos', COUNT(*) FROM nodos
UNION ALL SELECT 'variables', COUNT(*) FROM variables
UNION ALL SELECT 'sensores', COUNT(*) FROM sensores
UNION ALL SELECT 'sensor_variable', COUNT(*) FROM sensor_variable
UNION ALL SELECT 'mediciones', COUNT(*) FROM mediciones
UNION ALL SELECT 'alarmas', COUNT(*) FROM alarmas
UNION ALL SELECT 'estados_nodo', COUNT(*) FROM estados_nodo
UNION ALL SELECT 'registros_rechazados', COUNT(*) FROM registros_rechazados;
