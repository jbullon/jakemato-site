/* Seeded synthetic data generation. No network calls or real customer records. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;else root.Dummy=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const MAX_ROWS=10000,MAX_COLS=40,DAY=86400000;
  const TYPES={id:"Sequential identifier",integer:"Whole number",decimal:"Decimal number",date:"Date",datetime:"Date and time",person:"Fictional person",company:"Fictional company",category:"Custom categories",text:"Short text",boolean:"True / False",case_opened:"Case opened time",case_closed:"Case closed time",case_action:"Action plan time",case_elapsed:"Time to action (hours)"};
  const presets={
    cases:[
      ["Case Number","id","CASE-"],["Date/Time Opened","case_opened"],["Date/Time Closed","case_closed"],["Priority Number","integer","1:4"],["Type","category","Question|Incident|Request|Defect"],["Area","category","Billing|Inventory|Reporting|Access|Configuration"],["Action Plan Date","case_action"],["Time to Action (hours)","case_elapsed"]
    ],
    sales:[
      ["Order ID","id","ORD-"],["Order Date","date"],["Customer","company"],["Product","category","Desk lamp|Notebook|Cable organizer|Storage tray|Pen set"],["Quantity","integer","1:20"],["Unit Price","decimal","5:150"],["Status","category","Paid|Pending|Shipped|Returned"]
    ],
    inventory:[
      ["SKU","id","SKU-"],["Item","category","Notebook|Mug|Tote bag|Storage bin|Desk mat"],["Category","category","Office|Home|Accessories"],["Quantity On Hand","integer","0:200"],["Reorder Point","integer","5:25"],["Unit Cost","decimal","1:50"],["Supplier","company"],["Last Updated","date"]
    ],
    employees:[
      ["Employee ID","id","EMP-"],["Name","person"],["Department","category","Operations|Support|Engineering|Finance|Sales"],["Start Date","date"],["Employment Type","category","Full time|Part time|Contract"],["Active","boolean"]
    ],
    custom:[["ID","id","ID-"],["Name","person"],["Date","date"],["Status","category","Open|Closed|Pending"]]
  };
  const template=key=>(presets[key]||presets.custom).map(([name,type,options=""])=>({name,type,options}));
  function rng(seed){
    let hash=2166136261;
    for(const c of String(seed))hash=Math.imul(hash^c.charCodeAt(0),16777619)>>>0;
    return ()=>{hash=(hash+0x6D2B79F5)>>>0;let t=hash;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};
  }
  function dateStart(value){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value))throw Error("Choose a valid start date.");
    const ms=Date.parse(value+"T00:00:00Z");
    if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==value)throw Error("Choose a valid start date.");
    return ms;
  }
  function numberRange(option,fallback){
    if(!String(option).trim())return fallback;
    const m=String(option).trim().match(/^(-?\d+(?:\.\d+)?):(-?\d+(?:\.\d+)?)$/);
    if(!m)throw Error("Numeric options use min:max, for example 1:100.");
    const a=Number(m[1]),b=Number(m[2]);
    if(!Number.isFinite(a)||!Number.isFinite(b)||a>b||Math.abs(a)>1e9||Math.abs(b)>1e9)throw Error("Numeric ranges must be ordered and between -1 billion and 1 billion.");
    return [a,b];
  }
  function validateSchema(columns){
    if(!columns.length||columns.length>MAX_COLS)throw Error("Use between 1 and 40 columns.");
    const seen=new Set();
    return columns.map(c=>{
      const name=String(c.name??"").trim(),type=c.type,options=String(c.options??"").trim();
      if(!name||name.length>100)throw Error("Each column needs a name of at most 100 characters.");
      if(seen.has(name.toLowerCase()))throw Error("Column names must be unique: "+name);seen.add(name.toLowerCase());
      if(!Object.hasOwn(TYPES,type))throw Error("Unknown data type.");
      if(options.length>1000)throw Error("Column options are limited to 1,000 characters.");
      let range=null,categories=null;
      if(type==="integer"||type==="decimal"){
        range=numberRange(options,type==="integer"?[1,100]:[1,100]);
        if(type==="integer"&&(!Number.isInteger(range[0])||!Number.isInteger(range[1])))throw Error("Whole-number ranges must use integers.");
      }
      if(type==="category"){categories=options.split("|").map(x=>x.trim()).filter(Boolean);if(!categories.length)throw Error("Enter categories separated by | for "+name+".");}
      return {name,type,options,range,categories};
    });
  }
  const stamp=ms=>new Date(ms).toISOString().slice(0,19).replace("T"," ");
  const shortDate=ms=>stamp(ms).slice(0,10);
  const messyDate=v=>{const m=v.match(/^(\d{4})-(\d{2})-(\d{2})(.*)$/);return m?m[2]+"/"+m[3]+"/"+m[1]+m[4]:v;};
  function generate({columns,rows=100,seed="jakemato",start="2026-01-01",days=31,offset=0,dirty={}}){
    rows=Number(rows);days=Number(days);offset=Number(offset);
    if(!Number.isInteger(rows)||rows<1||rows>MAX_ROWS)throw Error("Choose 1–10,000 rows.");
    if(!Number.isInteger(days)||days<1||days>3650)throw Error("Choose a date range of 1–3,650 days.");
    if(!Number.isInteger(offset)||offset<0||offset>10000000)throw Error("Invalid starting identifier.");
    const schema=validateSchema(columns);
    if(rows*schema.length>400000)throw Error("Dataset exceeds 400,000 cells.");
    const startMs=dateStart(start);
    if(new Date(startMs+(days+4)*DAY).getUTCFullYear()>9999)throw Error("Choose an earlier date range.");
    const rand=rng(String(seed).slice(0,100)),pick=a=>a[Math.floor(rand()*a.length)],int=(a,b)=>a+Math.floor(rand()*(b-a+1));
    const firsts=["Mira","Elliot","Sam","Nico","Alex","Morgan","Riley","Avery","Jordan","Casey","Rowan","Quinn","Taylor","Cameron"];
    const lasts=["Finch","Vale","Rowe","Hale","Brooks","Stone","Lane","Rivera","Reed","Marsh","Kline","Wren"];
    const companies=["Juniper Atlas","Harbor Finch","Silver Meadow","North Lantern","Maple Circuit","Cedar Orbit","Blue Heron","Willow Ridge","River Quartz"];
    const shortTexts=["Follow-up needed","Reviewed by team","Customer notified","Awaiting confirmation","New request","Documentation updated","No issues reported","Review complete"];
    const stats={duplicates:0,missing:0,capitalization:0,whitespace:0,dates:0};
    const output=[schema.map(c=>c.name)],duplicateCount=dirty.duplicates?Math.floor(rows*.05):0,baseCount=rows-duplicateCount;
    for(let i=0;i<baseCount;i++){
      const opened=startMs+int(0,days*24*60-1)*60000;
      const action=opened+int(0,72*60)*60000;
      const closed=rand()<.12?null:action+int(5,48*60)*60000;
      const row=schema.map(c=>{
        let v;
        switch(c.type){
          case "id":v=(c.options||"ID-")+String(offset+i+1).padStart(6,"0");break;
          case "integer":v=String(int(...c.range));break;
          case "decimal":v=(c.range[0]+rand()*(c.range[1]-c.range[0])).toFixed(2);break;
          case "date":v=shortDate(startMs+int(0,days-1)*DAY);break;
          case "datetime":v=stamp(startMs+int(0,days*1440-1)*60000);break;
          case "person":v=pick(firsts)+" "+pick(lasts);break;
          case "company":v=pick(companies)+" "+pick(["Services","Supply","Labs","Group"]);break;
          case "category":v=pick(c.categories);break;
          case "text":v=pick(shortTexts);break;
          case "boolean":v=pick(["TRUE","FALSE"]);break;
          case "case_opened":v=stamp(opened);break;
          case "case_closed":v=closed===null?"":stamp(closed);break;
          case "case_action":v=stamp(action);break;
          case "case_elapsed":v=((action-opened)/3600000).toFixed(2);break;
          default:v="";
        }
        if(!v||c.type==="id")return v;
        if(dirty.missing&&rand()<.04){stats.missing++;return "";}
        if(dirty.capitalization&&["person","company","category","text"].includes(c.type)&&rand()<.12){v=rand()<.5?v.toLowerCase():v.toUpperCase();stats.capitalization++;}
        if(dirty.dates&&["date","datetime","case_opened","case_closed","case_action"].includes(c.type)&&rand()<.15){v=messyDate(v);stats.dates++;}
        if(dirty.whitespace&&rand()<.08){v="  "+v+" ";stats.whitespace++;}
        return v;
      });
      output.push(row);
    }
    for(let i=0;i<duplicateCount;i++){output.push(output[1+int(0,baseCount-1)].slice());stats.duplicates++;}
    return {rows:output,stats};
  }
  function sampleTables(mode){
    const columns=template("cases");
    const a=generate({columns,rows:8,seed:"october",start:"2026-10-01",days:31,offset:1000}).rows;
    if(mode==="join"){
      const left=a.map(r=>r.slice(0,6)),right=a.map(r=>[r[0],r[6],r[7]]);
      left[0][0]="Case Number";right[0]=["Case #","Action Date","Hours to Action"];
      right.pop();right.push(["CASE-009999","2026-10-28 10:00:00","2.50"]);
      return [{name:"October cases.csv",rows:left},{name:"October actions.csv",rows:right}];
    }
    const b=generate({columns,rows:7,seed:"november",start:"2026-11-01",days:30,offset:2000}).rows;
    b[0]=["Case #","Opened At","Closed At","Priority","Case Type","Case Area","Action Date","Hours to Action"];
    // Carry an overlapping case into a later export; it should be flagged, not deleted.
    b.push(a[2].slice());
    return [{name:"October cases.csv",rows:a},{name:"November cases.csv",rows:b}];
  }
  return {MAX_ROWS,MAX_COLS,TYPES,template,generate,sampleTables};
});
