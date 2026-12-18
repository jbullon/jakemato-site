/* Shared reporting workspace. No storage, upload, analytics or external scripts. */
(() => {
  "use strict";
  const C=ReportCore,W=WorkbookExport;
  const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
  function label(text,control){const l=el("label");l.append(el("span",text),control);return l;}
  function select(entries){const s=el("select");for(const [value,text] of entries){const o=el("option",text);o.value=value;s.append(o);}return s;}
  function input(type,value){const i=el("input");i.type=type;i.value=value;return i;}
  function button(text,fn,cls){const b=el("button",text,cls);b.type="button";b.addEventListener("click",fn);return b;}
  function check(text,checked){const i=input("checkbox","");i.checked=checked;const l=el("label",undefined,"report-check");l.append(i,el("span",text));return {i,l};}
  const fmt=n=>n.toLocaleString("en-US");
  let host,data=null;
  function clear(){host=document.getElementById("report-tools");if(host){host.replaceChildren();host.hidden=true;}data=null;}
  function setData(source){
    clear();if(!host||!source.headers.length)return;
    data=source;host.hidden=false;
    const details=el("details",undefined,"report-details"),summary=el("summary","Build a custom report");
    details.append(summary);host.append(details);
    const main=el("div",undefined,"report-body");details.append(main);
    main.append(el("p","Add reporting metrics, pick rows and columns, then export a separate table. The original data stays unchanged.","muted"));
    const rules=[],ruleBox=el("div",undefined,"report-rules");
    const preview=el("div",undefined,"report-preview"),status=el("p","","suite-message");
    status.setAttribute("role","status");preview.hidden=true;
    let report=null,page=0;
    function invalidate(){report=null;preview.hidden=true;status.textContent="Settings changed. Preview your report again.";status.className="suite-message";}
    const sourceEntries=source.headers.map((h,i)=>[String(i),(String(h).trim()||"Column "+(i+1))+" ("+W.columnName(i)+")"]);
    const filterCol=select([["","No filter"],...sourceEntries]),filterOp=select([["eq","Equals"],["contains","Contains"],["blank","Is blank"],["nonblank","Is not blank"]]),filterValue=input("text","");
    filterValue.placeholder="Filter value";
    const start=input("number",1),end=input("number",source.rows.length);
    start.min="1";start.max=String(Math.max(1,source.rows.length));end.min=source.rows.length?"1":"0";end.max=String(source.rows.length);
    start.step=end.step="1";if(!source.rows.length)start.disabled=end.disabled=true;
    const include=check("Include column headers",source.header);
    const columnBox=el("div",undefined,"report-columns");let columns=[];
    function refreshColumns(reset=false){
      const old=columns;const previous=filterCol.value;
      const entries=[...sourceEntries,...rules.map((r,i)=>[String(source.headers.length+i),r.name.value.trim()||"Calculated column "+(i+1)])];
      filterCol.replaceChildren(...select([["","No filter"],...entries]).children);
      filterCol.value=!reset&&entries.some(([v])=>v===previous)?previous:"";
      if(filterCol.value==="")filterCol.selectedIndex=0;
      columnBox.replaceChildren();columns=entries.map(([value,name],index)=>{
        const selected=check(name,reset?true:old[index]?.selected.i.checked??true),numeric=check("Number",reset?false:old[index]?.numeric.i.checked??false);
        numeric.i.setAttribute("aria-label","Export "+name+" as number");
        numeric.i.disabled=!selected.i.checked||index>=source.headers.length;
        selected.i.addEventListener("change",()=>{numeric.i.disabled=!selected.i.checked||index>=source.headers.length;invalidate();});
        numeric.i.addEventListener("change",invalidate);
        const line=el("div",undefined,"report-column");line.append(selected.l,numeric.l);columnBox.append(line);
        return {selected,numeric};
      });
      syncFilter();
    }
    function syncFilter(){
      filterOp.disabled=filterCol.value==="";filterValue.disabled=filterOp.disabled||["blank","nonblank"].includes(filterOp.value);
    }
    function addRule(){
      if(source.headers.length+rules.length>=200||rules.length>=20)return;
      const card=el("div",undefined,"report-rule");
      const name=input("text",""),op=select(Object.entries(C.OPS)),a=select(sourceEntries),b=select(sourceEntries),formatA=select(Object.entries(C.FORMATS)),formatB=select(Object.entries(C.FORMATS)),unit=select([["hours","Hours"],["minutes","Minutes"],["days","Days"]]);
      name.placeholder="e.g. Time to action (hours)";name.maxLength=100;
      if(source.headers.length>1)b.value="1";
      const rule={name,op,a,b,formatA,formatB,unit,card};rules.push(rule);
      const fields=el("div",undefined,"report-fields"),aLabel=label("Start column / A",a),bLabel=label("End column / B",b),fa=label("Start / A date format",formatA),fb=label("End date format",formatB),u=label("Elapsed time unit",unit);
      function sync(){
        const isDate=op.value==="duration"||C.single(op.value);
        fa.hidden=!isDate;fb.hidden=u.hidden=op.value!=="duration";bLabel.hidden=C.single(op.value);
        aLabel.firstChild.textContent=op.value==="duration"?"Start column":C.single(op.value)?"Date column":"Column A";
        bLabel.firstChild.textContent=op.value==="duration"?"End column":"Column B";
      }
      const remove=button("Remove calculation",()=>{rules.splice(rules.indexOf(rule),1);card.remove();refreshColumns(true);updateAdd();invalidate();});
      fields.append(label("New column name",name),label("Calculation",op),aLabel,bLabel,fa,fb,u);card.append(fields,remove);ruleBox.append(card);
      name.addEventListener("change",()=>{refreshColumns();invalidate();});name.addEventListener("input",invalidate);
      for(const e of [op,a,b,formatA,formatB,unit])e.addEventListener("change",()=>{sync();invalidate();});
      sync();refreshColumns();updateAdd();invalidate();
    }
    const add=button("+ Add calculated column",addRule);
    function updateAdd(){add.disabled=source.headers.length+rules.length>=200||rules.length>=20;}
    const calcHead=el("h3","Calculated columns");
    main.append(calcHead,el("p","Elapsed time uses the selected date formats and returns decimal minutes, hours or days. Unzoned dates use wall-clock time; explicit offsets use UTC. Missing or invalid inputs produce blank results. Calculations use source columns only.","muted"),ruleBox,add);
    main.append(el("h3","Select report columns"));
    const picker=el("div",undefined,"report-actions");
    picker.append(button("Select all",()=>{columns.forEach((c,i)=>{c.selected.i.checked=true;c.numeric.i.disabled=i>=source.headers.length;});invalidate();}),button("Select none",()=>{columns.forEach(c=>{c.selected.i.checked=false;c.numeric.i.disabled=true;});invalidate();}));
    main.append(picker,columnBox,el("p","Check Number only for genuine numeric fields. IDs and ambiguous values remain text by default; calculated numeric results are already numbers. Excel will retain leading-zero identifiers as text.","muted"));
    main.append(el("h3","Select rows"));
    const rowFields=el("div",undefined,"report-fields");
    rowFields.append(label("First data row",start),label("Last data row (inclusive)",end),label("Filter by column",filterCol),label("Condition",filterOp),label("Value (case-insensitive)",filterValue));main.append(rowFields,include.l);
    main.append(el("p","Row numbers refer to the current output, not the original file. The range is applied before the optional filter.","muted"));
    for(const e of [start,end,filterCol,filterOp,filterValue,include.i])e.addEventListener("input",()=>{syncFilter();invalidate();});
    const previewButton=button("Preview custom report",build,"primary");
    main.append(previewButton,status,preview);
    const area=el("div",undefined,"table-scroll");area.tabIndex=0;area.setAttribute("role","region");area.setAttribute("aria-label","Custom report preview");
    const table=el("table");table.append(el("thead"),el("tbody"));area.append(table);
    const reportCount=el("p","","muted"),paging=el("div",undefined,"pagination"),pageInfo=el("span");
    const prev=button("← Previous",()=>{page--;render();}),next=button("Next →",()=>{page++;render();});paging.append(prev,pageInfo,next);
    const exportStatus=el("p","","suite-message");exportStatus.setAttribute("role","status");
    const csv=button("Download report CSV ↓",()=>{
      if(!report)return;
      try{const csvText=C.exportCSV(report.output,Rescue.needsEscape);W.save(new Blob([csvText],{type:"text/csv;charset=utf-8"}),source.filename+"-report.csv");exportStatus.textContent="CSV download started. Formula-like text is escaped for safe import.";}catch(e){exportStatus.textContent=e.message;}
    });
    const xlsx=button("Download report Excel ↓",()=>{
      if(!report)return;
      try{const r=W.download(report.output,source.filename+"-report.xlsx",{header:include.i.checked,numericColumns:report.columns.map((c,i)=>columns[c].numeric.i.checked?i:-1).filter(i=>i>=0)});
        exportStatus.textContent="Excel download started."+(r.keptText?" "+fmt(r.keptText)+" values in selected numeric columns were retained as text.":"");
      }catch(e){exportStatus.textContent=e.message;}
    },"primary");
    const actions=el("div",undefined,"report-actions");actions.append(xlsx,csv);preview.append(reportCount,area,paging,actions,exportStatus);
    function render(){
      const pages=Math.max(1,Math.ceil(report.rows.length/20));page=Math.min(Math.max(page,0),pages-1);
      const head=el("tr");for(const h of report.headers){const th=el("th",String(h));th.scope="col";head.append(th);}table.tHead.replaceChildren(head);
      table.tBodies[0].replaceChildren(...report.rows.slice(page*20,(page+1)*20).map(r=>{const tr=el("tr");for(const v of r){const s=String(v??"");tr.append(el("td",s.length>1000?s.slice(0,1000)+"…":s));}return tr;}));
      pageInfo.textContent="Page "+(page+1)+" of "+pages;prev.disabled=page===0;next.disabled=page===pages-1;
      reportCount.textContent=fmt(report.rows.length)+" data rows · "+fmt(report.headers.length)+" columns"+(!include.i.checked?" · headers excluded from download":"");
      csv.disabled=xlsx.disabled=!report.output.length;
    }
    function build(){
      invalidate();status.textContent="";
      try{
        // Read current names even when the user has not blurred the editor yet.
        const r=C.calculate(source.headers,source.rows,rules.map(r=>({name:r.name.value,op:r.op.value,a:+r.a.value,b:+r.b.value,formatA:r.formatA.value,formatB:r.formatB.value,unit:r.unit.value})));
        if(start.value===""||end.value==="")throw Error("Enter both row numbers.");
        report=C.extract(r.headers,r.rows,{columns:columns.flatMap((c,i)=>c.selected.i.checked?[i]:[]),start:+start.value,end:+end.value,header:include.i.checked,filter:filterCol.value===""?null:{column:+filterCol.value,op:filterOp.value,value:filterValue.value}});
        const warnings=r.stats.filter(s=>s.invalid||s.negative).map(s=>s.name+": "+fmt(s.invalid)+" blank or invalid results"+(s.negative?", "+fmt(s.negative)+" negative durations":""));
        status.textContent=warnings.length?"Across the full input: "+warnings.join("; ")+". Review the source values.":"Custom report ready.";
        status.className="suite-message"+(warnings.length?"":" success");
        preview.hidden=false;exportStatus.textContent="";page=0;render();
      }catch(e){status.textContent=e.message||"Unable to build the report.";status.className="suite-message error";}
    }
    refreshColumns(true);updateAdd();status.textContent="";
  }
  window.ReportUI={setData,clear};
})();
