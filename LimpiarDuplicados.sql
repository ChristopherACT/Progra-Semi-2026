-- Deja UN solo registro por cada alumno duplicado (mismo codigo y nombre), conservando el de menor idAlumno.
-- Ejecutar en Visual Studio: Explorador de servidores > db_academica.mdf > Nueva consulta.
WITH d AS (
    SELECT idAlumno,
           ROW_NUMBER() OVER (PARTITION BY codigo, nombre ORDER BY idAlumno) AS rn
    FROM alumnos
)
DELETE FROM d WHERE rn > 1;

-- Igual para materias:
WITH m AS (
    SELECT idMateria,
           ROW_NUMBER() OVER (PARTITION BY codigo, nombre ORDER BY idMateria) AS rn
    FROM materias
)
DELETE FROM m WHERE rn > 1;
