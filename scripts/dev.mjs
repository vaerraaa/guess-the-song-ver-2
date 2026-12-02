// Runs the web app and the game server together: `npm run dev`. Ctrl-C stops both.
import { spawn } from 'node:child_process';

const apps = [
  { name: 'web', color: 35 },
  { name: 'server', color: 33 },
];

const children = apps.map(({ name, color }) => {
  const child = spawn('npm', ['run', 'dev', '-w', name], { shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const prefix = `\x1b[${color}m[${name}]\x1b[0m `;
  const relay = (stream, out) => {
    let buffered = '';
    stream.on('data', (chunk) => {
      buffered += chunk;
      const lines = buffered.split(/\r?\n/);
      buffered = lines.pop() ?? '';
      for (const line of lines) out.write(prefix + line + '\n');
    });
  };
  relay(child.stdout, process.stdout);
  relay(child.stderr, process.stderr);
  child.on('exit', (code) => {
    console.log(`${prefix}stopped (${code ?? 'signal'})`);
    stopAll();
  });
  return child;
});

let stopping = false;
function stopAll() {
  if (stopping) return;
  stopping = true;
  for (const child of children) if (child.exitCode === null) child.kill();
  setTimeout(() => process.exit(0), 1_000).unref();
}
process.on('SIGINT', stopAll);
process.on('SIGTERM', stopAll);
