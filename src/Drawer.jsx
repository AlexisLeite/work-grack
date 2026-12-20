import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import Editor from './Editor.jsx';

const NEW = 'new';

export default function Drawer({ task, projects, defaultProjectId, onSave, onCreateProject, onClose }) {
  const dialog = useRef(null);
  const titleInput = useRef(null);
  const editor = useRef(null);
  const [title, setTitle] = useState(task?.title ?? '');
  const [body, setBody] = useState(task?.body ?? '');
  const [projectId, setProjectId] = useState(task?.projectId ?? defaultProjectId);
  const [newProject, setNewProject] = useState(null);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');

  // showModal enfoca el primer control (Cerrar); el foco va al título.
  useEffect(() => { dialog.current.showModal(); titleInput.current.focus(); }, []);

  const [closing, setClosing] = useState(false);
  const dismiss = () => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) onClose();
    else setClosing(true);
  };
  useEffect(() => {
    if (!closing) return;
    const timeout = setTimeout(onClose, 260);
    return () => clearTimeout(timeout);
  }, [closing, onClose]);

  const dirty = touched || title !== (task?.title ?? '') || (task && projectId !== task.projectId);
  const close = () => (dirty ? setAsking(true) : dismiss());

  async function addProject() {
    if (!newProject.trim()) return undefined;
    const project = await onCreateProject(newProject.trim());
    setProjectId(project.id);
    setNewProject(null);
    return project.id;
  }

  async function save() {
    if (saving || busy || closing) return;
    if (!title.trim()) return setError('Escribí un título para la tarea.');
    setSaving(true);
    try {
      const target = (newProject !== null && await addProject()) || projectId;
      await onSave({ title, body, projectId: target });
      dismiss();
    } catch (e) {
      setError(e.message);
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} className="drawer" data-closing={closing || undefined}
      onAnimationEnd={e => { if (closing && e.animationName === 'drawer-out') onClose(); }}
      onKeyDownCapture={e => {
        if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 's' || e.key === 'Enter')) {
          e.preventDefault(); e.stopPropagation();
          if (!e.repeat) save();
        }
      }} aria-label={task ? 'Editar tarea' : 'Nueva tarea'}
      onCancel={(e) => { if (e.target === dialog.current) { e.preventDefault(); close(); } }}
      onMouseDown={(e) => e.target === dialog.current && close()}
      onClose={(e) => e.target === dialog.current && onClose()}
      onKeyDown={(e) => {
        // ProseMirror consume Escape, así que se atiende acá; los campos internos que lo usan ya lo marcan.
        if (e.key === 'Escape' && (!e.defaultPrevented || e.target.closest('.ProseMirror'))) { e.preventDefault(); close(); }
      }}>
      <form className="drawer-body" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <header>
          <h2>{task ? 'Editar tarea' : 'Nueva tarea'}</h2>
          <div className="drawer-tools">
            {newProject === null ? (
              <select aria-label="Proyecto" title="Proyecto" value={projectId} onChange={(e) =>
                (e.target.value === NEW ? setNewProject('') : setProjectId(Number(e.target.value)))}>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                <option value={NEW}>Nuevo proyecto…</option>
              </select>
            ) : (
              <input aria-label="Nombre del proyecto nuevo" autoFocus maxLength={60} placeholder="Proyecto nuevo" value={newProject}
                onChange={(e) => { setNewProject(e.target.value); setError(''); }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                    e.preventDefault();
                    addProject().catch((err) => setError(err.message));
                  }
                  if (e.key === 'Escape') { e.preventDefault(); setNewProject(null); }
                }} />
            )}
            <button type="button" className="icon" aria-label="Cerrar" title="Cerrar" onClick={close}><X /></button>
          </div>
        </header>

        <input ref={titleInput} className="title-input" placeholder="Título" aria-label="Título" maxLength={200} value={title}
          onChange={(e) => { setTitle(e.target.value); setError(''); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); editor.current.focus(); }
          }} />

        <Editor ref={editor} initial={task?.body ?? ''} onBusy={setBusy} onError={setError}
          onChange={(md) => { setBody(md); setTouched(true); }} />

        {error && <p className="error" role="alert">{error}</p>}
        <footer>
          {asking ? <>
            <span role="alert">Hay cambios sin guardar.</span>
            <button type="button" className="btn" autoFocus onClick={() => setAsking(false)}>Seguir editando</button>
            <button type="button" className="btn danger" onClick={dismiss}>Descartar</button>
          </> : <>
            <button type="button" className="btn" onClick={close}>Cancelar</button>
            <button className="btn primary" disabled={saving || busy}>{task ? 'Guardar cambios' : 'Crear tarea'}</button>
          </>}
        </footer>
      </form>
    </dialog>
  );
}
