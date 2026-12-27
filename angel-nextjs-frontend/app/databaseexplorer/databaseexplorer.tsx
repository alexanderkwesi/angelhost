"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

type Column={name:string;type:string;pk:number;notnull:number;generated:boolean};
type FK={id:number;columns:string[];table:string;refColumns:string[]};
type Table={name:string;columns:Column[];foreignKeys:FK[]};
type Row={key:Record<string,any>;values:any[]};
const TYPES=["TEXT","INTEGER","REAL","NUMERIC","BLOB"];
const show=(v:any)=>v===null?"NULL":typeof v==="object"?(v.int??`BLOB (${v.blob} bytes)`):String(v);
const flex={display:"flex",gap:8,alignItems:"center",flexWrap:"wrap" as const,margin:"10px 0"};

export default function DatabaseExplorer({id,name,onClose}:{id:string;name:string;onClose:()=>void}){
 const [tables,setTables]=useState<Table[]>([]),[current,setCurrent]=useState(""),[rows,setRows]=useState<Row[]>([]),[offset,setOffset]=useState(0),[total,setTotal]=useState(0),[error,setError]=useState("");
 const [edit,setEdit]=useState<{row:number;values:Record<string,string|null>}|null>(null);
 const base=`/api/sqlite/${id}`;
 const table=tables.find(t=>t.name===current);

 async function loadSchema(select=current){const d=await api<{tables:Table[]}>(`${base}/schema`);setTables(d.tables);const next=d.tables.some(t=>t.name===select)?select:d.tables[0]?.name||"";setCurrent(next);return next}
 async function loadRows(t=current,o=offset){if(!t){setRows([]);setTotal(0);return}const d=await api<{rows:Row[];total:number}>(`${base}/rows?table=${encodeURIComponent(t)}&offset=${o}`);setRows(d.rows);setTotal(d.total)}
 useEffect(()=>{loadSchema().catch(e=>setError(e.message))},[]);
 useEffect(()=>{setEdit(null);setRows([]);loadRows().catch(e=>setError(e.message))},[current,offset]);

 async function send(path:string,method:string,body:object){setError("");try{await api(`${base}/${path}`,{method,body:JSON.stringify(body)});return true}catch(e:any){setError(e.message);return false}}
 async function row(method:string,body:object){if(await send("rows",method,{table:current,...body})){setEdit(null);await loadRows()}}
 async function schema(body:any,select=current){if(await send("schema","POST",{table:current,...body})){const next=await loadSchema(select);setEdit(null);await loadRows(next,0);setOffset(0)}}
 const ask=(q:string,v="")=>window.prompt(q,v)?.trim();
 const askType=()=>ask(`Column type: ${TYPES.join(", ")}`,"TEXT")?.toUpperCase();

 function newTable(){const n=ask("New table name");if(n)schema({action:"createTable",table:n},n)}
 function addColumn(){const column=ask("New column name");if(!column)return;const type=askType();if(type)schema({action:"addColumn",column,type})}
 function addLink(e:React.FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget);const [refTable,refColumn]=JSON.parse(String(f.get("target")));schema({action:"addForeignKey",column:f.get("column"),refTable,refColumn})}

 // Diagram: three table boxes per row, one line per foreign key column.
 const W=190,GAP=70,H=22;
 const heights=tables.map(t=>H*(t.columns.length+1));
 const rowH=(r:number)=>Math.max(0,...heights.slice(r*3,r*3+3))+30;
 const pos=(i:number)=>({x:20+(i%3)*(W+GAP),y:10+Array.from({length:Math.floor(i/3)},(_,r)=>rowH(r)).reduce((a,b)=>a+b,0)});
 const totalH=Array.from({length:Math.ceil(tables.length/3)},(_,r)=>rowH(r)).reduce((a,b)=>a+b,20);
 const lines=tables.flatMap((t,i)=>t.foreignKeys.flatMap(fk=>fk.columns.map((c,n)=>{
  const j=tables.findIndex(x=>x.name===fk.table);if(j<0)return null;
  const a=pos(i),b=pos(j),y1=a.y+H*(t.columns.findIndex(x=>x.name===c)+1.5),y2=b.y+H*(tables[j].columns.findIndex(x=>x.name===fk.refColumns[n])+1.5);
  const right=b.x>a.x,x1=a.x+(right?W:0),x2=b.x+(b.x<a.x?W:0),d=right?35:-35;
  return <path key={`${t.name}-${fk.id}-${n}`} d={`M${x1} ${y1} C${x1+d} ${y1},${x2+(b.x<a.x?35:-35)} ${y2},${x2} ${y2}`} fill="none" stroke="currentColor" opacity={.6} markerEnd="url(#arrow)"/>})));

 return <div className="table-card" style={{padding:18,marginTop:16}}>
  <div style={flex}><h3 style={{marginRight:"auto"}}>Tables in {name}</h3><button className="pill" onClick={newTable}>New table</button><button className="pill" onClick={()=>loadSchema().then(t=>loadRows(t)).catch(e=>setError(e.message))}>Reload</button><button className="pill" onClick={onClose}>Close</button></div>
  {error&&<p className="form-message" role="alert">{error}</p>}
  {!tables.length?<p>No tables yet. Select New table to create one.</p>:<div style={{overflow:"auto",maxHeight:420}}><svg width={20+3*(W+GAP)} height={totalH} fontSize={12}>
   <defs><marker id="arrow" viewBox="0 0 8 8" refX="8" refY="4" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0L8 4L0 8z" fill="currentColor"/></marker></defs>
   {tables.map((t,i)=>{const p=pos(i);return <g key={t.name} transform={`translate(${p.x},${p.y})`} onClick={()=>{setCurrent(t.name);setOffset(0)}} style={{cursor:"pointer"}}>
    <rect width={W} height={heights[i]} rx={6} fill="none" stroke="currentColor" strokeWidth={t.name===current?2.5:1}/><text x={8} y={15} fontWeight={700} fill="currentColor">{t.name}</text><line y1={H} y2={H} x2={W} stroke="currentColor"/>
    {t.columns.map((c,n)=><text key={c.name} x={8} y={H*(n+1)+15} fill="currentColor">{c.pk?"🔑 ":""}{c.name} <tspan opacity={.6}>{c.type}</tspan></text>)}</g>})}
   {lines}</svg></div>}

  {table&&<>
   <div style={flex}><b style={{marginRight:"auto"}}>{table.name}</b><button className="pill" onClick={addColumn}>Add column</button><button className="pill" onClick={()=>{const n=ask("Rename table",current);if(n)schema({action:"renameTable",name:n},n)}}>Rename table</button><button className="pill" onClick={()=>{if(confirm(`Delete table ${current} and all its rows?`))schema({action:"dropTable"})}}>Delete table</button></div>
   <div style={flex}>{table.columns.map(c=><span key={c.name} className="pill">{c.name}<button title="Rename column" onClick={()=>{const n=ask("Rename column",c.name);if(n)schema({action:"renameColumn",column:c.name,name:n})}}>✎</button><button title="Delete column" onClick={()=>{if(confirm(`Delete column ${c.name} and its data?`))schema({action:"dropColumn",column:c.name})}}>×</button></span>)}</div>
   <h4>Relationships</h4>
   {!table.foreignKeys.length&&<p>This table has no relationships yet.</p>}
   {table.foreignKeys.map(fk=><div key={fk.id} style={flex}><code>{fk.columns.join(", ")} → {fk.table}({fk.refColumns.join(", ")})</code><button className="pill" onClick={()=>{if(confirm("Remove this relationship?"))schema({action:"dropForeignKey",fkId:fk.id})}}>Remove</button></div>)}
   <form key={current} style={flex} onSubmit={addLink}><select name="column">{table.columns.map(c=><option key={c.name}>{c.name}</option>)}</select><span>references</span><select name="target">{tables.flatMap(t=>t.columns.map(c=><option key={`${t.name}.${c.name}`} value={JSON.stringify([t.name,c.name])}>{t.name}.{c.name}</option>))}</select><button className="pill">Add relationship</button></form>
   <div className="table-scroll"><table><thead><tr>{table.columns.map(c=><th key={c.name}>{c.name}</th>)}<th>ACTIONS</th></tr></thead><tbody>
    {[...rows,...(edit?.row===-1?[{key:{},values:table.columns.map(()=>null)}]:[])].map((r,i)=>{const index=i<rows.length?i:-1,on=edit?.row===index;return <tr key={i}>
     {table.columns.map((c,n)=>{const v=r.values[n],locked=c.generated||(v!==null&&typeof v==="object"&&"blob" in v),typed=edit?.values[c.name];return <td key={c.name}>{on&&!locked?<div style={{display:"flex",gap:4}}><input aria-label={c.name} value={typed!==undefined?typed??"":index<0||v===null?"":show(v)} placeholder={typed===null||(typed===undefined&&index>=0&&v===null)?"NULL":index<0?"default":""} onChange={e=>setEdit({row:index,values:{...edit!.values,[c.name]:e.target.value}})}/><button title="Set to NULL" onClick={()=>setEdit({row:index,values:{...edit!.values,[c.name]:null}})}>∅</button></div>:show(v)}</td>})}
     <td><div style={flex}>{on?<><button className="pill" onClick={()=>row(index<0?"POST":"PATCH",{key:r.key,values:edit!.values})}>Save</button><button className="pill" onClick={()=>setEdit(null)}>Cancel</button></>:<><button className="pill" onClick={()=>setEdit({row:index,values:{}})}>Edit</button><button className="pill" onClick={()=>{if(confirm("Delete this row?"))row("DELETE",{key:r.key})}}>Delete</button></>}</div></td></tr>})}
   </tbody></table></div>
   <div style={flex}><button className="pill" onClick={()=>setEdit({row:-1,values:{}})}>Add row</button><button className="pill" disabled={!offset} onClick={()=>setOffset(offset-50)}>Previous</button><button className="pill" disabled={offset+50>=total} onClick={()=>setOffset(offset+50)}>Next</button><span>{total} row(s)</span></div>
  </>}
 </div>
}