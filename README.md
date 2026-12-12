<div align="center">
  <img src="apps/extension/assets/icon.png" alt="Icono de WhatsApp Audio Transcriber" width="112" />
  <h1>WhatsApp Audio Transcriber</h1>
  <p>Transcribe mensajes de voz de WhatsApp Web sin salir de la conversación.</p>

  <p>
    <a href="https://chromewebstore.google.com/detail/transcri%C3%A7%C3%A3o-de-%C3%A1udios-do/dnfdcckllipjhijlddogocihdabnbblp"><img src="https://img.shields.io/badge/Chrome%20Web%20Store-instalar-4285f4.svg" alt="Instalar desde Chrome Web Store" /></a>
    <a href="https://github.com/gabrielMalonso/whatsapp-audio-transcriber/actions/workflows/ci.yml"><img src="https://github.com/gabrielMalonso/whatsapp-audio-transcriber/actions/workflows/ci.yml/badge.svg" alt="Integración continua" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/licencia-MIT-2f6f65.svg" alt="Licencia MIT" /></a>
    <a href="https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3"><img src="https://img.shields.io/badge/Chrome-Manifest%20V3-caa66b.svg" alt="Manifest V3 de Chrome" /></a>
    <a href="https://groq.com/"><img src="https://img.shields.io/badge/Groq-Whisper%20%2B%20GPT--OSS-f2ede3.svg" alt="Groq" /></a>
  </p>

  <p>
    <a href="#instalación">Instalación</a> ·
    <a href="#cómo-funciona">Cómo funciona</a> ·
    <a href="PRIVACY.md">Privacidad</a> ·
    <a href="#desarrollo">Desarrollo</a> ·
    <a href="CONTRIBUTING.md">Colaborar</a>
  </p>
</div>

## Cómo funciona

La extensión añade un botón **Transcribir** a los mensajes de voz de WhatsApp Web. El audio seleccionado se envía a Groq para transcribirlo con Whisper y el texto aparece en la conversación.

- Transcribe sin reproducir el audio en voz alta.
- Elige un tono coloquial, natural o formal y ajusta el formato del texto.
- Vuelve a abrir transcripciones guardadas en una caché local.
- Pasa el cursor sobre un chat para archivarlo o marcarlo como leído/no leído desde la barra lateral. Estos accesos rápidos funcionan sin una clave de API de Groq.

Compatible con Chrome, Firefox y Zen Browser. Necesitas tu propia clave de API de Groq; el uso de la API está sujeto a los límites y precios de Groq. Los cambios en WhatsApp Web podrían requerir una actualización de la extensión.

## Instalación

### Chrome

1. Instálala desde [Chrome Web Store](https://chromewebstore.google.com/detail/transcri%C3%A7%C3%A3o-de-%C3%A1udios-do/dnfdcckllipjhijlddogocihdabnbblp).
2. Abre la ventana emergente de la extensión, introduce una [clave de API de Groq](https://console.groq.com/keys) y pulsa **Salvar e testar**.
3. Abre o actualiza [WhatsApp Web](https://web.whatsapp.com/) y pulsa **Transcribir** en un mensaje de voz.

Para instalarla manualmente, extrae un paquete de [Releases](https://github.com/gabrielMalonso/whatsapp-audio-transcriber/releases), activa el **Modo de desarrollador** en `chrome://extensions` y selecciona su carpeta con **Cargar descomprimida**.

### Firefox y Zen

Después de [preparar el proyecto](#desarrollo), ejecuta `pnpm build:firefox` (Zen utiliza la misma compilación). Abre `about:debugging#/runtime/this-firefox`, elige **Cargar complemento temporal…** y selecciona `apps/extension/.output/firefox-mv3/manifest.json`. Configura la clave de API en la ventana emergente y actualiza WhatsApp Web.

Las instalaciones temporales se eliminan al cerrar el navegador. Para instalarla de forma permanente se necesita un archivo XPI firmado por Mozilla; el proyecto no proporciona uno actualmente.

## Privacidad

El audio y el texto transcrito se envían directamente a Groq para su transcripción y formato. El proyecto no utiliza ningún servidor intermediario. La clave de API, las preferencias y las transcripciones guardadas se almacenan localmente en la extensión; la extensión no guarda el audio. Puedes borrar las transcripciones desde la ventana emergente.

Consulta la [política de privacidad](PRIVACY.md) para obtener información sobre el tratamiento y la conservación de los datos, incluido el uso que hace Groq de ellos.

## Desarrollo

Necesitas **Node.js 22 o posterior** y **pnpm 11**. Para compilar para Firefox o Zen, utiliza Firefox 140 o posterior, o una versión de Zen basada en él.

```bash
git clone https://github.com/juanjesuselektra/whatsapp-audio-transcriber.git
cd whatsapp-audio-transcriber
corepack enable
pnpm install
pnpm build
```

En Chrome, activa el **Modo de desarrollador** en `chrome://extensions` y pulsa **Cargar descomprimida** para seleccionar `apps/extension/.output/chrome-mv3`.

| Comando              | Para qué sirve                                                           |
| -------------------- | ------------------------------------------------------------------------ |
| `pnpm dev`           | Desarrollar para Chrome y recompilar al detectar cambios                 |
| `pnpm dev:firefox`   | Desarrollar para Firefox o Zen                                           |
| `pnpm build:firefox` | Compilar para Firefox o Zen                                              |
| `pnpm check`         | Ejecutar pruebas, comprobaciones de tipos, lint, formato y compilaciones |

Las compilaciones de desarrollo se guardan en `apps/extension/.output/chrome-mv3-dev` y `apps/extension/.output/firefox-mv3-dev`. Cárgalas siguiendo los mismos pasos indicados para cada navegador.

La extensión está en `apps/extension` (WXT + React); los contratos compartidos están en `packages/protocol`. Consulta la [arquitectura](docs/architecture.md) para conocer el flujo de captura y transcripción, y las [notas sobre la barra lateral](docs/sidebar-quick-actions.md) para ver cómo funcionan los accesos rápidos y sus límites de validación.

## Colaborar

Consulta la [guía para colaborar](CONTRIBUTING.md) sobre la configuración y las pautas para enviar cambios. Informa de errores mediante [issues](https://github.com/juanjesuselektra/whatsapp-audio-transcriber/issues) y de vulnerabilidades según la [política de seguridad](SECURITY.md).

## Licencia

[MIT](LICENSE). Proyecto independiente, no afiliado a WhatsApp, Meta ni Groq.
