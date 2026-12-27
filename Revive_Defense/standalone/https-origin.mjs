import {timingSafeEqual} from 'node:crypto';
import {isIP,isIPv4} from 'node:net';

function siteHost(origin,fixedIPv4){
  if(fixedIPv4!==undefined){
    // Check the literal before any URL normalization (short, hex or octal IPs).
    // This selects an exact HTTP Host only, never a connection destination.
    if(typeof fixedIPv4!=='string'||!isIPv4(fixedIPv4)||origin!=='https://'+fixedIPv4)
      throw Error('Expected a matching fixed HTTPS IPv4 address');
    const first=Number(fixedIPv4.split('.')[0]);
    if(first===0||first===127||first>=224)throw Error('Expected a unicast non-loopback IPv4 address');
    return fixedIPv4;
  }
  const site=typeof origin==='string'&&URL.canParse(origin)?new URL(origin):null;
  if(!site||site.protocol!=='https:'||site.origin!==origin||site.port==='0'||
     isIP(site.hostname)||site.hostname.length>253||!site.hostname.includes('.')||
     !site.hostname.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))
    throw Error('Expected a fixed canonical HTTPS domain');
  return site.host;
}

// Both links stay on loopback. The front proxy and the paired store must
// authenticate with independent secrets, even when they share a host.
export function frontProxy(origin,proxySecret,storeSecret,fixedIPv4){
  if(origin===undefined&&proxySecret===undefined&&fixedIPv4===undefined)return;
  const host=siteHost(origin,fixedIPv4);
  if(typeof proxySecret!=='string'||!/^[\w-]{43}$/.test(proxySecret)||proxySecret===storeSecret)
    throw Error('Expected an independent front proxy secret');
  const expected=Buffer.from(proxySecret);
  function authenticate(req){
    const headers=req.headers;
    const value=Buffer.from(headers['x-revive-proxy']||'');
    delete headers['x-revive-proxy'];
    // Leave all rejections and accounting to protect(), including Expect.
    // An unauthenticated peer cannot choose its own quota key.
    if(value.length!==expected.length||!timingSafeEqual(value,expected))
      delete headers['x-forwarded-proto'];
    // protect() checks the POST Origin and GET fetch site against this
    // authenticated visitor's quota. Reject ambiguous single-value fields.
    if(req.headersDistinct['content-type']?.length>1)delete headers['content-type'];
    if(req.headersDistinct['sec-fetch-site']?.length>1||
       (headers.origin!==undefined&&headers.origin!==origin))headers['sec-fetch-site']='cross-site';
    if(headers['sec-fetch-site']==='cross-site')delete headers.origin;
  }
  return {host,authenticate};
}

// Match live/auth.mjs. Never downgrade to a local cookie or pass arbitrary
// attributes, multiple cookies, or a session on an error response.
export function secureCookie(path,status,values){
  if(status!==200)return status>=400&&values===undefined;
  if(values?.length!==1)return false;
  return path==='/api/revive/logout'
    ? values[0]==='__Host-revive=; Path=/; SameSite=Strict; HttpOnly; Max-Age=0; Secure'
    : /^__Host-revive=[\w-]{43}; Path=\/; SameSite=Strict; HttpOnly; Max-Age=28800; Secure$/.test(values[0]);
}

export function secureIdentity(user){
  if(user!==null&&(!Number.isSafeInteger(user?.id)||user.id<=0||!['member','owner'].includes(user.role)||
     typeof user.name!=='string'||!/^[\p{L}\p{N}_.-]{2,32}$/u.test(user.name)||Object.keys(user).length!==3))
    throw Error('Unexpected HTTPS identity');
  return user;
}

export function secureSession(bytes){
  const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  const {user,setup,ai,online}=data;
  if(online!==true||typeof setup!=='boolean'||typeof ai!=='boolean'||Object.keys(data).length!==4)
    throw Error('Unexpected HTTPS session contract');
  return {user:secureIdentity(user),setup,ai,online};
}
