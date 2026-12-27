import {checkContract,invalidInput,report} from './compatibility.mjs';
import {example,viewsFor} from './stationery.mjs';

const help=[
  'node check.mjs                  联调本机文具店和代理',
  'node check.mjs --sample         输出虚构样本模板',
  'node check.mjs --stdin          离线检查标准输入中的 UTF-8 JSON',
  'node check.mjs --incompatible   查看一个不兼容的案例',
  '检查命令末尾可加 --json 以输出机器可读报告。'
].join('\n');
const verdict={compatible:'样本通过',partial:'样本不全',incompatible:'未通过'};
const labels={pass:'通过',fail:'待修正',missing:'待补充'};
const codes={compatible:0,incompatible:1,partial:2};

async function fromStdin(){
  try{
    let size=0;
    const chunks=[];
    for await(const chunk of process.stdin){
      size+=chunk.length;
      if(size>13*1024*1024)return invalidInput();
      chunks.push(chunk);
    }
    const text=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size));
    return checkContract(JSON.parse(text));
  }catch{return invalidInput()}
}

async function run(mode){
  if(mode==='--stdin')return fromStdin();
  if(mode==='--incompatible'){
    const sample=example();
    sample.routes.shop='GET /legacy/catalog';
    sample.samples.member.shop=viewsFor(82).shop;
    return checkContract(sample);
  }
  try{
    const {trial}=await import('./trial.mjs');
    return await trial();
  }catch{
    return report([{item:'本机联调',status:'fail',detail:'未完成联调。请核对 Node 24 版本、本机回环监听权限及测试依赖。'}],true);
  }
}

const args=process.argv.slice(2);
const json=args.at(-1)==='--json';
if(json)args.pop();
if(args.length===1&&!json&&args[0]==='--sample'){
  console.log(JSON.stringify(example(),null,2));
}else if(args.length===1&&!json&&args[0]==='--help'){
  console.log(help);
}else if(args.length===0||(args.length===1&&['--stdin','--incompatible'].includes(args[0]))){
  const result=await run(args[0]);
  if(json)console.log(JSON.stringify(result,null,2));
  else{
    console.log(result.scope+' · '+verdict[result.status]);
    for(const line of result.checks)console.log('['+labels[line.status]+'] '+line.item+'  '+line.detail);
    console.log(result.boundary);
  }
  process.exitCode=codes[result.status];
}else{
  console.error(help);
  process.exitCode=1;
}
