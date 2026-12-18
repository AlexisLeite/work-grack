import { useMemo, useState } from 'react';
import { Check, Play, Search, Trash2 } from 'lucide-react';

const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const noImages = (md) => md.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
const day = new Intl.DateTimeFormat('es-UY', { day: 'numeric', month: 'short', year: 'numeric' });

export default function List({ data, onUpdate, onDelete, onOpen, onNew }) {
  const { tasks, statuses, projects, colors } = data;
  const [status, setStatus] = useState(null);
  const [project, setProject] = useState('');
  const [query, setQuery] = useState('');
  const [deleting, setDeleting] = useState(null);

  const found = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    return tasks.filter((t) => {
      if (project && t.projectId !== Number(project)) return false;
      const text = fold(`${t.title} ${noImages(t.body)}`);
      return words.every((w) => text.includes(w));
    });
  }, [tasks, project, query]);
  const rows = status ? found.filter((t) => t.status === status) : found;
  const count = (code) => found.filter((t) => !code || t.status === code).length;

  return (
    <main>
      <div className="list-head">
        <h1>Lista de tareas</h1>
        <button className="btn primary" onClick={onNew}>Nueva tarea</button>
      </div>
      <div className="filters">
        <div className="segmented" role="group" aria-label="Filtrar por estado">
          {[{ code: null, label: 'Todas' }, ...statuses].map((s) => (
            <button key={s.label} aria-pressed={status === s.code} onClick={() => setStatus(s.code)}>
              {s.label} <small>{count(s.code)}</small>
            </button>
          ))}
        </div>
        <select aria-label="Filtrar por proyecto" value={project} onChange={(e) => setProject(e.target.value)}>
          <option value="">Todos los proyectos</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <label className="search">
          <Search />
          <input type="search" placeholder="Buscar en títulos y descripciones" aria-label="Buscar tareas" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>

      {rows.length ? (
        <table>
          <thead><tr><th>Tarea</th><th>Proyecto</th><th>Estado</th><th>Creada</th><th><span className="sr">Acciones</span></th></tr></thead>
          <tbody>
            {rows.map((t) => {
              const icon = (Icon, label, run) => (
                <button className="icon" title={label} aria-label={`${label}: ${t.title}`} onClick={run}><Icon /></button>
              );
              return (
                <tr key={t.id} data-status={t.status} onMouseLeave={() => deleting === t.id && setDeleting(null)}>
                  <td className="cell-title">
                    <i style={{ background: colors.find((c) => c.id === t.colorId).hex }} />
                    <button onClick={() => onOpen(t)}>{t.title}</button>
                  </td>
                  <td className="cell-project">{projects.find((p) => p.id === t.projectId)?.name}</td>
                  <td className="cell-status"><span className="status">{statuses.find((s) => s.code === t.status).label}</span></td>
                  <td className="cell-date">{day.format(new Date(t.createdAt))}</td>
                  <td className="cell-actions">
                    {deleting === t.id
                      ? <button className="btn small danger" autoFocus onBlur={() => setDeleting(null)} onClick={() => onDelete(t)}>Eliminar</button>
                      : <>
                        {t.status !== 'in_progress' && icon(Play, 'Enviar a en progreso', () => onUpdate(t, { status: 'in_progress' }))}
                        {t.status !== 'done' && icon(Check, 'Completar', () => onUpdate(t, { status: 'done' }))}
                        {icon(Trash2, 'Eliminar', () => setDeleting(t.id))}
                      </>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <div className="empty">
          {tasks.length ? <>
            <p>Ninguna tarea coincide con estos filtros.</p>
            <div><button className="btn" onClick={() => { setStatus(null); setProject(''); setQuery(''); }}>Quitar filtros</button></div>
          </> : <p>Todavía no hay tareas. Creá la primera con “Nueva tarea”.</p>}
        </div>
      )}
    </main>
  );
}
