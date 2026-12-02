# Instrucciones para Claude Code

Contexto compartido del equipo (se carga solo al abrir la sesión):

@CONTEXTO.md

## Sincronizar el contexto

`CONTEXTO.md` lo editan Diego y Toño, cada quien desde su compu, y se sincroniza directo con `main`, sin pull request. Si el mensaje completo del usuario es una de estas palabras, usa la skill `contexto`:

- `actualizar`, `actualiza`, `subir` o `sube`: modo **subir** (sube `CONTEXTO.md` a `main`).
- `bajar`, `baja` o `pull`: modo **bajar** (trae `CONTEXTO.md` de `main`). Aquí `pull` es solo del contexto, no del repo entero.

Si la palabra viene dentro de otra petición ("actualiza el dashboard", "haz pull de todo"), no aplica: es una tarea normal.

## Proponer cosas para el contexto

Cuando en la sesión pase algo que el otro colaborador debería saber, propón agregarlo a `CONTEXTO.md`. Por ejemplo:

- Una decisión: de diseño, de hardware o de configuración (pines, puertos, tópicos, umbrales).
- Un cambio en quién hace qué o en el estado de una tarea.
- Un acuerdo o convención nueva.
- Un problema que se encontró o se resolvió.

Cómo hacerlo:

- Proponlo en un momento natural, como al terminar una tarea, no a media tarea. Junta varias cosas en una sola propuesta.
- Muestra el texto exacto que agregarías y en qué sección va.
- Pide el OK antes de escribir en el archivo.
- Escribe solo en el `CONTEXTO.md` local. Para subirlo, el usuario escribe `actualizar`; no lo subas por tu cuenta.
- No propongas cosas triviales ni cosas que ya estén en el archivo. Si algo nuevo contradice lo que ya dice el archivo, menciónalo en la propuesta.
- Nada del proyecto es secreto (decisión 17 del contexto), pero no se escriben contraseñas, tokens ni API keys.
