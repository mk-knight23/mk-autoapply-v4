import { createRoot } from 'react-dom/client';
import { App } from './App';
import './style.css';

const el = document.getElementById('root');
if (!el) throw new Error('#root missing in sidepanel entry');
createRoot(el).render(<App />);
