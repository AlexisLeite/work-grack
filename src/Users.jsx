import {useState,useEffect} from 'react';
import {api} from './api.js';
import {Copy,Check,Link2,Trash2} from 'lucide-react';

export default function Users({data}){
 const [directory,set]=useState(null);
 const [error,fail]=useState('');
 const [copied,copy]=useState('');
 const [busy,lock]=useState(false);
 useEffect(()=>{
  let live=true;
  const update=()=>api.users().then(result=>{if(live)set(result)}).catch(e=>{if(live){set(null);fail(e.message)}});
  update();
  const timer=setInterval(update,30000);
  return ()=>{live=false;clearInterval(timer)};
 },[data]);
 async function run(fn){
  lock(true);fail('');
  try{await fn();set(await api.users())}catch(e){fail(e.message)}finally{lock(false)}
 }
 const {users=[],links=[],admin}=directory||{};
 return <main className="projects users">
  {error&&<p className="error" role="alert">{error}</p>}
  {directory&&<>
   <div className="directory">
    <div className="directory-bar"><strong>Usuarios registrados · {users.length}</strong></div>
    {users.map(u=><section className="user-line" key={u.id}>
     <span className="initial">{u.username[0].toUpperCase()}</span><strong>{u.username}</strong>
     {admin&&u.username!==data.username?<select disabled={busy} aria-label={'Rol de '+u.username} value={u.role} onChange={e=>{
       const role=e.target.value;
       if(confirm('¿Asignar el rol '+role+' a '+u.username+'?'))run(()=>api.role(u.id,role));
     }}><option value="user">user</option><option value="owner">owner</option></select>:<small>{u.role}</small>}
    </section>)}
   </div>
   {admin&&<div className="directory">
    <div className="directory-bar"><strong>Enlaces activos · {links.length}</strong>
    <button className="btn small primary" disabled={busy} onClick={()=>run(()=>api.registerLink())}><Link2/>Generar enlace</button></div>
    {!links.length&&<p className="no-links">No hay enlaces activos.</p>}
    {links.map(({id,key,expires})=>{
      const url=location.origin+'/#registro='+key;
      return <section className="user-line" key={id}>
       <div className="link-info">{key?<input aria-label="Enlace de registro" readOnly value={url} onFocus={e=>e.target.select()}/>:<span>Enlace anterior · URL no recuperable</span>}
       <small>Un solo uso · Vence el {new Date(expires).toLocaleString('es-UY')}</small></div>
       {key?<button className="btn small" onClick={async()=>{try{await navigator.clipboard.writeText(url);copy(id)}catch{fail('Seleccioná el enlace para copiarlo manualmente.')}}}>{copied===id?<Check/>:<Copy/>}{copied===id?'Copiado':'Copiar'}</button>:
       <button className="btn small" disabled={busy} onClick={()=>{if(confirm('¿Invalidar este enlace y generar uno nuevo?'))run(()=>api.registerLink(id))}}>Reemplazar</button>}
       <button className="icon" title="Revocar enlace" aria-label="Revocar enlace" disabled={busy} onClick={()=>{if(confirm('¿Revocar este enlace?'))run(()=>api.revokeLink(id))}}><Trash2/></button>
      </section>
    })}
   </div>}
  </>}
 </main>
}
