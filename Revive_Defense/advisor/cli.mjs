import { advise, saveBaseline } from './index.mjs';

// Offline only. Neither model credentials nor a path are command arguments.
async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--baseline')) throw Error();
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    if ((size += chunk.length) > 128 * 1024) throw Error();
    chunks.push(chunk);
  }
  const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  if (args.length) return saveBaseline(data);
  return Object.hasOwn(data, 'feed') ? advise(data.feed, { baseline: data.baseline }) : advise(data);
}

try {
  console.log(JSON.stringify(await main()));
} catch {
  console.error('请从标准输入提供有效的防护汇总，最多 128 KiB。可选参数为 --baseline。');
  process.exitCode = 1;
}
