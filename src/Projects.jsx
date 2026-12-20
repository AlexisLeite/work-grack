import {useEffect,useState} from 'react';
import {api} from './api.js';

export default function Projects({data,load,create}){
 const [rows,setRows]=useState([]);
 const [link,setLink]=useState('');
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 useEffect(()=>{
  let active=true;
  api.participants().then(r=>{if(active)setRows(r)}).catch(e=>setError(e.message));
  return ()=>{active=false};
 },[data]);
 async function run(fn){
  setError('');setBusy(true);
  try{await fn();await load()}catch(e){setError(e.message)}finally{setBusy(false)}
 }
 const action=(id,action,username)=>api.membership({id,action,username});
 const invited=rows.filter(r=>r.username===data.username&&r.state==='invited');
 return <main className="projects">
  <div className="list-head"><h1>Proyectos</h1><small>{data.username}</small></div>
  {error&&<p className="error" role="alert">{error}</p>}
  {invited.map(r=><section key={r.id}>
   <h2>{r.name}</h2><p>{rows.find(o=>o.id===r.id&&o.state==='owner')?.username} te invitó a participar.</p>
   <button className="btn primary" disabled={busy} onClick={()=>run(()=>action(r.id,'accept'))}>Aceptar</button>
   <button className="btn" disabled={busy} onClick={()=>run(()=>action(r.id,'decline'))}>Rechazar</button>
  </section>)}
  <form onSubmit={e=>{e.preventDefault();const f=e.currentTarget;run(async()=>{await create(f.elements.project.value);f.reset()})}}>
   <input name="project" placeholder="Nombre del proyecto" aria-label="Nombre del proyecto" required maxLength={60}/>
   <button className="btn" disabled={busy}>Crear proyecto</button>
  </form>
  {data.projects.map(p=><section key={p.id}>
   <h2>{p.name}</h2>
   {rows.filter(r=>r.id===p.id).map(r=><div className="participant" key={r.username}>
    <strong>{r.username}</strong><small>{{owner:'Propietario',member:'Participante',invited:'Invitación pendiente'}[r.state]}</small>
    {!!p.owned&&r.state!=='owner'&&<button disabled={busy} onClick={()=>{if(confirm('¿Retirar a '+r.username+' de '+p.name+'?'))run(()=>action(p.id,'remove',r.username))}}>{r.state==='invited'?'Cancelar invitación':'Retirar'}</button>}
   </div>)}
   {!!p.owned&&<form onSubmit={e=>{e.preventDefault();const f=e.currentTarget;run(async()=>{await action(p.id,'invite',f.elements.username.value);f.reset()})}}>
    <input name="username" placeholder="Usuario registrado" aria-label={'Invitar a '+p.name} required maxLength={40}/>
    <button className="btn primary" disabled={busy}>Invitar</button>
   </form>}
  </section>)}
  {data.username==='alexis'&&<section><h2>Registro de usuarios</h2>
   <p>Compartí el enlace en privado. Sirve una sola vez y vence en 24 horas. Después del registro podés invitar al usuario a un proyecto.</p>
   <button className="btn" disabled={busy} onClick={()=>run(async()=>setLink(location.origin+'/#registro='+(await api.registerLink()).key))}>Generar enlace</button>
   {link&&<input aria-label="Enlace de registro" readOnly value={link} onFocus={e=>e.target.select()}/>}
  </section>}
 </main>
}
