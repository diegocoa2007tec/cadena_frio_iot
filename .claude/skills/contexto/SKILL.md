---
name: contexto
description: Sincroniza CONTEXTO.md, el archivo de contexto compartido entre Diego y Toño, directo con main en GitHub (sin pull request). Úsala cuando el mensaje del usuario sea solo "actualizar", "actualiza", "subir" o "sube" (modo subir) o solo "bajar", "baja" o "pull" (modo bajar), o cuando pidan sincronizar el contexto. Antes de dejar cambios en main o en local, concilia las contradicciones preguntándole al usuario.
argument-hint: subir | bajar
---

# Sincronizar CONTEXTO.md

Modo pedido: `$ARGUMENTS` (si viene vacío, sale de la palabra del usuario).
- **subir**: "actualizar", "actualiza", "subir", "sube".
- **bajar**: "bajar", "baja", "pull". Aquí "pull" es **solo del contexto**, no del repo entero.

## Reglas

- Solo se toca `CONTEXTO.md`. Nunca hacer commit, push, stash, reset ni checkout de otros archivos, nunca `git pull` del repo entero y nunca cambiar de rama.
- Se sube directo a `main` en `origin`, sin PR. Nunca usar `--force`.
- Todo lo que no se pueda decidir sin el usuario se pregunta con **AskUserQuestion**. No elegir en silencio entre dos versiones que se contradicen.
- Por decisión del equipo, nada del proyecto es secreto: el `TOPIC_PREFIX`, las IPs, las MACs y los links sí pueden ir. Lo único que no se sube son contraseñas, tokens y API keys; si aparece una, avisar y preguntar antes de seguir.
- El shell no guarda variables entre comandos: cada bloque vuelve a calcular `D`.

## Paso 1: traer las tres versiones

```bash
cd "$(git rev-parse --show-toplevel)" && git fetch origin main
D="$(git rev-parse --git-dir)/contexto-sync"; mkdir -p "$D"
BASE=$(git rev-parse -q --verify refs/contexto/base || git merge-base HEAD origin/main)
git rev-parse origin/main > "$D/remoto.sha"
git show "$BASE:CONTEXTO.md"      > "$D/base.md"   2>/dev/null || : > "$D/base.md"
git show origin/main:CONTEXTO.md  > "$D/remoto.md" 2>/dev/null || : > "$D/remoto.md"
if [ -f CONTEXTO.md ]; then cp CONTEXTO.md "$D/local.md"; else cp "$D/base.md" "$D/local.md"; fi
git log --format='%h  %an  %ar  %s' "$BASE"..origin/main -- CONTEXTO.md
```

- **base** es la última versión que este clon sincronizó (`refs/contexto/base`, una ref local que no se sube).
- **local** es el archivo como está ahorita en disco.
- **remoto** es lo que hay en `origin/main`.
- El `git log` dice quién cambió el remoto desde la última sincronización. Usa ese nombre en las preguntas en lugar de decir "remoto".
- Si `CONTEXTO.md` no existe en disco, no se toma como borrado: cuenta como "sin cambios locales".

## Paso 2: ver qué caso es

Compara con `cmp -s`:

| Caso | subir | bajar |
|---|---|---|
| local = remoto | Ya está al día. Paso 5. | Igual. |
| Solo cambió el remoto (local = base) | No hay nada tuyo que subir. Baja lo nuevo: resultado = remoto, paso 5, y resume qué cambió y quién. | Resultado = remoto, paso 5. |
| Solo cambió el local (remoto = base) | Paso 3, solo revisión de coherencia. Luego paso 4. | No hay nada nuevo. No toques nada y recuerda que tus cambios siguen sin subirse ("actualizar"). |
| Cambiaron los dos | Paso 3 completo, luego paso 4. | Paso 3 completo, luego paso 5 con el resultado (que lleva cambios tuyos todavía sin subir: recuérdalo). |

## Paso 3: conciliar

```bash
D="$(git rev-parse --git-dir)/contexto-sync"
git diff --no-index "$D/base.md" "$D/local.md"
git diff --no-index "$D/base.md" "$D/remoto.md"
git merge-file -p -L local -L base -L remoto "$D/local.md" "$D/base.md" "$D/remoto.md" > "$D/propuesta.md"; echo "conflictos textuales: $?"
```

Lee las tres versiones completas. Que `git merge-file` combine sin conflictos no significa que la información cuadre. Busca:

