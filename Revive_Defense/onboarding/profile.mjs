import {randomBytes} from 'node:crypto';
import {frontProxy} from '../standalone/https-origin.mjs';

// This is a public site identity. It never selects a socket, upstream or file.
export function siteProfile(input){
  const invalid=()=>{throw new TypeError('店铺配置仅接受 id、origin 和可选的 fixedIPv4。')};
  if(!input||typeof input!=='object'||Array.isArray(input)||
     ![Object.prototype,null].includes(Object.getPrototypeOf(input)))invalid();
  const fields=Object.hasOwn(input,'fixedIPv4')?['id','origin','fixedIPv4']:['id','origin'];
  if(Reflect.ownKeys(input).length!==fields.length)invalid();
  const profile={};
  for(const field of fields){
    const descriptor=Object.getOwnPropertyDescriptor(input,field);
    if(!descriptor?.enumerable||typeof descriptor.value!=='string')invalid();
    profile[field]=descriptor.value;
  }
  if(!/^[a-z][a-z0-9-]{1,19}$/.test(profile.id))throw new TypeError('店铺 id 应为 2 至 20 位小写英文字母、数字或短横线，首位为字母。');
  // Reuse the runtime's canonical HTTPS and explicit IPv4 checks. Neither
  // temporary value is published or used to authenticate a connection.
  const temporary=()=>randomBytes(32).toString('base64url');
  frontProxy(profile.origin,temporary(),temporary(),profile.fixedIPv4);
  return Object.freeze(profile);
}
