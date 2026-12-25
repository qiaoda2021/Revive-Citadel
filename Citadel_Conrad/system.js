let step=0,flow=false,playing=false,clock;
function phases(){return [
 [t('Read-only access','只读接入'),t('Map the store','建立站点基线'),t('Start with a snapshot of the authorized site. Record the current version, roles and business services without changing the running store.','先记录授权站点的版本、角色和业务服务。建立基线时不修改营业中的网店。'),t('R0 · Read only. This demo uses a sample store, not an SSH connection.','R0 · 只读。本演示使用模拟网店，并未连接 SSH。')],
 ['SiteDNA',t('Confirm what must stay true','确认不能被破坏的规则'),t('An observation is not permission. A shop owner confirms the rule: a shopper may read their own orders, never another shopper’s.','观察到的行为不等于授权。店主确认一条规则：顾客只能查看自己的订单。'),t('Observed and inferred rules stay separate from verified rules.','观察和推断不能直接升级为可信规则。')],
 [t('Watch','持续守护'),t('Keep checkout open','让正常顾客继续购物'),t('The protective layer passes shoppers to the store. Suspicious requests can be limited. A separate decoy produces alerts without receiving normal orders.','防护层放行正常顾客，对可疑请求限流。蜜罐独立提供预警，不接收正常订单。'),t('R1 · Temporary protection is reversible. An alert is not proof.','R1 · 临时防护可撤销，告警本身不等于已确认的问题。')],
 [t('Repair a copy','隔离修复'),t('Work away from live orders','在独立副本里修改'),t('After a problem is confirmed, try a policy change on an isolated copy with fictional records. The original store keeps serving shoppers.','确认问题后，在使用合成数据的独立副本里尝试调整策略。原网店继续营业。'),t('R2 · The copy has no production write access.','R2 · 副本没有生产写入权限。')],
 [t('Verify','三重验证'),t('Test both sides of the rule','同时验证允许和拒绝'),t('Review the change, run the copied store, then repeat the original case. Blocking everyone fails because legitimate customers also lose access.','先检查改动，再运行隔离网店，最后复测原问题。拒绝所有人同样失败，因为正常顾客也无法查看订单。'),t('Any failed gate returns the change to the isolated copy.','任一关失败，退回隔离副本。')],
 [t('Release','受控上线'),t('Release with a way back','让上线可撤回'),t('A high-impact change waits for the owner. Check service health after release. If it fails, restore the previous code; if healthy, retain the test in SiteDNA.','高风险变更须经站主批准。上线后检查服务健康，异常则恢复上一版代码；通过则把测试留在 SiteDNA。'),t('R3 · Code rollback cannot undo a payment or recover lost data.','R3 · 代码回滚无法撤销支付或恢复丢失的数据。')]
]}
function diagram(){
 const teal='#74f1e2',gold='#ffbc77',blue='#7bb5ff',violet='#bb9fff',p=phases();
 const txt=(x,y,label,c='#deebfa',s=16)=>`<text x="${x}" y="${y}" font-family="Segoe UI,Microsoft YaHei,sans-serif" font-size="${s}" fill="${c}" text-anchor="middle" font-weight="550">${label}</text>`;
 const node=(i,inner)=>`<g data-step="${i}" role="button" tabindex="0" aria-label="${p[i][0]}">${inner}</g>`;
 const line=(d,c=teal,active=true)=>`<path d="${d}" fill="none" stroke="${c}" opacity="${active?1:.55}" stroke-width="2" stroke-dasharray="${active?'8 6':'4 5'}" class="${active?'trace':''}" marker-end="url(#${c.slice(1)})"/>`;
 let s='<defs>'+[teal,gold,blue,violet].map(c=>`<marker id="${c.slice(1)}" viewBox="0 0 10 10" refX="8" refY="5" orient="auto" markerWidth="5" markerHeight="5"><path d="M0 0 10 5 0 10Z" fill="${c}"/></marker>`).join('')+'</defs>';
 if(flow){
  p.forEach((r,i)=>{
   let y=42+i*76;
   s+=node(i,`<rect x="163" y="${y-24}" width="244" height="48" rx="10" fill="${i===step?'#135256':'#102439'}" stroke="${i===step?teal:'#345673'}" stroke-width="2"/>`+txt(285,y+6,r[0],i===step?teal:'#e6efff',19));
   if(i<5)s+=line('M285 '+(y+25)+'v24',teal,i===step)
  });
  s+=line('M163 422H59V194H159',teal,step===5)+txt(106,389,t('Watch','再巡检'),teal)+line('M408 346H515V270H412',gold,step===4)+txt(461,312,t('Retry','未通过'),gold)+line('M408 422H595V194H411',blue,step===5)+txt(502,178,t('Unhealthy: roll back','上线异常：回滚'),blue)+txt(285,481,t('Save evidence · resume monitoring','保存依据 · 继续守护'),teal);
 }else{
  const box=(w,h,y,c)=>`<g transform="translate(0 ${y})" fill="${c}" stroke="${c}" stroke-linejoin="round"><path d="M-${w} 0 0 ${w*.45} ${w} 0v${h}L0 ${h+w*.45} -${w} ${h}Z" fill-opacity=".18"/><path d="M0 ${w*.45}v${h}l${w} -${w*.45}V0Z" fill="#020f22" fill-opacity=".6"/><path d="M-${w} 0 0 -${w*.45} ${w} 0 0 ${w*.45}Z" fill-opacity=".3"/></g>`;
  function tile(x,y,i,label,c,pic){
   const on=step===i;
   s+=node(i,`<g transform="translate(${x} ${y})"><rect x="-76" y="-59" width="152" height="120" fill="transparent"/><ellipse rx="65" ry="31" cy="6" fill="${c}" fill-opacity="${on?.16:.04}" stroke="${c}" stroke-opacity="${on?.9:.15}"/>${box(48,7,3,c)}${pic}${txt(0,57,label,on?c:'#e3edff',17)}</g>`)
  }
  s+=line('M103 86H230',teal,step===2)+line('M104 111H230',gold,step===2)+line('M346 90H525',teal,step===2||step===0)+txt(442,74,t('Shoppers','正常访问'),teal)+line('M260 129V185H96V216',gold,step===2)+txt(174,175,t('Decoy only','仅诱饵信号'),gold)+line('M139 253H230',gold,step===2)+line('M290 159V201',blue,step===1||step===2)+line('M576 156V182H320V200',blue,step===0)+txt(444,165,t('Read-only signals','只读信号'),blue)+line('M348 253H523',violet,step===3)+txt(433,240,t('Isolate','隔离'),violet)+line('M575 317V370',violet,step===4)+line('M521 407H346',teal,step===5)+txt(430,393,t('Passed','通过'),teal)+line('M290 466V488H680V93H634',teal,step===5)+line('M636 404H652V257H634',gold,step===4)+txt(632,363,t('Fail','失败'),gold);
  s+=txt(69,53,t('External','外部流量'),blue)+txt(68,92,t('Visitors','顾客'),teal,15)+txt(68,117,t('Suspicious','可疑流量'),gold,15);
  tile(290,94,2,t('Guard','防护层'),teal,`<path d="M-26 -37 0 -49 26 -37V-16Q23 4 0 15Q-23 4 -26 -16Z" fill="#116465" stroke="${teal}" stroke-width="2"/><path d="M-12 -17 -3 -9 13 -27" fill="none" stroke="white" stroke-width="4"/>`);
  tile(576,94,0,t('Live store','营业网店'),teal,box(33,27,-26,teal)+`<path d="M-34 -25 -34 -14 0 2 34 -14V-25L0 -10Z" fill="#74f1e2"/><path d="M7 12V-1L19 -6V6" fill="${teal}"/>`);
  tile(85,253,2,t('Honeypot','蜜罐'),gold,box(24,22,-20,gold)+box(28,6,-27,gold));
  tile(290,253,1,t('Citadel · SiteDNA','控制中心 · SiteDNA'),blue,box(31,9,-9,blue)+box(31,9,-24,blue)+box(31,9,-39,blue));
  tile(576,253,3,t('Sandbox','隔离副本'),violet,box(27,28,-26,violet)+`<path d="M-41 4v-38L0 -54 41 -34V4" stroke="${violet}" stroke-dasharray="4" fill="none"/>`);
  tile(576,407,4,t('Three checks','三重验证'),violet,[-24,0,24].map((x,i)=>`<g transform="translate(${x} 0)">${box(11,14+i*10,-13-i*10,violet)}</g>`).join(''));
  tile(290,407,5,t('Approval','发布审批'),teal,box(30,11,-12,teal)+`<path d="M-14 -28 -5 -20 16 -44" stroke="${teal}" stroke-width="6" fill="none"/>`);
  s+=txt(100,400,t('On failure:','上线异常'),gold)+txt(100,421,t('roll back','回滚旧版'),gold)+line('M232 405H173',gold,step===5)
 }
 return `<svg viewBox="0 0 ${flow?650:705} 510" aria-label="${t('Citadel system','工作机制')}">${s}</svg>`
}
function paint(){
 const p=phases(),a=p[step];
 $('board').innerHTML=diagram();
 $('explain').innerHTML=`<div class="mono">${a[0].toUpperCase()}</div><h3>${a[1]}</h3><p>${a[2]}</p><div class="note">${a[3]}</div><div class="steps">${p.map((r,i)=>`<button aria-label="${r[0]}" data-step="${i}" class="${i===step?'sel':''}"></button>`).join('')}</div><div class="actions"><button class="btn mini" id="prev">${t('Previous','上一步')}</button><button class="btn mini hot" id="next">${step===5?t('Watch again','继续守护'):t('Next step','下一步')}</button></div>`;
 $('sys').className=flow?'':'sel';$('flow').className=flow?'sel':'';$('play').textContent=playing?t('Pause','暂停'):t('Play cycle','播放流程');
 $('prev').onclick=()=>selectStep((step+5)%6);$('next').onclick=()=>selectStep(step===5?2:step+1);
 document.querySelectorAll('[data-step]').forEach(n=>{n.onclick=()=>selectStep(+n.dataset.step);n.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectStep(+n.dataset.step)}}})
}
function selectStep(i){clearInterval(clock);playing=false;step=i;paint()}
function system(){
 $('zoom').onclick=()=>{const large=$('board').classList.toggle('large');$('zoom').textContent=large?t('Fit diagram','适应屏幕'):t('Enlarge diagram','放大视图')};
 $('sys').onclick=()=>{flow=false;paint()};$('flow').onclick=()=>{flow=true;paint()};
 $('play').onclick=()=>{if(playing)return selectStep(step);playing=true;paint();clock=setInterval(()=>{step=step===5?2:step+1;paint()},4500)};
 selectStep(step)
}
