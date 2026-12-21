import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Inbox, ListChecks, Pause, Timer } from 'lucide-react';
import { Claim, Priority } from './Responsibility.jsx';
import { parse, progress, renderInto } from './markdown.js';


const touch = () => matchMedia('(hover: none)').matches;

const EASE = 'cubic-bezier(.2, .8, .2, 1)';
const positionOf = (t) => t.position ?? -t.id;

// Arrastre para reordenar: con mouse arranca al mover unos píxeles; en pantallas táctiles, con un toque sostenido
// (así deslizar el dedo sigue desplazando la página). Las demás tarjetas se corren con una animación FLIP.
function useReorder(grid, items, onDrop) {
  const [order, setOrder] = useState(null); // ids durante el arrastre
  const drag = useRef(null);
  const slots = useRef(new Map()); // lugar de cada tarjeta en el layout, en coordenadas de página
  const before = useRef(null); // dónde se veían las tarjetas justo antes de reordenar
  const latest = useRef(order);
  latest.current = order;

  const cards = () => [...grid.current.querySelectorAll('[data-id]')];
  const measure = () => {
    const d = drag.current;
    const held = d.el.style.transform;
    d.el.style.transform = '';
    slots.current = new Map(cards().map((c) => {
      const r = c.getBoundingClientRect();
      return [Number(c.dataset.id), { left: r.left + scrollX, top: r.top + scrollY, right: r.right + scrollX, bottom: r.bottom + scrollY }];
    }));
    d.el.style.transform = held;
  };
  const place = () => {
    const d = drag.current;
    const s = slots.current.get(d.id);
    d.el.style.transform = `translate(${d.x - d.offX - s.left}px, ${d.y - d.offY - s.top}px)`;
  };

  useLayoutEffect(() => {
    const d = drag.current;
    if (!d?.active || !order) return;
    const first = before.current;
    before.current = null;
    for (const c of cards()) if (c !== d.el) c.getAnimations().forEach((a) => a.cancel());
    measure();
    if (first) {
      for (const c of cards()) {
        const a = first.get(c.dataset.id);
        if (c === d.el || !a) continue;
        const b = c.getBoundingClientRect();
        if (a.left !== b.left || a.top !== b.top) {
          c.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, { transform: 'none' }], { duration: 240, easing: EASE });
        }
      }
    }
    place();
  }, [order]);

  const start = (e, id) => {
    if (drag.current || e.button !== 0 || !e.isPrimary || e.target.closest('.card-bar, .priority, a, input')) return;
    const mouse = e.pointerType === 'mouse';
    // El texto de la tarjeta se desplaza: con el dedo, o con el mouse sobre su barra de scroll, no arrastra.
    const text = e.target.closest('.card-text');
    if (text && (!mouse || e.clientX > text.getBoundingClientRect().left + text.clientWidth)) return;
    const el = e.currentTarget;
    const d = { id, el, pointerId: e.pointerId, x0: e.pageX, y0: e.pageY, x: e.pageX, y: e.pageY, active: false };
    drag.current = d;

    const activate = () => {
      const r = el.getBoundingClientRect();
      Object.assign(d, { active: true, offX: d.x - (r.left + scrollX), offY: d.y - (r.top + scrollY) });
      try { el.setPointerCapture(d.pointerId); } catch { /* el puntero ya no está */ }
      el.dataset.dragging = '';
      if (!mouse) navigator.vibrate?.(8);
      measure();
      setOrder(items.map((t) => t.id));
    };
    const move = (ev) => {
      if (ev.pointerId !== d.pointerId) return;
      d.x = ev.pageX; d.y = ev.pageY;
      if (!d.active) {
        if (Math.hypot(d.x - d.x0, d.y - d.y0) > (mouse ? 6 : 10)) {
          if (mouse) activate(); else end(false); // con el dedo, moverse enseguida es desplazar la página
        }
        return;
      }
      place();
      const hit = [...slots.current].find(([other, s]) =>
        other !== d.id && d.x >= s.left && d.x <= s.right && d.y >= s.top && d.y <= s.bottom);
      if (!hit) return;
      before.current = new Map(cards().map((c) => [c.dataset.id, c.getBoundingClientRect()]));
      setOrder((o) => {
        const next = o.filter((x) => x !== d.id);
        next.splice(o.indexOf(hit[0]), 0, d.id);
        return next;
      });
    };
    const noMenu = (ev) => ev.preventDefault();
    // Mientras se arrastra con el dedo, el gesto no desplaza la página.
    const hold = (ev) => { if (d.active) ev.preventDefault(); };
    const end = (commit) => {
      clearTimeout(d.timer);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', cancel);
      removeEventListener('contextmenu', noMenu);
      removeEventListener('touchmove', hold);
      drag.current = null;
      if (!d.active) return;
      delete el.dataset.dragging;
      const from = el.style.transform;
      el.style.transform = '';
      el.animate([{ transform: from }, { transform: 'none' }], { duration: 220, easing: EASE });
      // El click que sigue al soltar no abre la tarea.
      const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => removeEventListener('click', stop, { capture: true }), 0);
      const final = latest.current;
      if (commit && final) onDrop(d.id, final);
      setOrder(null);
    };
    const up = (ev) => ev.pointerId === d.pointerId && end(true);
    const cancel = (ev) => ev.pointerId === d.pointerId && end(false);
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', cancel);
    if (!mouse) {
      addEventListener('contextmenu', noMenu);
      addEventListener('touchmove', hold, { passive: false });
      d.timer = setTimeout(activate, 280);
    }
  };

  const shown = order ? order.map((id) => items.find((t) => t.id === id)).filter(Boolean) : items;
  return { shown, start };
}

