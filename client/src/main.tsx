import { createRoot } from 'react-dom/client';
import '@fontsource-variable/public-sans';
import './styles.css';
import App from './App.tsx';

createRoot(document.getElementById('root')!).render(<App />);
if ('serviceWorker' in navigator && import.meta.env.PROD) void navigator.serviceWorker.register('/sw.js');
