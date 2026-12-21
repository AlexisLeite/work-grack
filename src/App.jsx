import { Responsibility } from './Responsibility.jsx';
import Users from './Users.jsx';
import Projects from './Projects.jsx';
import ProjectSwitcher from './ProjectSwitcher.jsx';
import { Integrations } from './Integrations.jsx';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { UsersRound, LayoutGrid, ListChecks, Folder, Plus, Moon, Sun, SunMoon, LogOut, Plug } from 'lucide-react';
import { api } from './api.js';
import Drawer from './Drawer.jsx';
import List from './List.jsx';
import Work from './Work.jsx';

const THEMES = [
  { id: 'system', label: 'automático', Icon: SunMoon },
  { id: 'light', label: 'claro', Icon: Sun },
  { id: 'dark', label: 'oscuro', Icon: Moon },
];

const tabOrder = ['work', 'list', 'projects', 'users'];
const currentPage = () => (location.hash === '#/usuarios' ? 'users' : location.hash === '#/proyectos' ? 'projects' : location.hash === '#/tareas' ? 'list' : 'work');

// Las tarjetas se reacomodan con View Transitions donde el navegador las soporta.
function animate(update) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return update();
  const transition = document.startViewTransition(() => flushSync(update));
  transition.ready.catch(() => {}); // se aborta si la pestaña está oculta; el cambio igual se aplica
  return transition;
}

// Al cambiar de pantalla, la vieja sale y la nueva entra deslizándose hacia el lado de la pestaña elegida.
let activeTabTransition;
function animateTab(direction, update) {
  const root = document.documentElement;
  root.dataset.tab = direction;
  const transition = activeTabTransition = animate(update);
  if (!transition) return delete root.dataset.tab;
  transition.finished.catch(() => {}).finally(() => { if (activeTabTransition === transition) delete root.dataset.tab; });
}

function FirstProject({create}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <main className="access"><form onSubmit={async e => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try { await create(e.currentTarget.elements.project.value.trim()); }
    catch (err) { setError(err.message); setBusy(false); }
  }}>
    <h1>Creá tu primer proyecto</h1>
    <label>Nombre del proyecto<input name="project" autoFocus required maxLength={60} /></label>
    {error && <p role="alert">{error}</p>}
    <button disabled={busy}>Crear proyecto</button>
  </form></main>;
}

