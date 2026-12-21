import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from './api.js';
import { backdrop } from './backdrop.js';
import { Check, Flag, UserRoundCog, X, UserRound, UserRoundMinus, UserRoundPlus, UsersRound } from 'lucide-react';

const choices = [
  ['all', 'Todas las tareas', UsersRound],
  ['mine', 'Mis tareas', UserRound],
  ['free', 'Sin asignar', UserRoundMinus],
];

export function Responsibility({ value, select }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);
  const [, label, Icon] = choices.find(([key]) => key === value);
  useEffect(() => {
    if (!open) return;
    const outside = e => { if (!root.current.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  function close() {
    setOpen(false);
    trigger.current.focus();
  }
  return <div className="responsibility" ref={root}
    onBlur={e => { if (e.relatedTarget && !root.current.contains(e.relatedTarget)) setOpen(false); }}
    onKeyDown={e => { if (e.key === 'Escape') close(); }}>
    <button ref={trigger} className="icon" aria-expanded={open} data-active={value !== 'all'}
      title={label} aria-label={'Responsable · ' + label} onClick={() => setOpen(!open)}><Icon /></button>
    {open && <div className="menu" role="group" aria-label="Responsable">
      {choices.map(([key, text, Symbol]) => <button key={key} aria-pressed={value === key}
        onClick={() => { select(key); close(); }}><Symbol />{text}{value === key && <Check />}</button>)}
    </div>}
  </div>;
}

export function Priority({ task, update }) {
  const label = task.urgent ? 'Quitar prioridad' : 'Marcar como urgente';
  return <button className="priority icon" title={label} aria-label={label} aria-pressed={!!task.urgent}
    onClick={() => update({ urgent: !task.urgent })}><Flag fill={task.urgent ? 'currentColor' : 'none'} /></button>;
}

export function Claim({ task, username, update, card }) {
  const [assigning, setAssigning] = useState(false);
  const mine = task.assignee === username;
  const label = mine ? 'Liberar tarea' : task.assignee ? 'Tomar tarea' : 'Adquirir tarea';
  const Icon = mine ? UserRoundMinus : UserRoundPlus;
  const style = card ? 'card-action' : 'icon';
  return <>
    <button className={style} aria-label={label}
    title={card ? undefined : label} data-tip={label}
    onClick={() => update({ assignment: mine ? 'release' : 'claim' })}><Icon /></button>
    <button className={style} aria-label="Asignar a" data-tip="Asignar a" aria-haspopup="dialog"
      title={card ? undefined : 'Asignar a'} onClick={() => setAssigning(true)}><UserRoundCog /></button>
    {assigning && createPortal(<Assignees key={task.projectId} task={task} update={update}
      close={() => setAssigning(false)} />, document.body)}
  </>;
}

function Assignees({ task, close, update }) {
  const dialog = useRef(null);
  const [people, setPeople] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    let active = true;
    api.participants().then(rows => {
      if (active) setPeople(rows.filter(row => row.id === task.projectId && row.state !== 'invited'));
    }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [task]);
  return <dialog ref={dialog} className="project-dialog assignees" aria-label="Asignar a"
    onCancel={close} onPointerDown={e => e.stopPropagation()}
    onClick={e => { e.stopPropagation(); backdrop(e); }}>
    <header><h2>Asignar a</h2>
      <button className="icon" aria-label="Cerrar" onClick={close}><X /></button>
    </header>
    {error ? <p role="alert">{error}</p> : !people ? <p>Cargando…</p> : <>
      <small>{people[0]?.name} · {task.title}</small>
      {people.map(({ username }) => <button key={username} aria-pressed={username === task.assignee}
        onClick={() => {
          if (username !== task.assignee) update({ assignTo: username });
          close();
        }}>
        <UserRound />{username}{username === task.assignee && <Check />}
      </button>)}
    </>}
  </dialog>;
}
