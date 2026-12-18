-- Esquema en 3FN: cada atributo depende de la clave, de toda la clave y de nada más que la clave.
-- Estados, colores y proyectos son entidades propias; tarea <-> adjunto es N:M con tabla puente.
-- No se guardan datos derivables (p. ej. el tamaño de un adjunto es length(data)).

CREATE TABLE IF NOT EXISTS status (
  id       INTEGER PRIMARY KEY,
  code     TEXT    NOT NULL UNIQUE,
  label    TEXT    NOT NULL UNIQUE,
  position INTEGER NOT NULL UNIQUE
) STRICT;

CREATE TABLE IF NOT EXISTS color (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  hex  TEXT NOT NULL UNIQUE
) STRICT;

CREATE TABLE IF NOT EXISTS project (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (length(trim(name)) BETWEEN 1 AND 60)
) STRICT;

-- Una sola fila con las preferencias de la app. Sin proyecto activo (NULL) = todos.
CREATE TABLE IF NOT EXISTS workspace (
  id                INTEGER PRIMARY KEY CHECK (id = 1),
  active_project_id INTEGER REFERENCES project(id) ON DELETE SET NULL,
  theme             TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('system', 'light', 'dark'))
) STRICT;

CREATE TABLE IF NOT EXISTS task (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  title      TEXT    NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  body_md    TEXT    NOT NULL DEFAULT '',
  project_id INTEGER NOT NULL REFERENCES project(id),
  status_id  INTEGER NOT NULL REFERENCES status(id),
  color_id   INTEGER NOT NULL REFERENCES color(id),
  -- Orden manual en la vista de trabajo (de menor a mayor). Se reordena con valores intermedios.
  position   REAL    NOT NULL DEFAULT 0,
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;
CREATE INDEX IF NOT EXISTS task_project_idx ON task(project_id);
CREATE INDEX IF NOT EXISTS task_status_idx  ON task(status_id);
CREATE INDEX IF NOT EXISTS task_color_idx   ON task(color_id);

-- Tramos de dedicación cronometrados. Sin fin = el cronómetro está corriendo; varias tareas pueden correr en paralelo,
-- pero cada una tiene a lo sumo un tramo abierto.
-- El tiempo total de una tarea se deriva sumando sus tramos.
CREATE TABLE IF NOT EXISTS time_entry (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id    INTEGER NOT NULL REFERENCES task(id) ON DELETE CASCADE,
  started_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ended_at   TEXT    CHECK (ended_at IS NULL OR ended_at >= started_at)
) STRICT;
CREATE INDEX IF NOT EXISTS time_entry_task_idx ON time_entry(task_id);
DROP INDEX IF EXISTS time_entry_running_idx;
CREATE UNIQUE INDEX IF NOT EXISTS time_entry_open_idx ON time_entry(task_id) WHERE ended_at IS NULL;

CREATE TABLE IF NOT EXISTS attachment (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  file_name  TEXT NOT NULL,
  mime_type  TEXT NOT NULL,
  data       BLOB NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE IF NOT EXISTS task_attachment (
  task_id       INTEGER NOT NULL REFERENCES task(id)       ON DELETE CASCADE,
  attachment_id INTEGER NOT NULL REFERENCES attachment(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, attachment_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS task_attachment_attachment_idx ON task_attachment(attachment_id);

INSERT OR IGNORE INTO status (id, code, label, position) VALUES
  (1, 'pending',     'Pendiente',   1),
  (2, 'in_progress', 'En progreso', 2),
  (3, 'done',        'Completada',  3);

-- Paleta suave. El upsert actualiza los tonos en bases creadas con la paleta anterior.
INSERT INTO color (id, name, hex) VALUES
  (1,  'Mostaza',   '#E4CB86'),
  (2,  'Laguna',    '#9CCBC5'),
  (3,  'Tomate',    '#E5AD9B'),
  (4,  'Cielo',     '#AFC8E2'),
  (5,  'Lima',      '#CDD29A'),
  (6,  'Orquídea',  '#CFB6D8'),
  (7,  'Mandarina', '#EABF96'),
  (8,  'Índigo',    '#B6BADF'),
  (9,  'Pino',      '#A3C6AF'),
  (10, 'Rosa',      '#E6B7C3')
ON CONFLICT (id) DO UPDATE SET name = excluded.name, hex = excluded.hex;

INSERT INTO project (name) SELECT 'General' WHERE NOT EXISTS (SELECT 1 FROM project);
INSERT OR IGNORE INTO workspace (id, active_project_id) VALUES (1, NULL);
