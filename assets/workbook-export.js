/* Minimal standards-based XLSX writer for new, single-sheet tables.
 * All strings are inline text (never executable formulas). No external libraries. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;else root.WorkbookExport=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const MAX_XML=64*1024*1024;
  const encoder=new TextEncoder();
  const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
  function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
  function columnName(n){let s="";for(n++;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;}
  function xmlText(value){
    let s=String(value??"");
    if(s.length>32767)throw Error("A cell exceeds Excel's 32,767-character limit. Export CSV instead.");
    // Reject invalid XML characters, including lone surrogate code units, rather than silently losing data.
    for(const ch of s){const cp=ch.codePointAt(0);if(cp<32&&![9,10,13].includes(cp)||cp>=0xd800&&cp<=0xdfff||cp===0xfffe||cp===0xffff)throw Error("A cell contains characters that cannot be stored safely in this Excel export. Export CSV instead.");}
    // SpreadsheetML recognizes _xHHHH_ sequences. Escape literal underscores so they stay literal.
    return s.replace(/_x[0-9a-fA-F]{4}_/g,m=>"_x005F_"+m.slice(1)).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/\r/g,"&#13;");
  }
  function plainNumber(raw){
    if(typeof raw==="number")return Number.isFinite(raw)&&Math.abs(raw)<=Number.MAX_VALUE?raw:null;
    const s=String(raw??"").trim();
    if(!/^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s))return null;
    const significant=s.replace(/[+\-.]/g,"").replace(/^0+/,"").replace(/0+$/,"");
    if(significant.length>15)return null;
    const n=Number(s);
    if(!Number.isFinite(n)||n===0&&significant.length>0)return null;
    return n;
  }
  function zip(entries){
    const local=[],central=[];let offset=0,centralSize=0;
    for(const [name,content] of entries){
      const filename=encoder.encode(name),data=encoder.encode(content),crc=crc32(data);
      if(data.length>MAX_XML)throw Error("Excel output exceeds the 64 MB worksheet limit. Export a smaller range or CSV.");
      const h=new Uint8Array(30+filename.length),v=new DataView(h.buffer);
      v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(12,33,true);v.setUint32(14,crc,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,filename.length,true);h.set(filename,30);
      const c=new Uint8Array(46+filename.length),w=new DataView(c.buffer);
      w.setUint32(0,0x02014b50,true);w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint16(8,0x800,true);w.setUint16(14,33,true);w.setUint32(16,crc,true);w.setUint32(20,data.length,true);w.setUint32(24,data.length,true);w.setUint16(28,filename.length,true);w.setUint32(42,offset,true);c.set(filename,46);
      local.push(h,data);central.push(c);offset+=h.length+data.length;centralSize+=c.length;
    }
    const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,entries.length,true);e.setUint16(10,entries.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
    const out=new Uint8Array(offset+centralSize+end.length);let pos=0;
    for(const part of [...local,...central,end]){out.set(part,pos);pos+=part.length;}
    return out;
  }
  const decl='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const rootRel="http://schemas.openxmlformats.org/package/2006/relationships";
  const contentTypes=decl+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>';
  const rels=decl+'<Relationships xmlns="'+rootRel+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  const wb=decl+'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="Report" sheetId="1" r:id="rId1"/></sheets></workbook>';
  const wbRels=decl+'<Relationships xmlns="'+rootRel+'"><Relationship Id="rId1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>';
  const styles=decl+'<styleSheet xmlns="'+ns+'"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF245C3C"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  function make(rows,{header=true,numericColumns=[]}={}){
    if(!Array.isArray(rows)||!rows.length)throw Error("No data to export.");
    const width=rows.reduce((m,r)=>Math.max(m,r.length),0);
    if(!width||width>200||rows.length>50001||width*rows.length>500200)throw Error("The Excel export exceeds the current row or cell limit.");
    const numeric=new Set(numericColumns),xmlRows=[];let chars=0,converted=0,keptText=0;
    const cols=Array.from({length:width},(_,i)=>columnName(i));
    for(let r=0;r<rows.length;r++){
      const cells=[];const isHeader=header&&r===0;
      for(let c=0;c<width;c++){
        const raw=rows[r][c]??"",ref=cols[c]+(r+1),style=isHeader?' s="1"':"";
        let value=null;
        if(!isHeader&&typeof raw==="number"){value=plainNumber(raw);if(value===null)throw Error("A calculated number is not finite.");}
        else if(!isHeader&&numeric.has(c)&&String(raw).trim()!==""){
          value=plainNumber(raw);if(value!==null)converted++;else keptText++;
        }
        if(value!==null)cells.push('<c r="'+ref+'"><v>'+String(value)+'</v></c>');
        else if(raw!==""||isHeader)cells.push('<c r="'+ref+'" t="inlineStr"'+style+'><is><t xml:space="preserve">'+xmlText(raw)+'</t></is></c>');
      }
      const line='<row r="'+(r+1)+'">'+cells.join("")+'</row>';chars+=line.length;if(chars>MAX_XML)throw Error("Excel output is too large. Export a smaller range or CSV.");xmlRows.push(line);
    }
    const end=cols[width-1]+rows.length;
    const views=header?'<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>':'<sheetViews><sheetView workbookViewId="0"/></sheetViews>';
    const widths='<cols>'+cols.map((_,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+(header?Math.min(42,Math.max(16,String(rows[0][i]??"").length+3)):18)+'" customWidth="1"/>').join("")+'</cols>';
    const sheet=decl+'<worksheet xmlns="'+ns+'"><dimension ref="A1:'+end+'"/>'+views+widths+'<sheetData>'+xmlRows.join("")+'</sheetData>'+(header&&rows.length>1?'<autoFilter ref="A1:'+end+'"/>':"")+'</worksheet>';
    return {bytes:zip([["[Content_Types].xml",contentTypes],["_rels/.rels",rels],["xl/workbook.xml",wb],["xl/_rels/workbook.xml.rels",wbRels],["xl/styles.xml",styles],["xl/worksheets/sheet1.xml",sheet]]),converted,keptText};
  }
  function download(rows,name,options={}){
    const result=make(rows,options),blob=new Blob([result.bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
    save(blob,name);return result;
  }
  function save(blob,name){
    const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  return {make,download,save,plainNumber,columnName};
});
