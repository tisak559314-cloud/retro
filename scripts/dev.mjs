// Запускает сервер (3001) и Vite (5173 или PORT) вместе; Ctrl+C останавливает оба.
import { spawn } from 'node:child_process';

const webPort = process.env.PORT || '5173';
const env = { ...process.env, PORT: '3001' };
const procs = [
  spawn('node', ['--watch', 'server/index.ts'], { stdio: 'inherit', env }),
  spawn('npx', ['vite', '--host', '--port', webPort, '--strictPort'], { stdio: 'inherit' }),
];
const stop = () => {
  for (const p of procs) p.kill('SIGTERM');
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const p of procs) p.on('exit', (code) => code && stop());
