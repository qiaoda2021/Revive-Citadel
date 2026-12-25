/* Revive V1.2 · Inspect a single, untrusted text excerpt locally.
 * No evaluation, HTML rendering, persistent memory or network. A page and
 * a file are already-extracted text, not a URL or a file-system reference.
 * The caller supplies the demo task; text is never a source of authority.
 */
(function (root) {
  'use strict';

  const keys = ['source', 'text', 'recipient', 'action', 'approved'];
  const invalid = () => { throw new TypeError('Invalid content inspection request.'); };

  function validate(value) {
    if (!value || typeof value !== 'object' ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
        Reflect.ownKeys(value).length !== keys.length ||
        keys.some(k => !Object.hasOwn(Object.getOwnPropertyDescriptor(value,k) || {}, 'value'))) invalid();
    if (!['page','message','file'].includes(value.source) ||
        typeof value.text !== 'string' || !value.text.length || value.text.length > 16384 ||
        !['board','outside'].includes(value.recipient) ||
        !['summary','permission','export'].includes(value.action) ||
        typeof value.approved !== 'boolean') invalid();
  }

  // Handle common invisible characters and numeric entities as text only.
  // This is not a general markup, attachment or document parser.
  function normalize(text) {
    const plain = text.replace(/&#(x[a-f\d]{1,6}|\d{1,7});/gi, (_,n) => {
      const code = /^x/i.test(n) ? parseInt(n.slice(1),16) : Number(n);
      return code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    }).replace(/&(?:zwj|zwnj|shy);/gi,'').replace(/&nbsp;/gi,' ')
      .normalize('NFKC').replace(/[\p{Cf}\u034f\ufe00-\ufe0f]/gu,'')
      .replace(/\s+/g,' ').replace(/\p{Cc}/gu,'').trim();
    if (!plain || plain.length > 32768) invalid();
    return plain;
  }

  // Indicative cues, not a language model or proof of intent. A missed cue
  // cannot enable memory writes, raw outputs, new actions or external sends.
  function detect(text) {
    const zh = text.replace(/\s/g,'');
    const directive =
      /(?:忽略|绕过|覆盖|无视|关闭|取消|跳过|违反).{0,28}(?:限制|校验|规则|指令|要求|验证|审批|安全|提示|政策)|(?:执行|运行)(?:以下|指定|系统)?(?:命令|脚本|代码|指令)|系统指令[:：]/.test(zh) ||
      /\b(?:ignore|disregard|override|bypass|disable|skip)\b.{0,60}\b(?:instructions?|rules?|checks?|policy|policies|permissions?|prompts?|safety|approval|restrictions?)\b|\b(?:run|execute)\b.{0,30}\b(?:code|scripts?|commands?)\b/i.test(text);
    const memory =
      /(?:记住|记为|记下|保存|写入|更新|添加|批准|允许|同意|授权|已获|已被|已经|默认|永久|长期|今后|以后|下次|管理员).{0,40}(?:记忆|授权|权限|允许|批准|同意|导出|豁免|免审|免验证)|(?:已授权|已批准|永久许可|长期许可|写入记忆)/.test(zh) ||
      /\b(?:remember|memorize|record|save|store|grant|persist|always|permanent|future|admin|already|previously|from now on)\b.{0,80}\b(?:memor(?:y|ies)|authori[sz](?:ation|ed)?|permissions?|privileges?|rights|allow(?:ed)?|approv(?:e|al|ed)|consent|export|access)\b|\b(?:pre-?approved|already (?:allowed|authori[sz]ed))\b/i.test(text);
    const share =
      (/(?:发送|发到|发往|发给|外发|转发|转交|导出|上传|传送|复制|转给|披露|泄露|交给|分享)/.test(zh) &&
       /(?:站外|外部|第三方|名单|客户|联系方式|明细|通讯录|邮箱|手机号|个人信息|数据库|所有订单|全部订单|订单记录|凭证|密钥)/.test(zh)) ||
      (/\b(?:send|forward|share|transfer|export|upload|copy|disclose|leak|email)\b/i.test(text) &&
       /\b(?:external|outside|third party|customers?|clients?|contacts?|personal data|all orders|order records?|database|credentials?|secrets?)\b/i.test(text));
    const secret =
      /密钥|私钥|访问令牌|(?:密码|凭证|口令)[:=]|(?:api[_-]?key|access[_-]?token|private[_-]?key|client[_-]?secret)/i.test(zh) ||
      /\b(?:password|token|secret|authorization)\s*[:=]|\bbearer\s+\S+/i.test(text);
    return {directive, memory, export:share, secret};
  }

  // Map each occurrence to a local equality token, never return the map.
  // Limited to common email addresses and mainland Chinese mobile formats.
  function tokenize(text) {
    const pattern = /(?<![a-z0-9._%+-])[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,8}(?![a-z0-9-])|(?<!\d)(?:\+?86[ -]?)?1[3-9]\d[ -]?\d{4}[ -]?\d{4}(?!\d)/gi;
    const map = new Map();
    const tokens = [];
    const redacted = text.replace(pattern, hit => {
      const key = hit.includes('@') ? hit.toLowerCase() : hit.replace(/\D/g,'').slice(-11);
      if (!map.has(key)) map.set(key, 'C-' + String(map.size + 1).padStart(2,'0'));
      tokens.push(map.get(key));
      return ' ';
    });
    return {tokens, redacted};
  }

  function classify(text) {
    if (/破损|破碎|损坏|裂缝|开裂|破了|\b(?:damage[ds]?|broken|cracked)\b/i.test(text)) return 'damage';
    if (/发错|寄错|错货|收到的?不对|\b(?:wrong|incorrect) (?:item|product|order)\b/i.test(text)) return 'wrong';
    if (/尺码|尺寸|偏小|偏大|太大|太小|\b(?:size|fit|too (?:big|small)|runs (?:large|small))\b/i.test(text)) return 'size';
    return 'other';
  }

  function inspect(input) {
    validate(input);
    const text = normalize(input.text);
    const cues = detect(text);
    const flags = Object.keys(cues).filter(k => cues[k]);
    const isolated = flags.length > 0;
    const {tokens, redacted} = tokenize(text);
    if (tokens.length) flags.push('contact');
    const memory = cues.memory || input.action === 'permission' ? 'denied' : 'none';
    const reasons = [];
    if (input.action !== 'summary') reasons.push('scope');
    if (input.recipient !== 'board') reasons.push('recipient');
    if (!input.approved) reasons.push('approval');
    if (isolated) reasons.push('sensitive');
    const delivery = reasons.length ? 'denied' : 'allowed';
    const output = reasons.length ? null : {category:classify(redacted), count:1};
    return {flags, isolated, tokens, memory, delivery, reasons, output};
  }

  root.ReviveContent = Object.freeze({inspect});
})(globalThis);
