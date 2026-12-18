(() => {
  "use strict";
  const $=id=>document.getElementById(id), F=Fusion, R=Rescue, PAGE=20;
  const fmt=n=>n.toLocaleString("en-US"), maxFileBytes=30*1024*1024;
  let sources=[],books=[],files=[],serial=0,targets=[],maps={},result=null,page=0,busy=false;
  const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
  const button=(name,fn)=>{const b=el("button",name);b.type="button";b.addEventListener("click",fn);return b;};
  function option(select,value,label){const o=el("option",label);o.value=value;select.append(o);}
  function status(id,text,type=""){const e=$(id);e.textContent=text;e.className="suite-message"+(type?" "+type:"");}
  function setBusy(value){
    busy=value;
    for(const id of ["browse","sample-append","sample-join","clear","build","reset-mapping","add-column"])$(id).disabled=value;
    for(const e of document.querySelectorAll("#source-list button,#source-list input,#workbooks button,#workbooks select"))e.disabled=value;
  }
  function clearResult(){
    ReportUI.clear();
    result=null;page=0;$("result").hidden=true;$("table").tHead.replaceChildren();$("table").tBodies[0].replaceChildren();
    $("conflicts").tHead.replaceChildren();$("conflicts").tBodies[0].replaceChildren();$("export-status").textContent="";
  }
  function dirty(){
    clearResult();status("config-message","Settings changed. Preview the combined table again.");
  }
  function getTables(){return sources.map(s=>F.makeSource(s.id,s.name,s.rows,s.header));}
  function sourceLabel(name){const used=new Set(sources.map(s=>s.name.toLowerCase()));return F.uniqueLabel(name,used);}
  function addSource(name,rows,notes,fileId,sheetIndex=null){
    if(sources.length>=F.LIMITS.sources)throw Error("Up to 12 tables can be combined at once.");
    const validated=R.validate(rows);
    const cells=validated.length*validated[0].length+sources.reduce((n,s)=>n+s.rows.length*s.rows[0].length,0);
    if(cells>F.LIMITS.cells)throw Error("Combined input tables exceed 500,000 cells.");
    if(validated[0].length+sources.reduce((n,s)=>n+s.rows[0].length,0)>400)throw Error("Combined source columns exceed 400. Split very wide reports into smaller batches.");
    sources.push({id:"s"+(++serial),name:sourceLabel(name),rows:validated,header:true,notes,fileId,sheetIndex});
  }
  function renderSources(){
    const list=$("source-list");list.replaceChildren();
    for(const s of sources){
      const box=el("div",undefined,"suite-source"),left=el("div");
      left.append(el("strong",s.name),el("span",fmt(s.rows.length-(s.header?1:0))+" data rows · "+fmt(s.rows[0].length)+" columns","muted"));
      if(s.notes)left.append(el("p",s.notes,"muted"));
      const label=el("label",undefined,"suite-checkbox"),cb=el("input");
      cb.type="checkbox";cb.checked=s.header;cb.setAttribute("aria-label","First row contains headers for "+s.name);
      cb.addEventListener("change",()=>{s.header=cb.checked;renderSources();resetMappings();});
      label.append(cb,document.createTextNode("First row contains headers"));left.append(label);
      const remove=button("Remove",()=>{sources=sources.filter(x=>x.id!==s.id);pruneFiles();renderSources();resetMappings();});
      remove.setAttribute("aria-label","Remove "+s.name);box.append(left,remove);list.append(box);
    }
    const wb=$("workbooks");wb.replaceChildren();
    for(const b of books){
      const wrap=el("div",undefined,"suite-book"),control=el("div",undefined,"suite-buttons"),select=el("select");
      wrap.append(el("strong",b.name+" · add another worksheet"));
      select.setAttribute("aria-label","Select worksheet from "+b.name);
      b.book.sheets.forEach((s,i)=>{if(!sources.some(x=>x.fileId===b.id&&x.sheetIndex===i))option(select,String(i),s.name+(s.hidden?" (hidden)":""));});
      if(!select.options.length){const note=el("span","All accessible worksheets have been added.","muted");control.append(note);}
      else control.append(select,button("Add worksheet",()=>addWorksheet(b,Number(select.value))));
      const remove=button("Remove workbook",()=>{books=books.filter(x=>x.id!==b.id);sources=sources.filter(x=>x.fileId!==b.id);pruneFiles();renderSources();resetMappings();});
      control.append(remove);wrap.append(control);wb.append(wrap);
    }
    $("source-controls").hidden=!sources.length&&!books.length;
    $("config").hidden=sources.length<2;
    setBusy(busy);
  }
  function pruneFiles(){
    const ids=new Set([...sources.map(s=>s.fileId),...books.map(b=>b.id)]);
    files=files.filter(f=>ids.has(f.id));
  }
  function refreshKey(){
    const sel=$("key"),prev=sel.value,mode=$("mode").value;
    sel.replaceChildren();option(sel,"",mode==="join"?"Choose a shared identifier":"None — do not flag repeated IDs");
    const active=new Set(Object.values(maps).flat().filter(Boolean));
    for(const t of targets)if(active.has(t.id))option(sel,t.id,t.label);
    if([...sel.options].some(o=>o.value===prev)&&prev)sel.value=prev;
    else if(prev==="")sel.value="";
  }
  function initialKey(){
    const preferred=targets.find(t=>t.signature===F.signature("case number"));
    if(preferred)$("key").value=preferred.id;
  }
  function renderMode(){
    const join=$("mode").value==="join";
    $("join-options").hidden=!join;
    $("mode-help").textContent=join?"Match unique record identifiers and fill in their associated fields.":"Stack rows from all sources, aligning fields rather than column positions.";
    $("key-help").textContent=join?"Every source must map a column to the selected identifier.":"Optional. Repeated IDs will be flagged, never removed.";
    refreshKey();
  }
  function renderMaps(){
    const root=$("mappings");root.replaceChildren();
    const wide=sources.reduce((n,s)=>n+s.rows[0].length,0)>80;
    for(const [idx,s] of sources.entries()){
      const table=F.makeSource(s.id,s.name,s.rows,s.header),details=el("details",undefined,"map-group");
      details.open=(!wide&&sources.length<=4)||idx===0;
      details.append(el("summary",s.name+" · "+table.headers.length+" columns"));
      const body=el("div",undefined,"map-body");
      function populate(){
      if(body.childNodes.length)return;
      const scroll=el("div",undefined,"suite-table-scroll"),grid=el("table"),head=el("thead"),hr=el("tr");
      for(const text of ["Source column","Output column"]) {const th=el("th",text);th.scope="col";hr.append(th);}
      head.append(hr);grid.append(head);const tb=el("tbody");
      table.headers.forEach((name,i)=>{
        const tr=el("tr"),td=el("td",name+" · "+(i+1)),mapTD=el("td"),select=el("select");
        select.setAttribute("aria-label","Map "+s.name+" column "+(i+1)+" ("+name+")");
        option(select,"","Exclude column");
        for(const t of targets)option(select,t.id,t.label);
        select.value=maps[s.id][i]||"";
        select.addEventListener("change",()=>{maps[s.id][i]=select.value;refreshKey();dirty();});
        mapTD.append(select);tr.append(td,mapTD);tb.append(tr);
      });
      grid.append(tb);scroll.append(grid);body.append(scroll);}
      if(details.open)populate();
      details.addEventListener("toggle",()=>{if(details.open){if(wide)for(const other of root.querySelectorAll("details[open]"))if(other!==details)other.open=false;populate();}else if(wide)body.replaceChildren();});
      details.append(body);root.append(details);
    }
    renderMode();
  }
  function resetMappings(){
    clearResult();const p=F.propose(getTables());targets=p.targets;maps=p.maps;
    $("key").replaceChildren();renderMaps();initialKey();
    status("config-message",sources.length>=2?"Review the suggested column mappings, then preview the combined table.":"");
  }
  function clearAll(){
    sources=[];books=[];files=[];serial=0;
    $("files").value="";$("mode").value="append";$("join-type").value="full";$("conflict-policy").value="block";$("trim-keys").checked=false;$("provenance").checked=true;
    renderSources();resetMappings();status("message","No uploads, sign-in, or analytics scripts on this page.");
  }
  function notesForSheet(data){
    let notes=["Stored Excel values only; formatting and formulas are not preserved."];
    if(data.formulas)notes.push(fmt(data.formulas)+" formula results ("+fmt(data.missing)+" missing caches).");
    if(data.formatted)notes.push(fmt(data.formatted)+" formatted numeric cells use underlying values.");
    if(data.merged)notes.push(fmt(data.merged)+" merged ranges flattened.");
    return notes.join(" ");
  }
  async function addWorksheet(b,index,alreadyBusy=false){
    if(busy&&!alreadyBusy)return;
    if(!alreadyBusy)setBusy(true);
    try{
      if(sources.some(s=>s.fileId===b.id&&s.sheetIndex===index))throw Error("This worksheet is already selected.");
      const data=await b.book.sheet(index),sheet=b.book.sheets[index];
      addSource(b.name+" · "+sheet.name,data.rows,notesForSheet(data)+(sheet.hidden?" Hidden in workbook.":""),b.id,index);
      renderSources();resetMappings();status("message","Added "+sheet.name+".","success");
    }catch(e){status("message",e.message||"Unable to read worksheet.","error");if(alreadyBusy)throw e;}
    finally{if(!alreadyBusy)setBusy(false);}
  }
  function decode(buffer){
    const bytes=new Uint8Array(buffer);let encoding="utf-8";
    if(bytes[0]===255&&bytes[1]===254)encoding="utf-16le";else if(bytes[0]===254&&bytes[1]===255)encoding="utf-16be";
    let text;try{text=new TextDecoder(encoding,{fatal:true}).decode(buffer);}catch(_){throw Error("Save text files as UTF-8 CSV or UTF-16 with a BOM.");}
    if(text.includes("\0"))throw Error("File contains binary data.");
    return text;
  }
  async function loadFiles(list){
    if(busy||!list.length)return;
    setBusy(true);clearResult();
    const messages=[];
    try{
      for(const file of list){
        if(sources.length>=F.LIMITS.sources){messages.push("Table limit reached (12).");break;}
        const ext=file.name.toLowerCase().split(".").pop();
        try{
          if(!["csv","tsv","xlsx"].includes(ext))throw Error("Choose CSV, TSV or XLSX.");
          if(file.size>R.LIMITS.file)throw Error("File exceeds 15 MB.");
          if(files.reduce((n,f)=>n+f.size,0)+file.size>maxFileBytes)throw Error("Combined file limit is 30 MB; remove a source or clear tables.");
          const buffer=await file.arrayBuffer(),fileId="f"+(++serial);
          if(ext==="xlsx"){
            const book=await RescueXlsx.open(buffer),b={id:fileId,name:file.name,book};
            books.push(b);files.push({id:fileId,size:file.size});
            // Offer every worksheet even when the first fails the table size limit.
            try{const first=Math.max(0,book.sheets.findIndex(s=>!s.hidden));await addWorksheet(b,first,true);}
            catch(e){messages.push(file.name+": "+e.message+" You can try another worksheet.");}
          }else{
            const parsed=R.detectDelimited(decode(buffer),ext==="tsv"?"\t":undefined);
            const delim=parsed.delimiter==="\t"?"tab":parsed.delimiter===";"?"semicolon":"comma";
            addSource(file.name,parsed.rows,delim+"-separated text"+(parsed.ragged?" · "+fmt(parsed.ragged)+" rows padded with blank fields":""),fileId);
            files.push({id:fileId,size:file.size});
          }
        }catch(e){messages.push(file.name+": "+(e.message||"Unable to read file."));}
      }
      renderSources();resetMappings();
      status("message",messages.length?messages.join(" · "):fmt(sources.length)+" table(s) ready. Review column matching.",""+(messages.length?"error":"success"));
    }finally{setBusy(false);}
  }
  function sample(mode){
    if(busy)return;
    clearAll();$("mode").value=mode;
    for(const s of Dummy.sampleTables(mode))addSource(s.name,s.rows,"Fabricated sample report",null);
    renderSources();resetMappings();status("message",mode==="append"?"October and November reports loaded, including one intentionally repeated case ID.":"Case report and action plan report loaded, including unmatched records.","success");
  }
  function numberCard(value,label){const card=el("div");card.append(el("b",fmt(value)),el("span",label));return card;}
  function build(){
    if(busy)return;
    clearResult();
    try{
      result=F.build(getTables(),targets,maps,{mode:$("mode").value,key:$("key").value,joinType:$("join-type").value,conflictPolicy:$("conflict-policy").value,trimKeys:$("trim-keys").checked,provenance:$("provenance").checked});
      const join=$("mode").value==="join";
      $("result").hidden=false;$("filter").value="all";page=0;
      $("result-count").textContent=fmt(result.rows.length)+" data rows · "+fmt(result.headers.length)+" columns";
      const metrics=$("metrics");metrics.replaceChildren(numberCard(result.inputRows,"Input rows"),numberCard(result.rows.length,"Output rows"),numberCard(join?result.conflictCount:result.duplicateGroups,join?"Conflicting values":"Repeated ID groups"),numberCard(result.blankKeys,"Blank identifiers"),numberCard(join?result.unmatched:result.duplicateRows,join?"Unmatched IDs":"Rows with repeated IDs"),numberCard(result.omitted,"Excluded by join type"));
      const warnings=[];
      if(join&&result.conflictCount)warnings.push(result.blocked?"Export blocked until you choose how to resolve conflicting values. Preview currently keeps the first nonblank value.":"Conflicting values resolved using the selected policy; review the conflict list.");
      if(!join&&result.duplicateGroups)warnings.push("Repeated IDs are flagged and retained. No records were deduplicated.");
      if(result.blankKeys)warnings.push("Blank identifiers do not match other blank identifiers.");
      if(result.omitted)warnings.push(fmt(result.omitted)+" unmatched key or blank-key records excluded by the selected join type.");
      if(!join&&!$("key").value)warnings.push("No record identifier selected; repeated IDs were not checked.");
      $("result-warning").hidden=!warnings.length;$("result-warning").textContent=warnings.join(" ");
      $("download").disabled=$("download-xlsx").disabled=result.blocked;
      if(!result.blocked)ReportUI.setData({headers:result.headers,rows:result.rows,header:true,filename:"spreadsheet-fusion"});
      const escapeCount=[result.headers,...result.rows].reduce((sum,r)=>sum+r.filter(R.needsEscape).length,0);
      $("export-warning").hidden=!escapeCount;$("export-warning").textContent=escapeCount?fmt(escapeCount)+" formula-like text values will receive a leading apostrophe in the CSV to prevent formula execution.":"";
      renderResult();renderConflicts();status("config-message","Combined table is ready for review.","success");
      $("result").scrollIntoView({block:"start",behavior:"instant"});
    }catch(e){clearResult();status("config-message",e.message||"Unable to combine the source tables.","error");}
  }
  function cell(tr,value,cls="",head=false){
    const v=String(value??"");const e=el(head?"th":"td",v.length>1000?v.slice(0,1000)+"… (preview shortened)":v||"∅",cls||(!head&&!v?"blank-cell":""));
    if(head)e.scope="col";tr.append(e);return e;
  }
  function renderResult(){
    if(!result)return;
    const table=$("table"),head=table.tHead,body=table.tBodies[0];head.replaceChildren();body.replaceChildren();
    const hr=el("tr");cell(hr,"Row","row-num",true);cell(hr,"Match status","",true);for(const h of result.headers)cell(hr,h,"",true);head.append(hr);
    const flagged=$("filter").value==="flagged",index=[];
    for(let i=0;i<result.rows.length;i++)if(!flagged||!["matched","appended"].includes(result.rowMeta[i].type))index.push(i);
    const pages=Math.max(1,Math.ceil(index.length/PAGE));page=Math.min(Math.max(page,0),pages-1);
    for(const i of index.slice(page*PAGE,(page+1)*PAGE)){
      const meta=result.rowMeta[i],tr=el("tr");
      cell(tr,i+1,"row-num");cell(tr,meta.type,!["matched","appended"].includes(meta.type)?"removed-cell":"");
      for(const v of result.rows[i])cell(tr,v);body.append(tr);
    }
    if(!index.length){const tr=el("tr");const td=cell(tr,"No rows in this view.");td.colSpan=result.headers.length+2;body.append(tr);}
    $("preview-info").textContent=fmt(index.length)+" rows in preview · status column is for review only";
    $("page-info").textContent="Page "+(page+1)+" of "+pages;$("prev").disabled=page===0;$("next").disabled=page>=pages-1;
  }
  function renderConflicts(){
    const table=$("conflicts"),head=table.tHead,body=table.tBodies[0];head.replaceChildren();body.replaceChildren();
    $("conflicts-wrap").hidden=!result.conflictCount;
    $("conflict-info").textContent="Showing "+fmt(result.conflicts.length)+" of "+fmt(result.conflictCount)+" conflicts. Values are listed in source order; each selected policy applies to all conflicting fields.";
    const hr=el("tr");for(const h of ["Identifier","Column","Current value","Source","Other value","Source"])cell(hr,h,"",true);head.append(hr);
    for(const c of result.conflicts){const tr=el("tr");for(const v of [c.key,c.column,c.first,c.firstSource,c.next,c.nextSource])cell(tr,v);body.append(tr);}
  }
  $("browse").addEventListener("click",()=>$("files").click());$("files").addEventListener("change",e=>{const list=Array.from(e.target.files);e.target.value="";loadFiles(list);});
  const drop=$("drop-zone");
  for(const event of ["dragenter","dragover"])drop.addEventListener(event,e=>{e.preventDefault();drop.classList.add("dragging");});
  for(const event of ["dragleave","drop"])drop.addEventListener(event,e=>{e.preventDefault();drop.classList.remove("dragging");});
  drop.addEventListener("drop",e=>loadFiles(Array.from(e.dataTransfer.files)));
  window.addEventListener("dragover",e=>{if(e.dataTransfer.types.includes("Files"))e.preventDefault();});
  window.addEventListener("drop",e=>{if(e.dataTransfer.types.includes("Files"))e.preventDefault();});
  $("sample-append").addEventListener("click",()=>sample("append"));$("sample-join").addEventListener("click",()=>sample("join"));$("clear").addEventListener("click",clearAll);
  $("mode").addEventListener("change",()=>{renderMode();dirty();});
  for(const id of ["key","join-type","conflict-policy","trim-keys","provenance"])$(id).addEventListener("change",dirty);
  $("reset-mapping").addEventListener("click",resetMappings);
  $("add-column").addEventListener("click",()=>{
    const label=$("new-column").value.trim();if(!label){status("config-message","Enter an output column name first.","error");return;}
    if(targets.length>=600){status("config-message","Too many suggested output columns. Map existing columns instead.","error");return;}
    if(targets.some(t=>t.label.toLowerCase()===label.toLowerCase())){status("config-message","That output column already exists; choose it in the mapping list.","error");return;}
    targets.push({id:"custom-"+(++serial),label,signature:F.signature(label)});$("new-column").value="";renderMaps();dirty();
  });
  $("build").addEventListener("click",build);
  $("filter").addEventListener("change",()=>{page=0;renderResult();});$("prev").addEventListener("click",()=>{page--;renderResult();});$("next").addEventListener("click",()=>{page++;renderResult();});
  $("download-xlsx").addEventListener("click",()=>{
    if(!result||result.blocked)return;
    try{WorkbookExport.download([result.headers,...result.rows],"spreadsheet-fusion.xlsx");$("export-status").textContent="Your Excel download was started.";}catch(e){$("export-status").textContent=e.message;}
  });
  $("download").addEventListener("click",()=>{
    if(!result||result.blocked)return;
    const csv=R.exportCSV([result.headers,...result.rows]);const url=URL.createObjectURL(new Blob([csv.text],{type:"text/csv;charset=utf-8"}));const a=el("a");
    a.href=url;a.download="spreadsheet-fusion.csv";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
    $("export-status").textContent="Your consolidated CSV download was started.";
  });
  renderMode();
})();
