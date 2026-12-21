import { readFile } from 'node:fs/promises';
const dataset = JSON.parse(await readFile(new URL('dataset.json',import.meta.url),'utf8'));
const features = text => {
  const words = text.toLowerCase().replace(/[’]/g,"'").match(/[a-z]+(?:'[a-z]+)?/g) || [];
  const terms = new Map();
  const add = t => terms.set(t,(terms.get(t)||0)+1);
  words.forEach((w,i)=>{
    add('w:'+w);
    if(i) add('b:'+words[i-1]+' '+w);
    if(i>1) add('t:'+words[i-2]+' '+words[i-1]+' '+w);
    const padded='^'+w+'$';
    for(let j=0;j<=padded.length-3;j++) add('c:'+padded.slice(j,j+3));
  });
  return terms;
};
const sigmoid=x=>1/(1+Math.exp(-x));
export function train(rows) {
  const raw=rows.map(r=>({terms:features(r.text),y:r.label==='review'?1:0}));
  const df=new Map();
  for(const {terms} of raw) for(const key of terms.keys()) df.set(key,(df.get(key)||0)+1);
  const vocab=new Map([...df].filter(([,n])=>n>=2).map(([key,n],index)=>[key,{index,idf:1+Math.log((1+rows.length)/(1+n))}]));
  function vector(terms){
    const pairs=[];
    let sum=0, knownWords=0;
    for(const [key,count] of terms){
      const feature=vocab.get(key);
      if(!feature) continue;
      if(key.startsWith('w:')) knownWords++;
      const value=(1+Math.log(count))*feature.idf;
      pairs.push([feature.index,value]);
      sum+=value*value;
    }
    const norm=Math.sqrt(sum)||1;
    return {pairs:pairs.map(([i,x])=>[i,x/norm]),knownWords};
  }
  const vectors=raw.map(({terms,y})=>({...vector(terms),y}));
  const weights=new Float64Array(vocab.size);
  let bias=0;
  const predictScore=pairs=>{
    let z=bias;
    for(const [i,x] of pairs) z+=weights[i]*x;
    return sigmoid(z);
  };
  for(let epoch=0;epoch<180;epoch++){
    const grad=new Float64Array(weights.length);
    let intercept=0;
    for(const {pairs,y} of vectors){
      const error=predictScore(pairs)-y;
      intercept+=error;
      for(const [i,x] of pairs) grad[i]+=error*x;
    }
    for(let i=0;i<weights.length;i++) weights[i]-=.8*(grad[i]/rows.length+.001*weights[i]);
    bias-=.8*intercept/rows.length;
  }
  return text=>{
    const {pairs,knownWords}=vector(features(text));
    if(knownWords<2) return {label:'unsure',reviewScore:null};
    const score=predictScore(pairs);
    return {label:score>=.58?'review':score<=.42?'routine':'unsure',reviewScore:Number(score.toFixed(3))};
  };
}
export const detect=train(dataset.train);
export const metrics={algorithm:'TF-IDF + L2 logistic regression',training:dataset.train.length,heldOut:dataset.holdout.length,correct:0,wrong:0,unsure:0,falsePositives:0,falseNegatives:0};
for(const row of dataset.holdout){
  const prediction=detect(row.text).label;
  if(prediction==='unsure') metrics.unsure++;
  else if(prediction===row.label) metrics.correct++;
  else {metrics.wrong++;if(prediction==='review')metrics.falsePositives++;else metrics.falseNegatives++;}
}
if(import.meta.main) console.log(JSON.stringify(metrics,null,2));
