# Correcciones respecto al proyecto original

## Almacenamiento de datos (backend)
- **Tablas**: el script SQL usa `matricula` pero EF buscaba `Matriculas`. Ahora `MyDbContext` mapea cada entidad a su tabla (`alumnos`, `materias`, `docentes`, `periodos`, `matricula`) y a `DATE` / `CHAR(25)`.
- **Base de datos**: `Program.cs` llama a `EnsureCreated()` para crear `db_webacademica` y sus tablas si no existen.
- **400 al guardar**: con `Nullable` activo, ASP.NET exigia `Matriculas` y los textos vacios. Las colecciones son opcionales y se desactiva el `required` implicito.
- **Numeros**: los formularios enviaban `codigo` y `uv` como texto; ahora se envian numericos y la API tambien acepta numeros como texto.
- **PUT**: `PeriodosController` generaba una URL invalida (500). Todos los PUT devuelven `204 NoContent`.
- **Busquedas**: `Count()` sincrono reemplazado por `AnyAsync()`; las busquedas por fecha (`DateTime.ToString()` no traducible a SQL) se hacen en memoria; matriculas tambien busca por codigo de alumno.
- Rutas con `int` en lugar de `int?` en PUT/DELETE.

## Frontend
- URLs fijas `https://localhost:44312/...` reemplazadas por rutas relativas `/api/...` (funcionaba solo con IIS Express).
- Se maneja la respuesta vacia del PUT y los errores HTTP (antes `respuesta.json()` fallaba y no se mostraba nada).
- Matricula: `idAlumno`/`idPeriodo` se envian como numeros, typo `$options.legth`, la fecha al editar se recorta a `yyyy-MM-dd`, y las listas de alumnos/periodos se refrescan al reabrir.
- La variable global `accion` compartida entre formularios se separo (`accionAlumno`, `accionDocente`, ...).
- `formActivo` ahora se actualiza al abrir cada ventana (antes la busqueda de alumnos quedaba atada a Matricula).
- Textos de la base de datos escapados (nombres con comillas rompian las filas) y el boton DEL ya no dispara la edicion de la fila.
- Se agrego **Periodos** (menu + formulario + busqueda): sin esta pantalla no habia forma de crear periodos para matricular. Usa el mismo diseño.
- `header:` -> `headers:`, `encodeURIComponent` en las busquedas, listeners de cerrar sin duplicarse.

## Otros
- `launchSettings.json`: `ASPNETCORE_ENVIROMENT/Devolopment` corregidos.
- `/` redirige a `/views/index.html`.
- `.gitignore` ahora excluye `bin/`, `obj/`, `.vs/`.
