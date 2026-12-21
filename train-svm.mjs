import {readFile,writeFile} from 'node:fs/promises';
import {dimensions,classes,bucket,words,counts,vector,classify} from './detector-features.mjs';
const input=process.argv[2];
if(!input)throw new Error('Usage: node train-svm.mjs bitext-instructions.jsonl');
const rows=(await readFile(input,'utf8')).trim().split('\n').map(line=>JSON.parse(line));
const train=[],test=[];
for(const row of rows) {
  // Normalized duplicates always stay in the same split. Every row is retained.
  const split=bucket('split:'+words(row.text).join(' '))%5===0?test:train;
  split.push(row);
}
const df=new Uint32Array(dimensions);
const classCounts=[0,0,0];
const data=train.map(row=>{
  const terms=counts(row.text), y=classes.indexOf(row.label);
  if(y<0)throw new Error('Unknown label');
  classCounts[y]++;
  for(const k of terms.keys()) df[k]++;
  return {terms,y};
});
const round=x=>Number(x.toFixed(5));
const idf=Array.from(df,n=>round(1+Math.log((1+train.length)/(1+n))));
const vectors=data.map(({terms,y})=>({pairs:vector(terms,idf),y}));
const weights=classes.map(()=>new Float64Array(dimensions)), bias=[0,0,0];
let seed=7821;
const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
const order=Array.from({length:train.length},(_,i)=>i);
for(let epoch=0;epoch<14;epoch++){
  for(let i=order.length-1;i>0;i--){const j=rand(i+1);[order[i],order[j]]=[order[j],order[i]];}
  const eta=.065/(1+epoch*.25);
  for(const idx of order){
    const {pairs,y}=vectors[idx];
    const weighted=Math.min(4,train.length/(classes.length*classCounts[y]));
    for(let k=0;k<classes.length;k++){
      const w=weights[k], sign=k===y?1:-1;
      let z=bias[k];
      for(let j=0;j<pairs.length;j+=2)z+=w[pairs[j]]*pairs[j+1];
      if(sign*z>=1)continue;
      const step=eta*weighted*sign;
      bias[k]+=step*.06;
      for(let j=0;j<pairs.length;j+=2)w[pairs[j]]+=step*pairs[j+1];
    }
  }
  for(const w of weights)for(let j=0;j<w.length;j++)w[j]*=.994;
}
const model={algorithm:'Hashed TF-IDF + Linear SVM',idf,weights:weights.map(w=>Array.from(w,round)),bias:bias.map(round)};
const metrics={algorithm:model.algorithm,total:rows.length,training:train.length,heldOut:test.length,correct:0,wrong:0,abstained:0,byLabel:{}};
for(const label of classes)metrics.byLabel[label]={total:0,correct:0,wrong:0,abstained:0};
for(const row of test){
  const actual=classify(model,row.text).internal;
  const group=metrics.byLabel[row.label];
  group.total++;
  const field=actual==='abstain'?'abstained':actual===row.label?'correct':'wrong';
  metrics[field]++;group[field]++;
}
await writeFile('model-svm.json',JSON.stringify({...model,metrics})+'\n');
console.log(JSON.stringify(metrics,null,2));
