# Tareas

Gestor de tareas personal. La cuenta alexis autoriza el acceso web y las integraciones MCP.

## Usarla

Necesitás Node.js 22.13 o superior. La interfaz ya viene compilada, instalá las dependencias del servidor con npm ci.

    npm ci
    umask 077
    openssl rand -hex 32 > activation.key
    ACTIVATION_FILE="$PWD/activation.key" npm start

En la primera instalación abrí http://127.0.0.1:4173/#activar=CLAVE reemplazando CLAVE por el contenido de activation.key. La clave deja de servir al registrar la contraseña. Para publicar detrás de un proxy definí APP_ORIGIN con el origen HTTPS sin barra final y reenviá Host como localhost:PUERTO. Para usar otro puerto, definí la variable `PORT`.

## Actualizar a una versión nueva

Cerrá la app y copiá tu carpeta `data` adentro de la versión nueva.

## Datos

Todo, imágenes incluidas, queda en `data/tareas.db` (SQLite). Para respaldar, cerrá la app y copiá la carpeta `data`.
La variable `DB_PATH` permite usar otro archivo. El esquema comentado está en `server/schema.sql`.

## Modificarla

    npm install
    npm start        # API, en una terminal
    npm run dev      # interfaz con recarga automática, en otra
    npm run build    # recompila dist/

- `server/`: API HTTP y SQLite, OAuth y MCP
- `src/`: interfaz en React; el editor ProseMirror está en `src/Editor.jsx`

## MCP

Configurá un servidor Streamable HTTP en `https://work.stuff.uy/mcp` con OAuth y registro dinámico de clientes. El navegador muestra el nombre declarado por el cliente y el origen de retorno. Verificá ese destino antes de autorizar. El nombre por sí solo no identifica al cliente.

El permiso read es obligatorio. write permite editar tareas, timers controla la medición y delete permite borrar tareas con su historial. El acceso dura una sesión, 30 días o hasta revocarlo desde el botón Integraciones MCP. Los tokens de acceso se renuevan cada hora con rotación del token de renovación.

Para probar con una base descartable ejecutá `npx playwright install chromium` y `node tests/mcp.mjs` después de compilar. El puerto 14189 debe estar libre.

## Proyectos y cuentas

La pestaña Usuarios está disponible para cuentas con rol owner. Solo alexis puede asignar roles y generar, reemplazar o revocar enlaces de registro. Las cuentas nuevas tienen rol user. Al respaldar la base, conservá también el archivo privado contiguo con sufijo .registration-key para volver a copiar los enlaces vigentes. Los enlaces anteriores sin URL recuperable se identifican por los últimos ocho caracteres del hash. Cada enlace es de un solo uso y vence en 24 horas. Crear una cuenta no da acceso a ningún proyecto. El propietario invita por nombre de usuario y la persona acepta o rechaza desde Proyectos. El selector de la cabecera se aplica a Trabajo y Lista de tareas.

## Pruebas

Ejecutá `npm ci`, `npx playwright install chromium` y `npm test`. Para usar un Chromium existente definí `CHROME` con la ruta al ejecutable. La suite compila en un directorio separado, utiliza bases temporales y verifica al menos un 85 % de cobertura global de líneas de src y server. El informe queda en `coverage/index.html`.
