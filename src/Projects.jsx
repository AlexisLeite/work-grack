import {useEffect,useState,useRef} from 'react';
import {Folder,ChevronRight,UserPlus,Plus,Link2,Copy,X,Check} from 'lucide-react';
import {api} from './api.js';

export default function Projects({data,load,create}){
 const [rows,setRows]=useState([]);
 const [expanded,expand]=useState(null);
 const [modal,setModal]=useState(null);
 const [link,setLink]=useState('');
 const [copied,copy]=useState(false);
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const dialog=useRef(null);
 useEffect(()=>{
  let active=true;
  api.participants().then(r=>{if(active)setRows(r)}).catch(e=>setError(e.message));
  return ()=>{active=false};
 },[data]);
 const open=value=>{setError('');setModal(value);setLink('');copy(false)};
 useEffect(()=>{if(modal){dialog.current.showModal();dialog.current.querySelector('input')?.focus()}},[modal]);
 async function run(fn){
  setError('');setBusy(true);
  try{await fn();await load()}catch(e){setError(e.message)}finally{setBusy(false)}
 }
 const action=(id,action,username)=>api.membership({id,action,username});
 const invited=rows.filter(r=>r.username===data.username&&r.state==='invited');
 const registration=modal?.kind==='register';
 const invite=modal?.kind==='invite';
 const remove=modal?.kind==='remove';
 const submit=e=>{
  e.preventDefault();
  const value=e.currentTarget.elements.value?.value.trim();
  run(async()=>{
   if(registration){setLink(location.origin+'/#registro='+(await api.registerLink()).key);return}
   if(invite){await action(modal.id,'invite',value);expand(modal.id)}
   else if(remove)await action(modal.id,'remove',modal.username);
   else await create(value);
   open(null);
  });
 };
 return <main className="projects">
  {invited.map(r=><div className="pending-project" key={r.id}>
   <span><strong>{rows.find(o=>o.id===r.id&&o.state==='owner')?.username}</strong> te invitó a <strong>{r.name}</strong></span>
   <button className="btn small" disabled={busy} onClick={()=>run(()=>action(r.id,'decline'))}>Rechazar</button>
   <button className="btn small primary" disabled={busy} onClick={()=>run(()=>action(r.id,'accept'))}>Aceptar</button>
  </div>)}
  {!modal&&error&&<p className="error" role="alert">{error}</p>}
  <div className="directory">
   <div className="directory-bar">
    <strong>{data.projects.length} {data.projects.length===1?'proyecto':'proyectos'}</strong>
    {data.username==='alexis'&&<button className="btn small" onClick={()=>open({kind:'register'})}><Link2/>Enlace de registro</button>}
    <button className="btn small primary" onClick={()=>open({kind:'create'})}><Plus/>Nuevo proyecto</button>
   </div>
   {!data.projects.length&&<p className="empty">Todavía no participás en ningún proyecto.</p>}
   {data.projects.map(p=>{
    const members=rows.filter(r=>r.id===p.id);
    const total=members.filter(r=>r.state!=='invited').length;
    const pending=members.length-total;
    const show=expanded===p.id;
    return <section key={p.id}>
     <div className="project-row">
      <button className="project-toggle" aria-expanded={show} onClick={()=>expand(show?null:p.id)}>
       <ChevronRight/><Folder/><strong>{p.name}</strong>
       <small>{total} {total===1?'participante':'participantes'}{pending?' · '+pending+' pendientes':''}</small>
      </button>
      {!!p.owned&&<button className="btn small" aria-label={'Invitar a '+p.name} onClick={()=>open({...p,kind:'invite'})}><UserPlus/>Invitar</button>}
     </div>
     {show&&<div className="members">{members.map(r=><div className="participant" key={r.username}>
      <span aria-hidden="true">{r.username[0].toUpperCase()}</span>
      <strong>{r.username}</strong><small>{{owner:'Propietario',member:'Participante',invited:'Invitación pendiente'}[r.state]}</small>
      {!!p.owned&&r.state!=='owner'&&<button onClick={()=>open({...r,kind:'remove'})}>{r.state==='invited'?'Cancelar invitación':'Retirar'}</button>}
     </div>)}</div>}
    </section>
   })}
  </div>
  {modal&&<dialog className="project-dialog" aria-labelledby="project-heading" ref={dialog} onCancel={()=>open(null)}>
   <form onSubmit={submit}>
    <header><h2 id="project-heading">{registration?'Enlace de registro':invite?'Invitar a '+modal.name:remove?'Retirar acceso':'Nuevo proyecto'}</h2><button type="button" aria-label="Cerrar" onClick={()=>open(null)}><X/></button></header>
    {registration?<><p>El enlace vence en 24 horas y sirve para crear una sola cuenta. Después podrás invitarla a un proyecto.</p>
    {link&&<input aria-label="Enlace de registro" readOnly value={link} onFocus={e=>e.target.select()}/>}</>:remove?<p>¿Retirar a {modal.username} de {modal.name}?</p>:<label>{invite?'Usuario registrado':'Nombre del proyecto'}<input name="value" required autoComplete="off" maxLength={invite?40:60}/></label>}
    {error&&<p className="error" role="alert">{error}</p>}
    <footer><button className="btn small" type="button" onClick={()=>open(null)}>{link?'Cerrar':'Cancelar'}</button>
    {link?<button className="btn small primary" type="button" onClick={async()=>{try{await navigator.clipboard.writeText(link);copy(true)}catch{dialog.current.querySelector('input').select()}}}>{copied?<Check/>:<Copy/>}{copied?'Copiado':'Copiar enlace'}</button>:<button className={'btn small '+(remove?'danger':'primary')} disabled={busy}>{registration?'Generar enlace':invite?'Invitar':remove?'Confirmar':'Crear proyecto'}</button>}</footer>
   </form>
  </dialog>}
 </main>
}
