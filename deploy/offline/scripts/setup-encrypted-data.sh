#!/usr/bin/env bash
set -euo pipefail

# Crea un volumen LUKS2 cifrado en el host para los datos de IA Local y lo
# monta en /var/lib/localia/data. Requiere cryptsetup y util-linux.
#
#   sudo ./deploy/offline/scripts/setup-encrypted-data.sh
#
# Después:
#   1. Añade las líneas que imprime el script a /etc/crypttab y /etc/fstab
#      (o descomenta el montaje en cada arranque).
#   2. Añade LOCALIA_DATA_DIR=/var/lib/localia/data al .env del paquete antes
#      de instalar/arrancar Docker (docker-compose.yml monta ese directorio).
#   3. Guarda la frase de paso fuera de la VM. Si se pierde, los datos no se
#      pueden recuperar.

die() { echo "ERROR: $*" >&2; exit 1; }

[[ "$(id -u)" -eq 0 ]] || die "ejecuta el script con sudo"
command -v cryptsetup >/dev/null || die "falta cryptsetup. Instálalo desde el mirror interno de paquetes de la VM"
command -v mkfs.ext4 >/dev/null || die "falta mkfs.ext4 (paquete e2fsprogs)"
command -v mount >/dev/null || die "falta mount"

VOLUME_FILE="${VOLUME_FILE:-/var/lib/localia-data.img}"
VOLUME_SIZE_GB="${VOLUME_SIZE_GB:-50}"
VOLUME_MAPPER="${VOLUME_MAPPER:-localia-data}"
MOUNT_DIR="${MOUNT_DIR:-/var/lib/localia/data}"

[[ "$VOLUME_SIZE_GB" =~ ^[0-9]+$ ]] && (( VOLUME_SIZE_GB >= 1 )) || die "VOLUME_SIZE_GB debe ser un entero positivo"
[[ "$VOLUME_FILE" = /* ]] || die "VOLUME_FILE debe ser una ruta absoluta"
[[ "$MOUNT_DIR" = /* ]] || die "MOUNT_DIR debe ser una ruta absoluta"

if [[ -e "$VOLUME_FILE" ]]; then
  die "$VOLUME_FILE ya existe. Si ya está configurado, abre y monta con cryptsetup; este script solo inicializa un volumen nuevo"
fi

mkdir -p "$(dirname "$VOLUME_FILE")" "$MOUNT_DIR"
umask 077
# Archivo disperso: ocupa espacio real solo según se escriban datos.
truncate -s "${VOLUME_SIZE_GB}G" "$VOLUME_FILE"
chmod 600 "$VOLUME_FILE"

echo "==> Formateando LUKS2 $VOLUME_FILE (${VOLUME_SIZE_GB} GB)"
echo "    Elige una frase de paso fuerte. Se pedirá dos veces."
cryptsetup luksFormat --type luks2 --cipher aes-xts-plain64 --key-size 512 --hash sha256 "$VOLUME_FILE"

echo "==> Abriendo y creando ext4"
cryptsetup open "$VOLUME_FILE" "$VOLUME_MAPPER"
mkfs.ext4 -q -L localia-data "/dev/mapper/$VOLUME_MAPPER"
mount "/dev/mapper/$VOLUME_MAPPER" "$MOUNT_DIR"
chown 1000:1000 "$MOUNT_DIR"
chmod 700 "$MOUNT_DIR"

LUKS_UUID="$(cryptsetup luksUUID "$VOLUME_FILE")"
cat <<EOF

Volumen cifrado listo y montado en $MOUNT_DIR.

1) Añade a /etc/crypttab:
   $VOLUME_MAPPER UUID=$LUKS_UUID none luks

2) Añade a /etc/fstab:
   /dev/mapper/$VOLUME_MAPPER $MOUNT_DIR ext4 defaults 0 2

3) En el .env del paquete (junto a docker-compose.yml) añade:
   LOCALIA_DATA_DIR=$MOUNT_DIR

4) Haz copia del archivo $VOLUME_FILE y de la frase de paso fuera de la VM.
   Las copias de seguridad deben seguir cifradas: usa server/backup.ts con
   BACKUP_KEY_FILE (nunca guardes la clave junto a la copia).
EOF
