(() => {
  "use strict";
  const R=Rescue,F=Fusion,C=SheetCompare,W=WorkbookExport,$=id=>document.getElementById(id),PAGE=20,fmt=n=>n.toLocaleString("en-US");
  const el=(tag,t,cls)=>{const e=document.createElement(tag);if(t!==undefined)e.textContent=t;if(cls)e.className=cls;return e;};
  function option(s,v,t){const o=el("option",t);o.value=v;s.append(o);}
  function msg(id,text,type=""){$(id).textContent=text;$(id).className="suite-message"+(type?" "+type:"");}
  const slots={old:null,new:null};let tables=null,pairs=[],result=null,filtered=[],page=0,inspected=null,busy=false;
  const columnLabel=(h,i)=>h+" ("+C.col(i)+")";
  function keyValue(s){return s.value===""?-1:Number(s.value);}
  function controls(enabled){
    busy=!enabled;
    for(const id of ["old-browse","new-browse","old-remove","new-remove","old-sheet","new-sheet","old-header","new-header","sample","sample-issues","clear","compare","reset-mapping","old-key","new-key","trim-keys","trim-values"])$(id).disabled=!enabled;
    for(const e of $("mapping").querySelectorAll("select"))e.disabled=!enabled;
  }
  function closeInspect(){inspected=null;$("inspect").hidden=true;$("detail-table").tBodies[0].replaceChildren();}
  function clearResult(){result=null;filtered=[];page=0;$("result").hidden=true;$("results-table").tBodies[0].replaceChildren();$("metrics").replaceChildren();$("old-unmapped").replaceChildren();$("new-unmapped").replaceChildren();closeInspect();msg("export-status","");}
  function dirty(){clearResult();msg("config-status","Settings changed. Compare the reports again.");}
  function updateSlot(side){
    const s=slots[side];$(side+"-loaded").hidden=!s;$(side+"-drop").hidden=!!s;
    if(!s){$(side+"-sheet").replaceChildren();return;}
    $(side+"-name").textContent=s.name;$(side+"-header").checked=s.header;
    $(side+"-count").textContent=s.rows?fmt(s.rows.length-(s.header?1:0))+" data rows · "+fmt(s.rows[0].length)+" columns":"Choose a readable worksheet.";
    const select=$(side+"-sheet");select.replaceChildren();$(side+"-sheet-wrap").hidden=!s.book;
    if(s.book){s.book.sheets.forEach((x,i)=>option(select,String(i),x.name+(x.hidden?" (hidden)":"")));select.value=String(s.sheet);}
    $(side+"-header").disabled=!s.rows||busy;
  }
  function clearSlot(side){slots[side]=null;$(side+"-file").value="";updateSlot(side);msg(side+"-status","");resetConfig();}
  function decode(buffer){
    const bytes=new Uint8Array(buffer);let encoding="utf-8";
    if(bytes[0]===255&&bytes[1]===254)encoding="utf-16le";else if(bytes[0]===254&&bytes[1]===255)encoding="utf-16be";
    let text;try{text=new TextDecoder(encoding,{fatal:true}).decode(buffer);}catch(e){throw Error("Save text files as UTF-8 or UTF-16 with a BOM.");}
    if(text.includes("\0"))throw Error("File contains binary data.");return text;
  }
  async function readSheet(side,index){
    const s=slots[side];s.sheet=index;s.rows=null;updateSlot(side);resetConfig();
    const d=await s.book.sheet(index);s.rows=R.validate(d.rows);
    let notes="Stored Excel values only.";
    if(d.formulas)notes+=" "+fmt(d.formulas)+" formula results ("+fmt(d.missing)+" missing caches).";
    if(d.formatted)notes+=" "+fmt(d.formatted)+" formatted numeric cells use underlying values.";
    if(d.merged)notes+=" "+fmt(d.merged)+" merged ranges flattened.";
    if(s.book.sheets[index].hidden)notes+=" Hidden worksheet.";
    updateSlot(side);msg(side+"-status",notes,"success");
  }
  async function load(side,file){
    if(busy||!file)return;controls(false);clearSlot(side);msg("source-status","Choose the earlier and later snapshots, then confirm their matching fields.");msg(side+"-status","Reading file on your device…");
    try{
      const ext=file.name.toLowerCase().split(".").pop();
      if(!["xlsx","csv","tsv"].includes(ext))throw Error("Choose CSV, TSV or XLSX.");
      if(file.size>R.LIMITS.file)throw Error("File exceeds 15 MB.");
      const buffer=await file.arrayBuffer();
      if(ext==="xlsx"){
        const book=await RescueXlsx.open(buffer);slots[side]={name:file.name,book,header:true,rows:null,sheet:Math.max(0,book.sheets.findIndex(x=>!x.hidden))};
        await readSheet(side,slots[side].sheet);
      }else{
        const d=R.detectDelimited(decode(buffer),ext==="tsv"?"\t":undefined);
        slots[side]={name:file.name,rows:d.rows,header:true};updateSlot(side);
        msg(side+"-status","File ready."+(d.ragged?" "+fmt(d.ragged)+" rows padded with blank fields." :""),"success");
      }
    }catch(e){msg(side+"-status",e.message||"Unable to read file.","error");}
    finally{controls(true);updateSlot(side);resetConfig();}
  }
  function keyOptions(select,t){select.replaceChildren();option(select,"","Choose identifier");t.headers.forEach((h,i)=>option(select,String(i),columnLabel(h,i)));select.value="";}
  function resetConfig(){
    clearResult();
    $("config").hidden=!slots.old?.rows||!slots.new?.rows;tables=null;pairs=[];$("mapping").tBodies[0].replaceChildren();
    if($("config").hidden)return;
    try{
      tables=[F.makeSource("old",slots.old.name,slots.old.rows,slots.old.header),F.makeSource("new",slots.new.name,slots.new.rows,slots.new.header)];
      keyOptions($("old-key"),tables[0]);keyOptions($("new-key"),tables[1]);
      const p=C.propose(tables[0].headers,tables[1].headers);
      if(p.key){$("old-key").value=String(p.key.a);$("new-key").value=String(p.key.b);}
      $("compare").disabled=false;resetMapping();msg("config-status","Confirm the identifier and matching fields.");
    }catch(e){msg("config-status",e.message,"error");$("compare").disabled=true;}
  }
  function resetMapping(){
    if(!tables)return;
    const a=keyValue($("old-key")),b=keyValue($("new-key")),p=C.propose(tables[0].headers,tables[1].headers);
    pairs=tables[0].headers.map((_,i)=>({a:i,b:-1}));
    for(const x of p.pairs)if(x.a!==a&&x.b!==b)pairs[x.a].b=x.b;
    renderMapping();dirty();
  }
  function mapped(){return pairs.filter(x=>x.a!==keyValue($("old-key"))&&x.b>=0);}
  function mapMessage(){
    const m=mapped(),seen=new Set(m.map(x=>x.b));
    if(seen.size!==m.length){msg("map-status","A later column is mapped more than once. Choose distinct fields.","error");return;}
    const oldRemaining=tables[0].headers.length-m.length-(keyValue($("old-key"))>=0?1:0),newRemaining=tables[1].headers.length-m.length-(keyValue($("new-key"))>=0?1:0);
    msg("map-status",fmt(m.length)+" matched fields · "+fmt(oldRemaining)+" earlier and "+fmt(newRemaining)+" later fields excluded.");
  }
  function renderMapping(){
    const body=$("mapping").tBodies[0];body.replaceChildren();const a=keyValue($("old-key")),b=keyValue($("new-key"));
    for(const p of pairs){
      if(p.a===a)continue;
      const tr=el("tr"),td=el("td",columnLabel(tables[0].headers[p.a],p.a)),to=el("td"),sel=el("select");sel.setAttribute("aria-label","Compare "+columnLabel(tables[0].headers[p.a],p.a)+" to later column");
      option(sel,"","Exclude field");tables[1].headers.forEach((h,i)=>{if(i!==b)option(sel,String(i),columnLabel(h,i));});
      sel.value=p.b<0?"":String(p.b);sel.addEventListener("change",()=>{p.b=keyValue(sel);dirty();mapMessage();});
      to.append(sel);tr.append(td,to);body.append(tr);
    }
    mapMessage();
  }
  function loadSample(issues){
    if(busy)return;const s=C.sample(issues);
    for(const [side,rows,name] of [["old",s.earlier,"Earlier cases — sample.csv"],["new",s.later,"Later cases — sample.csv"]]){
      slots[side]={name,rows,header:true};$(side+"-file").value="";updateSlot(side);msg(side+"-status","Fictional sample loaded.","success");
    }
    $("trim-keys").checked=$("trim-values").checked=false;resetConfig();
    msg("source-status",issues?"Sample includes a repeated identifier and a blank identifier.":"Sample includes reordered columns and records, two modified cases, one added case and one removed case.","success");
  }
  function compare(){
    if(busy||!tables)return;clearResult();
    try{
      result=C.compare(tables[0],tables[1],{keyA:keyValue($("old-key")),keyB:keyValue($("new-key")),pairs:mapped(),trimKeys:$("trim-keys").checked,trimValues:$("trim-values").checked});
      $("filter").value="changes";$("search").value="";$("export-kind").value="summary";$("result").hidden=false;
      $("result-count").textContent=fmt(tables[0].data.length)+" earlier rows · "+fmt(tables[1].data.length)+" later rows · "+fmt(result.fields.length)+" compared fields";
      for(const [key,label] of Object.entries(C.labels)){
        const btn=el("button");btn.type="button";btn.dataset.status=key;btn.setAttribute("aria-pressed","false");btn.append(el("b",fmt(result.counts[key])),el("span",key==="unresolved"?"Unresolved rows":label));btn.addEventListener("click",()=>{$("filter").value=key;applyFilter();});$("metrics").append(btn);
      }
      const a=result.audit;$("audit-warning").hidden=!result.counts.unresolved;
      $("audit-warning").textContent=fmt(a.duplicateKeys)+" repeated identifier(s); "+fmt(a.blankEarlier+a.blankLater)+" blank identifiers. "+fmt(a.unresolvedEarlier)+" earlier and "+fmt(a.unresolvedLater)+" later rows could not be matched reliably and are excluded from the other counts. Review the unresolved rows before acting.";
      $("schema-diff").hidden=!result.schema.earlier.length&&!result.schema.later.length;$("schema-diff").open=false;
      for(const [id,list] of [["old-unmapped",result.schema.earlier],["new-unmapped",result.schema.later]])$(id).replaceChildren(...(list.length?list:["None"]).map(s=>el("li",s)));
      applyFilter();msg("config-status","Comparison ready.","success");$("result").scrollIntoView({block:"start",behavior:"instant"});
    }catch(e){clearResult();msg("config-status",e.message||"Unable to compare reports.","error");}
  }
  function truncate(s){s=String(s??"");return s.length>1000?s.slice(0,1000)+"… (preview shortened)":s;}
  function tableCell(tr,v,cls){const td=el("td",truncate(v),cls);tr.append(td);return td;}
  function render(){
    const pages=Math.max(1,Math.ceil(filtered.length/PAGE));page=Math.min(Math.max(page,0),pages-1);
    const body=$("results-table").tBodies[0];body.replaceChildren();
    for(const e of filtered.slice(page*PAGE,(page+1)*PAGE)){
      const tr=el("tr"),sum=C.summary(result,e),tag=el("span",sum[0],"cmp-tag "+e.status),status=el("td");status.append(tag);tr.append(status);
      tableCell(tr,sum[1]||"(blank)");tableCell(tr,sum[2]||"—");tableCell(tr,sum[3]||"—");tableCell(tr,e.status==="changed"?sum[4]+" · "+sum[5]:e.status==="unresolved"?sum[6]:e.status==="unchanged"?"0":"—");
      const td=el("td"),btn=el("button",e.status==="unresolved"?"Review issue":"Inspect");btn.type="button";btn.setAttribute("aria-label",(e.status==="unresolved"?"Review issue":"Inspect")+" "+(e.key||"blank identifier")+" · "+(sum[2]?"earlier row "+sum[2]:"later row "+sum[3]));btn.addEventListener("click",()=>{inspected=e;$("all-fields").checked=false;renderInspect();$("inspect").scrollIntoView({block:"nearest",behavior:"instant"});});td.append(btn);tr.append(td);body.append(tr);
    }
    if(!filtered.length){const tr=el("tr"),td=el("td","No records match this filter.");td.colSpan=6;tr.append(td);body.append(tr);}
    $("page-info").textContent="Page "+(page+1)+" of "+pages;$("prev").disabled=page===0;$("next").disabled=page===pages-1;
    $("preview-count").textContent=fmt(filtered.length)+" matching results";$("download").disabled=!filtered.length;msg("export-status","");
  }
  function applyFilter(){
    if(!result)return;filtered=C.select(result,$("filter").value,$("search").value);page=0;closeInspect();
    for(const btn of $("metrics").querySelectorAll("button"))btn.setAttribute("aria-pressed",String(btn.dataset.status===$("filter").value));
    render();
  }
  function renderInspect(){
    const e=inspected;if(!e)return;
    const summary=C.summary(result,e);$("inspect").hidden=false;$("inspect-heading").textContent=(e.key||"Blank identifier")+" — "+summary[0];
    $("inspect-info").textContent="Earlier row: "+(summary[2]||"not matched")+" · Later row: "+(summary[3]||"not matched")+(e.reason?" · "+e.reason+". Correct the identifier in the source and compare again.":"");
    const body=$("detail-table").tBodies[0];body.replaceChildren();
    $("all-fields-wrap").hidden=e.status!=="changed";$("detail-table").parentElement.hidden=e.status==="unresolved";
    for(const line of C.detail(result,e,$("all-fields").checked||e.status==="unchanged")){
      const tr=el("tr");line.slice(4).forEach(v=>tableCell(tr,v));body.append(tr);
    }
  }
  function download(){
    if(!result||!filtered.length)return;
    try{
      const kind=$("export-kind").value,rows=C.exportRows(result,filtered,kind);
      if(rows.length===1){msg("export-status","There are no field-level changes in the selected results. Choose Record summary or adjust the filter.","error");return;}
      const base="spreadsheet-comparison-"+(kind==="summary"?"summary":"changes");
      if($("format").value==="xlsx")W.download(rows,base+".xlsx",{header:true});
      else W.save(new Blob([R.exportCSV(rows).text],{type:"text/csv;charset=utf-8"}),base+".csv");
      msg("export-status","Download started for "+fmt(rows.length-1)+" report rows. Source files unchanged.","success");
    }catch(e){msg("export-status",e.message||"Unable to export comparison.","error");}
  }
  for(const side of ["old","new"]){
    $(side+"-browse").addEventListener("click",()=>$(side+"-file").click());$(side+"-file").addEventListener("change",e=>{const f=e.target.files[0];e.target.value="";load(side,f);});
    $(side+"-remove").addEventListener("click",()=>{if(!busy)clearSlot(side);});
    $(side+"-header").addEventListener("change",()=>{if(!slots[side]?.rows)return;slots[side].header=$(side+"-header").checked;updateSlot(side);resetConfig();});
    $(side+"-sheet").addEventListener("change",async e=>{if(busy||!slots[side]?.book)return;controls(false);try{await readSheet(side,Number(e.target.value));}catch(err){msg(side+"-status",err.message||"Cannot read worksheet.","error");}finally{controls(true);updateSlot(side);resetConfig();}});
    const target=$(side+"-drop");for(const t of ["dragenter","dragover"])target.addEventListener(t,e=>{e.preventDefault();target.classList.add("dragging");});
    for(const t of ["dragleave","drop"])target.addEventListener(t,e=>{e.preventDefault();target.classList.remove("dragging");});
    target.addEventListener("drop",e=>{if(e.dataTransfer.files.length!==1){msg(side+"-status","Drop one file into each slot.","error");return;}load(side,e.dataTransfer.files[0]);});
  }
  window.addEventListener("dragover",e=>{if(e.dataTransfer.types.includes("Files"))e.preventDefault();});
  window.addEventListener("drop",e=>{if(e.dataTransfer.types.includes("Files"))e.preventDefault();});
  $("sample").addEventListener("click",()=>loadSample(false));$("sample-issues").addEventListener("click",()=>loadSample(true));
  $("clear").addEventListener("click",()=>{if(busy)return;clearSlot("old");clearSlot("new");$("trim-keys").checked=$("trim-values").checked=false;msg("source-status","Both snapshots cleared. Add two files or try a sample.");});
  for(const id of ["old-key","new-key","reset-mapping"])$(id).addEventListener(id==="reset-mapping"?"click":"change",resetMapping);
  for(const id of ["trim-keys","trim-values"])$(id).addEventListener("change",dirty);
  $("compare").addEventListener("click",compare);$("filter").addEventListener("change",applyFilter);$("search").addEventListener("input",applyFilter);
  $("prev").addEventListener("click",()=>{page--;closeInspect();render();});$("next").addEventListener("click",()=>{page++;closeInspect();render();});
  $("close-inspect").addEventListener("click",closeInspect);$("all-fields").addEventListener("change",renderInspect);$("download").addEventListener("click",download);
  for(const id of ["export-kind","format"])$(id).addEventListener("change",()=>msg("export-status",""));
})();
