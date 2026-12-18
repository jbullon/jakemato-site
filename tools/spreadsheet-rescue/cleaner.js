/* Spreadsheet Rescue: pure data operations. No I/O, network access or storage. */
(function(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Rescue = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function() {
  "use strict";
  const LIMITS = { file: 15 * 1024 * 1024, rows: 50000, columns: 200, cells: 500000 };
  const blank = v => String(v ?? "").trim() === "";
  function validate(rows) {
    if (!rows.length) throw Error("There are no rows in this file.");
    const width = rows.reduce((m,r)=>Math.max(m,r.length),0);
    if (rows.length > LIMITS.rows || width > LIMITS.columns || rows.length * width > LIMITS.cells) {
      throw Error("This table exceeds the current limit of 50,000 rows, 200 columns or 500,000 cells.");
    }
    if (!width) throw Error("There are no columns in this file.");
    return rows.map(row => Array.from({length:width}, (_,i) => String(row[i] ?? "")));
  }
  function parseDelimited(input, delimiter = ",") {
    const s = input.replace(/^\uFEFF/, "");
    if (!s.length) throw Error("The file is empty.");
    let rows=[], row=[], value="", quoted=false, closed=false, started=false;
    function field() {
      row.push(value); value=""; closed=false; started=false;
      if (row.length>LIMITS.columns) throw Error("Too many columns (maximum 200).");
    }
    function endRow() {
      field(); rows.push(row); row=[];
      if(rows.length>LIMITS.rows) throw Error("Too many rows (maximum 50,000).");
    }
    for (let i=0;i<s.length;i++) {
      const ch=s[i];
      if (quoted) {
        if(ch==='"') {if(s[i+1]==='"'){value+='"';i++;}else{quoted=false;closed=true;}}
        else value+=ch;
      } else if(ch===delimiter) {field();}
      else if(ch==="\r"||ch==="\n") {endRow(); if(ch==="\r"&&s[i+1]==="\n") i++;}
      else if(closed) {throw Error("Unexpected text after a quoted field near row "+(rows.length+1)+". Check the delimiter and CSV format.");}
      else if(ch==='"'&&!started) {quoted=true;started=true;}
      else if(ch==='"') {throw Error("Unexpected quote near row "+(rows.length+1)+". Check the delimiter and CSV format.");}
      else {value+=ch;started=true;}
    }
    if (quoted) throw Error("An opening quote is missing its closing quote. Check the CSV format.");
    if(row.length||value.length||started||closed) endRow();
    const widths = rows.map(r=>r.length);
    const normalized=validate(rows);
    return {rows:normalized, delimiter, ragged:widths.filter(n=>n!==normalized[0].length).length};
  }
  function detectDelimited(text, forced) {
    if(forced) return parseDelimited(text,forced);
    const candidates=[];
    for(const d of [",","\t",";"]) {
      try {
        const parsed=parseDelimited(text,d), width=parsed.rows[0].length;
        // Prefer multiple columns and uniform rows. A one-column file is valid.
        candidates.push({parsed, score:width>1?1000*(1-parsed.ragged/parsed.rows.length)+Math.min(width,50):0});
      } catch (_) {}
    }
    if(!candidates.length) return parseDelimited(text,",");
    candidates.sort((a,b)=>b.score-a.score);
    return candidates[0].parsed;
  }
  function headerNames(values) {
    const used=new Set();
    return values.map((v,i)=>{
      const base=v.trim().replace(/\s+/g," ")||"Column "+(i+1);
      let label=base, n=2;
      while(used.has(label.toLowerCase())) label=base+" ("+(n++)+")";
      used.add(label.toLowerCase()); return label;
    });
  }
  function analyze(rows, hasHeader=true) {
    const data=hasHeader?rows.slice(1):rows;
    const seen=new Set();
    let whitespace=0,emptyRows=0,duplicates=0,emptyCells=0, formulaLike=0;
    for(const row of data) {
      for(const v of row){if(v!==v.trim()) whitespace++; if(blank(v))emptyCells++; if(needsEscape(v))formulaLike++;}
      if(row.every(blank)){emptyRows++;continue;}
      const k=JSON.stringify(row);
      if(seen.has(k)) duplicates++; else seen.add(k);
    }
    const headers=hasHeader?rows[0]:[], fixed=headerNames(headers);
    return {whitespace,emptyRows,duplicates,emptyCells,formulaLike,headersToFix:headers.filter((v,i)=>v!==fixed[i]).length};
  }
  function needsEscape(v) {
    const s=String(v), clean=s.trimStart();
    // Plain signed decimal or scientific numbers aren't expressions.
    if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(clean.trim())) return false;
    return /^[=+\-@＝＋－＠]/.test(clean)||/^[\t\r\n]/.test(s);
  }
  function normalizeDate(v, order) {
    // Only unambiguous ISO or explicitly selected numeric slash dates; no locale/date guessing.
    let y,m,d,match;
    if((match=v.match(/^(\d{4})-(\d{2})-(\d{2})$/))) [,y,m,d]=match;
    else if((match=v.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/))) {
      y=match[3]; m=match[order==="dmy"?2:1]; d=match[order==="dmy"?1:2];
    } else return null;
    y=Number(y);m=Number(m);d=Number(d);
    const leap=y%4===0&&(y%100!==0||y%400===0);
    if(y<1||m<1||m>12||d<1||d>[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][m-1]) return null;
    return String(y).padStart(4,"0")+"-"+String(m).padStart(2,"0")+"-"+String(d).padStart(2,"0");
  }
  function clean(rows, options={}) {
    const hasHeader=options.header!==false, offset=hasHeader?1:0;
    const headers=hasHeader?(options.headers?headerNames(rows[0]):rows[0].slice()):[];
    const seen=new Set(), records=[], removed=[], changed=[];
    let cellsChanged=0, headersChanged=0, emptyRemoved=0, duplicateRemoved=0, dateSkipped=0;
    if(hasHeader) headersChanged=headers.filter((v,i)=>v!==rows[0][i]).length;
    for(let i=offset;i<rows.length;i++){
      const before=rows[i];
      let after=before.slice();
      if(options.trim) after=after.map(v=>v.trim());
      const col=Number(options.column);
      if(options.caseMode&&Number.isInteger(col)&&col>=0&&col<after.length) {
        if(options.caseMode==="upper") after[col]=after[col].toUpperCase();
        if(options.caseMode==="lower") after[col]=after[col].toLowerCase();
      }
      if(options.dateMode&&Number.isInteger(col)&&col>=0&&col<after.length&&!blank(after[col])){
        const normalized=normalizeDate(after[col],options.dateMode);
        if(normalized===null)dateSkipped++;else after[col]=normalized;
      }
      const emptyRow=after.every(blank);
      if(options.empty&&emptyRow){emptyRemoved++;removed.push({index:i,before,after,reason:"Empty row"});continue;}
      const key=JSON.stringify(after);
      if(options.duplicates&&!emptyRow&&seen.has(key)){duplicateRemoved++;removed.push({index:i,before,after,reason:"Duplicate row"});continue;}
      seen.add(key);
      const n=after.filter((v,j)=>v!==before[j]).length;
      const rec={index:i,before,after,changed:n};
      records.push(rec);
      if(n){changed.push(rec);cellsChanged+=n;}
    }
    const output=hasHeader?[headers,...records.map(r=>r.after)]:records.map(r=>r.after);
    return {headers,records,removed,changed,output,cellsChanged,headersChanged,emptyRemoved,duplicateRemoved,dateSkipped};
  }
  function exportCSV(rows) {
    let escaped=0;
    const data=rows.map(row=>row.map(raw=>{
      let v=String(raw);
      if(needsEscape(v)){v="'"+v;escaped++;}
      return /[",\r\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v;
    }).join(",")).join("\r\n");
    return {text:"\uFEFF"+data+(rows.length?"\r\n":""),escaped};
  }
  return {LIMITS,validate,parseDelimited,detectDelimited,headerNames,analyze,needsEscape,normalizeDate,clean,exportCSV};
});