export default function App() {
  const [integrations,showIntegrations] = useState(false);
  const [data, setData] = useState(null);
  const [page, setPage] = useState(currentPage);
  const [drawer, setDrawer] = useState(null); // { task } | { task: null }
  const [toast, setToast] = useState(null);
  const timer = useRef(0);
  const shown = useRef(page);

  const notify = (text, undo) => {
    clearTimeout(timer.current);
    setToast({ text, undo });
    timer.current = setTimeout(() => setToast(null), 6000);
  };
  const revision = useRef(0);
  const load = async () => {
    const request = ++revision.current;
    try {
      const next = await api.state();
      if (request === revision.current) setData(next);
    } catch (e) {
      if (request === revision.current) notify(e.message);
    }
  };

  useEffect(() => {
    const onHash = () => {
      const next = currentPage();
      if (next === shown.current) return;
      const forward = tabOrder.indexOf(next) > tabOrder.indexOf(shown.current);
      shown.current = next;
      animateTab(forward ? 'forward' : 'back', () => setPage(next));
    };
    const onVisible = () => document.visibilityState === 'visible' && load();
    addEventListener('hashchange', onHash);
    document.addEventListener('visibilitychange', onVisible);
    const events = new EventSource('/api/events');
    // Al reconectar pueden haberse perdido avisos mientras el canal estaba cerrado.
    let fallback;
    events.onopen = () => {
      clearInterval(fallback);
      fallback = undefined;
      load();
    };
    events.onmessage = load;
    events.onerror = () => { fallback ??= setInterval(onVisible, 5000); };
    load();
    return () => { clearInterval(fallback); revision.current++; events.close(); removeEventListener('hashchange', onHash); document.removeEventListener('visibilitychange', onVisible); };
  }, []);

  useEffect(() => { if (data) document.documentElement.dataset.theme = data.theme; }, [data?.theme]);

  const attempt = async (fn) => { try { await fn(); } catch (e) { notify(e.message); load(); } };
  const putTask = (task) => setData((d) => ({
    ...d,
    tasks: d.tasks.some((t) => t.id === task.id) ? d.tasks.map((t) => (t.id === task.id ? task : t)) : [task, ...d.tasks],
  }));
  const putProjects = (fn) => setData((d) => ({ ...d, projects: fn(d.projects).sort((a, b) => a.name.localeCompare(b.name, 'es')) }));

  const updateTask = (task, patch) => attempt(async () => {
    const next = await api.updateTask(task.id, patch);
    if (!patch.status) return putTask(next);
    animate(() => putTask(next));
    if (page === 'work') {
      notify(patch.status === 'done' ? 'Tarea completada' : 'Enviada a pendientes', () => {
        setToast(null);
        attempt(async () => { const back = await api.updateTask(task.id, { status: task.status }); animate(() => putTask(back)); });
      });
    }
  });
  // Orden manual: se aplica al instante y después se confirma con el servidor.
  const moveTask = (task, position, { animated } = {}) => {
    const apply = () => putTask({ ...task, position });
    if (animated) animate(apply); else apply();
    attempt(async () => putTask(await api.updateTask(task.id, { position })));
  };
  // Cada tarea tiene su cronómetro y pueden correr varios en paralelo.
  const timeTask = (task, running) => attempt(async () => {
    const { tasks } = await api.setTimer(task.id, running);
    tasks.forEach(putTask);
  });
  const deleteTask = (task) => attempt(async () => {
    await api.deleteTask(task.id);
    setData((d) => ({ ...d, tasks: d.tasks.filter((t) => t.id !== task.id) }));
  });

  const createProject = async (name) => {
    const project = await api.createProject(name);
    putProjects((list) => [...list.filter(p=>p.id!==project.id), project]);
    return project;
  };
  const projectActions = {
    onCreate: createProject,
    onRename: async (id, name) => {
      const project = await api.renameProject(id, name);
      putProjects((list) => list.map((p) => (p.id === id ? project : p)));
    },
    onDelete: (id) => attempt(async () => {
      await api.deleteProject(id);
      setData((d) => ({
        ...d, projects: d.projects.filter((p) => p.id !== id), activeProjectId: d.activeProjectId === id ? null : d.activeProjectId,
      }));
    }),
    onSelect: (id) => attempt(async () => {
      await api.setActiveProject(id);
      animate(() => setData((d) => ({ ...d, activeProjectId: id })));
    }),
  };

  const theme = THEMES.find((t) => t.id === data?.theme);
  const nextTheme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
  const themeLabel = `Tema ${theme?.label}. Cambiar a ${nextTheme.label}`;
  const changeTheme = () => attempt(async () => {
    await api.setTheme(nextTheme.id);
    setData((d) => ({ ...d, theme: nextTheme.id }));
  });

  useEffect(()=>{
    if(page==='users'&&data&&data.role!=='owner')location.replace('#/trabajo');
  },[data,page]);
  const editing = drawer?.task && data.tasks.find(t => t.id === drawer.task.id);
  useEffect(() => {
    if (drawer && (!data.projects.length || (drawer.task && !editing))) setDrawer(null);
  }, [drawer, data, editing]);
  const [filter, setFilter] = useState('all');
  const filterKey = data && 'work.responsibility.' + data.username;
  useEffect(() => {
    if (!filterKey) return;
    const saved = localStorage.getItem(filterKey);
    if (['mine', 'free'].includes(saved)) setFilter(saved);
  }, [filterKey]);
  const visible = !data || filter === 'all' ? data : {
    ...data, tasks: data.tasks.filter(t => filter === 'mine' ? t.assignee === data.username : !t.assignee),
  };
  const common = { data: visible, onUpdate: updateTask, onOpen: (task) => setDrawer({ task }), onNew: () => setDrawer({ task: null }) };

  return (
    <>
      <nav aria-label="Pantallas">
        <a href="#/trabajo" aria-current={page === 'work' ? 'page' : undefined} aria-label="Trabajo" title="Trabajo"><LayoutGrid />Trabajo{page === 'work' && <i className="tab-line" />}</a>
        <a href="#/tareas" aria-current={page === 'list' ? 'page' : undefined} aria-label="Lista de tareas" title="Lista de tareas"><ListChecks />Lista de tareas{page === 'list' && <i className="tab-line" />}</a>
        <a href="#/proyectos" aria-current={page === 'projects' ? 'page' : undefined} aria-label="Proyectos" title="Proyectos"><Folder />Proyectos{page === 'projects' && <i className="tab-line" />}</a>
        {data?.role==='owner' && <a href="#/usuarios" aria-current={page==='users'?'page':undefined} aria-label="Usuarios" title="Usuarios"><UsersRound/>Usuarios{page==='users'&&<i className="tab-line"/>}</a>}
        {data?.projects.length>0 && <ProjectSwitcher projects={data.projects} tasks={data.tasks} activeId={data.activeProjectId} {...projectActions} />}
        {data?.projects.length>0 && ['work','list'].includes(page) &&
          <Responsibility value={filter} select={value => {
            localStorage.setItem(filterKey, value);
            animate(() => setFilter(value));
          }} />}
        {data?.projects.length>0 && !['projects','users'].includes(page) && <button className="btn primary add-task" title="Nueva tarea" aria-label="Nueva tarea" onClick={common.onNew}><Plus /></button>}
        {theme && <button className="icon" title={themeLabel} aria-label={themeLabel} onClick={changeTheme}><theme.Icon /></button>}
        <button className="icon" style={{marginLeft:0}} title="Integraciones MCP" aria-label="Integraciones MCP" onClick={()=>showIntegrations(true)}><Plug /></button>
        <button className="icon" style={{marginLeft:0}} title="Cerrar sesión" aria-label="Cerrar sesión" onClick={async()=>{if((await fetch("/api/logout",{method:"POST"})).ok) location.replace("/");}}><LogOut /></button>
      </nav>
      {integrations && <Integrations close={()=>showIntegrations(false)} />}
      {data && (page==='users' && data.role==='owner' ? <Users data={data}/> : page==='projects' ? <Projects data={data} load={load} create={createProject} /> : !data.projects.length ? <FirstProject create={createProject} /> : page !== 'list'
        ? <Work {...common} notify={notify} onMove={moveTask} onTimer={timeTask} />
        : <List key={data.activeProjectId} {...common} onDelete={deleteTask} />)}
      {drawer && data.projects.length > 0 && (!drawer.task || editing) && (
        <Drawer task={editing} projects={data.projects}
          defaultProjectId={data.activeProjectId ?? data.tasks[0]?.projectId ?? data.projects[0].id}
          onCreateProject={createProject} onClose={() => setDrawer(null)}
          onSave={async (values) => {
            const saved = drawer.task ? await api.updateTask(drawer.task.id, values) : await api.createTask(values);
            if (drawer.task) putTask(saved); else animate(() => putTask(saved));
          }} />
      )}
      <div className="toast-region" role="status">
        {toast && <div className="toast">{toast.text}{toast.undo && <button onClick={toast.undo}>Deshacer</button>}</div>}
      </div>
    </>
  );
}
