# Instrucciones para Claude Code

Contexto compartido del equipo (se carga solo al abrir la sesión):

@CONTEXTO.md

## Sincronizar el contexto

`CONTEXTO.md` lo editan Diego y Toño, cada quien desde su compu, y se sincroniza directo con `main`, sin pull request. Si el mensaje completo del usuario es una de estas palabras, usa la skill `contexto`:

- `actualizar`, `actualiza`, `subir` o `sube`: modo **subir** (sube `CONTEXTO.md` a `main`).
- `bajar`, `baja` o `pull`: modo **bajar** (trae `CONTEXTO.md` de `main`). Aquí `pull` es solo del contexto, no del repo entero.

Si la palabra viene dentro de otra petición ("actualiza el dashboard", "haz pull de todo"), no aplica: es una tarea normal.
