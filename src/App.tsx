// Маршруты: «/» — мои доски, «/b/:id» — доска.
import { Home } from './pages/Home.tsx';
import { BoardPage } from './pages/BoardPage.tsx';
import { Dialogs } from './ui/Dialogs.tsx';

export function App() {
  const m = location.pathname.match(/^\/b\/([A-Za-z0-9_-]{4,64})\/?$/);
  return (
    <>
      {m ? <BoardPage boardId={m[1]} /> : <Home />}
      <Dialogs />
    </>
  );
}
