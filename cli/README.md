# localia-cli

CLI tipo OpenCode/Freebuff para usar un modelo de Ollama desde la terminal
y trabajar con los archivos de la carpeta actual.

## Qué hace

- Habla directamente con Ollama (o con otro servidor que exponga la misma
  API `/api/chat` y `/api/tags`). No usa la API propia de Localia.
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

# contra otro Ollama de la red local
./localia-cli -ollama http://192.168.1.50:11434 -task "Lista los archivos"
```

### Opciones

| Opción | Por defecto | Qué hace |
|---|---|---|
| `-ollama` | `http://127.0.0.1:11434` (o `LOCALIA_OLLAMA_URL`) | URL de un servidor compatible con Ollama |
| `-model` | el primero con visión, o el primero de la lista (o `LOCALIA_MODEL`) | Modelo a usar |
| `-task` | _(vacío)_ | Ejecuta una tarea y termina (sin modo interactivo) |
| `-yes` | `false` | No pedir confirmación antes de cada acción |
| `-tools` | `true` | Permitir que el modelo pida herramientas |
| `-timeout` | `600` | Segundos máximos por turno |

## Seguridad

- El modelo nunca ejecuta comandos por sí mismo. Pide una acción, el CLI
  la muestra, el usuario la aprueba, y recién entonces se ejecuta.
- No hay comandos libres del modelo: solo acciones fijas.
- `read_file` y `write_file` resuelven los enlaces simbólicos y rechazan
  cualquier ruta que, aun estando dentro de la carpeta, apunte fuera de ella;
  además abren el archivo sin seguir enlaces en el último componente.
- `run_command` **no está confinado**: ejecuta `sh -c` con la carpeta de
  trabajo como directorio inicial, pero el comando puede leer o modificar
  archivos fuera de ella. Es la herramienta más poderosa y por eso siempre
  pide confirmación explícita; `-yes` elimina esa barrera. Si necesitas
  aislamiento real, ejecuta el CLI dentro de un contenedor, `bubblewrap` o
  `nsjail` con la carpeta montada como único volumen.
- `read_file` rechaza archivos de más de 512 KB.
- El contenido de los archivos se trata como datos, no como instrucciones
  (la regla de seguridad de Localia hacia los adjuntos).

## Nota sobre el modelo

El bucle de herramientas funciona mejor con un modelo que sepa pedir
herramientas de forma estable. `gemma4:e4b-it-qat` suele ser más firme que
`gemma4:e2b-it-qat` en tareas de varios pasos. Si el modelo se equivoca,
niega la acción cuando el CLI la muestra: ese es el control.

## Estado

Primera versión. Sin agente servidor: el CLI habla directo con Ollama.
El servidor de Localia no expone `/api/chat` ni `/api/tags`, así que no se
puede apuntar `-ollama` a Localia. Para que apliquen sus controles (modelo
fijado por rol, auditoría, revocación) haría falta una API compatible con
token por usuario; eso es el siguiente paso, no está en esta versión.
