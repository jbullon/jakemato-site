"use strict";
const assert=require("node:assert/strict");
const F=require("../tools/spreadsheet-rescue/fusion/fusion-core.js");
const D=require("../tools/dummy-data/generator-core.js");
const R=require("../tools/spreadsheet-rescue/cleaner.js");
const src=(name,rows)=>F.makeSource(name,name,rows,true);
function run(s,opts){
  const p=F.propose(s);return F.build(s,p.targets,p.maps,{...opts,key:opts.key===null?"":p.targets.find(t=>t.signature===F.signature("case number"))?.id});
}
// Header aliases, reordered columns and extra fields align into one output table.
const a=src("October",[["Case Number","Priority","Date/Time Opened"],["001","2","2026-10-01"],["002","1","2026-10-02"]]);
const b=src("November",[["Priority Number","Opened At","Case #","Area"],["3","2026-11-01","003","Access"],["1","2026-11-02","002","Support"]]);
let r=run([a,b],{mode:"append",provenance:true});
assert.deepEqual(r.headers,["Case Number","Priority","Date/Time Opened","Area","Source"]);
assert.deepEqual(r.rows[2],["003","3","2026-11-01","Access","November"]);
assert.equal(r.duplicateGroups,1);assert.equal(r.duplicateRows,2);assert.equal(r.rows.length,4);
assert.equal(r.rowMeta[1].type,"duplicate");assert.equal(r.rowMeta[3].type,"duplicate");
assert.equal(run([a,b],{mode:"append",key:null}).duplicateGroups,0);
// Missing fields preserved and explicitly excluded fields not exported.
const p=F.propose([a,b]);p.maps.November[3]="";
r=F.build([a,b],p.targets,p.maps,{mode:"append",provenance:false});
assert.equal(r.headers.length,3);assert.equal(r.rows[2][0],"003");
p.maps.November[1]=p.maps.November[0];assert.throws(()=>F.build([a,b],p.targets,p.maps),/same output column/);
// Unique key join, unmatched row handling, blank keys never match.
const c=src("Cases",[["Case #","Priority"],["001","2"],["002","1"],["","3"]]);
const d=src("Actions",[["Case Number","Action Date"],["001","2026-10-01"],["003","2026-10-03"],["","2026-10-04"]]);
r=run([c,d],{mode:"join",joinType:"full",provenance:true});
assert.equal(r.rows.length,5);assert.equal(r.blankKeys,2);assert.equal(r.unmatched,2);
assert.deepEqual(r.rows[0],["001","2","2026-10-01","Cases | Actions"]);
assert.equal(r.rowMeta.filter(x=>x.type==="blank key").length,2);
assert.equal(run([c,d],{mode:"join",joinType:"left"}).rows.length,3);
assert.equal(run([c,d],{mode:"join",joinType:"inner"}).rows.length,1);
// Repeated IDs prohibit ambiguous joins. Exact vs trimmed key behavior.
assert.throws(()=>run([c,src("Repeated",[["Case Number"],["001"],["001"]])],{mode:"join"}),/unique/);
const d2=src("Other",[["Case #","Priority"],[" 001 ","4"]]);
assert.equal(run([c,d2],{mode:"join",joinType:"inner"}).rows.length,0);
assert.equal(run([c,d2],{mode:"join",joinType:"inner",trimKeys:true}).rows.length,1);
r=run([c,d2],{mode:"join",trimKeys:true,conflictPolicy:"block"});
assert.equal(r.conflictCount,1);assert.equal(r.blocked,true);assert.equal(r.rows[0][1],"2");
r=run([c,d2],{mode:"join",trimKeys:true,conflictPolicy:"last"});
assert.equal(r.blocked,false);assert.equal(r.rows[0][1],"4");
assert.equal(run([c,d2],{mode:"join",trimKeys:true,conflictPolicy:"first"}).rows[0][1],"2");
// Blank vs populated (not a conflict), and three-way join.
const e=src("Summary",[["Case Number","Priority","Area"],["001","","Billing"],["002","1","Access"]]);
r=run([c,d,e],{mode:"join",joinType:"inner"});assert.equal(r.rows.length,1);assert.equal(r.conflictCount,0);assert.ok(r.rows[0].includes("Billing"));
assert.throws(()=>run([c,src("NoKey",[["Other"],["x"]])],{mode:"join"}),/Missing key/);
const noHeader=F.makeSource("n","No headers",[["001","one"],["002","two"]],false);
assert.deepEqual(noHeader.headers,["Column 1","Column 2"]);assert.equal(noHeader.data.length,2);
// Dummy generator reproducibility, data type boundaries, causal time relationships.
const opts={columns:D.template("cases"),rows:100,seed:"repeatable",start:"2026-10-01",days:31};
const gen=D.generate(opts);assert.deepEqual(gen,D.generate(opts));
assert.notDeepEqual(gen,D.generate({...opts,seed:"different"}));
assert.equal(gen.rows.length,101);
assert.equal(new Set(gen.rows.slice(1).map(r=>r[0])).size,100);
for(const row of gen.rows.slice(1)){
 const open=Date.parse(row[1].replace(" ","T")+"Z"),action=Date.parse(row[6].replace(" ","T")+"Z");
 assert.ok(action>=open);assert.ok(Math.abs((action-open)/3600000-Number(row[7]))<=.0051);
 if(row[2])assert.ok(Date.parse(row[2].replace(" ","T")+"Z")>=action);
 assert.ok(Number(row[3])>=1&&Number(row[3])<=4);
}
const dirty=D.generate({...opts,dirty:{duplicates:true,missing:true,whitespace:true,capitalization:true,dates:true}});
assert.equal(dirty.rows.length,101);assert.equal(dirty.stats.duplicates,5);
assert.ok(dirty.stats.missing>0&&dirty.stats.whitespace>0&&dirty.stats.dates>0);
assert.ok(new Set(dirty.rows.slice(1).map(r=>JSON.stringify(r))).size<100);
for(const key of ["cases","sales","inventory","employees","custom"])assert.equal(D.generate({...opts,columns:D.template(key),rows:10}).rows.length,11);
assert.throws(()=>D.generate({...opts,rows:10001}),/1–10,000/);
assert.throws(()=>D.generate({...opts,start:"2026-02-31"}),/valid start date/);
assert.throws(()=>D.generate({...opts,columns:[{name:"A",type:"integer",options:"5:1"}]}),/ordered/);
assert.throws(()=>D.generate({...opts,columns:[{name:"A",type:"text"},{name:"a",type:"text"}]}),/unique/);
assert.throws(()=>D.generate({...opts,columns:[{name:"A",type:"category",options:""}]}),/categories/);
// Real built-in workflows used in the live UI.
const appended=D.sampleTables("append").map(x=>src(x.name,x.rows));
r=run(appended,{mode:"append"});assert.equal(r.rows.length,16);assert.equal(r.duplicateGroups,1);
const joined=D.sampleTables("join").map(x=>src(x.name,x.rows));
r=run(joined,{mode:"join"});assert.equal(r.rows.length,9);assert.equal(r.unmatched,2);assert.equal(r.conflictCount,0);
assert.equal(R.exportCSV([["=bad","-3"]]).escaped,1);
assert.equal(R.parseDelimited(R.exportCSV(gen.rows).text).rows.length,101);
console.log("Data Suite checks passed: column mapping, append, 2+ source joins, blank keys, duplicate prevention, conflicts, custom schemas, reproducible data, dates, injected errors, formula-safe export.");
