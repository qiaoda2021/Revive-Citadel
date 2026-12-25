'use strict';
// Only the allowlisted projection is used in the public build.
const fs=require('node:fs'),path=require('node:path');
const picks='林 周 许 沈 顾 江 何 陈 苏 陆 孟 孙 夏 叶 张 程 蒋 卢 方 邵 邓 罗 王 韩 郑 刘 安 纪 郭 唐 岳 乔 金 余 朱 高'.split(' ');
const given='清禾 星遥 南乔 予安 知秋 云舒 明川 晓宁 意澜 之行 雨澄 远帆 书然 木棉 嘉言 亦辰 若琳 晴岚 望舒 时安 沐白 宇泽 舒然 思雨'.split(' ');
const cities='杭州 上海 苏州 成都 南京 广州 深圳 青岛 北京 武汉 西安 长沙'.split(' ');
const items=[['轻量冲锋衣','Shell jacket',329],['帆布鞋','Canvas shoes',169],['棉质卫衣','Cotton hoodie',149],['跑步短裤','Running shorts',89],['陶瓷杯','Ceramic mug',49],['阅读灯','Reading lamp',139],['玻璃花瓶','Glass vase',79],['桌面时钟','Desk clock',99],['通勤背包','Day pack',239],['蓝牙耳机','Wireless earbuds',269],['旅行收纳袋','Travel pouch',59],['保温水壶','Thermal bottle',129]];
const notes={
 size:[['试穿后偏小，想换大一号。','Too small. I need a larger size.'],['尺码偏大，吊牌还在。','Runs large. Tags still attached.'],['收到后试了一下，尺寸不合适。','Tried it on. The fit is off.']],
 damage:[['打开包装后发现有裂痕。','Cracked on arrival.'],['运输中挤压破损，已留照片。','Damaged in transit. I kept photos.'],['外箱变形，里面也有破损。','Box crushed and product damaged.']],
 wrong:[['下单的是深色款，收到浅色款。','Ordered dark, received light.'],['发错型号了，麻烦换货。','Wrong model. Please exchange.'],['收到的商品和订单图片不一致。','Item looks different from the listing.']],
 other:[['重复购买了，申请退掉一件。','Ordered twice. Returning one.'],['行程取消，不再需要了。','Trip cancelled. No longer needed.'],['送礼没赶上，包装未拆。','Too late for the occasion. Still sealed.']]
};
const day=offset=>new Date(Date.UTC(2026,11,18-offset)).toISOString().slice(0,10);
const pad=(i,n=3)=>String(i).padStart(n,'0');
const members=[],directory=[];
let orderN=0,ticketN=0;
for(let i=0;i<72;i++){
 const id='U'+pad(1001+i),surname=picks[(i*13)%36],name=surname+given[(i*7+Math.floor(i/36))%24];
 const suffix=pad((2681+i*719)%10000,4);
 const phone='000-TEST-'+pad(i+1)+'-'+suffix,email='member.'+pad(i+1)+'.demo@example.invalid';
 const city=cities[(i*7+Math.floor(i/12)*3)%12],tier=['silver','standard','standard','gold','silver'][i%5];
 const address=city+'市 · 虚构示范区 · 样本路 '+(i+11)+' 号 · TEST-'+pad(i+1);
 const joined=day(95+(i*47)%586);
 const orders=[];
 const count=4-(i*3%4);
 for(let j=0;j<count;j++){
  const back=(j===0&&i%3===0)||(j===1&&i%12===0);
  const oid='R'+(601001+(orderN++*73)%997);
  let ago=j===0?((i*7+1)%18):j*21+(i*11+j*7)%14;
  let item=(i*7+j*5+Math.floor(i/9))%items.length,claim=null;
  if(back){
   const index=ticketN++;
   const reason=['size','damage','wrong','size','other','damage','size','wrong','other','size'][index%10];
   item=reason==='size'?index%4:reason==='damage'?4+index%4:(index*7+2)%12;
   ago=j?12+(i/12)%4:5+(index*5)%6;
   const date=day(j?6:Math.min(ago-3,index*3%7));
   claim={id:'S'+pad(index+1),date,reason,note:notes[reason][(index+Math.floor(index/3))%3]};
  }
  const state=back?(claim.date>=day(1)?'review':'refunded'):ago<1?'paid':ago<=3?'shipping':'done';
  const [cn,en,price]=items[item];
  orders.push({id:oid,date:day(ago),product:[cn,en],amount:price,state,claim});
 }
 members.push({id,name,phone,email,address,city,tier,joined,orders});
 directory.push({id,alias:surname+'**',tail:suffix,city,tier,joined,orders});
}
const root=path.join(__dirname,'../02_Local_Only');
fs.mkdirSync(root,{recursive:true});
fs.writeFileSync(path.join(root,'synthetic-customers.json'),JSON.stringify({synthetic:true,asOf:day(0),members},null,2));
fs.writeFileSync(path.join(__dirname,'directory-data.js'),'globalThis.ReviveDirectory='+JSON.stringify(directory)+';\n');
console.log('Synthetic directory:',directory.length,'customers /',orderN,'orders /',ticketN,'returns');
