import { copyFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const bundle='tesseract.js/dist/';
const core='tesseract.js-core/';
export const ocrAssets=new Map([
  ['tesseract.esm.min.js',[bundle+'tesseract.esm.min.js','text/javascript; charset=utf-8']],
  ['worker.min.js',[bundle+'worker.min.js','text/javascript; charset=utf-8']],
  ...['tesseract.min.js.LICENSE.txt','worker.min.js.LICENSE.txt'].map(name=>[name,[bundle+name,'text/plain; charset=utf-8']]),
  ['tesseract-LICENSE.txt',['tesseract.js/LICENSE.md','text/plain; charset=utf-8']],
  ['tesseract-core-LICENSE.txt',[core+'LICENSE','text/plain; charset=utf-8']],
  ...['tesseract-core-lstm.wasm.js','tesseract-core-simd-lstm.wasm.js'].map(file=>[file,[core+file,'text/javascript; charset=utf-8']]),
  ['eng.traineddata.gz',['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz','application/octet-stream']],
]);

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const directory=new URL('./ops-ocr-assets/',import.meta.url);
  await mkdir(directory,{recursive:true});
  for(const [name,[source]] of ocrAssets)await copyFile(new URL('node_modules/'+source,import.meta.url),new URL(name,directory));
}