// Posición que deja a la tarea entre sus nuevos vecinos.
function positionAt(ids, id, items) {
  const i = ids.indexOf(id);
  const prev = items.find((t) => t.id === ids[i - 1]);
  const next = items.find((t) => t.id === ids[i + 1]);
  if (prev && next) return (positionOf(prev) + positionOf(next)) / 2;
  if (prev) return positionOf(prev) + 1;
  if (next) return positionOf(next) - 1;
  return 0;
}

const pad = (n) => String(n).padStart(2, '0');
// Con el cronómetro corriendo se ven los segundos; si no, horas y minutos.
function duration(ms, live) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (live) return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
  if (h) return `${h} h ${pad(m)} min`;
  return m ? `${m} min` : '< 1 min';
}

function useNow(active) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [active]);
  return now;
}

function Card({ task, color, username, projectName, onCopy, onUpdate, onOpen, onPointerDown, onShift, onTimer }) {
  const card = useRef(null);
  const title = useRef(null);
  const body = useRef(null);
  const [open, setOpen] = useState(false); // en pantallas táctiles, el primer toque hace de hover
  const doc = useMemo(() => task.body ? parse(task.body) : null, [task.body]);
  const count = useMemo(() => doc && progress(doc), [doc]);

  // El contenido arranca debajo del título ya achicado, mida las líneas que mida.
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() =>
      card.current?.style.setProperty('--title-h', `${title.current.offsetHeight}px`));
    observer.observe(title.current);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => { if (doc) renderInto(body.current, doc); }, [doc]);

  // El primer gesto sobre el título abre la vista previa sin desplazar la página.
  useEffect(() => {
    const heading = title.current;
    const reveal = e => {
      if (e.ctrlKey || e.deltaY <= 0 || !body.current || card.current.hasAttribute('data-dragging')) return;
      if (!card.current.hasAttribute('data-open')) {
        e.preventDefault();
        body.current.scrollTop = 0;
        setOpen(true);
      } else if (body.current.scrollHeight > body.current.clientHeight + body.current.scrollTop + 1) {
        e.preventDefault();
        body.current.scrollTop += e.deltaY * (e.deltaMode === 1 ? 20 : e.deltaMode === 2 ? body.current.clientHeight : 1);
      }
    };
    heading.addEventListener('wheel', reveal, { passive: false });
    return () => heading.removeEventListener('wheel', reveal);
  }, []);

  // Se cierra al tocar o enfocar algo fuera de la tarjeta.
  const expanded = open;
  useEffect(() => {
    if (!expanded) return undefined;
    const outside = (e) => { if (!card.current.contains(e.target)) { setOpen(false); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('focusin', outside); };
  }, [expanded]);

  const running = Boolean(task.timerStartedAt);
  const now = useNow(running);
  const spent = (task.trackedMs ?? 0) + (running ? Math.max(0, now - Date.parse(task.timerStartedAt)) : 0);
  const meta = [projectName, spent > 0 && duration(spent, running)].filter(Boolean).join(' · ');

  const action = (Icon, label, run) => (
    <button className="card-action" aria-label={label} data-tip={label} onClick={run}><Icon /></button>
  );

  return (
    <article ref={card} className="card" data-open={expanded || undefined} data-running={running || undefined}
      style={{ '--c': color.hex, viewTransitionName: `task-${task.id}` }}
      onPointerLeave={e => { if (e.pointerType === 'mouse') setOpen(false); }}
      data-id={task.id} onPointerDown={onPointerDown} onDragStart={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
        if (!e.altKey && e.key === 'ArrowDown' && title.current.contains(e.target) && body.current) {
          e.preventDefault();
          body.current.scrollTop = open ? body.current.scrollTop + 40 : 0;
          setOpen(true);
        }
        // Alt + flechas mueve la tarjeta con el teclado.
        const step = e.altKey && { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
        if (step) { e.preventDefault(); onShift(step); }
      }}
      onClick={(e) => {
        if (e.target.closest('a, .card-bar, .priority')) return;
        if (touch() && !open) setOpen(true);
        else onOpen();
      }}>
      <Priority task={task} update={onUpdate} />
      {task.assignee && <span className="assignee" title={task.assignee} aria-label={'Responsable · ' + task.assignee}>
        {task.assignee.slice(0, 2).toUpperCase()}
      </span>}
      {count && <span className="task-progress"><ListChecks />{count}</span>}
      <h2 ref={title}><button aria-expanded={open} title="Abrir tarea (↓ para ver detalles, Alt + flechas para moverla)">{task.title}</button></h2>
      {task.body ? <div ref={body} inert={!open} className="card-text prose" /> : <p className="card-text none">Sin descripción</p>}
      {meta && <span className="card-project">{running && <i className="live-dot" />}{meta}</span>}
      <div className="card-bar">
          <button className="card-action timer" data-running={running || undefined} aria-pressed={running}
            aria-label={running ? 'Pausar cronómetro' : 'Cronometrar dedicación'} data-tip={running ? 'Pausar cronómetro' : 'Cronometrar dedicación'}
            onClick={() => onTimer(!running)}>
            {running ? <Pause /> : <Timer />}{running && <span>{duration(spent, true)}</span>}
          </button>
          {action(Check, 'Completar', () => onUpdate({ status: 'done' }))}
          {action(Inbox, 'Enviar a pendientes', () => onUpdate({ status: 'pending' }))}
          {action(Copy, 'Copiar prompt', onCopy)}
          <Claim card task={task} username={username} update={onUpdate} />
      </div>
    </article>
  );
}

