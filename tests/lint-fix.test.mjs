import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Painter, lintSprite, lintFix, outline, inkOf, stairs, hex } from '../dist/index.js';
import { decodePng } from '../dist/output/png.js';

const INK='#2b1d24', FILL='#c0504d';
const opaque=(p,x,y)=>x>=0&&y>=0&&x<p.w&&y<p.h&&p.get(x,y)[3]>0;
const warn=c=>c.nub+c.double+c.jaggy+c.banding;

test('lintFix: nubs on an integer-centre ellipse are pulled in, the outline stays closed',()=>{
  const p=new Painter(32,32); p.ellipse(16,16,10,10,FILL); outline(p,INK);
  const r=lintFix(p);
  assert.equal(r.before.counts.nub,4);
  assert.equal(r.fixed.nub,4);
  assert.equal(r.after.counts.nub,0);
  // Dolgu hiçbir yerde şeffafa değmiyor: kontur kapalı.
  for(let y=0;y<32;y++) for(let x=0;x<32;x++) if(p.get(x,y).join()===hex(FILL).join())
    for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]) assert.ok(opaque(p,x+dx,y+dy),`${x},${y} fill touches transparent`);
  assert.ok(warn(r.after.counts)<warn(r.before.counts));
});

test('lintFix: L-corners are removed and the line stays 8-connected',()=>{
  const p=new Painter(30,16); stairs(p,0,0,2,1,11,INK); p.px(14,6,INK); p.px(6,2,INK);
  const r=lintFix(p);
  assert.equal(r.before.counts.double,2);
  assert.equal(r.fixed.double,2);
  assert.equal(r.after.counts.double,0);
  assert.equal(p.get(14,6)[3],0); assert.equal(p.get(6,2)[3],0);
  const seen=new Set(), st=[[0,0]]; seen.add('0,0');
  while(st.length){ const [x,y]=st.pop(); for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++){ const k=`${x+dx},${y+dy}`; if(!seen.has(k)&&opaque(p,x+dx,y+dy)){ seen.add(k); st.push([x+dx,y+dy]); } } }
  let n=0; for(let y=0;y<16;y++) for(let x=0;x<30;x++) if(opaque(p,x,y)) n++;
  assert.equal(seen.size,n,'one connected line');
});

test('lintFix: stray is opt-in (it would also erase an intended eye glint)',()=>{
  const mk=()=>{ const p=new Painter(16,16); p.rect(0,0,16,16,'#4a9e3c'); p.px(5,5,'#ff0000'); return p; };
  const a=mk(); assert.equal(lintFix(a).fixed.stray,0); assert.deepEqual(a.get(5,5),hex('#ff0000'));
  const b=mk(); const r=lintFix(b,{kinds:['stray']});
  assert.equal(r.fixed.stray,1); assert.deepEqual(b.get(5,5),hex('#4a9e3c'));
});

test('lintFix: never trades a fix for new jaggy/banding, and is idempotent',()=>{
  const img=decodePng(readFileSync(new URL('../examples/td-castles-bosses.png',import.meta.url)));
  const p=new Painter(img.w??img.width,img.h??img.height); p.data.set(img.data);
  const r=lintFix(p,{maxColors:999});
  assert.ok(r.fixed.double>0);
  assert.ok(r.after.counts.jaggy<=r.before.counts.jaggy,'no new jaggies');
  assert.ok(warn(r.after.counts)<warn(r.before.counts));
  const again=lintFix(p,{maxColors:999});
  assert.deepEqual(again.fixed,{nub:0,double:0,stray:0});
});

test('lintFix: a clean sprite is left untouched',()=>{
  const p=new Painter(24,24); p.ellipse(12,12,8.5,8.5,FILL); outline(p,INK);
  const copy=p.data.slice();
  const r=lintFix(p,{kinds:['nub','double','stray']});
  assert.deepEqual(r.fixed,{nub:0,double:0,stray:0});
  assert.deepEqual(p.data,copy);
});
