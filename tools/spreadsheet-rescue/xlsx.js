/* A limited, local XLSX tabular-value reader. Never runs formulas, macros or links. */
(() => {
  "use strict";
  const MAX_XML=24*1024*1024, MAX_TOTAL=48*1024*1024;
  function xml(bytes) {
    const str=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
    if(/<!DOCTYPE|<!ENTITY/i.test(str)) throw Error("Unsupported XML declaration in workbook.");
    const doc=new DOMParser().parseFromString(str,"application/xml");
    if(doc.getElementsByTagName("parsererror").length) throw Error("Invalid XML in workbook.");
    return doc;
  }
  const children=(el,name)=>Array.from(el.children).filter(x=>x.localName===name);
  const child=(el,name)=>children(el,name)[0];
  const all=(el,name)=>Array.from(el.getElementsByTagNameNS("*",name));
  function openZip(buffer) {
    const bytes=new Uint8Array(buffer), v=new DataView(buffer), u16=o=>v.getUint16(o,true), u32=o=>v.getUint32(o,true);
    let end=-1;
    for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--){
      if(u32(i)===0x06054b50&&i+22+u16(i+20)===bytes.length){end=i;break;}
    }
    if(end<0||u16(end+4)||u16(end+6)||u16(end+8)!==u16(end+10))throw Error("Not a supported XLSX file (encrypted or split archives aren't supported).");
    const count=u16(end+10), size=u32(end+12), start=u32(end+16);
    if(count>5000||start+size>end)throw Error("Unsupported or damaged XLSX archive.");
    let pos=start, entries=new Map(), total=0;
    for(let i=0;i<count;i++){
      if(pos+46>start+size||u32(pos)!==0x02014b50)throw Error("Invalid workbook archive.");
      const flag=u16(pos+8),method=u16(pos+10),compressed=u32(pos+20),expanded=u32(pos+24),n=u16(pos+28),extra=u16(pos+30),comment=u16(pos+32),offset=u32(pos+42);
      if(pos+46+n+extra+comment>start+size)throw Error("Invalid workbook archive.");
      const name=new TextDecoder().decode(bytes.subarray(pos+46,pos+46+n));
      if(entries.has(name))throw Error("Duplicate workbook archive entries.");
      entries.set(name,{flag,method,compressed,expanded,offset});
      pos+=46+n+extra+comment;
    }
    const cache=new Map();
    return async function read(name) {
      if(cache.has(name)) return cache.get(name);
      const e=entries.get(name);
      if(!e)throw Error("Missing workbook part: "+name);
      if(e.flag&1||e.expanded>MAX_XML||total+e.expanded>MAX_TOTAL||![0,8].includes(e.method))throw Error("Workbook is encrypted, compressed unusually, or too large.");
      const p=e.offset;
      if(p+30>start||u32(p)!==0x04034b50||u16(p+8)!==e.method)throw Error("Invalid workbook archive entry.");
      const off=p+30+u16(p+26)+u16(p+28);
      if(off+e.compressed>start)throw Error("Invalid workbook archive entry.");
      let out;
      if(e.method===0){if(e.compressed!==e.expanded)throw Error("Invalid workbook size.");out=bytes.slice(off,off+e.compressed);}
      else {
        if(typeof DecompressionStream!=="function")throw Error("This browser cannot open Excel files. Save as CSV or use a current browser.");
        const stream=new Blob([bytes.subarray(off,off+e.compressed)]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
        const reader=stream.getReader();let length=0;const chunks=[];
        try {for(;;){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>e.expanded||length>MAX_XML){await reader.cancel();throw Error("Workbook expands beyond its size limit.");}chunks.push(value);}}finally{reader.releaseLock();}
        out=new Uint8Array(length);let cursor=0;for(const c of chunks){out.set(c,cursor);cursor+=c.length;}
      }
      if(out.length!==e.expanded)throw Error("Workbook archive size mismatch.");
      total+=out.length;cache.set(name,out);return out;
    };
  }
  function resolve(target) {
    if(!target||target.includes("\\")||/[?#:]/.test(target))throw Error("Unsupported workbook reference.");
    const parts=target.startsWith("/")?[]:["xl"];
    for(const part of target.split("/")) {
      if(!part||part===".")continue;
      if(part===".."){if(!parts.length)throw Error("Invalid workbook reference.");parts.pop();}
      else parts.push(part);
    }
    return parts.join("/");
  }
  function textOf(el) {
    if(!el)return "";
    return children(el,"t").map(x=>x.textContent).join("")+children(el,"r").map(r=>child(r,"t")?.textContent||"").join("");
  }
  async function open(buffer) {
    const read=openZip(buffer), book=xml(await read("xl/workbook.xml")), rels=xml(await read("xl/_rels/workbook.xml.rels"));
    const relationships=new Map(all(rels,"Relationship").filter(r=>r.getAttribute("TargetMode")!=="External").map(r=>[r.getAttribute("Id"),r]));
    const sheets=all(book,"sheet").map(s=>{
      const id=s.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships","id")||s.getAttribute("r:id");
      const rel=relationships.get(id);
      return rel&&/\/worksheet$/.test(rel.getAttribute("Type"))?{name:s.getAttribute("name"),path:resolve(rel.getAttribute("Target")),hidden:s.getAttribute("state")!==null&&s.getAttribute("state")!=="visible"}:null;
    }).filter(Boolean);
    if(!sheets.length)throw Error("No readable worksheets found.");
    const ss=Array.from(relationships.values()).find(r=>/\/sharedStrings$/.test(r.getAttribute("Type")));
    let strings=[];
    if(ss) strings=all(xml(await read(resolve(ss.getAttribute("Target")))),"si").map(textOf);
    async function sheet(index) {
      const doc=xml(await read(sheets[index].path)), sheetData=all(doc,"sheetData")[0];
      if(!sheetData)throw Error("This sheet has no tabular data.");
      let rows=[], formulas=0, missing=0, width=0, rowNum=0, formatted=0, cells=0;
      for(const row of children(sheetData,"row")){
        let n=Number(row.getAttribute("r")||rowNum+1);
        if(!Number.isInteger(n)||n<=rowNum||n>Rescue.LIMITS.rows)throw Error("Invalid or oversized worksheet row.");
        while(rows.length<n)rows.push([]);
        rowNum=n;let prev=-1;
        for(const c of children(row,"c")){
          const addr=c.getAttribute("r"), match=addr?.match(/^([A-Z]+)(\d+)$/);
          let col=prev+1;
          if(addr){if(!match||Number(match[2])!==n)throw Error("Invalid worksheet cell reference.");col=[...match[1]].reduce((a,ch)=>a*26+ch.charCodeAt(0)-64,0)-1;}
          if(col<=prev||col>=Rescue.LIMITS.columns||++cells>Rescue.LIMITS.cells)throw Error("Worksheet exceeds the current column or cell limit.");
          prev=col;
          const t=c.getAttribute("t"), value=child(c,"v")?.textContent??"";
          let result=value;
          if(child(c,"f")){formulas++;if(!child(c,"v")||value==="")missing++;}
          if(t==="s"){if(!/^\d+$/.test(value)||Number(value)>=strings.length)throw Error("Invalid shared-string reference.");result=strings[Number(value)];}
          else if(t==="inlineStr")result=textOf(child(c,"is"));
          else if(t==="b")result=value==="1"?"TRUE":"FALSE";
          else if(t&& !["n","str","e","d"].includes(t))throw Error("Unsupported worksheet cell type.");
          if(c.hasAttribute("s")&&(!t||t==="n")&&value!=="")formatted++;
          rows[n-1][col]=result; width=Math.max(width,col+1);
          if(width*n>Rescue.LIMITS.cells)throw Error("Worksheet exceeds the current cell limit.");
        }
      }
      return {rows:Rescue.validate(rows),formulas,missing,formatted,merged:all(doc,"mergeCell").length};
    }
    return {sheets,sheet};
  }
  window.RescueXlsx={open};
})();