export default function Work({ data, notify, onUpdate, onOpen, onMove, onTimer }) {
  const { tasks, projects, colors, activeProjectId } = data;
  const grid = useRef(null);
  const copyPrompt = async task => {
    const project = projects.find(p => p.id === task.projectId);
    if (!project) return notify('No se encontró el proyecto de la tarea.');
    const prompt = 'Arregla la tarea `' + task.title + '` del mcp de work stuff uy, del proyecto `' + project.name + '`. Al terminar haz commit y push y marca la tarjeta como completada';
    try {
      await navigator.clipboard.writeText(prompt);
      notify('Prompt copiado');
    } catch {
      notify('No se pudo copiar. Revisá el permiso del portapapeles.');
    }
  };
  const doing = tasks
    .filter((t) => t.status === 'in_progress' && (!activeProjectId || t.projectId === activeProjectId))
    .sort((a, b) => positionOf(a) - positionOf(b));

  const drop = (id, ids) => {
    if (ids.indexOf(id) === doing.findIndex((t) => t.id === id)) return;
    onMove(doing.find((t) => t.id === id), positionAt(ids, id, doing));
  };
  const shift = (task, step) => {
    const ids = doing.map((t) => t.id);
    const i = ids.indexOf(task.id);
    if (i + step < 0 || i + step >= ids.length) return;
    [ids[i], ids[i + step]] = [ids[i + step], ids[i]];
    onMove(task, positionAt(ids, task.id, doing), { animated: true });
  };
  const { shown, start } = useReorder(grid, doing, drop);

  return (
    <main>
      {doing.length ? (
        <div className="cards" ref={grid}>
          {shown.map((t) => (
            <Card key={t.id} task={t} username={data.username} color={colors.find((c) => c.id === t.colorId)}
              projectName={!activeProjectId && projects.find((p) => p.id === t.projectId)?.name}
              onCopy={() => copyPrompt(t)}
              onUpdate={(patch) => onUpdate(t, patch)} onOpen={() => onOpen(t)}
              onPointerDown={(e) => start(e, t.id)} onShift={(step) => shift(t, step)} onTimer={(running) => onTimer(t, running)} />
          ))}

        </div>
      ) : (
        <div className="empty">
          <p>No hay tareas en progreso{activeProjectId ? ' en este proyecto' : ''}.</p>
          <div>

            <a className="btn" href="#/tareas">Elegir una de la lista</a>
          </div>
        </div>
      )}
    </main>
  );
}
