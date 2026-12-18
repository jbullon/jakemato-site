/* Spreadsheet Fusion: deterministic, local table alignment and joins. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;else root.Fusion=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const LIMITS={sources:12, rows:50000, columns:200, cells:500000};
  const aliases=[
    ["case number","case no","case #","case id","case identifier","ticket number","ticket #","ticket id"],
    ["date time opened","date opened","opened date","opened at","created date","created at","case opened","opened timestamp"],
    ["date time closed","date closed","closed date","closed at","closed timestamp","case closed"],
    ["priority number","priority","case priority"],
    ["action plan date","action plan date time","action plan timestamp","action plan at","action date"],
    ["time to action","time to action hours","hours to action"],
    ["case type","type"],["case area","area"]
  ];
  const normalize=s=>String(s??"").normalize("NFKC").toLowerCase().replace(/#/g," number ").replace(/[^\p{L}\p{N}]+/gu," ").trim().replace(/\s+/g," ");
  const aliasMap=new Map(aliases.flatMap((group,i)=>group.map(v=>[normalize(v),"alias:"+i])));
  const signature=s=>aliasMap.get(normalize(s))||normalize(s);
  const isBlank=v=>String(v??"").trim()==="";
  function makeSource(id,name,rows,header=true){
    if(!rows.length||!rows[0].length)throw Error("No rows or columns in "+name+".");
    const width=rows.reduce((max,r)=>Math.max(max,r.length),0);
    if(width>LIMITS.columns||rows.length>LIMITS.rows||width*rows.length>LIMITS.cells)throw Error("Source exceeds the per-table size limit.");
    const headers=header?Array.from({length:width},(_,i)=>String(rows[0][i]??"").trim()||"Column "+(i+1)):Array.from({length:width},(_,i)=>"Column "+(i+1));
    const data=(header?rows.slice(1):rows).map(r=>Array.from({length:width},(_,i)=>String(r[i]??"")));
    return {id,name,headers,data,header};
  }
  function uniqueLabel(base,used){
    base=String(base).trim()||"Column";
    let name=base,n=2;
    while(used.has(name.toLowerCase()))name=base+" ("+(n++)+")";
    used.add(name.toLowerCase());return name;
  }
  function propose(sources){
    const targets=[],maps={},usedLabels=new Set();
    for(const source of sources){
      const used=new Set();maps[source.id]=source.headers.map(label=>{
        const sig=signature(label);
        const matches=targets.filter(t=>t.signature===sig&&!used.has(t.id));
        // Only align one unambiguous candidate. Repeated headers stay separate.
        let target=matches.length===1?matches[0]:null;
        if(!target){target={id:"c"+targets.length,label:uniqueLabel(label,usedLabels),signature:sig};targets.push(target);}
        used.add(target.id);return target.id;
      });
    }
    return {targets,maps};
  }
  function validate(sources,targets,maps,key,mode,provenance){
    if(sources.length<2)throw Error("Add at least two tables or worksheets.");
    if(sources.length>LIMITS.sources)throw Error("Only 12 tables can be combined at once.");
    if(sources.reduce((n,s)=>n+s.data.length*s.headers.length,0)>LIMITS.cells)throw Error("Combined inputs exceed 500,000 data cells.");
    const all=new Set(targets.map(t=>t.id)),active=new Set();
    for(const source of sources){
      const map=maps[source.id];
      if(!map||map.length!==source.headers.length)throw Error("Review the mapping for "+source.name+".");
      const used=new Set();
      for(const target of map){
        if(!target)continue;
        if(!all.has(target))throw Error("A mapped column no longer exists.");
        if(used.has(target))throw Error("Two columns from "+source.name+" are mapped to the same output column. Choose distinct columns.");
        used.add(target);active.add(target);
      }
      if(!used.size)throw Error("Map at least one column from "+source.name+".");
      if(mode==="join"&&(!key||!used.has(key)))throw Error("Map the selected key column in every table. Missing key in "+source.name+".");
    }
    const cols=targets.filter(t=>active.has(t.id));
    if(!cols.length)throw Error("No output columns selected.");
    if(cols.length+(provenance?1:0)>LIMITS.columns)throw Error("Output exceeds 200 columns. Exclude unnecessary fields.");
    return cols;
  }
  function build(sources,targets,maps,opts={}){
    const {mode="append",key="",joinType="full",conflictPolicy="block",trimKeys=false,provenance=true}=opts;
    if(!["append","join"].includes(mode)||!["full","left","inner"].includes(joinType)||!["block","first","last"].includes(conflictPolicy))throw Error("Unknown fusion option.");
    const cols=validate(sources,targets,maps,key,mode,provenance);
    const labelSet=new Set(cols.map(c=>c.label.toLowerCase())),headers=cols.map(c=>c.label);
    if(provenance)headers.push(uniqueLabel("Source",labelSet));
    const outCol=new Map(cols.map((c,i)=>[c.id,i])),keyCol=outCol.get(key);
    const rowWidth=headers.length;
    const result={headers,rows:[],rowMeta:[],conflicts:[],conflictCount:0,duplicateGroups:0,duplicateRows:0,blankKeys:0,unmatched:0,omitted:0,inputRows:0,blocked:false};
    const project=(s,r)=>{
      const out=Array(cols.length).fill("");
      maps[s.id].forEach((target,i)=>{if(target)out[outCol.get(target)]=r[i];});
      return out;
    };
    const keyValue=r=>{
      const v=r[keyCol]??"";
      return isBlank(v)?"":trimKeys?v.trim():v;
    };
    const add=(r,names,meta)=>{
      if((result.rows.length+2)*rowWidth>LIMITS.cells||result.rows.length+1>=LIMITS.rows)throw Error("The combined result exceeds 50,000 rows or 500,000 cells. Combine smaller batches.");
      result.rows.push(provenance?[...r,names.join(" | ")]:r.slice());
      result.rowMeta.push(meta);
    };
    result.inputRows=sources.reduce((sum,s)=>sum+s.data.length,0);
    if(mode==="append"){
      const seen=new Map();
      for(const s of sources)for(const raw of s.data){
        const row=project(s,raw),v=keyCol===undefined?"":keyValue(row);
        if(keyCol!==undefined){if(!v)result.blankKeys++;else seen.set(v,(seen.get(v)||0)+1);}
        add(row,[s.name],{label:v||"",type:"appended"});
      }
      for(const count of seen.values())if(count>1){result.duplicateGroups++;result.duplicateRows+=count;}
      if(keyCol!==undefined){
        result.rowMeta.forEach(meta=>{if(meta.label&&seen.get(meta.label)>1)meta.type="duplicate";else if(!meta.label)meta.type="blank key";});
      }
      return result;
    }
    // Unique nonblank key per source is mandatory. Never silently perform a Cartesian join.
    const indexes=[],allKeys=new Set(),blankRows=[];
    for(let i=0;i<sources.length;i++){
      const s=sources[i],index=new Map(),duplicates=new Set();indexes.push(index);
      for(const raw of s.data){
        const row=project(s,raw),k=keyValue(row);
        if(!k){result.blankKeys++;blankRows.push({row,source:i});continue;}
        if(index.has(k))duplicates.add(k);else index.set(k,row);
        allKeys.add(k);
      }
      if(duplicates.size)throw Error("Join key must be unique in each table. "+s.name+" has "+duplicates.size+" repeated nonblank key(s). Use Append to inspect duplicates, or clean this table first.");
    }
    for(const k of allKeys){
      const entries=indexes.map((index,i)=>({row:index.get(k),source:i})).filter(e=>e.row);
      const present=entries.length===sources.length;
      if(!present)result.unmatched++;
      if(joinType==="left"&&!indexes[0].has(k)||joinType==="inner"&&!present){result.omitted++;continue;}
      const values=Array(cols.length).fill(""),origins=Array(cols.length).fill(-1);let conflict=false;
      for(const e of entries){
        for(let c=0;c<cols.length;c++){
          const v=e.row[c];if(isBlank(v))continue;
          if(isBlank(values[c])){values[c]=v;origins[c]=e.source;}
          else if(c!==keyCol&&values[c]!==v){
            conflict=true;result.conflictCount++;
            if(result.conflicts.length<100)result.conflicts.push({key:k,column:cols[c].label,first:values[c],firstSource:sources[origins[c]].name,next:v,nextSource:sources[e.source].name});
            if(conflictPolicy==="last"){values[c]=v;origins[c]=e.source;}
          }
        }
      }
      add(values,entries.map(e=>sources[e.source].name),{label:k,type:conflict?"conflict":present?"matched":"unmatched"});
    }
    for(const e of blankRows){
      if(joinType==="inner"||joinType==="left"&&e.source!==0){result.omitted++;continue;}
      add(e.row,[sources[e.source].name],{label:"",type:"blank key"});
    }
    result.blocked=conflictPolicy==="block"&&result.conflictCount>0;
    return result;
  }
  return {LIMITS,normalize,signature,makeSource,propose,uniqueLabel,build};
});
