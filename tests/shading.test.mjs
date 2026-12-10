import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Painter, shadeForm, hueRamp, hex, luma, outline, lintSprite } from '../dist/index.js';

const BASE='#c0504d', INK='#2b1d24';
const ball=(light,o={})=>{ const p=new Painter(40,40); p.ellipse(20,20,13.5,13.5,BASE); outline(p,INK); shadeForm(p,20,20,{light,...o}); return p; };
const avg=(p,x0,y0,x1,y1)=>{ let s=0,n=0; for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++){ const c=p.get(x,y); if(c[3]&&c.join()!==hex(INK).join()){ s+=luma(c); n++; } } return s/n; };

test('shadeForm: the side facing the light is brighter',()=>{
  const tl=ball('top-left');
  assert.ok(avg(tl,6,6,20,20)>avg(tl,20,20,34,34)+0.15,'top-left quadrant brighter');
  const r=ball('right');
  assert.ok(avg(r,20,6,34,34)>avg(r,6,6,20,34)+0.15,'right half brighter');
});

test('shadeForm: no pillow shading — the lit edge is lighter than the shadow edge',()=>{
  const p=ball('top-left');
  // Konturun hemen içi: sol üst kenar ile sağ alt kenar aynı tonda olmamalı.
  const edge=(x,y,dx,dy)=>{ while(p.get(x,y).join()===hex(INK).join()||!p.get(x,y)[3]) { x+=dx; y+=dy; } return luma(p.get(x,y)); };
  assert.ok(edge(7,7,1,1)>edge(33,33,-1,-1));
});

test('shadeForm: only the region changes, and only to ramp colours',()=>{
  const before=new Painter(40,40); before.ellipse(20,20,13.5,13.5,BASE); outline(before,INK);
  const p=ball('top-left');
  const ramp=hueRamp(BASE,{steps:5}).map(c=>c.join());
  for(let y=0;y<40;y++) for(let x=0;x<40;x++){
    const a=before.get(x,y).join(), b=p.get(x,y).join();
    if(a===hex(BASE).join()) assert.ok(ramp.includes(b),`${x},${y} ${b}`);
    else assert.equal(b,a,`${x},${y} outside the region changed`);
  }
  assert.ok(new Set(Array.from({length:1600},(_,i)=>p.get(i%40,(i/40)|0).join())).has(hex(BASE).join()),'base tone is used');
});

test('shadeForm: the base tone covers most of the lit side; highlights stay small',()=>{
  const p=ball('top-left'); const r=hueRamp(BASE).map(c=>c.join());
  const count={}; for(let y=0;y<40;y++) for(let x=0;x<40;x++){ const k=p.get(x,y).join(); count[k]=(count[k]??0)+1; }
  assert.ok(count[r[2]]>count[r[3]]+count[r[4]],'base > highlights');
});

test('shadeForm: cylinderY shades by column only',()=>{
  const p=new Painter(30,40); p.rect(7,4,16,32,'#8a6a4a'); shadeForm(p,10,10,{form:'cylinderY'});
  for(let x=7;x<23;x++){ const c=p.get(x,4).join(); for(let y=5;y<36;y++) assert.equal(p.get(x,y).join(),c,`${x},${y}`); }
  assert.ok(luma(p.get(8,10))>luma(p.get(21,10)),'left (lit) brighter than right');
  const r=hueRamp('#8a6a4a').map(c=>c.join());
  assert.ok([...Array(16)].some((_,i)=>p.get(7+i,10).join()===r[4]),'highlight reached on a cylinder');
});

test('shadeForm: no single-pixel specks with the default minCluster',()=>{
  for(const light of ['top-left','top','right','bottom-right']) for(const form of ['sphere','cylinderX','cylinderY']){
    const p=new Painter(36,36); p.ellipse(14,20,9.5,8.5,'#5a7fc4'); p.ellipse(22,14,8.5,7.5,'#5a7fc4');
    shadeForm(p,18,18,{light,form,reflect:true});
    assert.equal(lintSprite(p).counts.stray,0,`${light} ${form}`);
  }
});

test('shadeForm: custom ramp, deterministic, argument checks',()=>{
  const ramp=['#201010','#603030','#a05050','#e09090'];
  const a=ball('top',{ramp}), b=ball('top',{ramp});
  assert.deepEqual(a.data,b.data);
  const used=new Set(); for(let y=0;y<40;y++) for(let x=0;x<40;x++) used.add(a.get(x,y).join());
  for(const c of ramp) assert.ok(used.has(hex(c).join()),c);
  const p=new Painter(8,8); p.rect(1,1,6,6,BASE);
  assert.throws(()=>shadeForm(p,2,2,{ramp:['#000']}),RangeError);
  assert.throws(()=>shadeForm(p,2,2,{light:[0,0,0]}),RangeError);
  assert.throws(()=>shadeForm(p,2,2,{shadowAt:0.9,highlightAt:0.5}),RangeError);
  assert.equal(shadeForm(new Painter(4,4),1,1),0,'transparent seed does nothing');
});
