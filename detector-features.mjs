// Shared feature extraction for reproducible offline training and Render inference.
export const dimensions = 4096;
export const classes = ['routine','review','other'];
export function bucket(term){
  let h=2166136261;
  for(let i=0;i<term.length;i++) h=Math.imul(h^term.charCodeAt(i),16777619);
  return (h>>>0)%dimensions;
}
export function words(text){
  return text.toLowerCase().replace(/\{\{[^{}]+\}\}/g,' reference ').replace(/[’]/g,"'").match(/[a-z]+(?:'[a-z]+)?/g)||[];
}
export function counts(text){
  const list=words(text), counts=new Map();
  const add=s=>{const i=bucket(s);counts.set(i,(counts.get(i)||0)+1);};
  list.forEach((w,i)=>{
    add('w:'+w);
    if(i) add('b:'+list[i-1]+' '+w);
    if(i>1) add('t:'+list[i-2]+' '+list[i-1]+' '+w);
    const p='^'+w+'$';
    for(let j=0;j<=p.length-3;j++) add('c:'+p.slice(j,j+3));
  });
  return counts;
}
export function vector(terms,idf){
  const pair=[];
  let n=0;
  for(const [idx,count] of terms){
    const x=(1+Math.log(count))*idf[idx];
    n+=x*x;pair.push(idx,x);
  }
  const norm=Math.sqrt(n)||1;
  for(let j=1;j<pair.length;j+=2)pair[j]/=norm;
  return pair;
}
export function scores(model,pair){
  return model.weights.map((weights,k)=>{
    let z=model.bias[k];
    for(let j=0;j<pair.length;j+=2) z+=weights[pair[j]]*pair[j+1];
    return z;
  });
}
export function classify(model,text){
  if(words(text).length<2)return {label:'unsure',reviewMargin:null,internal:'abstain'};
  const z=scores(model,vector(counts(text),model.idf));
  const rank=z.map((v,k)=>({v,k})).sort((a,b)=>b.v-a.v);
  const margin=rank[0].v-rank[1].v, winner=classes[rank[0].k];
  const internal=margin<.22?'abstain':winner;
  return {label:internal==='other'||internal==='abstain'?'unsure':internal,reviewMargin:Number((z[1]-Math.max(z[0],z[2])).toFixed(3)),internal};
}
