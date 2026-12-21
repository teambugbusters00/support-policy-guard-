import { readFile } from 'node:fs/promises';

const dataset = JSON.parse(await readFile(new URL('dataset.json', import.meta.url),'utf8'));
const labels = ['routine','review'];
const tokenize = text => {
  const words = text.toLowerCase().match(/[a-z]+/g) || [];
  return [...words, ...words.slice(1).map((word,i)=>words[i]+' '+word)];
};

export function train(rows) {
  const vocabulary = new Set();
  const stats = new Map(labels.map(label=>[label,{documents:0,words:0,counts:new Map()}]));
  for (const row of rows) {
    const group = stats.get(row.label);
    if (!group) throw new Error('Unknown training label');
    group.documents++;
    for (const term of tokenize(row.text)) {
      vocabulary.add(term);
      group.words++;
      group.counts.set(term,(group.counts.get(term)||0)+1);
    }
  }
  return function predict(text) {
    const terms = tokenize(text).filter(term=>vocabulary.has(term));
    if (terms.length < 2) return { label:'unsure', reviewScore:null };
    const scores = labels.map(label=>{
      const group = stats.get(label);
      let score = Math.log((group.documents+1)/(rows.length+labels.length));
      for (const term of terms) score += Math.log(((group.counts.get(term)||0)+1)/(group.words+vocabulary.size));
      return score;
    });
    const p = 1/(1+Math.exp(scores[0]-scores[1]));
    return { label:p >= .65 ? 'review' : p <= .35 ? 'routine' : 'unsure', reviewScore:Number(p.toFixed(3)) };
  };
}
export const detect = train(dataset.train);
export const metrics = {training:dataset.train.length,heldOut:dataset.holdout.length,correct:0,wrong:0,unsure:0,falsePositives:0,falseNegatives:0};
for (const row of dataset.holdout) {
  const prediction = detect(row.text).label;
  if (prediction === 'unsure') metrics.unsure++;
  else if (prediction === row.label) metrics.correct++;
  else {
    metrics.wrong++;
    if (prediction === 'review') metrics.falsePositives++;
    else metrics.falseNegatives++;
  }
}
if(import.meta.main) console.log(JSON.stringify(metrics,null,2));
