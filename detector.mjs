import {readFile} from 'node:fs/promises';
import {classify} from './detector-features.mjs';
const model=JSON.parse(await readFile(new URL('model-svm.json',import.meta.url),'utf8'));
export const metrics=model.metrics;
export function detect(text) {
  const {label,reviewMargin,internal}=classify(model,text);
  return {label,reviewMargin,outOfScope:internal==='other'};
}
if(import.meta.main)console.log(JSON.stringify(metrics,null,2));
