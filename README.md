# Tareas

Gestor de tareas personal. Corre en tu computadora, sin usuarios ni login.

## Usarla

Necesitás Node.js 22.13 o superior. La interfaz ya viene compilada, no hace falta instalar nada más.

    npm start

Abrí http://localhost:4173. Para usar otro puerto, definí la variable `PORT`.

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

- `server/`: API HTTP y SQLite, sin dependencias externas
- `src/`: interfaz en React; el editor ProseMirror está en `src/Editor.jsx`
