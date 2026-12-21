import { useEffect, useRef, useState } from 'react';
import { Check, Flag, UserRound, UserRoundMinus, UserRoundPlus, UsersRound } from 'lucide-react';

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
  const mine = task.assignee === username;
  const label = mine ? 'Liberar tarea' : task.assignee ? 'Tomar tarea' : 'Adquirir tarea';
  const Icon = mine ? UserRoundMinus : UserRoundPlus;
  return <button className={card ? 'card-action' : 'icon'} aria-label={label}
    title={card ? undefined : label} data-tip={label}
    onClick={() => update({ assignment: mine ? 'release' : 'claim' })}><Icon /></button>;
}
