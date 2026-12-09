import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Painter, hueRamp, inkOf, outline, lintSprite, formatLint, markIssues } from '../dist/index.js';

const BASE='#c0504d', R=hueRamp(BASE);
const sprite=draw=>{ const p=new Painter(40,40); draw(p); outline(p,inkOf(BASE)); return p; };
const pillowOf=(p,o)=>lintSprite(p,o).counts.pillow;

test('pillow: concentric rings that follow the outline are flagged',()=>{
  const ring=sprite(p=>{ for(let i=0;i<5;i++) p.ellipse(20,20,13.5-i*2.5,13.5-i*2.5,R[i]); });
  assert.equal(pillowOf(ring),1);
  const d=lintSprite(ring).issues.find(i=>i.kind==='pillow');
  assert.equal(d.severity,'warn');
  assert.ok(d.x<=7&&d.x+d.w>=33&&d.y<=7&&d.y+d.h>=33,'box covers the sprite');
  assert.match(d.message,/R²=/);
  const box=sprite(p=>{ for(let i=0;i<4;i++) p.rect(8+i*2,6+i*2,24-i*4,28-i*4,R[i]); });
  assert.equal(pillowOf(box),1);
  const light=sprite(p=>{ p.ellipse(20,20,13.5,13.5,R[1]); p.ellipse(20,20,10.5,10.5,R[2]); p.ellipse(20,20,5.5,5.5,R[3]); });
  assert.equal(pillowOf(light),1,'a centred highlight is pillow shading too');
});

test('pillow: directional shading and flat fills are not flagged',()=>{
  assert.equal(pillowOf(sprite(p=>p.ellipse(20,20,13.5,13.5,R[2]))),0,'flat');
  // Işık sol üstte: taban, sol üste kaydırılmış açık ton, küçük parlama.
  assert.equal(pillowOf(sprite(p=>{ p.ellipse(20,20,13.5,13.5,R[1]); p.ellipse(18,18,11.5,11.5,R[2]); p.ellipse(14,14,4.5,4.5,R[3]); })),0,'offset light');
  // Dikey silindir: sütun sütun ton.
  assert.equal(pillowOf(sprite(p=>{ p.rect(10,4,20,32,R[2]); p.rect(12,4,3,32,R[3]); p.rect(24,4,6,32,R[1]); })),0,'cylinder');
});

test('pillow: small or thin parts are skipped; the threshold is adjustable',()=>{
  const small=new Painter(12,12); for(let i=0;i<3;i++) small.ellipse(6,6,4.5-i*1.5,4.5-i*1.5,R[i]);
  assert.equal(pillowOf(small),0);
  const ring=sprite(p=>{ for(let i=0;i<5;i++) p.ellipse(20,20,13.5-i*2.5,13.5-i*2.5,R[i]); });
  assert.equal(pillowOf(ring,{pillowThreshold:0.999}),0);
});

test('pillow: each separate sprite on a sheet is judged on its own',()=>{
  const p=new Painter(80,40);
  for(let i=0;i<5;i++) p.ellipse(20,20,13.5-i*2.5,13.5-i*2.5,R[i]);
  p.ellipse(60,20,13.5,13.5,R[1]); p.ellipse(58,18,11.5,11.5,R[2]); p.ellipse(54,14,4.5,4.5,R[3]);
  outline(p,inkOf(BASE));
  const r=lintSprite(p);
  assert.equal(r.counts.pillow,1);
  assert.ok(r.issues.find(i=>i.kind==='pillow').x<40,'only the left sprite');
  assert.match(formatLint(r),/pillow=1/);
  const m=markIssues(p,r);
  assert.notDeepEqual(m.get(20,20),p.get(20,20),'pillow box is marked');
  assert.deepEqual(m.get(60,20),p.get(60,20));
});
