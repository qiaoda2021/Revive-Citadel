import {decide, METHODS, normalize, routePath, SiteError} from '../onboarding/sites/contract.mjs';
import {createPolicy} from '../policy.mjs';
import {frontProxy} from '../standalone/https-origin.mjs';
import {visitor} from './gateway.mjs';
import {exchange, isJson, maxBody, maxReply, readObject} from './exchange.mjs';

function fields(obj, required, optional = []) {
  return obj && [Object.prototype, null].includes(Object.getPrototypeOf(obj)) &&
    required.every(k => Object.hasOwn(obj,k)) &&
    Reflect.ownKeys(obj).every(k => (required.includes(k) || optional.includes(k)) &&
      Object.hasOwn(Object.getOwnPropertyDescriptor(obj,k),'value'));
}

// This intentionally small contract is for flat JSON objects. Rules are
// per method and path. Adding a read rule must not change a write on that URL.
function contracts(config, plan, pages, invalid) {
  const rules = Object.hasOwn(config,'contracts') ? config.contracts : [];
  if (!Array.isArray(rules) || rules.length > plan.routes.length ||
      Reflect.ownKeys(rules).length !== rules.length + 1) invalid();
  const result = [];
  for (let i = 0; i < rules.length; i++) {
    const rule = Object.getOwnPropertyDescriptor(rules,i)?.value;
    if (!fields(rule,['method','path'],['input','output'])) invalid();
    const {method,path} = rule;
    const matches = r => r.method === method && r.path === path;
    if (!plan.routes.some(matches) || result.some(matches) ||
        (method === 'GET' && (pages.includes(path) || Object.hasOwn(rule,'input')))) invalid();
    const binding = {method,path};
    for (const side of ['input','output']) {
      if (!Object.hasOwn(rule,side)) continue;
      const shape = rule[side];
      const keys = Object.keys(shape ?? {});
      if (!keys.length || keys.length > 64 || !fields(shape,keys) ||
          keys.some(k => !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(k) ||
            !['string','boolean','number','null'].includes(shape[k]))) invalid();
      binding[side] = Object.freeze({...shape});
    }
    if (!binding.input && !binding.output) invalid();
    result.push(Object.freeze(binding));
  }
  return Object.freeze(result);
}

export function dynamicConfig(plan, config) {
  const invalid = () => { throw new SiteError('请核对动态站点清单、私有身份路径、会话名称和 HTML 页面。'); };
  if (plan.kind !== 'node' || !fields(config,['identityPath','cookieName','pages'],['contracts'])) invalid();
  const {identityPath,cookieName,pages} = config;
  if (!routePath(identityPath) || identityPath === '/' ||
      plan.routes.some(r => r.path.toLowerCase() === identityPath.toLowerCase()) ||
      typeof cookieName !== 'string' || !/^__Host-[A-Za-z0-9_-]{1,64}$/.test(cookieName) ||
      !Array.isArray(pages) || pages.length > plan.routes.length ||
      Reflect.ownKeys(pages).length !== pages.length + 1) invalid();
  const approved = [];
  for (let i = 0; i < pages.length; i++) {
    const path = Object.getOwnPropertyDescriptor(pages,i)?.value;
    if (!plan.routes.some(r => r.method === 'GET' && path === r.path) || approved.includes(path)) invalid();
    approved.push(path);
  }
  return Object.freeze({identityPath,cookieName,pages:Object.freeze(approved),
    contracts:contracts(config,plan,approved,invalid)});
}

// CLI files are data. Never spread arbitrary options into startSite().
export function dynamicPlan(input) {
  if (!fields(input,['manifest','dynamic'])) throw new SiteError('请提供完整的动态接入配置。');
  const manifest = normalize(input.manifest);
  return {manifest,dynamic:dynamicConfig(manifest,input.dynamic)};
}

const denied = (reason,status) => ({kind:'request',reason,status});
const fault = (reason,status=502) => ({kind:'failure',reason,status});
const uncertain = () => fault('uncertain');
const ambiguous = (fields, names) => names.some(k => fields[k]?.length > 1);

function credentials(fields, cookieName) {
  if (ambiguous(fields,['authorization','cookie'])) return;
  const cookies = (fields.cookie?.[0] ?? '').split(';').map(c => c.trim())
    .filter(c => c.split('=',1)[0].trim() === cookieName);
  const authorization = fields.authorization?.[0];
  if (authorization !== undefined) {
    if (cookies.length || !/^Bearer [A-Za-z0-9._~+\/-]{1,4096}={0,2}$/.test(authorization)) return;
    return {Authorization:authorization};
  }
  if (cookies.length !== 1 || !cookies[0].startsWith(cookieName + '=') ||
      !/^[A-Za-z0-9._~%+\/=-]{1,4096}$/.test(cookies[0].slice(cookieName.length+1))) return;
  return {Cookie:cookies[0]};
}

// Only fixed methods/paths from the validated manifest. No URL rewriting,
// query normalization, method overrides, or browser-supplied role assertions.
function inspect(req, plan, route) {
  const fields = req.headersDistinct;
  const write = req.method !== 'GET';
  if (['expect','upgrade','range','trailer','transfer-encoding','content-encoding',
    'x-http-method-override','x-method-override','if-match','if-none-match','if-unmodified-since']
    .some(name => name in fields)) return denied('format',400);
  if (ambiguous(fields,['origin','sec-fetch-site']) ||
      (write && !fields.origin) || (fields.origin && fields.origin[0] !== plan.site.origin) ||
      (route.access !== 'public' && fields['sec-fetch-site']?.[0] === 'cross-site'))
    return denied('origin',403);
  const size = fields['content-length']?.[0];
  if (!write) return size !== undefined && size !== '0' ? denied('body',400) : null;
  if (fields['content-type']?.length !== 1 || !isJson(fields['content-type'][0])) return denied('type',415);
  if (!size || !/^[1-9]\d*$/.test(size)) return denied('body',411);
  if (Number(size) > maxBody) return denied('body',413);
  for (const name of ['x-csrf-token','idempotency-key']) {
    if (fields[name] && (fields[name].length !== 1 || !/^[\x21-\x7e]{1,512}$/.test(fields[name][0])))
      return denied('format',400);
  }
}

