"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const script = fs.readFileSync(require("node:path").join(__dirname, "../tools/mtg-hits/pack-hits.js"), "utf8");

class Element {
  constructor(tag = "div") {
    this.tag = tag; this.children = []; this.events = {}; this.hidden = false;
    this.style = {}; this.classList = {toggle() {}}; this.dataset = {}; this._value = "";
  }
  get options() {return this.children;}
  get value() {return this._value || (this.tag === "select" ? this.children[0]?.value || "" : "");}
  set value(value) {this._value = String(value);}
  get valueAsNumber() {return this.value === "" ? NaN : Number(this.value);}
  replaceChildren(...children) {this.children = children; if (this.tag === "select") this._value = "";}
  append(...children) {for (const c of children) this.children.push(...(c.tag === "fragment" ? c.children : [c]));}
  addEventListener(event, listener) {this.events[event] = listener;}
}
const ids = ["setSelect","productSelect","dropSearch","minimumPrice","thresholdHint","updated","status",
  "results","resultsTitle","resultsCount","hitsGrid","showMore","purchasePanel","sealedSelect","sealedDetails",
  "sealedRetailers","searchRow","headliners","headlinerGrid","sealedReference","dropNote"];
const generation = "2026-12-17T01:00:00+00:00";
const hit = (n, price) => ({name:"Card "+n,price,set:"MH3",number:String(n),finish:"nonfoil",retailers:{
  tcgplayer:{price,date:"2026-12-17",url:"https://www.tcgplayer.com/product/123"},
  cardkingdom:{price:price+0.1,url:"https://www.cardkingdom.com/example"}}});
const offers = [
  {id:"pack",name:"Play Booster Pack",kind:"pack",referenceQuote:{cached:true,price:31.95,date:"2026-12-17",stores:5,url:"https://tcgprices.app/test"},retailers:{tcgplayer:{url:"https://www.tcgplayer.com/product/1"}}},
  {id:"box",name:"Play Booster Box",kind:"box",packCount:36,retailers:{tcgplayer:{url:"https://www.tcgplayer.com/product/2"},manapool:{price:114.99,kind:"lowest_listing",date:new Date().toISOString().slice(0,10),asOf:new Date().toISOString(),url:"https://manapool.com/sealed/example/box"}}}
];
const products = [{id:"mh3-play",set:"MH3",setName:"Modern Horizons 3",name:"Play Booster",type:"play",sealedOffers:offers},
  {id:"mh3-collector",set:"MH3",setName:"Modern Horizons 3",name:"Collector Booster",type:"collector",headliners:[{name:"Signed card",set:"MH3",number:"1000",finish:"foil",price:null,treatment:"Actor-signed headliner",retailers:{}}]},
  {id:"sld-test",set:"SLD",setName:"Secret Lair",name:"Test Drop",type:"secret-lair"}];
