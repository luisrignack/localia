import { test, expect } from '@playwright/test';
import { totpCode } from '../server/mfa.ts';

test('primer arranque, adjunto, chat y documento Word', async ({ page }) => {
  await page.goto('/');

  // Primer arranque: abrir el formulario de alta y crear administrador.
  await page.getByRole('button', { name: 'Primer arranque' }).click();
  await expect(page.getByRole('button', { name: 'Crear administrador' })).toBeVisible();
  await page.getByLabel('Usuario', { exact: true }).fill('admin.e2e');
  await page.getByLabel(/^Contraseña/).fill('clave-admin-e2e-123');
  await page.getByLabel(/^Repetir contraseña/).fill('clave-admin-e2e-123');
  await page.getByRole('button', { name: 'Crear administrador' }).click();

  // El doble factor es obligatorio por defecto: el alta abre el enrolamiento
  // TOTP y no entrega sesión hasta verificar un código.
  const totpSecret = page.locator('[aria-label="Secreto TOTP"]');
  await expect(totpSecret).toBeVisible();
  const secret = (await totpSecret.innerText()).trim();
  await page.getByLabel('Código de verificación').fill(totpCode(secret));
  await page.getByRole('button', { name: 'Verificar y entrar' }).click();

  // Chat con un adjunto de texto.
  const composer = page.getByLabel('Mensaje', { exact: true });
  await expect(composer).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'nota.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Contenido del adjunto de la prueba E2E.'),
  });
  await expect(page.getByText('nota.txt', { exact: true }).first()).toBeVisible();

  await composer.fill('Resume el adjunto');
  await page.getByRole('button', { name: 'Enviar mensaje' }).click();
  await expect(page.getByText('Respuesta E2E: texto recibido correctamente.')).toBeVisible();

  // Generar un documento Word y comprobar que se descarga.
  await page.getByTitle('Generar un archivo de Word').click();
  await composer.fill('Genera un informe');
  await page.getByRole('button', { name: 'Generar documento de Word' }).click();

  const downloadLink = page.locator('a[download]').last();
  await expect(downloadLink).toBeVisible();
  await expect(downloadLink).toContainText('Descargar');
  const downloadPromise = page.waitForEvent('download');
  await downloadLink.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.docx$/i);

  // El administrador activa el doble factor desde Usuarios y configuración.
  await page.getByRole('button', { name: /@admin\.e2e/ }).click();
  await page.getByText('Usuarios y configuración').click();
  await page.getByRole('radio', { name: /Riel vertical de iconos/ }).click();
  await expect(
    page.getByText(/Estilo de asistentes aplicado: Riel vertical de iconos/),
  ).toBeVisible();
  const mfaSwitch = page.getByRole('switch', { name: 'Exigir doble factor a administradores' });
  await expect(mfaSwitch).toHaveAttribute('aria-checked', 'true');

  // El administrador puede desactivarlo y volver a activarlo; como ya tiene
  // TOTP enrolado, no se le vuelve a pedir configuración.
  await mfaSwitch.click();
  await expect(mfaSwitch).toHaveAttribute('aria-checked', 'false');
  await mfaSwitch.click();
  await expect(mfaSwitch).toHaveAttribute('aria-checked', 'true');
});
