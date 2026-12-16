import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Хранилища и звонок живут в модулях: горячая подмена создала бы второе соединение.
// Для них — полная перезагрузка (вкладка сама войдёт обратно на доску).
const reloadStateModules = (): Plugin => ({
  name: 'reload-state-modules',
  handleHotUpdate({ file, server }) {
    if (/\/src\/(state|rtc|lib)\/|\/shared\//.test(file)) {
      server.ws.send({ type: 'full-reload' });
      return [];
    }
  },
});

export default defineConfig({
  plugins: [react(), reloadStateModules()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3001',
      '/socket.io': { target: 'http://localhost:3001', ws: true },
    },
  },
});
