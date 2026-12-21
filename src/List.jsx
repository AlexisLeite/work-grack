import { Claim, Priority } from './Responsibility.jsx';
import { parse, progress } from './markdown.js';
import { useMemo, useState, useRef, useEffect } from 'react';
import { Check, Play, Search, Trash2, ListFilter, ChevronLeft, ChevronRight } from 'lucide-react';

const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const noImages = (md) => md.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
const day = new Intl.DateTimeFormat('es-UY', { day: 'numeric', month: 'short', year: 'numeric' });

function Preview({ body }) {
  const text = useMemo(() => {
    const doc = parse(body);
    return [progress(doc), doc.textBetween(0, doc.content.size, ' ', node => node.attrs.alt || '').trim()].filter(Boolean).join(' · ');
  }, [body]);
  return text && <small className="task-preview">{text}</small>;
}

export default function List({ data, onUpdate, onDelete, onOpen }) {
  const { tasks, statuses, projects, colors } = data;
  const key = 'work.filters.'+data.username;
  const [saved] = useState(()=>{try{return JSON.parse(localStorage.getItem(key))||{}}catch{return {}}});
  const [selected, setSelected] = useState(()=>statuses.map(s=>s.code).filter(code=>saved.selected?.includes?.(code)));
  const [open, setOpen] = useState(false);
  const filter = useRef(null);
  const [page, setPage] = useState(1);
  useEffect(() => {
    if (!open) return;
    const outside = e => { if (!filter.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  const project = data.activeProjectId;
  const [query, setQuery] = useState(typeof saved.query==='string'?saved.query:'');
  useEffect(()=>{localStorage.setItem(key,JSON.stringify({selected,query}))},[selected,query,key]);
  const [deleting, setDeleting] = useState(null);

  const found = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    return tasks.filter((t) => {
      if (project && t.projectId !== Number(project)) return false;
      const text = fold(`${t.title} ${noImages(t.body)}`);
      return words.every((w) => text.includes(w));
    });
  }, [tasks, project, query]);
  const rows = selected.length ? found.filter(t => selected.includes(t.status)) : found;
  const pages = Math.max(1, Math.ceil(rows.length / 10));
  const current = Math.min(page, pages);
  useEffect(() => { if (page > pages) setPage(pages); }, [page, pages]);
  const go = n => {
    setPage(n);
    window.scrollTo({top:0, behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
  };
  const count = (code) => found.filter((t) => !code || t.status === code).length;

  return (
    <main>
      <div className="filters">
        <label className="search">
          <Search />
          <input type="search" placeholder="Buscar en títulos y descripciones" aria-label="Buscar tareas" value={query} onChange={(e) => {setQuery(e.target.value);setPage(1);}} />
        </label>
        <div className="state-filter" ref={filter} onKeyDown={e => {
          if (e.key === 'Escape') { setOpen(false); filter.current.querySelector('button').focus(); }
        }} onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
          <button className="btn" aria-expanded={open} title="Filtrar por estado" aria-label="Filtrar por estado" onClick={() => setOpen(!open)}>
            <ListFilter />{selected.length > 0 && <span>{selected.length}</span>}
          </button>
          {open && <div className="menu" role="group" aria-label="Estados">
            {statuses.map(({code,label}) => <label key={code}>
              <input type="checkbox" checked={selected.includes(code)} onChange={e => {
                setSelected(e.target.checked ? [...selected,code] : selected.filter(x=>x!==code));
                setPage(1);
              }} />{label}<small>{count(code)}</small>
            </label>)}
            <button onClick={()=>{setSelected([]);setPage(1);}}>Todos los estados</button>
          </div>}
        </div>
      </div>

      {rows.length ? (
        <>
        <table>
          <thead><tr><th>Tarea</th><th>Proyecto</th><th>Estado</th><th>Creada</th><th><span className="sr">Acciones</span></th></tr></thead>
          <tbody key={current}>
            {rows.slice((current-1)*10,current*10).map((t) => {
              const icon = (Icon, label, run) => (
                <button className="icon" title={label} aria-label={`${label}: ${t.title}`} onClick={run}><Icon /></button>
              );
              return (
                <tr key={t.id} data-status={t.status} onMouseLeave={() => deleting === t.id && setDeleting(null)}>
                  <td className="cell-title">
                    <i style={{ background: colors.find((c) => c.id === t.colorId).hex }} />
                    <button onClick={() => onOpen(t)}>{t.title}</button>
                    {t.assignee && <small className="list-assignee">@{t.assignee}</small>}
                    {t.body && <Preview body={t.body} />}
                  </td>
                  <td className="cell-project">{projects.find((p) => p.id === t.projectId)?.name}</td>
                  <td className="cell-status"><span className="status">{statuses.find((s) => s.code === t.status).label}</span></td>
                  <td className="cell-date">{day.format(new Date(t.createdAt))}</td>
                  <td className="cell-actions">
                    {deleting === t.id
                      ? <button className="btn small danger" autoFocus onBlur={() => setDeleting(null)} onClick={() => onDelete(t)}>Eliminar</button>
                      : <>
                        <Priority task={t} update={patch => onUpdate(t, patch)} />
                        <Claim task={t} username={data.username} update={patch => onUpdate(t, patch)} />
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
        {pages > 1 && <div className="pagination" role="group" aria-label="Paginación">
          <small aria-live="polite">Página {current} de {pages} · {rows.length} tareas</small>
          <button className="icon" aria-label="Página anterior" disabled={current===1} onClick={()=>go(current-1)}><ChevronLeft /></button>
          <button className="icon" aria-label="Página siguiente" disabled={current===pages} onClick={()=>go(current+1)}><ChevronRight /></button>
        </div>}
        </>
      ) : (
        <div className="empty">
          {tasks.length ? <>
            <p>Ninguna tarea coincide con estos filtros.</p>
            <div><button className="btn" onClick={() => { setSelected([]);setPage(1);  setQuery(''); }}>Quitar filtros</button></div>
          </> : <p>Todavía no hay tareas. Creá la primera con “Nueva tarea”.</p>}
        </div>
      )}
    </main>
  );
}
