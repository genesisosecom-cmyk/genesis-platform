// Campus dentro de la app de escritorio: con Test Builder, Genesis AI, anuncios y el diseño nuevo.
import App from './App';
import './app.css';

// Tipografía del diseño nuevo. El campus web no la pide.
const fuente = document.createElement('link');
fuente.rel = 'stylesheet';
fuente.href = 'https://fonts.googleapis.com/css2?family=Geist:wght@300..600&display=swap';
document.head.appendChild(fuente);

export default App;
