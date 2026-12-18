(() => {
  "use strict";
  const $=id=>document.getElementById(id);
  const fmt=n=>n.toLocaleString("en-US");
  const fixed=["trim","empty","duplicates","headers"];
  const PAGE=20, MAX_PREVIEW=1000;
  let source=null, rows=null, result=null, mode="cleaned", page=0, generation=0;
  function message(text,error=false){$("message").textContent=text;$("message").classList.toggle("error",error);}
  function option(select,value,label){const el=document.createElement("option");el.value=value;el.textContent=label;select.append(el);}
  function resetControls(){
    for(const key of fixed)$(key).checked=false;
    $("case").value="";$("date").value="";$("header-row").checked=true;$("delimiter").value="auto";
  }
  function clear(){
    ReportUI.clear();
    generation++;source=null;rows=null;result=null;mode="cleaned";page=0;
    $("file").value="";$("file-settings").hidden=true;$("workspace").hidden=true;
    $("sheet").replaceChildren();$("column").replaceChildren();$("filename").textContent="";
    $("preview-table").tHead.replaceChildren();$("preview-table").tBodies[0].replaceChildren();
    $("import-warning").textContent="";$("export-status").textContent="";
    resetControls();message("No upload, sign-in, or analytics scripts on this page.");
    $("browse").focus();
  }
  function start(name){
    ReportUI.clear();
    generation++;source=null;rows=null;result=null;mode="cleaned";page=0;
    $("file-settings").hidden=true;$("workspace").hidden=true;
    $("preview-table").tHead.replaceChildren();$("preview-table").tBodies[0].replaceChildren();
    $("sheet").replaceChildren();$("column").replaceChildren();
    resetControls();$("export-status").textContent="";message("Reading "+name+" on your device…");return generation;
  }
  function configureSource(){
    $("filename").textContent=source.name;
    $("file-settings").hidden=false;
    $("sheet-wrap").hidden=source.type!=="xlsx";
    $("delimiter-wrap").hidden=source.type!=="text";
  }
  function setupColumns(){
    const select=$("column"), old=select.value;
    select.replaceChildren();
    const names=$("header-row").checked?rows[0]:rows[0].map((_,i)=>"Column "+(i+1));
    names.forEach((name,i)=>option(select,String(i),(name.trim()||"Column "+(i+1))+" · "+(i+1)));
    if([...select.options].some(o=>o.value===old)) select.value=old;
    $("headers").disabled=!$("header-row").checked;
    if($("headers").disabled)$("headers").checked=false;
  }
  function accept(data){
    rows=data.rows;page=0;mode="cleaned";$("workspace").hidden=false;
    $("file-info").textContent=source.type==="xlsx"?"Excel values · one worksheet":"Delimited text · "+(data.delimiter==="\t"?"tab":data.delimiter===";"?"semicolon":"comma")+" separated";
    const notes=[];
    if(source.type==="xlsx"){
      notes.push("Only stored values will be exported as CSV. Workbook formatting and formulas are not preserved.");
      if(data.formulas)notes.push(fmt(data.formulas)+" formula cells use stored results; "+fmt(data.missing)+" have no cached result and may be blank.");
      if(data.formatted)notes.push(fmt(data.formatted)+" formatted numeric cells use underlying values (dates, currency or leading-zero IDs may look different).");
      if(data.merged)notes.push(fmt(data.merged)+" merged ranges are flattened, without filling empty cells.");
      if(source.book.sheets[Number($("sheet").value)]?.hidden)notes.push("This worksheet is hidden in the source workbook.");
    }else if(data.ragged)notes.push(fmt(data.ragged)+" rows had fewer fields than the widest row and were padded with empty cells. Verify the delimiter.");
    $("import-warning").textContent=notes.join(" ");$("import-warning").hidden=!notes.length;
    setupColumns();updateQuality();calculate();message("File ready. Select the fixes you want to apply.");
  }
  async function loadFile(file){
    if(!file)return;
    const ticket=start(file.name);
    try{
      if(file.size>Rescue.LIMITS.file)throw Error("This file exceeds the 15 MB limit.");
      const ext=file.name.toLowerCase().split(".").pop();
      if(!["xlsx","csv","tsv"].includes(ext))throw Error("Choose a CSV, TSV or .xlsx file. Older .xls and macro-enabled workbooks are not supported.");
      const buffer=await file.arrayBuffer();
      if(ticket!==generation)return;
      if(ext==="xlsx"){
        const book=await RescueXlsx.open(buffer);
        if(ticket!==generation)return;
        source={type:"xlsx",name:file.name,book};
        configureSource();
        book.sheets.forEach((s,i)=>option($("sheet"),String(i),s.name+(s.hidden?" (hidden)":"")));
        await refreshSource();
      }else{
        const bytes=new Uint8Array(buffer);
        let encoding="utf-8";
        if(bytes[0]===255&&bytes[1]===254)encoding="utf-16le";
        if(bytes[0]===254&&bytes[1]===255)encoding="utf-16be";
        let text;
        try{text=new TextDecoder(encoding,{fatal:true}).decode(buffer);}catch(_){throw Error("Text encoding not supported. Save the file as UTF-8 CSV or UTF-16 with a BOM.");}
        if(text.includes("\0"))throw Error("The file contains binary data rather than plain delimited text.");
        source={type:"text",name:file.name,text};
        configureSource();
        if(ext==="tsv")$("delimiter").value="tab";
        await refreshSource();
      }
    }catch(e){if(ticket===generation){rows=null;result=null;$("workspace").hidden=true;message(e.message||"Unable to read this file.",true);}}
  }
  async function refreshSource(){
    ReportUI.clear();
    if(!source)return;
    const ticket=++generation;
    rows=null;result=null;$("workspace").hidden=true;message("Reading selected data…");
    try{
      let data;
      if(source.type==="xlsx")data=await source.book.sheet(Number($("sheet").value));
      else {const val=$("delimiter").value;data=Rescue.detectDelimited(source.text,val==="auto"?undefined:val==="tab"?"\t":val);}
      if(ticket!==generation)return;
      accept(data);
    }catch(e){if(ticket===generation)message(e.message||"Unable to read the selected data.",true);}
  }
  function updateQuality(){
    const a=Rescue.analyze(rows,$("header-row").checked);
    $("m-whitespace").textContent=fmt(a.whitespace);$("m-duplicates").textContent=fmt(a.duplicates);
    $("m-empty").textContent=fmt(a.emptyRows);$("m-blanks").textContent=fmt(a.emptyCells);
    $("data-size").textContent=fmt(rows.length-($("header-row").checked?1:0))+" data rows · "+fmt(rows[0].length)+" columns";
  }
  function calculate(){
    if(!rows)return;
    const opt={header:$("header-row").checked,column:$("column").value,caseMode:$("case").value,dateMode:$("date").value};
    for(const k of fixed)opt[k]=$(k).checked;
    result=Rescue.clean(rows,opt);page=0;
    $("change-stats").textContent=fmt(result.cellsChanged+result.headersChanged)+" cells or headers changed · "+fmt(result.emptyRemoved+result.duplicateRemoved)+" rows removed"+(result.dateSkipped?" · "+fmt(result.dateSkipped)+" dates left unchanged":"");
    const escaped=result.output.reduce((sum,r)=>sum+r.filter(Rescue.needsEscape).length,0);
    $("export-warning").hidden=escaped===0;
    $("export-warning").textContent=escaped?fmt(escaped)+" potentially formula-like values will receive a leading apostrophe in the CSV download to prevent spreadsheet formula execution. The preview shows the original text.":"";
    $("export-info").textContent=fmt(result.records.length)+" data rows · "+fmt(rows[0].length)+" columns · Excel or UTF-8 CSV";
    $("download").disabled=$("download-xlsx").disabled=result.output.length===0;
    const header=$("header-row").checked;
    const reportHeaders=header?result.headers:rows[0].map((_,i)=>"Column "+WorkbookExport.columnName(i));
    ReportUI.setData({headers:reportHeaders,rows:result.records.map(r=>r.after),header,filename:source.name.replace(/\.[^.]+$/,"")+"-cleaned"});
    $("export-status").textContent="";
    render();
  }
  function shorten(v){return v.length>MAX_PREVIEW?v.slice(0,MAX_PREVIEW)+"… (preview shortened)":v;}
  function cell(tr,text,className,header=false){
    const td=document.createElement(header?"th":"td");
    if(header)td.scope="col";
    if(className)td.className=className;
    td.textContent=shorten(String(text));
    tr.append(td);return td;
  }
  function render(){
    if(!result)return;
    const hasHeader=$("header-row").checked;
    const thead=$("preview-table").tHead,tbody=$("preview-table").tBodies[0];
    thead.replaceChildren();tbody.replaceChildren();
    for(const t of ["original","cleaned","changes"])$("tab-"+t).setAttribute("aria-pressed",String(t===mode));
    let records, headers=hasHeader?(mode==="original"?rows[0]:result.headers):rows[0].map((_,i)=>"Column "+(i+1));
    if(mode==="original") records=rows.slice(hasHeader?1:0).map((r,i)=>({index:i+(hasHeader?1:0),before:r,after:r}));
    else if(mode==="changes"){
      records=[...result.changed,...result.removed].sort((a,b)=>a.index-b.index);
      if(hasHeader&&result.headersChanged)records.unshift({index:0,before:rows[0],after:result.headers,header:true});
    }else records=result.records;
    const pages=Math.max(1,Math.ceil(records.length/PAGE));page=Math.min(page,pages-1);
    $("preview-count").textContent=fmt(records.length)+" "+(mode==="changes"?"changed or removed rows":"data rows");
    $("preview-info").textContent=mode==="changes"?"Changed cells show old and new values; removed rows show the reason. Row numbers refer to the source.":mode==="cleaned"?"Highlighted cells have changed. Row numbers refer to the original file.":"Original stored values before any selected fixes.";
    const hr=document.createElement("tr");cell(hr,"Row","row-num",true);if(mode==="changes")cell(hr,"Status","",true);
    headers.forEach((v,i)=>cell(hr,v||"Column "+(i+1),"",true));thead.append(hr);
    for(const r of records.slice(page*PAGE,(page+1)*PAGE)){
      const tr=document.createElement("tr");cell(tr,r.index+1,"row-num");
      if(mode==="changes")cell(tr,r.reason||(r.header?"Headers":"Edited"),r.reason?"removed-cell":"");
      const show=mode==="original"||r.reason?r.before:r.after;
      show.forEach((v,j)=>{
        const changed=!r.reason&&r.before[j]!==r.after[j]&&mode!=="original";
        const td=cell(tr,v===""?"∅":v,r.reason?"removed-cell":changed?"changed-cell":v===""?"blank-cell":"");
        if(changed&&mode==="changes"){const old=document.createElement("span");old.className="before-value";old.textContent=shorten(r.before[j]||"∅");td.prepend(old);}
      });tbody.append(tr);
    }
    if(!records.length){const tr=document.createElement("tr"),td=cell(tr,mode==="changes"?"No edits or removed rows yet. Select a fix to see changes.":"No data rows to display.","");td.colSpan=headers.length+(mode==="changes"?2:1);tbody.append(tr);}
    $("page-info").textContent="Page "+(page+1)+" of "+pages;
    $("prev").disabled=page===0;$("next").disabled=page>=pages-1;
  }
  $("browse").addEventListener("click",()=>$("file").click());
  $("file").addEventListener("change",e=>{const file=e.target.files[0];e.target.value="";loadFile(file);});
  const drop=$("drop-zone");
  for(const event of ["dragenter","dragover"])drop.addEventListener(event,e=>{e.preventDefault();drop.classList.add("dragging");});
  for(const event of ["dragleave","drop"])drop.addEventListener(event,e=>{e.preventDefault();drop.classList.remove("dragging");});
  drop.addEventListener("drop",e=>{if(e.dataTransfer.files.length!==1){message("Choose one spreadsheet at a time.",true);return;}loadFile(e.dataTransfer.files[0]);});
  // Prevent accidental navigation when a file is dropped outside the drop zone.
  window.addEventListener("dragover",e=>{if(e.dataTransfer.types.includes("Files"))e.preventDefault();});
  window.addEventListener("drop",e=>{if(e.dataTransfer.types.includes("Files"))e.preventDefault();});
  $("sample").addEventListener("click",()=>{
    start("sample-orders.csv");
    source={type:"text",name:"sample-orders.csv",text:' Order ID ,Customer,Status,Order date,Amount,Notes\r\n0012,  Mira Chen  , shipped ,12/4/2026,29.95,"Priority, fragile"\r\n0013,Jordan Hall,PENDING,12/5/2026,15,\r\n0013,Jordan Hall,PENDING,12/5/2026,15,\r\n,,,,,\r\n0014,Sam Rivera, shipped ,12/6/2026,42.50,"Gift order"\r\n0015,  Alex Morgan ,pending,12/8/2026,9.99,\r\n0016,Kim Wu,SHIPPED,12/9/2026,-12.5,Refund\r\n'};
    configureSource();refreshSource();
  });
  $("clear").addEventListener("click",clear);
  $("sheet").addEventListener("change",refreshSource);$("delimiter").addEventListener("change",refreshSource);
  $("header-row").addEventListener("change",()=>{if(rows){setupColumns();updateQuality();calculate();}});
  for(const id of [...fixed,"column","case","date"])$(id).addEventListener("change",calculate);
  $("reset").addEventListener("click",()=>{for(const k of fixed)$(k).checked=false;$("case").value="";$("date").value="";calculate();});
  for(const t of ["original","cleaned","changes"])$("tab-"+t).addEventListener("click",()=>{mode=t;page=0;render();});
  $("prev").addEventListener("click",()=>{page--;render();});$("next").addEventListener("click",()=>{page++;render();});
  $("download-xlsx").addEventListener("click",()=>{
    if(!result||!result.output.length)return;
    try{WorkbookExport.download(result.output,source.name.replace(/\.[^.]+$/,"")+"-cleaned.xlsx",{header:$("header-row").checked});$("export-status").textContent="Your Excel download was started. A new workbook was created; original formatting and formulas are not retained.";}
    catch(e){$("export-status").textContent=e.message;}
  });
  $("download").addEventListener("click",()=>{
    if(!result||!result.output.length)return;
    const csv=Rescue.exportCSV(result.output),url=URL.createObjectURL(new Blob([csv.text],{type:"text/csv;charset=utf-8"}));
    const link=document.createElement("a");link.href=url;link.download=source.name.replace(/\.[^.]+$/,"")+"-cleaned.csv";
    document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
    $("export-status").textContent="Your CSV download was started. The source file was not modified.";
  });
})();