const hits = [...Array.from({length:45}, (_,i)=>hit(i,25)),hit(45,20),hit(46,5),hit(47,0.25)];
const fixtures = {
  "/tools/mtg-hits/data/hits.json":{schemaVersion:2,generatedAt:generation,products},
  "/tools/mtg-hits/data/sets/MH3.json":{generatedAt:generation,hits:{"mh3-play":hits,"mh3-collector":[hit(0,50)]}},
  "/tools/mtg-hits/data/sets/SLD.json":{generatedAt:generation,hits:{"sld-test":[hit(0,3),{...hit(1,0),price:null}]}}
};
function setup(fixtures, pageSet = "", href = "https://jakemato.com/tools/mtg-hits/") {
  const d = Object.fromEntries(ids.map(id=>[id,new Element(id.endsWith("Select")?"select":"div")]));
  d.setSelect.dataset.initialSet=pageSet;
  d.minimumPrice.value="20";d.minimumPrice.min="0";
  const events=[], requests=[];
  const context = {document:{getElementById:id=>d[id],createElement:tag=>new Element(tag),
    createDocumentFragment:()=>new Element("fragment")},
    window:{jakematoTrack:name=>events.push(name), location:{href}}, URL,
    fetch:async path=>{const base=path.split("?")[0];requests.push(base);
      return {ok:!!fixtures[base],json:async()=>structuredClone(fixtures[base])};}};
  vm.createContext(context);vm.runInContext(script,context);
  return {d,events,requests};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{
  const {d,events,requests}=setup(fixtures);await settle();
  assert.equal(d.productSelect.value,"mh3-play");
  assert.equal(d.hitsGrid.children.length,40);
  assert.match(d.resultsCount.textContent,/46 priced/);
  assert.deepEqual(requests,["/tools/mtg-hits/data/hits.json","/tools/mtg-hits/data/sets/MH3.json"]);
  d.showMore.events.click();assert.equal(d.hitsGrid.children.length,46);
  assert.equal(d.showMore.hidden,true);
  d.minimumPrice.value="0.25";d.minimumPrice.events.change();
  assert.match(d.resultsCount.textContent,/48 priced/);
  assert.equal(d.purchasePanel.hidden,false);
  assert.equal(d.sealedSelect.children.length,2);
  assert.equal(d.sealedReference.hidden,false);
  assert.match(d.sealedReference.children[0].textContent,/\$31.95/);
  assert.match(d.sealedReference.children[1].textContent,/Cached or older quote/);
  assert.equal(d.sealedRetailers.children[0].children[0].children[1].textContent,"Price not in current feed");
  d.sealedSelect.value="box";d.sealedSelect.events.change();
  assert.match(d.sealedDetails.textContent,/36 packs/);
  assert.equal(d.sealedReference.hidden,true);
  assert.equal(d.sealedRetailers.children[0].children[0].children[1].textContent,"Price not in current feed");
  assert.equal(d.sealedRetailers.children[0].children[1].href,"https://www.tcgplayer.com/product/2");
  assert.match(d.sealedRetailers.children[2].children[0].children[1].textContent,/\$114\.99 · Lowest listing/);
  assert.equal(d.sealedRetailers.children[2].children[1].href,"https://manapool.com/sealed/example/box");
  const expiredFixtures = structuredClone(fixtures);
  expiredFixtures["/tools/mtg-hits/data/hits.json"].products[0].sealedOffers[1].retailers.manapool.asOf = "2000-01-01T00:00:00Z";
  const expired = setup(expiredFixtures); await settle();
  expired.d.sealedSelect.value = "box"; expired.d.sealedSelect.events.change();
  assert.equal(expired.d.sealedRetailers.children[2].children[0].children[1].textContent,"Price not in current feed");
  d.minimumPrice.value="100";d.minimumPrice.events.change();
  assert.equal(d.hitsGrid.children.length,0);
  assert.match(d.status.textContent,/No priced printings/);
  d.productSelect.value="mh3-collector";d.productSelect.events.change();
  assert.equal(d.headliners.hidden,false);
  assert.equal(d.headlinerGrid.children.length,1);
  assert.equal(d.headlinerGrid.children[0].children[1].children[1].textContent,"No verified market price");
  assert.equal(d.hitsGrid.children.length,0);
  d.minimumPrice.value="nope";d.minimumPrice.events.change();assert.match(d.status.textContent,/Enter a valid minimum/);
  d.minimumPrice.value="100";d.setSelect.value="SLD";d.setSelect.events.change();await settle();
  assert.equal(d.hitsGrid.children.length,2);
  assert.equal(d.minimumPrice.disabled,true);
  assert.match(d.resultsCount.textContent,/2 listed printings · 1 priced/);
  assert.equal(d.dropNote.hidden,false);
  assert.equal(d.purchasePanel.hidden,true);
  assert.equal(d.headliners.hidden,true);
  assert.ok(events.includes("mtg_threshold_changed"));assert.ok(events.includes("mtg_sealed_selected"));
  const legacy=setup({"/tools/mtg-hits/data/hits.json":{generatedAt:generation,minimumPriceExclusive:20,products:[{...products[0],hits:[hit(1,25)]}]}});
  await settle();assert.equal(legacy.d.minimumPrice.min,"20");
  assert.equal(legacy.d.hitsGrid.children.length,1);
  legacy.d.minimumPrice.value="5";legacy.d.minimumPrice.events.change();
  assert.match(legacy.d.status.textContent,/Enter a valid minimum/);
  const fixed=setup(fixtures, "MH3");await settle();
  assert.equal(fixed.d.setSelect.disabled,true);
  assert.equal(fixed.d.setSelect.children.length,1);
  assert.equal(fixed.d.productSelect.value,"mh3-play");
  fixed.d.productSelect.value="mh3-collector";fixed.d.productSelect.events.change();
  assert.equal(fixed.d.headliners.hidden,false);
  const linked=setup(fixtures, "", "https://jakemato.com/tools/mtg-hits/?set=SLD");await settle();
  assert.equal(linked.d.setSelect.value,"SLD");
  assert.equal(linked.d.setSelect.disabled,false);
  console.log("PASS: lazy set load, inclusive threshold, lower price, pagination, sealed selector/link, missing quote, empty result, invalid input, set switch and legacy data.");
})().catch(error=>{console.error(error);process.exitCode=1;});
