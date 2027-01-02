import {request} from 'node:http';
import {isUtf8} from 'node:buffer';

export const maxBody = 64 * 1024;
export const maxReply = 1024 * 1024;
const json = /^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i;
const html = /^text\/html(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i;
export const isJson = type => typeof type === 'string' && json.test(type);

// Validate the original bytes. Do not reserialize JSON, coerce numbers or
// attach a trusted role to the visitor's payload.
function validJson(bytes, objectOnly) {
  if (!isUtf8(bytes)) return false;
  try {
    const value = JSON.parse(bytes.toString());
    return !objectOnly || (value !== null && typeof value === 'object' && !Array.isArray(value));
  } catch {
    return false;
  }
}

// JSON.parse keeps only the last duplicate key. For a flat object with no
// nested values every colon outside a quoted string must name a distinct key.
function matches(bytes, shape) {
  const value = JSON.parse(bytes.toString());
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(shape);
  if (Object.keys(value).length !== keys.length) return false;
  let count = 0, quoted = false;
  for (let i = 0; i < bytes.length; i++) {
    const ch = bytes[i];
    if (quoted && ch === 92) i++;
    else if (ch === 34) quoted = !quoted;
    else if (!quoted && ch === 58) count++;
  }
  return count === keys.length && keys.every(key => Object.hasOwn(value,key) &&
    (shape[key] === 'number' ? Number.isFinite(value[key]) :
      shape[key] === 'null' ? value[key] === null : typeof value[key] === shape[key]));
}

// Only after size and framing checks. No call to the origin until the entire
// declared object has arrived. A timeout leaves the connection non-reusable.
export function readObject(req, length, timeoutMs, signal, input) {
  return new Promise(resolve => {
    let offset = 0;
    const data = Buffer.alloc(length);
    const timer = setTimeout(() => finish({status:408}),timeoutMs);
    function finish(result) {
      clearTimeout(timer);
      req.off('data',chunk);
      req.off('end',end);
      signal.removeEventListener('abort',abort);
      resolve(result);
    }
    function abort() { finish({status:400}); }
    function chunk(bytes) {
      if (offset + bytes.length > length) return abort();
      offset += bytes.copy(data,offset);
    }
    function end() {
      if (!req.complete || offset !== length || !validJson(data,true)) return abort();
      if (input && !matches(data,input)) return finish({status:422});
      finish({data});
    }
    if (signal.aborted) return abort();
    signal.addEventListener('abort',abort,{once:true});
    req.on('data',chunk);
    req.once('end',end);
  });
}

// An identity lookup and a business request use separate, single-use sockets.
// Pass neither arbitrary headers nor a URL. Never follow redirects, stream a
// prefix to the visitor or retry a write, including on transport errors.
export function exchange({port, host, method, path, headers, body, timeoutMs, signal, page, identity, output}) {
  const limit = identity ? 1024 : maxReply;
  return new Promise(resolve => {
    const outgoing = request({
      hostname:'127.0.0.1', port, method, path, agent:false, signal,
      headers:{Host:host, Connection:'close', 'Accept-Encoding':'identity',
        Accept:page ? 'text/html' : 'application/json', ...headers},
      maxHeaderSize:16384
    });
    outgoing.maxHeadersCount = 0;
    let done = false;
    const timer = setTimeout(() => finish({error:'timeout'}), timeoutMs);
    function finish(result) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      outgoing.destroy();
      resolve(result);
    }
    const failure = () => finish({error:'upstream'});
    outgoing.on('error',failure);
    outgoing.on('upgrade',(_,socket) => { socket.destroy(); failure(); });
    outgoing.once('response',res => {
      res.on('error',failure);
      res.on('close',failure);
      const status = res.statusCode;
      if (status < 200 || status >= 300) return finish({status});
      const invalid = () => finish({invalid:true,status});
      const fields = res.headersDistinct;
      const length = res.headers['content-length'];
      if ('content-range' in fields || 'trailer' in fields ||
          (res.headers['content-encoding'] ?? 'identity') !== 'identity') return invalid();
      if (status === 204 && method !== 'GET') {
        if (output) return finish({invalid:true,fields:true,status});
        if ('transfer-encoding' in fields || (length ?? '0') !== '0') return invalid();
        return finish({status,data:Buffer.alloc(0)});
      }
      if (!(method === 'GET' ? status === 200 : [200,201,202].includes(status)) ||
          fields['content-type']?.length !== 1 ||
          !(page ? html.test(res.headers['content-type']) : isJson(res.headers['content-type'])) ||
          (length !== undefined && Number(length) > limit)) return invalid();
      const bytes = Buffer.alloc(length === undefined ? limit : Number(length));
      let size = 0;
      res.on('data',chunk => {
        if (done) return;
        if (size + chunk.length > bytes.length) return invalid();
        size += chunk.copy(bytes,size);
      });
      res.once('end',() => {
        if (done) return;
        if (!res.complete || (length !== undefined && size !== bytes.length)) return failure();
        const data = bytes.subarray(0,size);
        if (res.rawTrailers.length || !size || !(page ? isUtf8(data) : validJson(data,false))) return invalid();
        if (output && !matches(data,output)) return finish({invalid:true,fields:true,status});
        finish({status,data});
      });
    });
    outgoing.end(body);
  });
}
