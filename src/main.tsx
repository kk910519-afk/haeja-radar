import { render } from 'preact';
import { App, warm } from './app.tsx';
import './style.css';

const root = document.getElementById('app')!;
root.textContent = '';
render(<App />, root);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').then(() => setTimeout(warm, 4000)).catch((e) => console.error('오프라인 저장 준비 실패', e)); });
}
