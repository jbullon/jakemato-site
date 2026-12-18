/* Deterministic, local report calculations and extraction. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;else root.ReportCore=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const DAY=86400000;
  const FORMATS={iso:"ISO (YYYY-MM-DD)",mdy:"US (MM/DD/YYYY)",dmy:"Day first (DD/MM/YYYY)",excel1900:"Excel serial (1900 system)",excel1904:"Excel serial (1904 system)"};
  const OPS={duration:"Elapsed time (end − start)",subtract:"Subtract (A − B)",add:"Add (A + B)",multiply:"Multiply (A × B)",percent:"Percentage (A ÷ B × 100)",concat:"Combine text (A + B)",month:"Month (YYYY-MM)",quarter:"Quarter (YYYY-Q#)"};
  function number(value){
    const s=String(value??"").trim();
    if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s))return null;
    const n=Number(s);return Number.isFinite(n)?n:null;
  }
  function date(value,format){
    const s=String(value??"").trim();let y,m,d,h=0,min=0,sec=0,frac=0,zone="",ampm="";
    if(format==="excel1900"||format==="excel1904"){
      const n=number(s);if(n===null||n<0||format==="excel1900"&&Math.floor(n)===60)return null;
      const ms=(format==="excel1900"?Date.UTC(1899,11,31):Date.UTC(1904,0,1))+Math.round((n-(format==="excel1900"&&n>=61?1:0))*DAY);
      return Number.isFinite(ms)&&ms<=Date.UTC(9999,11,31,23,59,59,999)?{ms,zoned:false}:null;
    }
    if(format==="iso"){
      const a=s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?)?$/);
      if(!a)return null;
      y=+a[1];m=+a[2];d=+a[3];h=+(a[4]||0);min=+(a[5]||0);sec=+(a[6]||0);frac=+(a[7]||"").padEnd(3,"0");zone=a[8]||"";
    }else if(format==="mdy"||format==="dmy"){
      const a=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?)?$/i);
      if(!a)return null;
      y=+a[3];m=+(format==="mdy"?a[1]:a[2]);d=+(format==="mdy"?a[2]:a[1]);h=+(a[4]||0);min=+(a[5]||0);sec=+(a[6]||0);ampm=(a[7]||"").toUpperCase();
      if(ampm){if(h<1||h>12)return null;h=h%12+(ampm==="PM"?12:0);}
    }else return null;
    if(y<100||y>9999||m<1||m>12||d<1||d>31||h>23||min>59||sec>59)return null;
    let ms=Date.UTC(y,m-1,d,h,min,sec,frac);
    const verify=new Date(ms);if(verify.getUTCFullYear()!==y||verify.getUTCMonth()!==m-1||verify.getUTCDate()!==d)return null;
    if(zone&&zone!=="Z"){
      const hh=+zone.slice(1,3),mm=+zone.slice(4);if(hh>23||mm>59)return null;
      ms-=(zone[0]==="+"?1:-1)*(hh*60+mm)*60000;
    }
    return {ms,zoned:!!zone};
  }
  const rounded=n=>Number.isFinite(n)?Number(n.toPrecision(15)):"";
  const single=op=>op==="month"||op==="quarter";
  function calculate(headers,rows,rules=[]){
    const names=headers.slice(),used=new Set(names.map(h=>String(h).trim().toLowerCase()));
    if(names.length+rules.length>200||rows.length*(names.length+rules.length)>500000)throw Error("Calculated columns would exceed 200 columns or 500,000 data cells.");
    const parsed=rules.map((r,i)=>{
      const name=String(r.name??"").trim();
      if(!name||used.has(name.toLowerCase()))throw Error("Calculated column "+(i+1)+" needs a unique name.");
      if(!Object.hasOwn(OPS,r.op)||!Number.isInteger(r.a)||r.a<0||r.a>=headers.length||!single(r.op)&&(!Number.isInteger(r.b)||r.b<0||r.b>=headers.length))throw Error("Choose valid source columns for "+name+".");
      if((r.op==="duration"||single(r.op))&&(!Object.hasOwn(FORMATS,r.formatA)||r.op==="duration"&&!Object.hasOwn(FORMATS,r.formatB)))throw Error("Choose date formats for "+name+".");
      if(r.op==="duration"&&!["hours","minutes","days"].includes(r.unit))throw Error("Choose time units for "+name+".");
      used.add(name.toLowerCase());names.push(name);return {...r,name};
    });
    const stats=parsed.map(r=>({name:r.name,invalid:0,negative:0}));
    const body=rows.map(row=>{
      const out=headers.map((_,i)=>row[i]??"");
      parsed.forEach((r,i)=>{
        const a=row[r.a]??"",b=row[r.b]??"";let v="";
        if(r.op==="duration"){
          const start=date(a,r.formatA),end=date(b,r.formatB);
          if(start&&end&&start.zoned===end.zoned){
            const n=(end.ms-start.ms)/({hours:3600000,minutes:60000,days:DAY}[r.unit]);
            if(n<0)stats[i].negative++;
            v=rounded(Math.round(n*100)/100);
          }
        }else if(single(r.op)){
          const x=date(a,r.formatA);
          if(x){const dt=new Date(x.ms),y=String(dt.getUTCFullYear()).padStart(4,"0"),m=dt.getUTCMonth();v=r.op==="month"?y+"-"+String(m+1).padStart(2,"0"):y+"-Q"+(Math.floor(m/3)+1);}
        }else if(r.op==="concat"){if(String(a)!==""||String(b)!=="")v=[a,b].filter(x=>String(x)!=="").join(" ");}
        else{
          const x=number(a),y=number(b);
          if(x!==null&&y!==null){const n=r.op==="add"?x+y:r.op==="subtract"?x-y:r.op==="multiply"?x*y:y!==0?x/y*100:NaN;v=rounded(n);}
        }
        if(v==="")stats[i].invalid++;
        out.push(v);
      });return out;
    });
    return {headers:names,rows:body,stats};
  }
  function extract(headers,rows,{columns,start=1,end=rows.length,filter=null,header=true}={}){
    if(!columns?.length||columns.some(c=>!Number.isInteger(c)||c<0||c>=headers.length))throw Error("Select at least one valid column.");
    if(!Number.isInteger(start)||!Number.isInteger(end)||start<1||end>rows.length||start>end&&!(rows.length===0&&start===1&&end===0))throw Error("Choose a valid inclusive row range.");
    const cols=[...new Set(columns)].sort((a,b)=>a-b);
    if(filter&&(!Number.isInteger(filter.column)||filter.column<0||filter.column>=headers.length||!["eq","contains","blank","nonblank"].includes(filter.op)))throw Error("Choose a valid filter.");
    const matches=row=>{
      if(!filter)return true;
      const v=String(row[filter.column]??""),q=String(filter.value??"");
      if(filter.op==="blank")return v.trim()==="";
      if(filter.op==="nonblank")return v.trim()!=="";
      return filter.op==="eq"?v.toLowerCase()===q.toLowerCase():v.toLowerCase().includes(q.toLowerCase());
    };
    const selected=rows.slice(start-1,end).filter(matches).map(r=>cols.map(c=>r[c]??""));
    const heads=cols.map(c=>headers[c]);
    return {headers:heads,rows:selected,output:header?[heads,...selected]:selected,columns:cols};
  }
  function exportCSV(rows,escapeText){
    const lines=rows.map(row=>row.map(v=>{
      let s=String(v??"");
      if(typeof v!=="number"&&escapeText(s))s="'"+s;
      return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;
    }).join(","));
    return "\uFEFF"+lines.join("\r\n")+(lines.length?"\r\n":"");
  }
  return {FORMATS,OPS,date,number,calculate,extract,single,exportCSV};
});
