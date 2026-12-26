import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {workspace} from '../Citadel_Workbench/live/server.mjs';
import {protect} from './defend.mjs';

// Exercise the existing workspace without opening any store files or adding
// an HTTP administration surface. Only local terminal input changes policy.
const terminal=Boolean(process.stdin.isTTY && process.stdout.isTTY);
const app=workspace({filename:':memory:',ai:{},interval:0});
const control=protect(app,{onEvent(event){
  if(['cooldown-start','server-errors','egress','health-rollback','expired'].includes(event.kind)
      && !process.stderr.writableNeedDrain)process.stderr.write(JSON.stringify(event)+'\n');
}});
const {server}=app;
server.listen(0,'127.0.0.1');
await once(server,'listening');
console.log('Revive 防御测试   http://127.0.0.1:'+server.address().port+'/revive');
console.log('请使用独立浏览器配置。仅使用内存数据库，退出即清空，不连接线上服务。');
console.log('status 查看计数   audit 导出近期事件到终端   quit 退出');
if(terminal)console.log('key 查看本次初始化码   test 演练   approve 临时加严   undo 撤回');
const input=createInterface({input:process.stdin,output:process.stdout,terminal,historySize:0});
input.on('SIGINT',()=>input.close());
let proposal,approved;
try{
  for await(const line of input){
    const cmd=line.trim();
    if(cmd==='quit')break;
    if(cmd==='status'){
      const {events,...summary}=control.snapshot();
      console.log(JSON.stringify(summary));
    }else if(cmd==='audit'){
      console.log(JSON.stringify(control.snapshot().events));
    }else if(!terminal){
      console.log('非交互模式仅支持 status、audit 和 quit。');
    }else if(cmd==='key'){
      console.log(app.auth.setupKey||'店主已创建。');
    }else if(cmd==='test'){
      try {
        proposal=control.prepare();
        console.log(JSON.stringify(proposal.checks));
        console.log('通过后可在 60 秒内输入 approve，临时加严 10 分钟。');
      } catch {console.log('当前已加严。')}
    }else if(cmd==='approve'){
      try {
        approved=control.approve(proposal);
        console.log('已临时加严，版本 '+approved+'。');
      } catch {console.log('请先输入 test 重新演练。')}
    }else if(cmd==='undo'){
      try {control.undo(approved);console.log('已恢复标准防御。')}
      catch {console.log('当前没有可撤回的加严版本。')}
    }else console.log('请输入上面列出的命令。');
  }
}finally{
  input.close();
  server.close();
  server.closeAllConnections();
}