1. **Conflictos textuales**: los marcadores `<<<<<<<` en la propuesta.
2. **Contradicciones aunque git combine limpio**: un lado dice X y el otro dice lo contrario, o dan datos distintos para lo mismo (puertos, hosts, rutas, fechas, nombres de tópicos, quién hace qué, si una tarea está hecha o pendiente).
3. **Duplicados**: la misma idea escrita dos veces con palabras distintas.
4. **Borrado contra edición**: un lado borró algo que el otro editó.
5. **Solo en subir con cambios locales**: lo nuevo que contradice lo que ya estaba en el archivo.

Por cada problema, una pregunta con **AskUserQuestion**:
- Máximo 4 preguntas por llamada. Haz las rondas que hagan falta hasta resolverlo todo.
- La pregunta dice el punto concreto y cita las dos versiones. En `preview` pon el texto de cada opción tal como quedaría.
- Opciones típicas: "Lo mío", "Lo de <autor>", "Combinar" (con tu propuesta de texto combinado) y "Quitar las dos" cuando tenga sentido. El usuario siempre puede escribir su propio texto con "Other".
- Si el código del repo dice cuál versión es la correcta (por ejemplo, el puerto en la config), dilo en la pregunta y pon esa opción primero con "(Recomendado)". No consultes bases de datos para esto.

Lo que se combina sin problema (cada quien agregó cosas distintas) se combina sin preguntar y se menciona en el resumen final.

Escribe el resultado en `$D/final.md`, sin marcadores de conflicto (comprueba con `grep -nE '^(<<<<<<<|=======|>>>>>>>)'`). Si hubo preguntas, haz una última AskUserQuestion: "¿Así queda?", con el diff contra el remoto en `preview`.

## Paso 4: subir (sin tocar tu rama ni tus otros archivos)

Primero deja el resultado en local y mueve la base (así, si el push falla, no se vuelve a preguntar lo mismo):

```bash
D="$(git rev-parse --git-dir)/contexto-sync"
cp "$D/final.md" CONTEXTO.md && git update-ref refs/contexto/base "$(cat "$D/remoto.sha")"
```

Luego haz el commit en un worktree temporal sobre `origin/main`, para que solo viaje este archivo:

```bash
D="$(git rev-parse --git-dir)/contexto-sync"; W="$(mktemp -d)/contexto"
git worktree add -q --detach "$W" origin/main \
  && cp "$D/final.md" "$W/CONTEXTO.md" \
  && git -C "$W" add CONTEXTO.md \
  && git -C "$W" commit -q -m "contexto: <resumen corto de lo que cambió>" \
  && git -C "$W" push origin HEAD:main; echo "push: $?"
git worktree remove --force "$W"; git fetch -q origin main
```

- Usa la línea de atribución del commit que te indique tu entorno, si te indica una.
- Si el push se rechaza porque alguien subió algo mientras tanto, vuelve al paso 1. La base ya apunta a lo que conciliaste, así que solo aparece lo nuevo.
- Si se rechaza por otra razón (permisos, protección de rama), para y explica el error. No intentes saltártelo.

Cuando el push sale bien, sigue con el paso 5 usando resultado = `origin/main:CONTEXTO.md`.

## Paso 5: dejar el local en orden

```bash
D="$(git rev-parse --git-dir)/contexto-sync"
cp "$D/final.md" CONTEXTO.md   # o el resultado que toque según el paso 2
git update-ref refs/contexto/base "$(git rev-parse origin/main)"
```

Si el `CONTEXTO.md` local quedó **igual** al de `origin/main`, evita que estorbe en el siguiente `git pull` normal:
- Si `git merge-base --is-ancestor HEAD origin/main` (tu rama no tiene commits propios): `git checkout origin/main -- CONTEXTO.md`. Así el pull normal hace fast-forward sin quejarse.
- Si tu rama tiene commits que no están en `origin/main` y el archivo es distinto al de `HEAD`: `git commit -m "contexto: sincronizado con origin/main" -- CONTEXTO.md`. Ese commit lleva solo este archivo, no se sube, y el pull normal lo combina (o lo descarta si usas rebase) sin conflicto.

Si quedó **distinto** al remoto (en bajar, con cambios tuyos todavía sin subir), déjalo sin commit y recuerda que para subirlo hay que escribir "actualizar".

## Paso 6: cerrar

- Vuelve a leer `CONTEXTO.md` completo, para que el resto de la sesión use la versión nueva.
- Resume en pocas líneas qué subió o bajó, quién había cambiado qué, cómo se resolvió cada pregunta, el hash del commit si hubo push, y cómo quedó `git status` del archivo.
