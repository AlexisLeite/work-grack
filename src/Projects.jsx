import {backdrop} from './backdrop.js';
import {useEffect,useState,useRef} from 'react';
import {Folder,ChevronRight,UserPlus,Plus,X} from 'lucide-react';
import {api} from './api.js';

export default function Projects({data,load,create}){
 const [rows,setRows]=useState([]);
 const [expanded,expand]=useState([]);
 const [term,search]=useState('');
 const [matches,results]=useState([]);
 const [cursor,highlight]=useState(-1);
 const [modal,setModal]=useState(null);

 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const dialog=useRef(null);
 useEffect(()=>{
  let active=true;
  api.participants().then(r=>{if(active)setRows(r)}).catch(e=>setError(e.message));
  return ()=>{active=false};
 },[data]);
 const open=value=>{setError('');setModal(value);search('');results([]);highlight(-1)};
 useEffect(()=>{if(modal){dialog.current.showModal();dialog.current.querySelector('input')?.focus()}},[modal]);
 async function run(fn){
  setError('');setBusy(true);
  try{await fn();await load()}catch(e){setError(e.message)}finally{setBusy(false)}
 }
 const action=(id,action,username)=>api.membership({id,action,username});
 const invited=rows.filter(r=>r.username===data.username&&r.state==='invited');

 const invite=modal?.kind==='invite';
 const remove=modal?.kind==='remove';
 useEffect(()=>{
  highlight(-1);results([]);
  if(!invite||!term.trim())return;
  let active=true;
  const timer=setTimeout(()=>api.candidates(modal.id,term).then(list=>{if(active)results(list.length===1&&list[0].username===term?[]:list)}).catch(e=>{if(active)setError(e.message)}),150);
  return ()=>{active=false;clearTimeout(timer)};
 },[term,modal,invite]);
 const submit=e=>{
  e.preventDefault();
  const value=matches[cursor]?.username||e.currentTarget.elements.value?.value.trim();
  run(async()=>{
   if(invite){await action(modal.id,'invite',value);expand(ids=>ids.includes(modal.id)?ids:[...ids,modal.id])}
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
    <button className="btn small primary" onClick={()=>open({kind:'create'})}><Plus/>Nuevo proyecto</button>
   </div>
   {!data.projects.length&&<p className="empty">Todavía no participás en ningún proyecto.</p>}
   {data.projects.map(p=>{
    const members=rows.filter(r=>r.id===p.id);
    const total=members.filter(r=>r.state!=='invited').length;
    const pending=members.length-total;
    const show=expanded.includes(p.id);
    return <section key={p.id}>
     <div className="project-row">
      <button className="project-toggle" aria-expanded={show} aria-controls={"members-"+p.id} onClick={()=>expand(ids=>show?ids.filter(id=>id!==p.id):[...ids,p.id])}>
       <ChevronRight/><Folder/><strong>{p.name}</strong>
       <small>{total} {total===1?'participante':'participantes'}{pending?' · '+pending+' pendientes':''}</small>
      </button>
      {!!p.owned&&<button className="btn small" aria-label={'Invitar a '+p.name} onClick={()=>open({...p,kind:'invite'})}><UserPlus/>Invitar</button>}
     </div>
     <div id={"members-"+p.id} className="members" inert={!show} data-open={show}><div>{members.map(r=><div className="participant" key={r.username}>
      <span aria-hidden="true">{r.username[0].toUpperCase()}</span>
      <strong>{r.username}</strong><small>{{owner:'Propietario',member:'Participante',invited:'Invitación pendiente'}[r.state]}</small>
      {!!p.owned&&r.state!=='owner'&&<button onClick={()=>open({...r,kind:'remove'})}>{r.state==='invited'?'Cancelar invitación':'Retirar'}</button>}
     </div>)}</div></div>
    </section>
   })}
  </div>
  {modal&&<dialog onClick={backdrop} className="project-dialog" aria-labelledby="project-heading" ref={dialog} onCancel={()=>open(null)}>
   <form onSubmit={submit}>
    <header><h2 id="project-heading">{invite?'Invitar a '+modal.name:remove?'Retirar acceso':'Nuevo proyecto'}</h2><button type="button" aria-label="Cerrar" onClick={()=>open(null)}><X/></button></header>
    {remove?<p>¿Retirar a {modal.username} de {modal.name}?</p>:invite?<><label>Usuario registrado
      <input name="value" required autoComplete="off" placeholder="Buscar por nombre de usuario" value={term} onChange={e=>{search(e.target.value);setError('')}} role="combobox" aria-expanded={!!matches.length} aria-controls="candidates" aria-activedescendant={cursor>=0?'candidate-'+cursor:undefined}
      onKeyDown={e=>{if(matches.length&&['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();highlight(i=>e.key==='ArrowDown'?(i+1)%matches.length:i<=0?matches.length-1:i-1)}}}/></label>
      <div id="candidates" role="listbox" hidden={!matches.length}>{matches.map((m,i)=><button type="button" role="option" id={'candidate-'+i} aria-selected={i===cursor} key={m.username} onClick={()=>{search(m.username);results([]);highlight(-1);dialog.current.querySelector('input').focus()}}>{m.username}</button>)}</div>
    </>:<label>Nombre del proyecto<input name="value" required autoComplete="off" maxLength={60}/></label>}
    {error&&<p className="error" role="alert">{error}</p>}
    <footer><button className="btn small" type="button" onClick={()=>open(null)}>Cancelar</button>
    <button className={'btn small '+(remove?'danger':'primary')} disabled={busy}>{invite?'Invitar':remove?'Confirmar':'Crear proyecto'}</button></footer>
   </form>
  </dialog>}
 </main>
}