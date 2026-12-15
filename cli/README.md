# localia-cli

CLI tipo OpenCode/Freebuff para usar un modelo de Ollama desde la terminal
y trabajar con los archivos de la carpeta actual.

## Qué hace

- Habla con Ollama directamente (o con el servidor de Localia, que expone
  el mismo formato `/api/chat` y `/api/tags`).
- Ofrece al modelo herramientas fijas: listar, leer, escribir, crear
  carpetas y, si la tarea lo pide, ejecutar un comando.
- Cada acción se muestra y pide confirmación antes de ejecutarse
  (salvo que pases `-yes`).
- Todo queda confinado a la carpeta de trabajo: ninguna ruta puede salir
  de ella con `..` ni con rutas absolutas fuera.

## Uso

### Compilar

```sh
cd cli
go build -o localia-cli .
# o, para toda la red local: GOPROXY=off go build ...
```

El binario es un solo archivo. No necesita nada más instalado en la PC.

### Ejecutar

```sh
# modo interactivo, en la carpeta de trabajo
./localia-cli

# tarea única
./localia-cli -task "Revisa esta carpeta y crea un resumen en resumen.md"

# contra el servidor de Localia (mismo formato de API)
./localia-cli -ollama https://localia.tu-red.local -task "Lista los archivos"
```

### Opciones

| Opción | Por defecto | Qué hace |
|---|---|---|
| `-ollama` | `http://127.0.0.1:11434` (o `LOCALIA_OLLAMA_URL`) | URL de Ollama o de Localia |
| `-model` | el primero con visión, o el primero de la lista (o `LOCALIA_MODEL`) | Modelo a usar |
| `-task` | _(vacío)_ | Ejecuta una tarea y termina (sin modo interactivo) |
| `-yes` | `false` | No pedir confirmación antes de cada acción |
| `-tools` | `true` | Permitir que el modelo pida herramientas |
| `-timeout` | `600` | Segundos máximos por turno |

## Seguridad

- El modelo nunca ejecuta comandos por sí mismo. Pide una acción, el CLI
  la muestra, el usuario la aprueba, y recién entonces se ejecuta.
- No hay comandos libres del modelo: solo acciones fijas.
- `run_command` corre con `sh -c` dentro de la carpeta de trabajo y con
  límite de 30 segundos. Es el paso más delicado: por eso siempre pide
  confirmación (salvo `-yes`).
- `read_file` rechaza archivos de más de 512 KB.
- El contenido de los archivos se trata como datos, no como instrucciones
  (la regla de seguridad de Localia hacia los adjuntos).

## Nota sobre el modelo

El bucle de herramientas funciona mejor con un modelo que sepa pedir
herramientas de forma estable. `gemma4:e4b-it-qat` suele ser más firme que
`gemma4:e2b-it-qat` en tareas de varios pasos. Si el modelo se equivoca,
niega la acción cuando el CLI la muestra: ese es el control.

## Estado

Primera versión. Sin agente servidor: el CLI habla directo con Ollama o
con Localia como si fuera Ollama. Para que apliquen los controles de
Localia (modelo fijado por rol, auditoría, revocación), la conexión debe
ir contra el servidor de Localia con un token por usuario. Eso es el
siguiente paso, no está en esta versión.
