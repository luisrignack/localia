# Despliegue de IA Local en una VM sin Internet

La guía completa y actualizada vive en
[`deploy/offline/README.md`](deploy/offline/README.md).

Este archivo se mantiene solo como punto de entrada para no duplicar
instrucciones que puedan quedar desactualizadas. En el paquete generado por
`deploy/offline/scripts/prepare-bundle.sh`, esa misma guía se copia como
`LEEME.md`.

Resumen:

- Preparar el paquete en una máquina con Internet con
  `./deploy/offline/scripts/prepare-bundle.sh --domain ... --ip ...`.
- Copiar `deploy/offline/bundle/` a la VM aislada y ejecutar
  `sudo ./install.sh`.
- El doble factor (TOTP) de administradores está activado por defecto; los
  administradores existentes deberán enrolar o verificar su TOTP al entrar.
- El volumen de datos debe estar cifrado en reposo (`ENCRYPTED_VOLUME=1`):
  `localia.db` contiene secretos TOTP, hashes de tokens de API y conversaciones.
- Las copias de seguridad deben hacerse con
  `deploy/offline/scripts/backup-encrypted.sh` y guardar la clave fuera de la VM.

Consulta la guía canónica para requisitos, certificados, LDAP, cifrado LUKS,
copias de seguridad y solución de problemas.