async function authorize(plan, route, config, link, auth) {
  const result = await exchange({...link,method:'GET',path:config.identityPath,headers:auth,identity:true});
  if (result.status === 401 || result.status === 403) return denied('access',result.status);
  // Accept a single unambiguous field. In particular, duplicate role fields,
  // login redirects and malformed replies never grant access.
  const role = /^\s*\{\s*"role"\s*:\s*"(owner|member|guest)"\s*\}\s*$/.exec(result.data?.toString())?.[1];
  if (!role) return fault('identity',503);
  if (!decide(plan,{...route,role}).allowed) return denied('access',403);
}

function outcome(reply, write) {
  const {status,error,invalid,data} = reply;
  if (status >= 400 && status < 500) return {kind:'business',reason:'rejected',status};
  if (invalid) return {kind:'integrity',reason:reply.fields ? 'fields' : 'response',status:502};
  if (data) return {kind:'passed',reason:null,status,data};
  if (write) return uncertain();
  return error === 'timeout' ? fault('timeout',504) : fault('upstream');
}

function respond(res, result, page) {
  const {status,data,kind,reason} = result;
  if (status === 204) return res.writeHead(204).end();
  res.setHeader('Content-Type',data && page ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  if (page && data) {
    res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  }
  // Business errors and transport details are never echoed to the browser.
  const message = reason === 'uncertain' || (kind === 'integrity' && res.req.method !== 'GET')
    ? '提交结果待核对，请先确认原站记录，避免重复提交。'
    : kind === 'business' ? '网站未接受本次操作。' : status >= 500 ? '服务暂时不可用。' : '此请求未通过访问检查。';
  res.writeHead(status).end(data ?? JSON.stringify({error:message}));
}

export function dynamicGateway(plan, {upstreamPort, proxySecret, timeoutMs, dynamic}, log) {
  const config = dynamicConfig(plan,dynamic);
  const front = frontProxy(plan.site.origin,proxySecret);
  const policy = createPolicy();
  let inFlight = 0;
  const maxActive = (32 * 1024 * 1024) / maxReply;
  return async (req,res) => {
    const peer = visitor(req,front);
    const method = METHODS.includes(req.method) ? req.method : null;
    const matches = peer ? plan.routes.filter(r => r.path === req.url) : [];
    const route = matches.find(r => r.method === method);
    const path = matches[0]?.path ?? null;
    const write = method !== 'GET';
    const page = !write && config.pages.includes(path);
    const contract = config.contracts.find(r => r.method === method && r.path === path);
    const refusal = !peer ? denied('host',403) : !path ? denied('path',404) :
      !route ? denied('method',405) : inspect(req,plan,route);
    const slot = policy.admit(peer ?? 'untrusted',refusal ? 'invalid' : write ? 'write' : 'read',!refusal && write);
    function record({kind,reason,status}) {
      log.add(kind,reason,status,path,method);
      slot.finish?.(status,kind === 'integrity' ? 'egress' :
        kind === 'request' ? 'request' : kind === 'limited' ? 'busy' : 'upstream');
    }
    const early = slot.status || inFlight >= maxActive ? {
      kind:'limited',reason:slot.status === 429 ? 'rate' : 'busy',status:slot.status || 503
    } : refusal;
    if (early) {
      if (early.status === 405) res.setHeader('Allow',matches.map(r => r.method).join(', '));
      if (early.kind === 'limited') res.setHeader('Retry-After',String(slot.retry || 1));
      record(early);
      return respond(res,early,false);
    }

    const abort = new AbortController();
    const link = {host:front.host,port:upstreamPort,timeoutMs,signal:abort.signal};
    let sentWrite = false, result;
    inFlight++;
    res.once('close',() => {
      inFlight--;
      abort.abort();
      if (result && res.writableFinished) record(result);
      else if (sentWrite) record(uncertain());
      else slot.finish(0);
    });

    async function run() {
      const auth = route.access === 'public' ? {} : credentials(req.headersDistinct,config.cookieName);
      if (!auth) return denied('access',401);
      let body;
      const headers = {...auth};
      if (write) {
        const received = await readObject(req,Number(req.headers['content-length']),timeoutMs,abort.signal,contract?.input);
        if (!received.data) return denied('body',received.status);
        slot.ready();
        body = received.data;
        headers.Origin = plan.site.origin;
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = body.length;
        for (const name of ['x-csrf-token','idempotency-key'])
          if (req.headers[name]) headers[name] = req.headers[name];
      }
      if (route.access !== 'public') {
        const rejection = await authorize(plan,route,config,link,auth);
        if (rejection) return rejection;
      }
      if (res.destroyed || req.socket.destroyed || abort.signal.aborted) return;
      sentWrite = write;
      return outcome(await exchange({...link,method,path,headers,body,page,output:contract?.output}),write);
    }
    try { result = await run(); }
    catch { result = sentWrite ? uncertain() : fault('upstream'); }
    if (!res.destroyed && result) respond(res,result,page);
  };
}
