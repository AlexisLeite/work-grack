import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Pencil, Plus, Trash2 } from 'lucide-react';

export default function ProjectSwitcher({ projects, tasks, activeId, onSelect, onCreate, onRename, onDelete }) {
  const root = useRef(null);
  const trigger = useRef(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null); // id del proyecto, o 'new'
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  const edit = (id, value = '') => { setEditing(id); setName(value); setError(''); };
  const close = () => { setOpen(false); edit(null); };

  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => { if (!root.current.contains(e.target)) close(); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const pick = (id) => { close(); onSelect(id); trigger.current.focus(); };

  async function submit(e) {
    e.preventDefault();
    if (!name.trim()) return edit(null);
    try {
      if (editing === 'new') pick((await onCreate(name.trim())).id);
      else { await onRename(editing, name.trim()); edit(null); }
    } catch (err) { setError(err.message); }
  }

  const form = (
    <form className="project-form" onSubmit={submit}>
      <input autoFocus maxLength={60} placeholder="Nombre del proyecto" aria-label="Nombre del proyecto" value={name}
        onChange={(e) => { setName(e.target.value); setError(''); }} />
      <button className="btn small">{editing === 'new' ? 'Crear' : 'Guardar'}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );

  const doing = (id) => tasks.filter((t) => t.status === 'in_progress' && (id === null || t.projectId === id)).length;
  const option = (id, label) => (
    <button className="project-option" aria-current={activeId === id} onClick={() => pick(id)}>
      <Check /><span>{label}</span><small title="En progreso">{doing(id)}</small>
    </button>
  );

  return (
    <div className="switcher" ref={root} onKeyDown={(e) => {
      if (e.key !== 'Escape' || !open) return;
      if (editing !== null) edit(null);
      else { close(); trigger.current.focus(); }
    }}>
      <h1>
        <button ref={trigger} aria-expanded={open} title="Cambiar proyecto activo" onClick={() => (open ? close() : setOpen(true))}>
          <span>{projects.find((p) => p.id === activeId)?.name ?? 'Todos los proyectos'}</span><ChevronDown />
        </button>
      </h1>
      {open && (
        <div className="menu">
          <ul>
            <li>{option(null, 'Todos los proyectos')}</li>
            {projects.map((p) => (
              <li key={p.id}>
                {editing === p.id ? form : <>
                  {option(p.id, p.name)}
                  {!!p.owned && <button className="icon" title="Renombrar" aria-label={`Renombrar ${p.name}`} onClick={() => edit(p.id, p.name)}><Pencil /></button>}
                  {!!p.owned && projects.length > 1 && !tasks.some((t) => t.projectId === p.id) && (
                    <button className="icon" title="Eliminar proyecto vacío" aria-label={`Eliminar ${p.name}`} onClick={() => onDelete(p.id)}><Trash2 /></button>
                  )}
                </>}
              </li>
            ))}
          </ul>
          {editing === 'new' ? form
            : <button className="project-option add" onClick={() => edit('new')}><Plus /><span>Nuevo proyecto</span></button>}
        </div>
      )}
    </div>
  );
}
