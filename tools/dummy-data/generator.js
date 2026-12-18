(() => {
  "use strict";
  const $=id=>document.getElementById(id),PAGE=20,fmt=n=>n.toLocaleString("en-US");
  const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
  let schema=Dummy.template("cases"),generated=null,page=0;
  const dirtyKeys=["duplicates","missing","capitalization","whitespace","dates"];
  function status(text,type=""){$("message").textContent=text;$("message").className="suite-message"+(type?" "+type:"");}
  function dirty(){
    ReportUI.clear();
    generated=null;page=0;$("result").hidden=true;$("table").tHead.replaceChildren();$("table").tBodies[0].replaceChildren();$("export-status").textContent="";
    status("Settings changed. Generate a dataset to preview.");
  }
  function option(select,value,label){const o=el("option",label);o.value=value;select.append(o);}
  function hint(type){return type==="category"?"A|B|C":type==="integer"?"1:100":type==="decimal"?"1:100":type==="id"?"ID-":"Not used";}
  function renderSchema(){
    const body=$("schema-table").tBodies[0];body.replaceChildren();
    schema.forEach((c,i)=>{
      const tr=el("tr"),nTD=el("td"),tTD=el("td"),oTD=el("td"),rTD=el("td");
      const name=el("input");name.type="text";name.maxLength=100;name.value=c.name;name.setAttribute("aria-label","Name of column "+(i+1));
      name.addEventListener("input",()=>{c.name=name.value;dirty();});nTD.append(name);
      const select=el("select");select.setAttribute("aria-label","Data type of column "+(i+1));
      for(const [type,label] of Object.entries(Dummy.TYPES))option(select,type,label);select.value=c.type;tTD.append(select);
      const options=el("input");options.type="text";options.maxLength=1000;options.value=c.options;options.setAttribute("aria-label","Options for column "+(i+1));options.placeholder=hint(c.type);options.disabled=!["id","integer","decimal","category"].includes(c.type);
      options.addEventListener("input",()=>{c.options=options.value;dirty();});oTD.append(options);
      select.addEventListener("change",()=>{c.type=select.value;c.options=c.type==="category"?"A|B|C":"";options.value=c.options;options.placeholder=hint(c.type);options.disabled=!["id","integer","decimal","category"].includes(c.type);dirty();});
      const remove=el("button","Remove","remove-field");remove.type="button";remove.disabled=schema.length===1;remove.setAttribute("aria-label","Remove column "+(i+1));
      remove.addEventListener("click",()=>{schema.splice(i,1);renderSchema();dirty();});rTD.append(remove);tr.append(nTD,tTD,oTD,rTD);body.append(tr);
    });
    $("field-count").textContent=fmt(schema.length)+" / 40 columns";$("add-field").disabled=schema.length>=Dummy.MAX_COLS;
  }
  function generate(){
    dirty();
    try{
      const flags={};for(const k of dirtyKeys)flags[k]=$(k).checked;
      generated=Dummy.generate({columns:schema,rows:$("row-count").value,seed:$("seed").value,start:$("start").value,days:$("days").value,dirty:flags});page=0;
      $("result").hidden=false;
      ReportUI.setData({headers:generated.rows[0],rows:generated.rows.slice(1),header:true,filename:"dummy-data"});
      $("result-count").textContent=fmt(generated.rows.length-1)+" data rows · "+fmt(generated.rows[0].length)+" columns";
      const s=generated.stats;
      $("issue-summary").textContent="Injected: "+fmt(s.duplicates)+" duplicate rows · "+fmt(s.missing)+" missing cells · "+fmt(s.whitespace)+" whitespace changes · "+fmt(s.capitalization)+" capitalization edits · "+fmt(s.dates)+" mixed dates";
      const escape=generated.rows.reduce((n,r)=>n+r.filter(Rescue.needsEscape).length,0);
      $("export-warning").hidden=!escape;$("export-warning").textContent=escape?fmt(escape)+" formula-like text values will be prefixed with an apostrophe in the CSV for safe import.":"";
      render();status("Dataset ready. Preview or download all rows.","success");$("result").scrollIntoView({block:"start",behavior:"instant"});
    }catch(e){status(e.message||"Could not generate the dataset.","error");}
  }
  function cell(tr,value,head=false,cls=""){
    const v=String(value),e=el(head?"th":"td",v.length>1000?v.slice(0,1000)+"…":v||"∅",cls||(!head&&!v?"blank-cell":""));if(head)e.scope="col";tr.append(e);
  }
  function render(){
    if(!generated)return;
    const rows=generated.rows,table=$("table"),head=table.tHead,body=table.tBodies[0];head.replaceChildren();body.replaceChildren();
    const hr=el("tr");cell(hr,"Row",true,"row-num");for(const h of rows[0])cell(hr,h,true);head.append(hr);
    const pages=Math.max(1,Math.ceil((rows.length-1)/PAGE));page=Math.max(0,Math.min(page,pages-1));
    rows.slice(1+page*PAGE,1+(page+1)*PAGE).forEach((r,i)=>{const tr=el("tr");cell(tr,page*PAGE+i+1,false,"row-num");r.forEach(v=>cell(tr,v));body.append(tr);});
    $("page-info").textContent="Page "+(page+1)+" of "+pages;$("prev").disabled=page===0;$("next").disabled=page>=pages-1;
  }
  $("apply-template").addEventListener("click",()=>{schema=Dummy.template($("template").value);renderSchema();dirty();});
  $("add-field").addEventListener("click",()=>{if(schema.length>=Dummy.MAX_COLS)return;let n=schema.length+1;while(schema.some(c=>c.name.toLowerCase()===("column "+n).toLowerCase()))n++;schema.push({name:"Column "+n,type:"text",options:""});renderSchema();dirty();});
  for(const id of ["row-count","seed","start","days",...dirtyKeys])$(id).addEventListener("input",dirty);
  $("new-seed").addEventListener("click",()=>{const bytes=new Uint32Array(2);crypto.getRandomValues(bytes);$("seed").value=Array.from(bytes,x=>x.toString(16).padStart(8,"0")).join("");dirty();});
  $("generate").addEventListener("click",generate);$("prev").addEventListener("click",()=>{page--;render();});$("next").addEventListener("click",()=>{page++;render();});
  $("download-xlsx").addEventListener("click",()=>{
    if(!generated)return;
    try{WorkbookExport.download(generated.rows,"dummy-data.xlsx");$("export-status").textContent="Your Excel download was started.";}catch(e){$("export-status").textContent=e.message;}
  });
  $("download").addEventListener("click",()=>{
    if(!generated)return;
    const csv=Rescue.exportCSV(generated.rows),url=URL.createObjectURL(new Blob([csv.text],{type:"text/csv;charset=utf-8"})),a=el("a");
    a.href=url;a.download="dummy-data.csv";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);$("export-status").textContent="Your CSV download was started.";
  });
  renderSchema();
})();
