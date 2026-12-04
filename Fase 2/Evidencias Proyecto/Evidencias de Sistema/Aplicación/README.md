# SmartOBD

Aplicación Android para gestionar clientes, vehículos y casos de diagnóstico en talleres automotrices. Integra lecturas OBD-II, gráficos y un asistente para el mecánico.

## Requisitos

- Node.js 22.11 o superior.
- JDK 17.
- Android Studio con Android SDK 36 y el entorno Android configurado.
- Un celular Android con depuración USB habilitada o un emulador.

## Instalación

Abre una terminal en la carpeta del proyecto y ejecuta:

```cmd
npm ci
```

Este comando instala las dependencias y crea la carpeta `node_modules`.

## Configuración del backend

Esta copia incluye valores de ejemplo. Antes de ejecutar, configura la URL de tu proyecto Supabase y su clave publicable en `src/servicios/clienteSupabase.ts`.

En ese proyecto, aplica las migraciones y despliega las Edge Functions de la carpeta `supabase`. Las claves de GetAPI, Claude y Groq se configuran como secretos del backend.

## Ejecutar la aplicación

Conecta el celular por USB o inicia el emulador. Desde la carpeta del proyecto, inicia Metro:

```cmd
npm start
```

Deja esa terminal abierta y, en otra terminal ubicada en la misma carpeta, ejecuta:

```cmd
npm run android
```

## Generar la APK

Desde la carpeta del proyecto, ejecuta en Windows:

```powershell
cd android
.\gradlew.bat assembleRelease
```

La APK se genera en `android/app/build/outputs/apk/release/app-release.apk`.

La firma de desarrollo se genera en el equipo que compila. Si una APK anterior utiliza otra firma, será necesario desinstalarla antes de instalar esta.

## Uso del escáner

Las lecturas OBD requieren un celular físico, un adaptador Bluetooth BLE compatible con ELM327 y un vehículo compatible. La aplicación solicita los permisos necesarios para Bluetooth y, al usar consultas de voz, para el micrófono.

El inicio de sesión y los servicios externos requieren conexión a internet.
