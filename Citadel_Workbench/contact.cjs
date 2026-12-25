const sharp=require('sharp'),fs=require('fs');
const folder='../工作台UI参考/';
const files=fs.readdirSync(folder).filter(n=>n.endsWith('.png'));
(async()=>{for(let l=0;l<files.length;l+=12){ const parts=[];
for(let i=0; i<12 && i+l<files.length; i++){
 const name=files[l+i],left=(i%3)*446,top=Math.floor(i/3)*269;
 const input=await sharp(folder+name).resize(435,236,{fit:'contain',background:'#e5eaef'}).png().toBuffer();parts.push({input,left,top},{input:Buffer.from('<svg width="435" height="28"><text x="12" y="18" font-family="Arial" font-size="16" fill="black">'+name+'</text></svg>'),left,top:top+237})}
 await sharp({create:{width:1338,height:1076,channels:3,background:'#fff'}}).composite(parts).png().toFile('ref'+l+'.png');
}})()
