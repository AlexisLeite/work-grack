import {migrate,scoped} from './projects.js';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

export function openDb(path) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  // Bases creadas antes del modo oscuro.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('workspace') WHERE name = 'theme'").get()) {
    db.exec("ALTER TABLE workspace ADD COLUMN theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('system', 'light', 'dark'))");
  }
  // Bases creadas antes del orden manual: se conserva el orden previo (más nuevas primero).
  if (!db.prepare("SELECT 1 FROM pragma_table_info('task') WHERE name = 'position'").get()) {
    db.exec('ALTER TABLE task ADD COLUMN position REAL NOT NULL DEFAULT 0; UPDATE task SET position = -id;');
  }

  migrate(db);
  const TASK = `
    SELECT t.id, t.title, t.body_md AS body, s.code AS status, t.project_id AS projectId,
           t.color_id AS colorId, t.urgent, (SELECT username FROM person WHERE id=t.assigned_to) AS assignee, t.position, t.created_at AS createdAt, t.updated_at AS updatedAt,
           (SELECT coalesce(round(sum(julianday(e.ended_at) - julianday(e.started_at)) * 86400000), 0)
              FROM time_entry e WHERE e.task_id = t.id AND e.ended_at IS NOT NULL) AS trackedMs,
           (SELECT e.started_at FROM time_entry e WHERE e.task_id = t.id AND e.ended_at IS NULL) AS timerStartedAt
    FROM task t JOIN status s ON s.id = t.status_id`;

  const q = {
    statuses: db.prepare('SELECT code, label FROM status ORDER BY position'),
    colors: db.prepare('SELECT id, name, hex FROM color ORDER BY id'),
    projects: db.prepare('SELECT id, name FROM project ORDER BY name'),
    active: db.prepare('SELECT active_project_id AS id FROM workspace WHERE id = 1'),
    setActive: db.prepare('UPDATE workspace SET active_project_id = ? WHERE id = 1'),
    theme: db.prepare('SELECT theme FROM workspace WHERE id = 1'),
    setTheme: db.prepare('UPDATE workspace SET theme = ? WHERE id = 1'),
    addProject: db.prepare('INSERT INTO project (name) VALUES (?)'),
    renameProject: db.prepare('UPDATE project SET name = ? WHERE id = ?'),
    removeProject: db.prepare('DELETE FROM project WHERE id = ?'),
    tasks: db.prepare(`${TASK} ORDER BY t.created_at DESC, t.id DESC`),
    task: db.prepare(`${TASK} WHERE t.id = ?`),
    // Color inicial: el menos usado entre las tareas sin completar, para que las tarjetas varíen.
    nextColor: db.prepare(`
      SELECT c.id FROM color c
      LEFT JOIN task t ON t.color_id = c.id AND t.status_id <> (SELECT id FROM status WHERE code = 'done')
      GROUP BY c.id ORDER BY count(t.id), c.id LIMIT 1`),
    // Las tareas nuevas, o que vuelven a estar en progreso, van al final del tablero.
    last: db.prepare('SELECT coalesce(max(position), 0) + 1 AS position FROM task'),
    insert: db.prepare(`INSERT INTO task (title, body_md, project_id, status_id, color_id, urgent, position)
      VALUES (?, ?, ?, (SELECT id FROM status WHERE code = ?), ?, ?, (SELECT coalesce(max(position), 0) + 1 FROM task))`),
    update: db.prepare(`UPDATE task SET title = ?, body_md = ?, project_id = ?,
      status_id = (SELECT id FROM status WHERE code = ?), urgent = ?, position = ?,
      assigned_to = CASE WHEN ? THEN ? ELSE assigned_to END,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`),
    remove: db.prepare('DELETE FROM task WHERE id = ?'),
    stopTimer: db.prepare(`UPDATE time_entry SET ended_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE ended_at IS NULL AND task_id = ?`),
    startTimer: db.prepare(`INSERT INTO time_entry (task_id)
      SELECT ? WHERE NOT EXISTS (SELECT 1 FROM time_entry WHERE task_id = ? AND ended_at IS NULL)`),
    unlink: db.prepare('DELETE FROM task_attachment WHERE task_id = ?'),
    link: db.prepare(`INSERT OR IGNORE INTO task_attachment (task_id, attachment_id)
      SELECT ?, id FROM attachment WHERE id = ?`),
    addAttachment: db.prepare('INSERT INTO attachment (file_name, mime_type, data, person) VALUES (?, ?, ?, ?)'),
    attachment: db.prepare('SELECT mime_type AS mimeType, data FROM attachment WHERE id = ?'),
    // Imágenes sin tarea. El margen de un día protege las de un borrador todavía sin guardar.
    purge: db.prepare(`DELETE FROM attachment
      WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 day')
        AND NOT EXISTS (SELECT 1 FROM task_attachment ta WHERE ta.attachment_id = attachment.id)`),
  };

  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };

  const syncAttachments = (taskId, body) => {
    q.unlink.run(taskId);
    for (const [, id] of body.matchAll(/\/api\/attachments\/(\d{1,15})/g)) q.link.run(taskId, Number(id));
  };

  q.purge.run();

  const base = {
    state: () => ({
      statuses: q.statuses.all(),
      colors: q.colors.all(),
      projects: q.projects.all(),
      activeProjectId: q.active.get().id,
      theme: q.theme.get().theme,
      tasks: q.tasks.all(),
    }),
    // Una tarea nueva entra directo en progreso.
    createTask: ({ title, body = '', projectId, status = 'in_progress', urgent = false }) => tx(() => {
      const { lastInsertRowid } = q.insert.run(title, body, projectId, status, q.nextColor.get().id, Number(urgent));
      syncAttachments(lastInsertRowid, body);
      return q.task.get(lastInsertRowid);
    }),
    updateTask: (id, patch) => tx(() => {
      const current = q.task.get(id);
      if (!current) return undefined;
      const next = { ...current, ...patch };
      if (patch.position === undefined && patch.status === 'in_progress' && current.status !== 'in_progress') {
        next.position = q.last.get().position;
      }
      q.update.run(next.title, next.body, next.projectId, next.status, Number(next.urgent), next.position,
        Number(patch.assignedTo !== undefined), patch.assignedTo ?? null, id);
      // Una tarea que sale de "en progreso" deja de cronometrarse.
      if (next.status !== 'in_progress') q.stopTimer.run(id);
      if (patch.body !== undefined) syncAttachments(id, next.body);
      return q.task.get(id);
    }),
    // Cada tarea tiene su propio cronómetro; pueden correr varios a la vez. Devuelve las tareas que cambiaron.
    setTimer: (id, running) => tx(() => {
      if (!q.task.get(id)) return undefined;
      if (running) q.startTimer.run(id, id);
      else q.stopTimer.run(id);
      return [q.task.get(id)];
    }),
    deleteTask: (id) => tx(() => {
      q.remove.run(id);
      q.purge.run();
    }),
    createProject: (name) => ({ id: Number(q.addProject.run(name).lastInsertRowid), name }),
    renameProject: (id, name) => q.renameProject.run(name, id).changes > 0,
    deleteProject: (id) => q.removeProject.run(id),
    setActiveProject: (id) => q.setActive.run(id),
    theme: () => q.theme.get().theme,
    setTheme: (theme) => q.setTheme.run(theme),
    addAttachment: (name, mime, data, user) => Number(q.addAttachment.run(name, mime, data, user).lastInsertRowid),
    attachment: (id) => q.attachment.get(id),
    close: () => db.close(),
  };
  return {forUser:user=>scoped(db,base,user),close:base.close};
}
