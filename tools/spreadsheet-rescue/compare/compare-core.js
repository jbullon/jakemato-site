/* Local, key-based spreadsheet snapshot comparison. No input mutation or I/O. */
(function(root,factory){
  const api=factory(typeof module==="object"&&module.exports?require("../fusion/fusion-core"):root.Fusion);
  if(typeof module==="object"&&module.exports)module.exports=api;else root.SheetCompare=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(F){
  "use strict";
  const LIMITS={cells:500000,rows:50000,columns:200};
  const labels={added:"Added",removed:"Removed",changed:"Changed",unchanged:"Unchanged",unresolved:"Unresolved"};
  const blank=v=>String(v??"").trim()==="";
  const valid=(i,headers)=>Number.isInteger(i)&&i>=0&&i<headers.length;
  const value=(row,i)=>String(row[i]??"");
  function signatures(headers){const m=new Map();headers.forEach((h,i)=>{const s=F.signature(h);if(!m.has(s))m.set(s,[]);m.get(s).push(i);});return m;}
  function propose(a,b){
    const am=signatures(a),bm=signatures(b),pairs=[];
    for(const [sig,indices] of am){const right=bm.get(sig);if(sig&&indices.length===1&&right?.length===1)pairs.push({a:indices[0],b:right[0]});}
    pairs.sort((x,y)=>x.a-y.a);
    const identifiers=new Set(["case number","id","record id","order id","order number","sku","product id","employee id","customer id","invoice number","invoice id","account id"].map(F.signature));
    const key=pairs.find(p=>identifiers.has(F.signature(a[p.a])));
    return {pairs,key:key?{...key}:null};
  }
  function validateTable(t){
    if(!t||!Array.isArray(t.headers)||!Array.isArray(t.data)||!t.headers.length||t.headers.length>LIMITS.columns||t.data.length>LIMITS.rows||t.data.length*t.headers.length>LIMITS.cells)throw Error("Choose a table within the 50,000 row, 200 column and 500,000 cell limits.");
    if(t.data.some(r=>!Array.isArray(r)||r.length!==t.headers.length))throw Error("Tables must have consistent column counts.");
  }
  function compare(earlier,later,{keyA,keyB,pairs,trimKeys=false,trimValues=false}={}){
    validateTable(earlier);validateTable(later);
    if(earlier.data.length*earlier.headers.length+later.data.length*later.headers.length>LIMITS.cells)throw Error("Combined inputs exceed 500,000 data cells. Compare smaller tables.");
    if(!valid(keyA,earlier.headers)||!valid(keyB,later.headers))throw Error("Choose an identifier column in both tables.");
    if(!Array.isArray(pairs))throw Error("Review the field mapping.");
    const usedA=new Set([keyA]),usedB=new Set([keyB]);
    const fields=pairs.map(p=>{
      if(!valid(p.a,earlier.headers)||!valid(p.b,later.headers)||usedA.has(p.a)||usedB.has(p.b))throw Error("Each compared column must be mapped once, and cannot be the identifier.");
      usedA.add(p.a);usedB.add(p.b);
      return {a:p.a,b:p.b,nameA:earlier.headers[p.a],nameB:later.headers[p.b]};
    });
    if(!fields.length)throw Error("Map at least one non-identifier field to compare.");
    const label=(t,i)=>t.headers[i]+" ("+col(i)+")";
    const schema={earlier:earlier.headers.flatMap((_,i)=>usedA.has(i)?[]:[label(earlier,i)]),later:later.headers.flatMap((_,i)=>usedB.has(i)?[]:[label(later,i)])};
    const index=(table,key)=>{
      const map=new Map(),missing=[];
      table.data.forEach((r,i)=>{
        const raw=value(r,key),k=blank(raw)?"":trimKeys?raw.trim():raw;
        if(k===""){missing.push(i);return;}
        if(!map.has(k))map.set(k,[]);map.get(k).push(i);
      });
      return {map,missing};
    };
    const a=index(earlier,keyA),b=index(later,keyB),entries=[],counts={added:0,removed:0,changed:0,unchanged:0,unresolved:0},audit={duplicateKeys:0,blankEarlier:a.missing.length,blankLater:b.missing.length,unresolvedEarlier:0,unresolvedLater:0};
    const add=(entry)=>{entries.push(entry);counts[entry.status]++;};
    const unresolved=(k,i,j,reason)=>{if(i!==null)audit.unresolvedEarlier++;if(j!==null)audit.unresolvedLater++;add({key:k,oldIndex:i,newIndex:j,status:"unresolved",changed:[],reason});};
    for(const i of a.missing)unresolved("",i,null,"Blank identifier in earlier table");
    for(const j of b.missing)unresolved("",null,j,"Blank identifier in later table");
    const keys=new Set([...a.map.keys(),...b.map.keys()]);
    const normalize=v=>trimValues?v.trim():v;
    for(const k of keys){
      const ai=a.map.get(k)||[],bi=b.map.get(k)||[];
      if(ai.length>1||bi.length>1){
        audit.duplicateKeys++;
        const reason="Repeated identifier in "+(ai.length>1&&bi.length>1?"both tables":ai.length>1?"earlier table":"later table");
        // All rows on both sides are unresolved, even if the other side is unique.
        for(const i of ai)unresolved(k,i,null,reason);
        for(const j of bi)unresolved(k,null,j,reason);
        continue;
      }
      const i=ai[0]??null,j=bi[0]??null,old=i===null?null:earlier.data[i],now=j===null?null:later.data[j];
      if(!old||!now){add({key:k,oldIndex:i,newIndex:j,status:old?"removed":"added",changed:[],reason:""});continue;}
      const changed=fields.flatMap((f,n)=>normalize(value(old,f.a))===normalize(value(now,f.b))?[]:[n]);
      add({key:k,oldIndex:i,newIndex:j,status:changed.length?"changed":"unchanged",changed,reason:""});
    }
    return {earlier,later,keyA,keyB,fields,entries,counts,audit,schema,trimKeys,trimValues};
  }
  function col(i){let s="";for(i++;i>0;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;}
  function rowNumber(t,i){return i===null?"":String(i+(t.header===false?1:2));}
  function summary(result,e){
    const fields=e.changed.map(i=>result.fields[i].nameA+" ("+col(result.fields[i].a)+")").join("; ");
    return [labels[e.status],e.key,rowNumber(result.earlier,e.oldIndex),rowNumber(result.later,e.newIndex),e.status==="changed"?e.changed.length:e.status==="unchanged"?0:"",fields,e.reason];
  }
  const summaryHeaders=["Status","Identifier","Earlier row","Later row","Changed fields","Changed field names","Issue"];
  const detailHeaders=["Status","Identifier","Earlier row","Later row","Earlier field","Later field","Earlier value","Later value"];
  function detail(result,e,showAll=false){
    if(e.status==="unresolved")return [];
    const old=e.oldIndex===null?null:result.earlier.data[e.oldIndex],now=e.newIndex===null?null:result.later.data[e.newIndex];
    const idx=showAll||e.status==="added"||e.status==="removed"?result.fields.map((_,i)=>i):e.changed;
    return idx.map(i=>{
      const f=result.fields[i];
      return [labels[e.status],e.key,rowNumber(result.earlier,e.oldIndex),rowNumber(result.later,e.newIndex),f.nameA+" ("+col(f.a)+")",f.nameB+" ("+col(f.b)+")",old?value(old,f.a):"",now?value(now,f.b):""];
    });
  }
  function select(result,filter="changes",query=""){
    if(!["all","changes",...Object.keys(labels)].includes(filter))throw Error("Unknown status filter.");
    const q=String(query).toLowerCase();
    return result.entries.filter(e=>(filter==="all"||filter==="changes"&&e.status!=="unchanged"||e.status===filter)&&(!q||e.key.toLowerCase().includes(q)));
  }
  function exportRows(result,entries,kind){
    if(!["summary","details"].includes(kind))throw Error("Unknown export type.");
    const headers=kind==="summary"?summaryHeaders:detailHeaders,rows=[headers.slice()];
    function push(row){if(rows.length>=LIMITS.rows||(rows.length+1)*headers.length>LIMITS.cells)throw Error("This export exceeds 50,000 rows or 500,000 cells. Filter by status or identifier to export a smaller report.");rows.push(row);}
    for(const e of entries){
      if(kind==="summary")push(summary(result,e));else for(const line of detail(result,e))push(line);
    }
    return rows;
  }
  function sample(issues=false){
    const earlier=[["Case Number","Date/Time Opened","Priority Number","Type","Area","Action Plan Date"],["0001","2026-11-01 09:00:00","2","Incident","Reporting","2026-11-01 11:00:00"],["0002","2026-11-02 10:00:00","3","Request","Billing",""],["0003","2026-11-03 08:00:00","2","Question","Access","2026-11-03 09:30:00"],["0004","2026-11-05 13:00:00","1","Incident","Inventory","2026-11-05 13:30:00"],["0005","2026-11-06 15:00:00","4","Request","Reporting",""]];
    // Reordered columns, synonymous headers, and reordered records.
    const later=[["Case #","Area","Opened At","Priority","Case Type","Action Date"],["0003","Access","2026-11-03 08:00:00","2","Question","2026-11-03 09:30:00"],["0001","Reporting","2026-11-01 09:00:00","1","Incident","2026-11-01 11:00:00"],["0005","Reporting","2026-11-06 15:00:00","4","Request",""],["0002","Billing","2026-11-02 10:00:00","3","Request","2026-11-02 13:15:00"],["0006","Inventory","2026-11-07 08:00:00","2","Incident","2026-11-07 09:00:00"]];
    if(issues){later.push(["0001","Reporting","2026-11-01 09:00:00","2","Incident",""]);earlier.push(["","2026-11-08 09:00:00","2","Request","Billing",""]);}
    return {earlier,later};
  }
  return {LIMITS,labels,propose,compare,summary,detail,select,exportRows,summaryHeaders,detailHeaders,col,rowNumber,sample};
});
