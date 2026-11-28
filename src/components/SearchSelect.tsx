import React, { useState } from 'react';
type Option={id:string;name:string};
export function SearchSelect({options,value,onChange,placeholder}:{options:Option[];value:string;onChange:(id:string)=>void;placeholder:string}){
 const [open,setOpen]=useState(false);
 const [query,setQuery]=useState('');
 const [active,setActive]=useState(0);
 const selected=options.find(o=>o.id===value);
 const matches=[{id:'',name:placeholder},...options].filter(o=>o.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
 function choose(id:string){onChange(id);setOpen(false);setQuery('');}
 return <div className="relative min-w-0" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node)){setOpen(false);setQuery('');}}}>
 <input className="input w-full" role="combobox" aria-expanded={open} aria-label={placeholder} placeholder={placeholder} value={open?query:selected?.name||(value?'Недоступная запись':'')} onFocus={()=>{setOpen(true);setQuery('');setActive(0);}} onChange={e=>{setQuery(e.target.value);setOpen(true);setActive(0);}} onKeyDown={e=>{if(e.key==='Escape'){setOpen(false);setQuery('');}else if(e.key==='ArrowDown'){e.preventDefault();setOpen(true);setActive(i=>Math.min(i+1,matches.length-1));}else if(e.key==='ArrowUp'){e.preventDefault();setActive(i=>Math.max(0,i-1));}else if(e.key==='Enter'&&open){e.preventDefault();if(matches[active])choose(matches[active].id);}}}/>
 {open&&<div role="listbox" className="absolute z-50 left-0 right-0 max-h-52 overflow-y-auto bg-white border border-border shadow">{matches.map((o,i)=><button role="option" aria-selected={o.id===value} type="button" key={o.id} className={'block w-full text-left p-2 text-xs '+(i===active?'bg-surface-muted':'')} onMouseDown={e=>e.preventDefault()} onClick={()=>choose(o.id)}>{o.name}</button>)}{!matches.length&&<p className="p-2 text-xs text-ink-muted">Нет совпадений</p>}</div>}
 </div>;
}
