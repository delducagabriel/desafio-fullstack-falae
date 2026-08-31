import { useState } from 'react';
import { ReviewForm } from './components/ReviewForm.tsx';
import { ReviewList } from './components/ReviewList.tsx';

export function App() {
  // refreshKey muda quando uma review é criada — força a lista a
  // refazer o fetch imediatamente, sem esperar o próximo intervalo.
  const [refreshKey, setRefreshKey] = useState(0);

  // Estado de fallback da logo: se a imagem não carregar, troca
  // por texto estilizado — garante a marca mesmo sem o asset.
  const [logoError, setLogoError] = useState(false);

  return (
    <div className="app">
      <header className="app-header">
        <div className="app-header-inner">
          {logoError ? (
            <span className="logo-text">Falaê!</span>
          ) : (
            <img
              src="/logo.avif"
              alt="Falaê!"
              onError={() => setLogoError(true)}
              className="app-logo"
            />
          )}
          <div className="app-header-text">
            <h1>Desafio técnico — Full Stack Pleno</h1>
          </div>
        </div>
      </header>

      <main className="app-main">
        <ReviewForm onCreated={() => setRefreshKey((k) => k + 1)} />
        <ReviewList refreshKey={refreshKey} />
      </main>
    </div>
  );
}