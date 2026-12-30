import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
const css=readFileSync(new URL('../wallet-preview.css',import.meta.url),'utf8');
const html=readFileSync(new URL('../billetera-prueba.html',import.meta.url),'utf8');
function color(selector,property) {
  const rule=css.split('}').find(s=>s.split('{')[0].trim().split(',').includes(selector));
  return rule.split('{')[1].split(';').find(s=>s.startsWith(property+':')).split(':')[1];
}
function luminance(rgb) {
  const values=rgb.slice(1).match(/../g).map(hex=>Number.parseInt(hex,16)/255)
    .map(c=>c<=0.04045 ? c/12.92 : ((c+0.055)/1.055)**2.4);
  return values.reduce((sum,v,i)=>sum+v*[0.2126,0.7152,0.0722][i],0);
}
for (const [fg,bg] of [['#pair-save','#pair-save'],['#pair-status','section'],
  [':root','#pair-summary'],['small','section'],['input','input'],['input::placeholder','input']]) {
  test('contraste CSS de '+fg+' sobre '+bg,()=>{
    const [a,b]=[luminance(color(fg,'color')),luminance(color(bg,'background'))].sort((a,b)=>a-b);
    assert.ok((b+0.05)/(a+0.05)>=4.5);
  });
}
test('ids únicos y etiquetas explícitas para los controles del formulario',()=>{
  const ids=Array.from(html.matchAll(/ id="([^"]+)"/g),m=>m[1]);
  assert.equal(ids.length,new Set(ids).size);
  const inputs=Array.from(html.matchAll(/<(?:input|select) id="(pair-[^"]+)"/g),m=>m[1]);
  assert.equal(inputs.length,7);
  for (const id of inputs) assert.ok(html.includes('label for="'+id+'"'));
  assert.ok(html.includes('id="pair-status" role="status"'));
});
test('etiquetas y contraste estático del formulario de transferencias',()=>{
  for(const name of ['kind','expense','amount','note'])assert.ok(html.includes('label for="tx-'+name+'"'));
  assert.ok(html.includes('id="tx-status" role="status"'));
  for (const [fg,bg] of [['#tx-save','#tx-save'],['#tx-status','section'],['#tx-help','#tx-help']]) {
    const [a,b]=[luminance(color(fg,'color')),luminance(color(bg,'background'))].sort((a,b)=>a-b);
    assert.ok((b+0.05)/(a+0.05)>=4.5);
  }
});
